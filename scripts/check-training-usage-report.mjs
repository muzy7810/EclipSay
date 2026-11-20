import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createDatabase, dropDatabase, ensureLocal, localJson, localSql, stopLocal } from './backup/local.mjs';
import { formatUsageCsv } from './data/training-usage-report.mjs';

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const reportSql = read('./data/training-usage-report.sql');
const fixture = `
  ALTER TABLE eclipsay_data.profiles ADD COLUMN is_test boolean NOT NULL DEFAULT false;
  ALTER TABLE eclipsay_data.training_sessions ADD COLUMN client_state jsonb NOT NULL DEFAULT '{}';
  INSERT INTO eclipsay_data.profiles(owner_id, display_name, is_test)
    SELECT 'fixture-' || n, 'Private fixture nickname', n=6 FROM generate_series(1,6) n;
  WITH bounds AS (
    SELECT date_trunc('week', timezone('Asia/Shanghai', statement_timestamp())) AT TIME ZONE 'Asia/Shanghai' AS end_at
  )
  INSERT INTO eclipsay_data.training_sessions(owner_id, mode, training_language, difficulty, status, started_at, completed_at, created_at, client_state)
    SELECT p.owner_id, m.mode, CASE WHEN m.mode='ielts' THEN 'en' ELSE 'zh' END,
           '普通', CASE WHEN m.completed THEN 'completed' ELSE 'in_progress' END,
           m.started, CASE WHEN m.completed THEN m.started + interval '1 minute' END, m.started,
           CASE WHEN m.mode='defense' THEN '{"plannedFollowUpCount":5,"followUpCount":1,"completionReason":"material_exhausted","turns":[{},{}]}'::jsonb
                WHEN m.mode='speech' THEN '{"followUpCount":2,"turns":[{},{},{}]}'::jsonb
                WHEN m.mode='ielts' THEN '{"turns":[{},{}]}'::jsonb ELSE '{}'::jsonb END
    FROM eclipsay_data.profiles p CROSS JOIN bounds b CROSS JOIN LATERAL (VALUES
      ('speech', b.end_at - interval '1 second', p.owner_id IN ('fixture-1','fixture-2'), true),
      ('speech', b.end_at - interval '2 seconds', false, p.owner_id='fixture-1'),
      ('concept', b.end_at - interval '30 minutes', false, p.owner_id <> 'fixture-5'),
      ('defense', b.end_at, true, true),
      ('ielts', b.end_at - interval '1 minute', true, true),
      ('impromptu', b.end_at - interval '2016 hours' - interval '1 second', false, true),
      ('impromptu', b.end_at - interval '2016 hours', false, true)
    ) m(mode,started,completed,include) WHERE m.include;
  INSERT INTO eclipsay_data.turns(owner_id, session_id, turn_index, question, confirmed_answer, question_source)
    SELECT s.owner_id, s.id, x, 'Private question', 'Private answer', 'fixture'
    FROM eclipsay_data.training_sessions s CROSS JOIN generate_series(0,1) x
    WHERE (s.mode='speech' AND s.status='completed') OR s.mode='defense';
  INSERT INTO eclipsay_data.evaluations(owner_id, session_id, status, evaluation_version, rubric_version, prompt_version, model_version, result, error_code)
    SELECT s.owner_id, s.id, e.status, e.ver, 'v1', 'v1', 'v1',
           CASE WHEN e.status='succeeded' THEN jsonb_build_object('private','feedback','contentPerformance',jsonb_build_object('totalScore',78)) END,
           CASE WHEN e.status='failed' THEN 'MODEL_TEST_FAILURE' END
    FROM eclipsay_data.training_sessions s CROSS JOIN (VALUES ('failed',1),('succeeded',2)) e(status,ver)
    WHERE s.mode='speech' AND s.status='completed' AND (e.status='failed' OR s.owner_id='fixture-1');
  INSERT INTO eclipsay_data.evaluations(owner_id, session_id, status, evaluation_version, rubric_version, prompt_version, model_version, result, error_code)
    SELECT s.owner_id, s.id, 'succeeded', scores.ver, 'v1', 'v1', 'v1',
           CASE WHEN s.mode='ielts' THEN jsonb_build_object('overallBand', CASE WHEN scores.ver=1 THEN 7.0 ELSE 7.5 END)
                ELSE jsonb_build_object('contentPerformance', jsonb_build_object('totalScore', 80)) END, NULL
    FROM eclipsay_data.training_sessions s CROSS JOIN (VALUES (1),(2)) scores(ver)
    WHERE s.mode='ielts' OR (s.mode='defense' AND scores.ver=1 AND s.owner_id <> 'fixture-5');
`;

let db;
try {
  ensureLocal();
  db = createDatabase();
  localSql(db, read('../infra/migrations/002_business_foundation.sql'));
  localSql(db, "SET client_encoding = 'UTF8'; " + fixture);
  const report = localJson(db, reportSql);
  assert.deepEqual(report.map(row => row.slice(1)), [
    [false, 'impromptu', 'zh', 5, 0, 0, 5, 0, 0, 0, null, null, null, null, 0, 0, 100, null, null],
    [false, 'ielts', 'en', 5, 0, 5, 0, 100, 10, 0, null, null, null, null, 5, 0, 9, 5, 7.5],
    [false, 'speech', 'zh', 6, 2, 2, 4, 33.33, 18, 4, 12, 12, 2, null, 1, 1, 100, null, null],
    [true, 'defense', 'zh', 5, 5, 5, 0, 100, 10, 10, 25, 5, 5, 5, 4, 0, 100, null, null],
  ]);
  const csv = formatUsageCsv(report);
  assert.doesNotMatch(csv, /private|fixture|feedback/i);
  assert.match(csv, /否,雅思口语,英文,[^\r\n]*,9,5,7\.5\r\n/);
  assert.match(csv, /是,模拟面试,中文,[^\r\n]*,25,5,5,5,4,0,100,,\r\n/);
  assert.throws(() => formatUsageCsv([[...report[0].slice(0,2), '=SUM(A1)', ...report[0].slice(3)]]));
  assert.throws(() => formatUsageCsv([report[0], report[0]]));
  assert.throws(() => localJson(db, 'BEGIN; SET LOCAL ROLE authenticated; ' + reportSql + ' COMMIT;'), error => error.code === '42501');
  assert.equal(formatUsageCsv([]).trim().split('\n').length, 1);
  console.log('PG17 usage report passed: week boundaries, small groups, test accounts, grouping, data shape and ordinary-user access.');
} finally {
  if (db) dropDatabase(db);
  stopLocal();
}
