import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { root, envId, assertAuthorizedEnvironment, cloudSql, sqlLiteral as q } from "./data/cloud.mjs";
import { applyBusinessMigration, quotaMigrationId, quotaLeaseMigrationId } from "./data/migrations.mjs";

assert.equal(process.argv.length, 2, "No target or secret override accepted.");
const settings = JSON.parse(readFileSync(path.join(root, "artifacts/local-env/auth.json"), "utf8"));
assert.equal(settings.CLOUDBASE_ENV_ID, envId);
assert.match(settings.ECLIPSAY_AUTH_COOKIE_SECRET, /^[a-f0-9]{64}$/i);
const environment = assertAuthorizedEnvironment();
const migration = applyBusinessMigration(quotaMigrationId);
const leaseMigration = applyBusinessMigration(quotaLeaseMigrationId);
const proof = createHmac("sha256", Buffer.from(settings.ECLIPSAY_AUTH_COOKIE_SECRET, "hex")).update("eclipsay-quota-capability-v1").digest("hex");
const hash = createHash("sha256").update(proof).digest("hex");
cloudSql(`BEGIN; SELECT pg_advisory_xact_lock(812301,2);
DO $gate$ BEGIN
 IF EXISTS (SELECT 1 FROM eclipsay_quota_private.gate WHERE singleton AND cap_hash IS DISTINCT FROM ${q(hash)}) THEN
  RAISE EXCEPTION 'Quota capability configuration differs; explicit rotation required';
 END IF;
 INSERT INTO eclipsay_quota_private.gate(singleton,cap_hash) VALUES(true,${q(hash)}) ON CONFLICT(singleton) DO NOTHING;
END $gate$; COMMIT;`);
const report = { generatedAt: new Date().toISOString(), passed: true, environment, migration, leaseMigration, capabilityConfigured: true,
  boundary: "Fixed authorized trial only; capability hash is provisioned through management, runtime secret is never logged. No paid upstream calls." };
mkdirSync(path.join(root, "artifacts/g1-quota"), { recursive: true });
writeFileSync(path.join(root, "artifacts/g1-quota/environment.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
