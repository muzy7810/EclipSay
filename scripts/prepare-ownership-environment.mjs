import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { root, assertAuthorizedEnvironment } from "./data/cloud.mjs";
import { applyBusinessMigration, ownershipMigrationId } from "./data/migrations.mjs";

assert.equal(process.argv.length, 2, "No environment or migration override accepted.");
const environment = assertAuthorizedEnvironment();
const migration = applyBusinessMigration(ownershipMigrationId);
const report = { generatedAt: new Date().toISOString(), passed: true, environment, migration,
  boundary: "Authorized test environment only; owner access, draft actions and relation queries. No production, paid upstream, email or history HTTP routes." };
mkdirSync(path.join(root, "artifacts/g1-ownership"), { recursive: true });
writeFileSync(path.join(root, "artifacts/g1-ownership/environment.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
