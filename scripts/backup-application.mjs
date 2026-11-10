import assert from 'node:assert/strict';
import { randomBytes, createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync, lstatSync, realpathSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { root, assertAuthorizedEnvironment, jsonScalar } from './data/cloud.mjs';
import { makeBackup, snapshotSql, readMigrations, seal, openBackup, restoreSql } from './backup/core.mjs';
import { ensureLocal, createDatabase, localSql, localJson, dropDatabase, stopLocal } from './backup/local.mjs';

const command=process.argv[2];
assert.ok(process.argv.length===3 && ['create','drill'].includes(command),'Usage: node scripts/backup-application.mjs create|drill');
const folder=path.join(root,'artifacts/backups');
const reportFolder=path.join(root,'artifacts/g1-backup');
const keyPath=path.join(root,'artifacts/local-env/backup.key');
const report={generatedAt:new Date().toISOString(),passed:false,command,paidProviderCalls:0,emailsSent:0,cloudWrites:0};
let db;
function privateKey(create=false) {
  mkdirSync(path.dirname(keyPath),{recursive:true});
  if (!existsSync(keyPath) && create) writeFileSync(keyPath,randomBytes(32),{flag:'wx',mode:0o600});
  assert.ok(lstatSync(keyPath).isFile() && !lstatSync(keyPath).isSymbolicLink());
  if(process.platform==='win32') {
    const user=spawnSync('whoami',['/user','/fo','csv','/nh'],{encoding:'utf8',windowsHide:true});assert.equal(user.status,0);
    const sid=user.stdout.match(/S-1-\d+(?:-\d+)+/)?.[0];assert.ok(sid);
    const acl=spawnSync('icacls',[keyPath,'/inheritance:r','/grant:r','*'+sid+':(F)'],{encoding:'utf8',windowsHide:true});assert.equal(acl.status,0);
  }
  const key=readFileSync(keyPath);assert.equal(key.length,32);return key;
}
try {
  mkdirSync(reportFolder,{recursive:true});
  if(command==='create') {
    report.environment=assertAuthorizedEnvironment();
    const payload=makeBackup(jsonScalar(snapshotSql()),readMigrations());
    const envelope=seal(payload,privateKey(true));
    assert.deepEqual(openBackup(envelope,privateKey()),payload);
    mkdirSync(folder,{recursive:true});
    const name='backup-'+new Date().toISOString().replaceAll(/[:.]/g,'-')+'-'+randomBytes(4).toString('hex')+'.eclipbackup';
    writeFileSync(path.join(folder,name),envelope,{flag:'wx',mode:0o600});
    report.backupFile='artifacts/backups/'+name;report.ciphertextSha256=createHash('sha256').update(envelope).digest('hex');
    report.tableCounts=Object.fromEntries(Object.entries(payload.manifest).map(([t,m])=>[t,m.count]));
    report.migrations=payload.migrations;report.snapshotCapturedAt=payload.snapshot.capturedAt;
    report.boundary='Application snapshot only; no CloudBase-managed identities/passwords or private BFF sessions/recoveries. Backup key is separate and never exported.';
  } else {
    const prior=JSON.parse(readFileSync(path.join(reportFolder,'backup.json'),'utf8'));assert.ok(prior.passed);
    const name=path.basename(prior.backupFile);assert.match(name,/^backup-[A-Za-z0-9T-]+Z-[a-f0-9]{8}\.eclipbackup$/);
    const file=path.join(folder,name);assert.ok(lstatSync(file).isFile() && !lstatSync(file).isSymbolicLink());
    assert.equal(path.dirname(realpathSync(file)),realpathSync(folder));
    const envelope=readFileSync(file);assert.equal(createHash('sha256').update(envelope).digest('hex'),prior.ciphertextSha256);
    const payload=openBackup(envelope,privateKey());
    ensureLocal();db=createDatabase();localSql(db,restoreSql(payload));
    assert.equal(localJson(db,"SELECT to_jsonb(count(*)) FROM eclipsay_auth_private.sessions"),0);
    report.authSessionsRestored=0;report.rawRowsAndCatalogVerifiedInRestoreTransaction=true;
    report.unresolvedQuotaOperations=localJson(db,"SELECT to_jsonb(count(*)) FROM eclipsay_quota_private.operations WHERE state IN ('reserved','running')");
    assert.equal(report.unresolvedQuotaOperations,0);
    report.tableCounts=Object.fromEntries(Object.entries(payload.manifest).map(([t,m])=>[t,m.count]));
    report.backupFile=prior.backupFile;report.snapshotCapturedAt=payload.snapshot.capturedAt;
    report.boundary='Real PG17 isolated local application restore; local auth.uid fixture does not emulate or restore CloudBase Auth. Ongoing operations become unknown without quota refunds.';
  }
  report.passed=true;
} catch { report.failure='Backup/isolated restore failed; private database contents and credentials withheld';process.exitCode=1; }
finally {
  if(db) { try { dropDatabase(db);report.databaseCleaned=true; } catch { report.passed=false;report.cleanupFailure=true;process.exitCode=1; } }
  try { stopLocal();if(command==='drill')report.containerCleaned=true; } catch { report.passed=false;report.cleanupFailure=true;process.exitCode=1; }
  mkdirSync(reportFolder,{recursive:true});writeFileSync(path.join(reportFolder,command==='create'?'backup.json':'drill.json'),JSON.stringify(report,null,2)+'\n');
  console.log(JSON.stringify(report,null,2));
}