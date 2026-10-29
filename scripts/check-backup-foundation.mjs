import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { TABLES, MAX_BYTES, readMigrations, snapshotSql, makeBackup, seal, openBackup, restoreSql, convergeSql } from './backup/core.mjs';

assert.equal(process.argv.length, 2);
const report = { suite: 'backup-foundation', scope: 'Offline format, encryption and SQL contract checks; no live database or provider calls.', checks: [], passed: false };
const check = (name, run) => { run(); report.checks.push({ name, passed: true }); };
const migrations = readMigrations();
const fixture = () => ({ version: 1, timeZone: 'Asia/Shanghai', postgresVersion: '170006', capturedAt: '2026-10-29T00:00:00Z', migrations: migrations.slice(1).map(({ id, sha256 }) => ({ id, sha256, applied_by: '00000000-0000-0000-0000-000000000001', applied_at: '2026-10-29T00:00:00Z' })), tables: Object.fromEntries(TABLES.map(t => [t, { rows: [] }])), catalog: { synthetic: true } });
const clone = value => structuredClone(value);
try {
  let source = fixture();
  source.tables[TABLES[0]].rows = ['{"exact": 9007199254740993, "private": "OFFLINE_PRIVATE_SENTINEL $backup_verify$"}'];
  const payload = makeBackup(source, migrations), key = randomBytes(32);
  let envelope;
  check('12 exact application tables exclude authentication sessions and recoveries', () => { assert.equal(TABLES.length, 12); assert.equal(new Set(TABLES).size, 12); assert.ok(TABLES.every(t => !t.startsWith('eclipsay_auth_private.'))); });
  check('AES GCM roundtrip preserves raw bigint text and hides plaintext', () => { envelope = seal(payload, key); assert.ok(!envelope.includes('OFFLINE_PRIVATE_SENTINEL')); assert.deepEqual(openBackup(envelope, key), payload); assert.ok(openBackup(envelope, key).snapshot.tables[TABLES[0]].rows[0].includes('9007199254740993')); assert.notEqual(seal(payload, key), envelope); });
  check('wrong key, IV, tag and ciphertext tampering fail closed', () => { assert.throws(() => openBackup(envelope, randomBytes(32))); for (const field of ['iv', 'tag', 'ciphertext']) { const value = JSON.parse(envelope), bytes = Buffer.from(value[field], 'base64'); bytes[0] ^= 1; value[field] = bytes.toString('base64'); assert.throws(() => openBackup(JSON.stringify(value), key)); } });
  check('unsupported versions and invalid keys reject', () => { for (const version of [0, 2, '1', null]) { const value = JSON.parse(envelope); value.version = version; assert.throws(() => openBackup(JSON.stringify(value), key)); const bad = clone(payload); bad.version = version; assert.throws(() => seal(bad, key)); } for (const badKey of [Buffer.alloc(31), Buffer.alloc(33), 'a'.repeat(32)]) assert.throws(() => seal(payload, badKey)); });
  check('migration SQL checksum and source ledger checksums are enforced', () => { const bad = clone(migrations); bad[1].sql += '\n-- altered'; assert.throws(() => makeBackup(source, bad)); const badSource = clone(source); badSource.migrations[0].sha256 = '0'.repeat(64); assert.throws(() => makeBackup(badSource, migrations)); });
  check('missing, extra, parsed and malformed rows reject', () => { for (const mutate of [s => delete s.tables[TABLES[0]], s => s.tables['public.unexpected'] = { rows: [] }, s => s.tables[TABLES[0]].rows = [{}], s => s.tables[TABLES[0]].rows = ['[]'], s => s.tables[TABLES[0]].rows = ['{']]) { const bad = clone(source); mutate(bad); assert.throws(() => makeBackup(bad, migrations)); } });
  check('manifests reject altered row text', () => { const bad = clone(payload); bad.snapshot.tables[TABLES[0]].rows[0] += ' '; assert.throws(() => seal(bad, key)); });
  check('4 MiB limit covers serialized payload and envelope', () => { assert.throws(() => openBackup(' '.repeat(MAX_BYTES + 1), key)); const bad = fixture(); bad.tables[TABLES[0]].rows = [JSON.stringify({ value: 'x'.repeat(MAX_BYTES) })]; assert.throws(() => makeBackup(bad, migrations)); const boundary = fixture(); boundary.tables[TABLES[0]].rows = [JSON.stringify({ value: 'x'.repeat(3 * 1024 * 1024) })]; const p = makeBackup(boundary, migrations); assert.throws(() => seal(p, key)); });
  check('snapshot uses single SELECT and raw row text', () => { const sql = snapshotSql(); assert.match(sql, /^SELECT /); assert.ok(!sql.includes(';')); assert.match(sql, /to_jsonb\(r\)::text raw/); for (const t of TABLES) assert.ok(sql.includes(`FROM ${t} r`)); });
  check('restore verifies before convergence in one guarded transaction', () => { const sql = restoreSql(payload, migrations); assert.match(sql, /^BEGIN;/); assert.match(sql, /COMMIT;$/); assert.ok(sql.indexOf('Backup row verification failed') < sql.lastIndexOf("SET state='unknown'")); assert.match(sql, /eclipsay_restore_/); assert.ok(sql.includes('9007199254740993')); assert.ok(!/UPDATE eclipsay_quota_private\.buckets/.test(convergeSql())); });
  check('literal dollar markers cannot close a generated DO block', () => { const sql = restoreSql(payload, migrations); const tags = [...sql.matchAll(/DO (\$[A-Za-z_][A-Za-z_0-9]*\$)/g)].map(m => m[1]); assert.ok(tags.length > 0); assert.ok(!tags.includes('$backup_verify$')); assert.ok(sql.includes('$backup_verify$')); const verifyTag = tags.find(t => /^\$backup_verify_[a-f0-9]{32}\$$/.test(t)); assert.ok(verifyTag); assert.ok(!JSON.stringify(payload).includes(verifyTag)); });
  report.passed = true;
} catch (error) { report.failure = { name: error.name, message: 'Backup foundation assertion failed; inspect locally without printing private payloads.' }; process.exitCode = 1; }
finally { const dir = fileURLToPath(new URL('../artifacts/g1-backup/', import.meta.url)); mkdirSync(dir, { recursive: true }); writeFileSync(dir + '/foundation.json', JSON.stringify(report, null, 2), { mode: 0o600 }); console.log(JSON.stringify({ suite: report.suite, passed: report.passed, checks: report.checks.length })); }
