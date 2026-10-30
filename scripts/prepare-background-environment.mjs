import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {root,assertAuthorizedEnvironment} from './data/cloud.mjs';
import {backgroundMigrationId,migrationSource,applyBusinessMigration} from './data/migrations.mjs';

// Caller must supply the independently frozen LF-normalized source hash.
// This entrypoint never re-applies 006/007 and accepts no target override.
assert.equal(process.argv.length,3,'Pass the independently frozen 008 SHA256');
const expected=process.argv[2];assert.match(expected,/^[a-f0-9]{64}$/);
const source=migrationSource(backgroundMigrationId);assert.equal(source.sha256,expected,'008 is not the reviewed frozen source');
const dir=path.join(root,'artifacts/g3-background');mkdirSync(dir,{recursive:true});
writeFileSync(path.join(dir,backgroundMigrationId+'-frozen.sql'),source.sql,{mode:0o600});
writeFileSync(path.join(dir,'frozen-migration.json'),JSON.stringify({id:source.id,sha256:source.sha256},null,2));
const environment=assertAuthorizedEnvironment();
assert.equal(migrationSource(backgroundMigrationId).sha256,expected,'008 changed during environment verification');
const migration=applyBusinessMigration(backgroundMigrationId);
assert.equal(migrationSource(backgroundMigrationId).sha256,expected,'008 changed during migration');
const report={suite:'g3-environment',passed:true,generatedAt:new Date().toISOString(),environment,migration,paidProviderCalls:0,emailsSent:0,boundary:'Only frozen 008 on fixed authorized trial; immutable predecessor checksums and uncertain-outcome ledger confirmation. No 006/007 replay.'};
writeFileSync(path.join(dir,'environment.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));
