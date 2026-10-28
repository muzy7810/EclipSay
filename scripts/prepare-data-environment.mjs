import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { root, assertAuthorizedEnvironment } from "./data/cloud.mjs";
import { applyBusinessMigration } from "./data/migrations.mjs";

assert.equal(process.argv.length, 2, "No target or migration overrides accepted.");
const environment = assertAuthorizedEnvironment();
const migration = applyBusinessMigration();
const report = { generatedAt: new Date().toISOString(), passed: true, environment, migration, boundary: "Business data foundation only. No paid model/speech calls, email, auth-schema changes, production release, business history UI, quota engine or backups." };
mkdirSync(path.join(root, "artifacts/g1-data"), { recursive: true });
writeFileSync(path.join(root, "artifacts/g1-data/environment.json"), JSON.stringify(report, null, 2) + "\n");
console.log(JSON.stringify(report, null, 2));
