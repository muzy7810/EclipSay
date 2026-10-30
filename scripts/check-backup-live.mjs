import assert from 'node:assert/strict';
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { TABLES, readMigrations, snapshotSql, makeBackup, seal, openBackup, restoreSql } from './backup/core.mjs';
import { ensureLocal, createDatabase, localSql, localJson, dropDatabase, stopLocal, validateDockerEndpoint, assertDatabaseName } from './backup/local.mjs';
import { root, jsonScalar, assertAuthorizedEnvironment } from './data/cloud.mjs';

assert.equal(process.argv.length, 2);
const report = { suite: 'backup-live', scope: 'Fixed cloud read-only snapshot; isolated local PG17 restore and synthetic two-owner acceptance. Local auth.uid stub does not prove provider authentication recovery.', checks: [], passed: false };
const databases = [], migrations = readMigrations();
let step = 'local target guards';
const pass = name => report.checks.push({ name, passed: true });
const fresh = () => { const name = createDatabase(); databases.push(name); return name; };
const q = v => "'" + String(v).replaceAll("'", "''") + "'";
const hash = v => createHash('sha256').update(v).digest('hex');
const dependencies = ['scripts/backup/core.mjs', 'scripts/backup/local.mjs', 'scripts/check-backup-live.mjs', 'scripts/data/cloud.mjs', 'scripts/data/sql-cli.mjs', 'infra/backup-postgres-image.json', ...migrations.map(m => `infra/migrations/${m.id}.sql`)];
const dependencyHashes = () => Object.fromEntries(dependencies.map(file => [file, hash(readFileSync(new URL('../' + file, import.meta.url)))]));
report.generatedAt = new Date().toISOString();
report.paidProviderCalls = 0; report.cloudWrites = 0; report.builds = 0;
report.commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
report.dirty = Boolean(execFileSync('git', ['status', '--porcelain'], { cwd: root, encoding: 'utf8', windowsHide: true }).trim());
report.dependencyHashes = dependencyHashes();
const snapshot = db => localJson(db, snapshotSql());
const expectFailure = action => assert.throws(action);
const userSql = (owner, sql) => `BEGIN; SELECT set_config('request.jwt.claims',${q(JSON.stringify({ role: 'authenticated', sub: owner }))},true); SET LOCAL ROLE authenticated; ${sql}; COMMIT;`;
try {
  for (const value of ['tcp://example.com:2375', 'ssh://example.com', 'tcp://127.0.0.1:2375']) expectFailure(() => validateDockerEndpoint(value));
  for (const value of ['postgres', 'eclipsay_restore_public', 'eclipsay_restore_' + 'a'.repeat(15), 'eclipsay_restore_' + 'a'.repeat(16) + ';']) expectFailure(() => assertDatabaseName(value));
  expectFailure(() => localSql('postgres', 'SELECT 1'));
  expectFailure(() => localSql('eclipsay_restore_' + 'f'.repeat(16), 'SELECT 1'));
  expectFailure(() => dropDatabase('eclipsay_restore_' + 'f'.repeat(16)));
  pass(step);
  step = 'authorized cloud read-only single snapshot';
  report.environment = assertAuthorizedEnvironment();
  const cloudPayload = makeBackup(jsonScalar(snapshotSql()), migrations);
  const key = randomBytes(32), envelope = seal(cloudPayload, key);
  assert.deepEqual(openBackup(envelope, key), cloudPayload);
  // Persist only encrypted data; reports contain hashes/counts and no rows or key.
  const dir = fileURLToPath(new URL('../artifacts/g1-backup/', import.meta.url));
  mkdirSync(dir, { recursive: true });
  writeFileSync(dir + '/live.encrypted.json', envelope, { mode: 0o600 });
  report.cloudManifest = cloudPayload.manifest;
  report.cloudCatalogSha256 = cloudPayload.catalogSha256;
  pass(step);
  ensureLocal();
  step = 'cloud snapshot restores with exact row, ledger, schema, RLS, ACL and function verification';
  const restored = fresh();
  localSql(restored, restoreSql(cloudPayload, migrations));
  // restoreSql compares every original row and full catalog inside the transaction before convergence.
  const cloudAfter = localJson(restored, `BEGIN; SET LOCAL TIME ZONE ${q(cloudPayload.snapshot.timeZone)}; ${snapshotSql()}; COMMIT;`);
  for (const t of TABLES.filter(t => !['eclipsay_data.operations', 'eclipsay_quota_private.operations', 'eclipsay_data.evaluations'].includes(t))) assert.deepEqual(cloudAfter.tables[t], cloudPayload.snapshot.tables[t]);
  assert.deepEqual(cloudAfter.catalog, cloudPayload.snapshot.catalog);
  assert.deepEqual(cloudAfter.migrations, cloudPayload.snapshot.migrations);
  assert.equal(localJson(restored, "SELECT count(*) FROM eclipsay_auth_private.sessions"), 0);
  assert.equal(localJson(restored, "SELECT count(*) FROM eclipsay_auth_private.recovery_barriers"), 0);
  pass(step);
  step = 'second restore and nonempty public target refuse without overwrite';
  expectFailure(() => localSql(restored, restoreSql(cloudPayload, migrations)));
  assert.deepEqual(localJson(restored, `BEGIN; SET LOCAL TIME ZONE ${q(cloudPayload.snapshot.timeZone)}; ${snapshotSql()}; COMMIT;`).tables, cloudAfter.tables);
  const nonempty = fresh(); localSql(nonempty, 'CREATE TABLE public.unrelated(id integer); INSERT INTO public.unrelated VALUES(7)');
  expectFailure(() => localSql(nonempty, restoreSql(cloudPayload, migrations)));
  assert.equal(localJson(nonempty, 'SELECT id FROM public.unrelated'), 7);
  const enumTarget = fresh(); localSql(enumTarget, "CREATE TYPE public.unrelated_enum AS ENUM ('untouched')");
  expectFailure(() => localSql(enumTarget, restoreSql(cloudPayload, migrations)));
  assert.equal(localJson(enumTarget, "SELECT count(*) FROM pg_type WHERE typname='unrelated_enum'"), 1);
  pass(step);
  step = 'local source fixture with two owners, profiles, turns, evaluations and quota states';
  const source = fresh();
  // Bootstrap immutable schema from a valid cloud backup, then remove application rows locally.
  localSql(source, restoreSql(cloudPayload, migrations));
  localSql(source, `TRUNCATE ${TABLES.join(',')} CASCADE; INSERT INTO eclipsay_quota_private.policies VALUES('model',30,5,200),('asr',20,3,100),('soe',10,2,100);`);
  const owners = ['backup-owner-a', 'backup-owner-b'];
  const ids = owners.map(() => ({ profile: randomUUID(), session: randomUUID(), operation: randomUUID(), turn: randomUUID(), evaluation: randomUUID() }));
  const proof = 'a'.repeat(64), actorHash = 'b'.repeat(64), requestDigest = 'c'.repeat(64), quota = [];
  let fixtureSql = `INSERT INTO eclipsay_quota_private.gate VALUES(true,${q(hash(proof))});`;
  for (let index = 0; index < owners.length; index++) {
    const owner = q(owners[index]), id = ids[index];
    fixtureSql += `INSERT INTO eclipsay_data.profiles(owner_id,display_name,version) VALUES(${owner},'Synthetic owner',9007199254740993);
INSERT INTO eclipsay_data.training_profiles(id,owner_id) VALUES(${q(id.profile)},${owner});
INSERT INTO eclipsay_data.source_fragments(owner_id,profile_id,text,source_kind) VALUES(${owner},${q(id.profile)},'Synthetic source $backup_verify$','pasted');
INSERT INTO eclipsay_data.training_sessions(id,owner_id,mode,training_language,difficulty) VALUES(${q(id.session)},${owner},'impromptu','zh','普通');
INSERT INTO eclipsay_data.operations(id,owner_id,session_id,kind,idempotency_key,request_digest,state) VALUES(${q(id.operation)},${owner},${q(id.session)},'synthetic','fixture-${index}',${q(requestDigest)},'running');
INSERT INTO eclipsay_data.turns(id,owner_id,session_id,turn_index,question,confirmed_answer,question_source) VALUES(${q(id.turn)},${owner},${q(id.session)},0,'Synthetic question','Synthetic answer','synthetic');
INSERT INTO eclipsay_data.evaluations(id,owner_id,session_id,operation_id,rubric_version,prompt_version,model_version) VALUES(${q(id.evaluation)},${owner},${q(id.session)},${q(id.operation)},'fixture','fixture','fixture');
INSERT INTO eclipsay_data.training_mutations(owner_id,idempotency_key,request_digest,session_id,response) VALUES(${owner},'restore-mutation-${index}',${q(requestDigest)},${q(id.session)},'{"deleted":true}');
UPDATE eclipsay_data.training_mutations SET profile_id=${q(id.profile)} WHERE owner_id=${owner};
INSERT INTO eclipsay_data.generated_questions(owner_id,session_id,turn_index,question,source_refs,focus,job_digest,request_digest) VALUES(${owner},${q(id.session)},0,'Synthetic confirmed background question','["synthetic-source"]','clarification',${q(requestDigest)},${q(requestDigest)});
UPDATE eclipsay_data.training_sessions SET background_snapshot=jsonb_build_object('profileId',${q(id.profile)},'profileVersion',1,'sources',jsonb_build_array(jsonb_build_object('id','synthetic-source','text','Synthetic confirmed background'))),job_description='Synthetic distinct job requirements' WHERE id=${q(id.session)};
UPDATE eclipsay_data.training_sessions SET client_state='{"restore":true}' WHERE id=${q(id.session)};
UPDATE eclipsay_data.evaluations SET execution_token=${q(randomUUID())},input_version=1 WHERE id=${q(id.evaluation)};
INSERT INTO eclipsay_data.product_events(owner_id,session_id,kind,is_test) VALUES(${owner},${q(id.session)},'session_started',true);`;
  }
  for (const [index, state] of ['reserved', 'running', 'unknown', 'succeeded'].entries()) {
    const item = { id: randomUUID(), lease: randomUUID(), keyHash: String(index + 1).repeat(64), state }; quota.push(item);
    fixtureSql += `INSERT INTO eclipsay_quota_private.operations(id,actor_kind,actor_hash,kind,key_hash,request_digest,units,quota_day,state,lease_id,lease_until,sealed_result,cache_expires_at) VALUES(${q(item.id)},'user',${q(actorHash)},'model',${q(item.keyHash)},${q(requestDigest)},2,(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date,${q(state)},${q(item.lease)},${['reserved', 'running'].includes(state) ? "clock_timestamp()+interval '1 hour'" : 'NULL'},${state === 'succeeded' ? "'syntheticciphertext'" : 'NULL'},${state === 'succeeded' ? "clock_timestamp()+interval '1 hour'" : 'NULL'});`;
  }
  fixtureSql += `INSERT INTO eclipsay_quota_private.buckets(kind,quota_day,scope,actor_hash,used) VALUES('model',(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date,'user',${q(actorHash)},8),('model',(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date,'global',repeat('0',64),8);`;
  localSql(source, `BEGIN; ${fixtureSql} COMMIT;`);
  const fixturePayload = makeBackup(snapshot(source), migrations);
  assert.ok(fixturePayload.snapshot.tables['eclipsay_data.profiles'].rows.every(row => row.includes('9007199254740993')));
  const target = fresh(); localSql(target, restoreSql(openBackup(seal(fixturePayload, key), key), migrations));
  const after = snapshot(target);
  for (const t of TABLES.filter(t => !['eclipsay_data.operations', 'eclipsay_quota_private.operations', 'eclipsay_data.evaluations'].includes(t))) assert.deepEqual(after.tables[t], fixturePayload.snapshot.tables[t]);
  assert.equal(localJson(target, "SELECT count(*) FROM eclipsay_data.operations WHERE state='unknown'"), 2);
  assert.equal(localJson(target, "SELECT count(*) FROM eclipsay_data.evaluations WHERE status='failed' AND error_code='EVALUATION_UNKNOWN' AND execution_token IS NOT NULL AND input_version=1"), 2);
  assert.equal(localJson(target, "SELECT count(*) FROM eclipsay_data.training_mutations WHERE response->>'deleted'='true'"), 2);
  assert.equal(localJson(target, "SELECT count(*) FROM eclipsay_data.training_mutations WHERE profile_id IS NOT NULL"), 2);
  assert.equal(localJson(target, "SELECT count(*) FROM eclipsay_data.generated_questions WHERE focus='clarification' AND request_digest IS NOT NULL"), 2);
  assert.equal(localJson(target, "SELECT count(*) FROM eclipsay_data.training_sessions WHERE background_snapshot->>'profileId' IS NOT NULL AND job_description='Synthetic distinct job requirements'"), 2);
  assert.equal(localJson(target, "SELECT count(*) FROM eclipsay_data.training_sessions WHERE client_state->>'restore'='true'"), 2);
  assert.equal(localJson(target, "SELECT count(*) FROM eclipsay_quota_private.operations WHERE state='unknown'"), 3);
  assert.equal(localJson(target, "SELECT count(*) FROM eclipsay_quota_private.operations WHERE state='succeeded' AND sealed_result='syntheticciphertext'"), 1);
  report.fixtureManifest = fixturePayload.manifest;
  pass(step);
  step = 'restored owner RLS, relationships and bigint CAS reject stale writes';
  for (let index = 0; index < owners.length; index++) {
    assert.equal(localJson(target, userSql(owners[index], 'SELECT count(*) FROM eclipsay_data.profiles')), 1);
    assert.equal(localJson(target, userSql(owners[index], `SELECT count(*) FROM eclipsay_data.turns WHERE id=${q(ids[1 - index].turn)}`)), 0);
    assert.equal(localJson(target, userSql(owners[index], `SELECT public.eclipsay_data_get('evaluations',${q(ids[index].evaluation)})`)).status, 'ok');
    assert.equal(localJson(target, userSql(owners[index], `SELECT public.eclipsay_data_get('evaluations',${q(ids[1 - index].evaluation)})`)).status, 'missing');
    assert.equal(localJson(target, userSql(owners[index], "SELECT public.eclipsay_data_profile_patch('Updated owner',NULL,9007199254740993)")).status, 'ok');
    assert.equal(localJson(target, userSql(owners[index], "SELECT public.eclipsay_data_profile_patch('Stale owner',NULL,9007199254740993)")).status, 'conflict');
  }
  expectFailure(() => localSql(target, `INSERT INTO eclipsay_data.turns(owner_id,session_id,turn_index,question,confirmed_answer,question_source) VALUES(${q(owners[0])},${q(ids[1].session)},1,'Synthetic','Synthetic','synthetic')`));
  expectFailure(() => localSql(target, 'BEGIN; SET LOCAL ROLE anon; SELECT * FROM eclipsay_data.profiles; COMMIT;'));
  pass(step);
  step = 'unknown quota cannot release, replay or refund reserved/running budgets';
  const budgets = localJson(target, "SELECT jsonb_agg(to_jsonb(b) ORDER BY scope) FROM eclipsay_quota_private.buckets b");
  for (const item of quota.slice(0, 3)) {
    const released = localJson(target, userSql(owners[0], `SELECT public.eclipsay_quota_release(${q(proof)},${q(item.id)},${q(item.lease)})`));
    assert.equal(released.status, 'conflict');
    const started = localJson(target, userSql(owners[0], `SELECT public.eclipsay_quota_start(${q(proof)},${q(item.id)},${q(item.lease)})`));
    assert.equal(started.status, 'unknown');
    const replay = localJson(target, userSql(owners[0], `SELECT public.eclipsay_quota_reserve(${q(proof)},'user',${q(actorHash)},'model',${q(item.keyHash)},${q(requestDigest)},2,${q(randomUUID())})`));
    assert.equal(replay.status, 'unknown');
  }
  assert.deepEqual(localJson(target, "SELECT jsonb_agg(to_jsonb(b) ORDER BY scope) FROM eclipsay_quota_private.buckets b"), budgets);
  pass(step);
  step = 'invalid row halfway through transaction rolls back schema and rows';
  const broken = structuredClone(fixturePayload.snapshot);
  const badRow = JSON.parse(broken.tables['eclipsay_data.turns'].rows[0]); badRow.session_id = randomUUID();
  broken.tables['eclipsay_data.turns'].rows[0] = JSON.stringify(badRow);
  // Regenerate integrity manifest intentionally: this checks SQL rollback, not format validation.
  const brokenPayload = makeBackup(broken, migrations), rollbackTarget = fresh();
  expectFailure(() => localSql(rollbackTarget, restoreSql(brokenPayload, migrations)));
  assert.equal(localJson(rollbackTarget, "SELECT count(*) FROM pg_namespace WHERE nspname IN ('eclipsay_data','eclipsay_quota_private','eclipsay_migrations','eclipsay_auth_private')"), 0);
  localSql(rollbackTarget, restoreSql(fixturePayload, migrations));
  pass(step);
  report.passed = true;
} catch (error) { report.failure = { step, name: error.name, code: error.code, category: error.category, message: 'Live backup acceptance failed; private SQL and row output withheld.' }; process.exitCode = 1; }
finally {
  const cleanup = [];
  for (const db of databases.reverse()) { try { dropDatabase(db); cleanup.push({ database: db, dropped: true }); } catch { cleanup.push({ database: db, dropped: false }); report.passed = false; process.exitCode = 1; } }
  try { stopLocal(); report.containerCleaned = true; } catch { report.containerCleaned = false; report.passed = false; process.exitCode = 1; }
  try { assert.deepEqual(dependencyHashes(), report.dependencyHashes); report.dependenciesUnchanged = true; } catch { report.dependenciesUnchanged = false; report.passed = false; process.exitCode = 1; }
  report.finishedAt = new Date().toISOString();
  report.cleanup = cleanup;
  const dir = fileURLToPath(new URL('../artifacts/g1-backup/', import.meta.url)); mkdirSync(dir, { recursive: true });
  writeFileSync(dir + '/live.json', JSON.stringify(report, null, 2), { mode: 0o600 });
  console.log(JSON.stringify({ suite: report.suite, passed: report.passed, checks: report.checks.length, failedStep: report.failure?.step }));
}
