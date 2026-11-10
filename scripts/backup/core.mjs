import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const MAX_BYTES = 4 * 1024 * 1024;
export const SOURCE_ENV_ID = 'fresh-bird-d9gul4kvh7a8b733f';
export const LEGACY_TABLES = Object.freeze([
  ...['profiles','training_profiles','source_fragments','training_sessions','operations','turns','evaluations','product_events'].map(t=>`eclipsay_data.${t}`),
  ...['gate','policies','buckets','operations'].map(t=>`eclipsay_quota_private.${t}`),
]);
export const G2_TABLES = Object.freeze([...LEGACY_TABLES, 'eclipsay_data.training_mutations']);
export const TABLES = Object.freeze([...G2_TABLES, 'eclipsay_data.generated_questions']);
const LEGACY_IDS = ['001_auth_sessions','002_business_foundation','003_ownership_actions','004_shared_quota','005_quota_running_lease'];
const G2_IDS = [...LEGACY_IDS,'006_training_lifecycle','007_training_plan_binding'];
const V3_IDS = [...G2_IDS,'008_background_interview','009_background_delete_replay','010_leaderboard','011_leaderboard_cap'];
const IDS = [...V3_IDS,'012_account_controls'];
const versionIds = version => version===1 ? LEGACY_IDS : version===2 ? G2_IDS : version===3 ? V3_IDS : IDS;
const payloadTables = p => p.version === 1 ? LEGACY_TABLES : p.version === 2 ? G2_TABLES : TABLES;
const payloadMigrations = (p, migrations=readMigrations()) => migrations.filter(m=>versionIds(p.version).includes(m.id));
const ROOT = fileURLToPath(new URL('../../',import.meta.url));
const localGuard = `DO $backup_local$ BEGIN IF current_database() !~ '^eclipsay_restore_[a-f0-9]{16}$' THEN RAISE EXCEPTION 'Isolated local restore database required'; END IF; END $backup_local$;`;
const hash = value => createHash('sha256').update(value).digest('hex');
const lit = value => "'" + String(value).replaceAll("'","''") + "'";
const canonical = value => JSON.stringify(value, (_,v) => v && !Array.isArray(v) && typeof v==='object' ? Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))) : v);
const bounded = value => { assert.ok(Buffer.byteLength(value)<=MAX_BYTES,'Backup exceeds 4 MiB'); return value; };
export function readMigrations(root=ROOT) {
  return IDS.map(id=>{ const sql=readFileSync(path.join(root,'infra/migrations',id+'.sql'),'utf8').replaceAll('\r\n','\n'); return {id,sql,sha256:hash(sql)}; });
}

// No OIDs, owners, or database names enter this portable catalog signature.
export function catalogSql() {
  const scope = "n.nspname IN ('eclipsay_auth_private','eclipsay_data','eclipsay_quota_private','eclipsay_migrations')";
  const acl = (expression,owner) => `(SELECT COALESCE(jsonb_agg(jsonb_build_object('grantee',CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END,'privilege',x.privilege_type,'grantable',x.is_grantable) ORDER BY CASE WHEN x.grantee=0 THEN 'PUBLIC' ELSE pg_get_userbyid(x.grantee) END,x.privilege_type,x.is_grantable),'[]'::jsonb) FROM aclexplode(${expression}) x WHERE x.grantee<>${owner})`;
  return `SELECT jsonb_build_object(
 'schemas',(SELECT jsonb_agg(jsonb_build_object('name',n.nspname,'acl',${acl('n.nspacl','n.nspowner')},'anon',has_schema_privilege('anon',n.oid,'USAGE'),'authenticated',has_schema_privilege('authenticated',n.oid,'USAGE')) ORDER BY n.nspname) FROM pg_namespace n WHERE ${scope}),
 'functions',(SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'name',p.proname,'args',pg_get_function_identity_arguments(p.oid),'definition',pg_get_functiondef(p.oid),'acl',${acl('p.proacl','p.proowner')},'anon',has_function_privilege('anon',p.oid,'EXECUTE'),'authenticated',has_function_privilege('authenticated',p.oid,'EXECUTE')) ORDER BY n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE (${scope} OR (n.nspname='public' AND p.proname LIKE 'eclipsay_%')) AND p.prokind='f'),
 'tables',(SELECT jsonb_agg(jsonb_build_object('schema',n.nspname,'name',c.relname,'rls',c.relrowsecurity,'forceRls',c.relforcerowsecurity,
 'columns',(SELECT jsonb_agg(jsonb_build_object('name',a.attname,'type',format_type(a.atttypid,a.atttypmod),'notNull',a.attnotnull,'default',pg_get_expr(d.adbin,d.adrelid),'acl',${acl('a.attacl','c.relowner')},'anon',ARRAY(SELECT x FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) x WHERE has_column_privilege('anon',c.oid,a.attnum,x)),'authenticated',ARRAY(SELECT x FROM unnest(ARRAY['SELECT','INSERT','UPDATE','REFERENCES']) x WHERE has_column_privilege('authenticated',c.oid,a.attnum,x))) ORDER BY a.attname) FROM pg_attribute a LEFT JOIN pg_attrdef d ON d.adrelid=a.attrelid AND d.adnum=a.attnum WHERE a.attrelid=c.oid AND a.attnum>0 AND NOT a.attisdropped),
 'constraints',ARRAY(SELECT pg_get_constraintdef(k.oid) FROM pg_constraint k WHERE k.conrelid=c.oid ORDER BY pg_get_constraintdef(k.oid)),
 'indexes',ARRAY(SELECT pg_get_indexdef(i.indexrelid) FROM pg_index i WHERE i.indrelid=c.oid ORDER BY pg_get_indexdef(i.indexrelid)),
 'triggers',ARRAY(SELECT pg_get_triggerdef(t.oid) FROM pg_trigger t WHERE t.tgrelid=c.oid AND NOT t.tgisinternal ORDER BY pg_get_triggerdef(t.oid)),
 'policies',(SELECT jsonb_agg(jsonb_build_object('name',p.policyname,'permissive',p.permissive,'roles',p.roles,'cmd',p.cmd,'qual',p.qual,'check',p.with_check) ORDER BY p.policyname) FROM pg_policies p WHERE p.schemaname=n.nspname AND p.tablename=c.relname),
 'acl',${acl('c.relacl','c.relowner')},'anon',ARRAY(SELECT x FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) x WHERE has_table_privilege('anon',c.oid,x)),
 'authenticated',ARRAY(SELECT x FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) x WHERE has_table_privilege('authenticated',c.oid,x))) ORDER BY n.nspname,c.relname) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE ${scope} AND c.relkind='r'))`;
}
export function snapshotSql() {
  return `SELECT jsonb_build_object('version',1,'timeZone',current_setting('TimeZone'),'postgresVersion',current_setting('server_version_num'),'capturedAt',statement_timestamp(),'migrations',(SELECT jsonb_agg(to_jsonb(v) ORDER BY id) FROM eclipsay_migrations.versions v),'tables',jsonb_build_object(${TABLES.map(t=>`${lit(t)},jsonb_build_object('rows',(SELECT COALESCE(jsonb_agg(raw ORDER BY raw COLLATE "C"),'[]'::jsonb) FROM (SELECT to_jsonb(r)::text raw FROM ${t} r) s))`).join(',')}),'catalog',(${catalogSql()}))`;
}
function validateMigrations(migrations,version=3) {
  assert.deepEqual(migrations.map(m=>m.id),versionIds(version));
  for(const m of migrations) assert.equal(hash(m.sql),m.sha256,'Migration hash mismatch');
}
function validateSnapshot(snapshot,migrations,tables=TABLES) {
  assert.equal(snapshot.version,1); assert.equal(typeof snapshot.timeZone,'string');
  assert.ok(Number(snapshot.postgresVersion)>=170000 && Number(snapshot.postgresVersion)<180000,'PG17 required');
  assert.deepEqual(Object.keys(snapshot.tables).sort(),[...tables].sort());
  assert.ok(snapshot.catalog && typeof snapshot.catalog==='object');
  assert.deepEqual(snapshot.migrations.map(m=>m.id).sort(),migrations.slice(1).map(m=>m.id).sort());
  for(const m of snapshot.migrations) assert.equal(m.sha256,migrations.find(x=>x.id===m.id)?.sha256,'Ledger hash mismatch');
  for(const t of tables) { assert.ok(Array.isArray(snapshot.tables[t].rows)); for(const row of snapshot.tables[t].rows) { assert.equal(typeof row,'string'); const v=JSON.parse(row); assert.ok(v && !Array.isArray(v) && typeof v==='object'); } }
}
export function makeBackup(snapshot,migrations=readMigrations(),version=4) {
  assert.ok([1,2,3,4].includes(version));
  const tables=payloadTables({version});
  validateMigrations(migrations,version); validateSnapshot(snapshot,migrations,tables);
  const payload={format:'eclipsay-application-backup',version,sourceEnvId:SOURCE_ENV_ID,snapshot, migrations:migrations.map(({id,sha256})=>({id,sha256})),manifest:Object.fromEntries(tables.map(t=>[t,{count:snapshot.tables[t].rows.length,sha256:hash(JSON.stringify(snapshot.tables[t].rows))}])),catalogSha256:hash(canonical(snapshot.catalog))};
  bounded(JSON.stringify(payload)); return payload;
}
function validatePayload(p,migrations=readMigrations()) {
  assert.equal(p.format,'eclipsay-application-backup'); assert.ok([1,2,3,4].includes(p.version)); assert.equal(p.sourceEnvId,SOURCE_ENV_ID);
  const expected=makeBackup(p.snapshot,payloadMigrations(p,migrations),p.version); assert.deepEqual(p.migrations,expected.migrations); assert.deepEqual(p.manifest,expected.manifest); assert.equal(p.catalogSha256,expected.catalogSha256); return p;
}
function backupKey(key) { assert.ok(Buffer.isBuffer(key) || key instanceof Uint8Array,'Backup key must be bytes'); assert.equal(key.length,32,'Backup key must be 32 bytes'); return key; }
export function seal(payload,key) {
  validatePayload(payload); const iv=randomBytes(12); const cipher=createCipheriv('aes-256-gcm',backupKey(key),iv); cipher.setAAD(Buffer.from('eclipsay-backup-v1'));
  const ciphertext=Buffer.concat([cipher.update(bounded(JSON.stringify(payload)),'utf8'),cipher.final()]);
  return bounded(JSON.stringify({format:'eclipsay-encrypted-backup',version:1,iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')}));
}
export const sealBackup=seal;
export function openBackup(envelope,key) {
  const e=JSON.parse(bounded(Buffer.isBuffer(envelope)?envelope.toString('utf8'):envelope)); assert.equal(e.format,'eclipsay-encrypted-backup'); assert.equal(e.version,1);
  const iv=Buffer.from(e.iv,'base64'), tag=Buffer.from(e.tag,'base64'); assert.equal(iv.length,12); assert.equal(tag.length,16);
  const decipher=createDecipheriv('aes-256-gcm',backupKey(key),iv); decipher.setAAD(Buffer.from('eclipsay-backup-v1')); decipher.setAuthTag(tag);
  return validatePayload(JSON.parse(Buffer.concat([decipher.update(Buffer.from(e.ciphertext,'base64')),decipher.final()]).toString('utf8')));
}
export function verifyRestoredSql(payload) {
  validatePayload(payload);
  const serialized=JSON.stringify(payload), tables=payloadTables(payload);
  let delimiter;
  do { delimiter=`$backup_verify_${randomBytes(16).toString('hex')}$`; } while(serialized.includes(delimiter));
  return `${localGuard}\nDO ${delimiter} BEGIN ${tables.map(t=>`IF (SELECT COALESCE(jsonb_agg(raw ORDER BY raw COLLATE "C"),'[]'::jsonb) FROM (SELECT to_jsonb(r)::text raw FROM ${t} r) q) IS DISTINCT FROM ${lit(JSON.stringify(payload.snapshot.tables[t].rows))}::jsonb THEN RAISE EXCEPTION 'Backup row verification failed: ${t}'; END IF;`).join('\n')} IF (SELECT jsonb_agg(to_jsonb(v) ORDER BY id) FROM eclipsay_migrations.versions v) IS DISTINCT FROM ${lit(JSON.stringify(payload.snapshot.migrations))}::jsonb THEN RAISE EXCEPTION 'Backup ledger verification failed'; END IF; IF (${catalogSql()}) IS DISTINCT FROM ${lit(JSON.stringify(payload.snapshot.catalog))}::jsonb THEN RAISE EXCEPTION 'Backup catalog verification failed'; END IF; END ${delimiter};`;
}
export function convergeSql(includeTraining=true) {
  return `${localGuard}\nUPDATE eclipsay_quota_private.operations SET state='unknown',lease_until=NULL,sealed_result=NULL,cache_expires_at=NULL WHERE state IN ('reserved','running');\nUPDATE eclipsay_data.operations SET state='unknown' WHERE state IN ('reserved','running');${includeTraining ? "\nUPDATE eclipsay_data.evaluations SET status='failed',error_code='EVALUATION_UNKNOWN',updated_at=clock_timestamp() WHERE status='pending';" : ''}`;
}
export function restoreSql(payload,migrations=readMigrations()) {
  validatePayload(payload,migrations);
  migrations=payloadMigrations(payload,migrations);
  const tables=payloadTables(payload);
  const body=migrations.map(m=>m.id===IDS[0]?m.sql.replace(/^([\s\S]*?)\bBEGIN;\s*/,'$1').replace(/COMMIT;\s*$/,''):m.sql).join('\n');
  return `BEGIN;\n${localGuard}\nSET LOCAL standard_conforming_strings=on;\nSET LOCAL TIME ZONE ${lit(payload.snapshot.timeZone)};
DO $backup_empty$ BEGIN IF current_setting('server_version_num')::integer NOT BETWEEN 170000 AND 179999 THEN RAISE EXCEPTION 'PG17 required'; END IF; IF EXISTS(SELECT 1 FROM pg_namespace WHERE nspname NOT IN ('public','auth','information_schema') AND nspname !~ '^pg_') OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('public','auth')) OR EXISTS(SELECT 1 FROM pg_type t JOIN pg_namespace n ON n.oid=t.typnamespace WHERE n.nspname IN ('public','auth')) OR EXISTS(SELECT 1 FROM pg_extension WHERE extname<>'plpgsql') OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','auth') AND NOT(n.nspname='auth' AND p.proname='uid' AND pg_get_function_identity_arguments(p.oid)='')) THEN RAISE EXCEPTION 'Restore requires empty isolated application database'; END IF; END $backup_empty$;
${body}
CREATE SCHEMA eclipsay_migrations;
REVOKE ALL ON SCHEMA eclipsay_migrations FROM PUBLIC,anon,authenticated;
CREATE TABLE eclipsay_migrations.versions(id text PRIMARY KEY,sha256 text NOT NULL CHECK(sha256 ~ '^[a-f0-9]{64}$'),applied_by uuid NOT NULL,applied_at timestamptz NOT NULL DEFAULT clock_timestamp());
ALTER TABLE eclipsay_migrations.versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE eclipsay_migrations.versions FROM PUBLIC,anon,authenticated;
INSERT INTO eclipsay_migrations.versions SELECT * FROM jsonb_populate_recordset(NULL::eclipsay_migrations.versions,${lit(JSON.stringify(payload.snapshot.migrations))}::jsonb);
${tables.map(t=>`ALTER TABLE ${t} DISABLE TRIGGER USER;`).join('\n')}
DELETE FROM eclipsay_quota_private.policies;
${tables.map(t=>`INSERT INTO ${t} SELECT * FROM jsonb_populate_recordset(NULL::${t},${lit('['+payload.snapshot.tables[t].rows.join(',')+']')}::jsonb);`).join('\n')}
${tables.map(t=>`ALTER TABLE ${t} ENABLE TRIGGER USER;`).join('\n')}
${verifyRestoredSql(payload)}
${convergeSql(payload.version>=2)}
COMMIT;`;
}
