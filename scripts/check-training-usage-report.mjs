import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDatabase, dropDatabase, ensureLocal, localJson, localSql, stopLocal } from './backup/local.mjs';
import { formatUsageCsv } from './data/training-usage-report.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const reportSql = read('./data/training-usage-report.sql');
const fixture = `
  ALTER TABLE eclipsay_data.profiles ADD COLUMN is_test boolean NOT NULL DEFAULT false;
  INSERT INTO eclipsay_data.profiles(owner_id, display_name, is_test)
    SELECT 'fixture-' || n, 'Private fixture nickname', n=6 FROM generate_series(1,6) n;
  WITH bounds AS (
    SELECT date_trunc('week', timezone('Asia/Shanghai', statement_timestamp())) AT TIME ZONE 'Asia/Shanghai' AS end_at
  )
  INSERT INTO eclipsay_data.training_sessions(owner_id, mode, training_language, difficulty, status, started_at, completed_at, created_at)
    SELECT p.owner_id, m.mode, 'zh', '普通', CASE WHEN m.completed THEN 'completed' ELSE 'in_progress' END,
           m.started, CASE WHEN m.completed THEN m.started + interval '1 minute' END, m.started
    FROM eclipsay_data.profiles p CROSS JOIN bounds b CROSS JOIN LATERAL (VALUES
      ('speech', b.end_at - interval '1 second', p.owner_id IN ('fixture-1','fixture-2'), true),
      ('speech', b.end_at - interval '2 seconds', false, p.owner_id='fixture-1'),
      ('concept', b.end_at - interval '30 minutes', false, p.owner_id <> 'fixture-5'),
      ('defense', b.end_at, false, true),
      ('impromptu', b.end_at - interval '2016 hours' - interval '1 second', false, true),
      ('impromptu', b.end_at - interval '2016 hours', false, true)
    ) m(mode,started,completed,include) WHERE m.include;
  INSERT INTO eclipsay_data.turns(owner_id, session_id, turn_index, question, confirmed_answer, question_source)
    SELECT s.owner_id, s.id, x, 'Private question', 'Private answer', 'fixture'
    FROM eclipsay_data.training_sessions s CROSS JOIN generate_series(0,1) x
    WHERE s.mode='speech' AND s.status='completed';
  INSERT INTO eclipsay_data.evaluations(owner_id, session_id, status, evaluation_version, rubric_version, prompt_version, model_version, result, error_code)
    SELECT s.owner_id, s.id, e.status, e.ver, 'v1', 'v1', 'v1',
           CASE WHEN e.status='succeeded' THEN '{"private":"feedback"}'::jsonb END,
           CASE WHEN e.status='failed' THEN 'MODEL_TEST_FAILURE' END
    FROM eclipsay_data.training_sessions s CROSS JOIN (VALUES ('failed',1),('succeeded',2)) e(status,ver)
    WHERE s.mode='speech' AND s.status='completed' AND (e.status='failed' OR s.owner_id='fixture-1');
`;

let db;
try {
  ensureLocal();
  db = createDatabase();
  localSql(db, read('../infra/migrations/002_business_foundation.sql'));
  localSql(db, fixture);
  const report = localJson(db, reportSql);
  assert.deepEqual(report.map(row => row.slice(1)), [
    ['impromptu', 'zh', 5, 0, 0, 0, 0, 0],
    ['speech', 'zh', 6, 2, 2, 4, 1, 1],
  ]);
  assert.doesNotMatch(formatUsageCsv(report), /private|fixture|feedback/i);
  assert.throws(() => formatUsageCsv([[...report[0].slice(0,1), '=SUM(A1)', ...report[0].slice(2)]]));
  assert.throws(() => formatUsageCsv([report[0], report[0]]));
  assert.throws(() => localJson(db, 'BEGIN; SET LOCAL ROLE authenticated; ' + reportSql + ' COMMIT;'), error => error.code === '42501');
  assert.equal(formatUsageCsv([]).trim().split('\n').length, 1);
  console.log('PG17 usage report passed: week boundaries, small groups, test accounts, grouping, data shape and ordinary-user access.');
} finally {
  if (db) dropDatabase(db);
  stopLocal();
}
