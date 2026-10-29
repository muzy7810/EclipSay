import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { root } from '../data/cloud.mjs';

export const CONTAINER = 'eclipsay-g1-backup-db';
const PURPOSE = 'g1-backup-restore-only';
const owned = new Map();
let createdContainer = false;
let expectedImage;
export function validateDockerEndpoint(value) {
  assert.ok(typeof value === 'string' && /^(unix:\/\/\/|npipe:\/\/\/\/\.\/pipe\/)/i.test(value), 'Only a local Docker socket is allowed');
}
export function assertDatabaseName(name) { assert.match(name, /^eclipsay_restore_[a-f0-9]{16}$/); }
function docker(args, input, timeout = 30000) {
  const result = spawnSync('docker', args, { cwd: root, input, encoding: 'utf8', windowsHide: true, timeout, maxBuffer: 16*1024*1024 });
  if (result.error || result.status !== 0) {
    const error=new Error('Isolated local PostgreSQL command failed; SQL and private output withheld');
    error.code=result.stderr?.match(/(?:ERROR|FATAL):\s+([A-Z0-9]{5}):/)?.[1] ?? 'LOCAL_COMMAND_FAILED';
    error.category=['Backup row verification failed','Backup catalog verification failed','Backup ledger verification failed','empty isolated application database','PG17 required','syntax error','permission denied','does not exist','duplicate key','violates foreign key'].find(v=>result.stderr?.includes(v)) ?? 'local-command';
    throw error;
  }
  return result.stdout.trim();
}
function inspect() {
  const value = JSON.parse(docker(['inspect', CONTAINER]))[0];
  assert.equal(value.Config.Labels?.['com.eclipsay.purpose'], PURPOSE);
  assert.equal(value.Config.Labels?.['com.eclipsay.stage'], 'g1-5');
  assert.equal(value.HostConfig.NetworkMode, 'none');
  assert.equal(Object.keys(value.HostConfig.PortBindings ?? {}).length, 0);
  assert.equal(value.HostConfig.Tmpfs?.['/var/lib/postgresql/data'], 'rw,noexec,nosuid,size=256m');
  assert.ok(value.Mounts.every(m => m.Type === 'tmpfs'), 'Persistent or host mounts are refused');
  assert.equal(value.Config.Image, expectedImage);
  return value;
}
export function ensureLocal() {
  if (process.env.DOCKER_HOST) validateDockerEndpoint(process.env.DOCKER_HOST);
  const context = docker(['context','show']);
  validateDockerEndpoint(docker(['context','inspect',context,'--format','{{.Endpoints.docker.Host}}']));
  const config = JSON.parse(readFileSync(path.join(root,'infra/backup-postgres-image.json'),'utf8'));
  assert.match(config.image, /^postgres@sha256:[a-f0-9]{64}$/); expectedImage = config.image;
  const found = docker(['ps','--all','--filter',`name=^/${CONTAINER}$`,'--format','{{.Names}}']);
  if (found) { inspect(); throw new Error('An earlier isolated restore container exists; preserve it and inspect its previous run before retrying'); }
  docker(['run','--detach','--rm','--name',CONTAINER,'--network','none','--tmpfs','/var/lib/postgresql/data:rw,noexec,nosuid,size=256m',
    '--label',`com.eclipsay.purpose=${PURPOSE}`,'--label','com.eclipsay.stage=g1-5','--env',`POSTGRES_PASSWORD=${randomBytes(32).toString('hex')}`,
    config.image,'-c','timezone=PRC'], undefined,60000);
  createdContainer = true; inspect();
  // pg_isready is inside this owned container; no ports are exposed.
  let ready = false;
  for (let i=0;i<40;i++) {
    const r=spawnSync('docker',['exec',CONTAINER,'pg_isready','-U','postgres','-d','postgres'],{windowsHide:true,timeout:3000,encoding:'utf8'});
    if (r.status===0) { ready=true;break; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,250);
  }
  assert.ok(ready,'Isolated PG17 did not become ready');
  assert.ok(Number(admin('SHOW server_version_num'))>=170000 && Number(admin('SHOW server_version_num'))<180000);
  admin("CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;");
}
function admin(sql, db='postgres') {
  assert.ok(createdContainer);inspect();
  return docker(['exec','--interactive',CONTAINER,'psql','-X','--no-password','--set','ON_ERROR_STOP=1','--set','VERBOSITY=verbose','--quiet','--tuples-only','--no-align','-U','postgres','-d',db],sql,60000);
}
export function createDatabase() {
  const name='eclipsay_restore_'+randomBytes(8).toString('hex'), marker='ECLIPSAY_G15_'+randomUUID();assertDatabaseName(name);
  admin(`CREATE DATABASE ${name} TEMPLATE template0; COMMENT ON DATABASE ${name} IS '${marker}';`);
  owned.set(name, marker);
  localSql(name, `ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO service_role;
CREATE SCHEMA auth; REVOKE ALL ON SCHEMA auth FROM PUBLIC; GRANT USAGE ON SCHEMA auth TO anon,authenticated;
CREATE FUNCTION auth.uid() RETURNS text LANGUAGE sql STABLE AS $$ SELECT NULLIF(current_setting('request.jwt.claims',true),'')::jsonb ->> 'sub' $$;
REVOKE ALL ON FUNCTION auth.uid() FROM PUBLIC; GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated;`);
  return name;
}
export function localSql(name, sql) {
  assertDatabaseName(name);assert.ok(owned.has(name),'Only databases created by this process are allowed');
  assert.ok(typeof sql==='string' && Buffer.byteLength(sql)<=16*1024*1024 && !sql.includes('\0'));
  const marker=owned.get(name);
  return admin(`DO $local_target$ BEGIN IF current_database() <> '${name}' OR shobj_description((SELECT oid FROM pg_database WHERE datname=current_database()),'pg_database') IS DISTINCT FROM '${marker}' THEN RAISE EXCEPTION 'Owned restore database required'; END IF; END $local_target$;\n`+sql,name);
}
export function localJson(name, sql) { const lines=localSql(name,sql).split(/\r?\n/).filter(Boolean);return JSON.parse(lines.at(-1)); }
export function dropDatabase(name) {
  assertDatabaseName(name);assert.ok(owned.has(name),'Foreign restore database cannot be deleted');
  const marker=admin(`SELECT shobj_description(oid,'pg_database') FROM pg_database WHERE datname='${name}'`);
  assert.equal(marker,owned.get(name));admin(`DROP DATABASE ${name} WITH (FORCE);`);owned.delete(name);
}
export function stopLocal() {
  if (!createdContainer) return;
  assert.equal(owned.size,0,'Owned databases must be handled before stopping the container');inspect();
  docker(['rm','--force',CONTAINER]);createdContainer=false;
}