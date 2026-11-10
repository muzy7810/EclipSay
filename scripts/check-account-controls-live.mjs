import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createServer } from "vite";
import {
  root,
  envId,
  cloudCli,
  cloudSql,
  sqlLiteral as q,
  scalar,
  assertAuthorizedEnvironment,
} from "./data/cloud.mjs";
import {
  accountControlsMigrationId,
  applyBusinessMigration,
  migrationSource,
  migrationState,
} from "./data/migrations.mjs";
import { assertIsolatedCheckout } from "./baseline/environment.mjs";

assert.equal(process.argv.length, 2);
assertIsolatedCheckout(root);
const settings = JSON.parse(readFileSync(path.join(root, "artifacts/local-env/auth.json"), "utf8"));
assert.equal(settings.CLOUDBASE_ENV_ID, envId);
Object.assign(process.env, {
  CLOUDBASE_ENV_ID: envId,
  CLOUDBASE_PUBLISHABLE_KEY: settings.CLOUDBASE_PUBLISHABLE_KEY,
  ECLIPSAY_AUTH_COOKIE_SECRET: settings.ECLIPSAY_AUTH_COOKIE_SECRET,
});

applyBusinessMigration(accountControlsMigrationId);
assert.equal(migrationState(accountControlsMigrationId)?.sha256, migrationSource(accountControlsMigrationId).sha256);

const report = {
  suite: "account-data-controls-live",
  passed: false,
  generatedAt: new Date().toISOString(),
  checks: [],
  paidProviderCalls: 0,
  emailsSent: 0,
  boundary: "Real isolated PG17 and a genuine disposable CloudBase user JWT. Synthetic application rows only; no model, speech, email, deployment or production migration.",
};
const pass = (name) => {
  report.checks.push({ name, passed: true });
  console.log("[account-controls-live] PASS " + name);
};
let server;
let uid;
let username;
try {
  report.environment = assertAuthorizedEnvironment();
  username = "g6data" + randomBytes(8).toString("hex");
  const password = randomBytes(12).toString("hex") + "Aa9!";
  const created = cloudCli([
    "user", "create", username, "--password", password, "--type", "externalUser",
    "--nickname", "G6 data controls synthetic", "--description", "eclipsay-g6-account-controls-disposable",
  ]);
  uid = created.Data?.Uid ?? created.Uid;
  assert.ok(uid);
  const deviceId = randomUUID();
  server = await createServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  const provider = await server.ssrLoadModule("/lib/server/auth/cloudbase.ts");
  const data = await server.ssrLoadModule("/lib/server/data/client.ts");
  const tokens = await provider.signInWithPassword({ username, password, deviceId });
  const identity = { user: await provider.getCurrentUser(tokens.accessToken, deviceId), accessToken: tokens.accessToken };
  await data.ensureCurrentProfile(identity);

  const profileId = randomUUID();
  const sessionId = randomUUID();
  const turnId = randomUUID();
  const evaluationId = randomUUID();
  cloudSql(`BEGIN;
    INSERT INTO eclipsay_data.training_profiles(id,owner_id,status,education,experiences,skills)
      VALUES(${q(profileId)},${q(uid)},'confirmed','[{"text":"Synthetic education"}]'::jsonb,'[]'::jsonb,'[]'::jsonb);
    INSERT INTO eclipsay_data.training_sessions(id,owner_id,mode,training_language,difficulty,status,started_at,completed_at,confirmed_profile_id)
      VALUES(${q(sessionId)},${q(uid)},'impromptu','en','普通','completed',clock_timestamp()-interval '2 minutes',clock_timestamp(),${q(profileId)});
    INSERT INTO eclipsay_data.turns(id,owner_id,session_id,turn_index,question,confirmed_answer,question_source)
      VALUES(${q(turnId)},${q(uid)},${q(sessionId)},0,'Synthetic question','Synthetic confirmed answer','user_confirmed');
    INSERT INTO eclipsay_data.evaluations(id,owner_id,session_id,status,evaluation_version,rubric_version,prompt_version,model_version,result)
      VALUES(${q(evaluationId)},${q(uid)},${q(sessionId)},'succeeded',1,'ordinary-r1','fixture','fixture','{"contentPerformance":{"totalScore":60}}'::jsonb);
    INSERT INTO eclipsay_data.product_events(owner_id,session_id,evaluation_id,kind)
      VALUES(${q(uid)},${q(sessionId)},${q(evaluationId)},'evaluation_succeeded');
    COMMIT;`);

  const exported = await data.exportAccountData(identity);
  assert.equal(exported.schemaVersion, 1);
  assert.equal(exported.profile.owner_id, uid);
  assert.equal(exported.trainingProfiles.length, 1);
  assert.equal(exported.trainingSessions.length, 1);
  assert.equal(exported.turns.length, 1);
  assert.equal(exported.evaluations.length, 1);
  assert.ok(!JSON.stringify(exported).includes(password));
  assert.ok(!JSON.stringify(exported).includes(identity.accessToken));
  pass("authenticated export includes learning data without credentials or tokens");

  const purged = await data.purgeAccountData(identity);
  assert.equal(purged.profileMatched, true);
  assert.equal(purged.trainingProfilesDeleted, 1);
  assert.equal(purged.trainingSessionsDeleted, 1);
  assert.equal(purged.turnsDeleted, 1);
  assert.equal(purged.evaluationsDeleted, 1);
  assert.equal(purged.credentialsDeleted, false);
  const remaining = Number(scalar(`SELECT (
    (SELECT count(*) FROM eclipsay_data.profiles WHERE owner_id=${q(uid)})+
    (SELECT count(*) FROM eclipsay_data.training_profiles WHERE owner_id=${q(uid)})+
    (SELECT count(*) FROM eclipsay_data.source_fragments WHERE owner_id=${q(uid)})+
    (SELECT count(*) FROM eclipsay_data.training_sessions WHERE owner_id=${q(uid)})+
    (SELECT count(*) FROM eclipsay_data.turns WHERE owner_id=${q(uid)})+
    (SELECT count(*) FROM eclipsay_data.evaluations WHERE owner_id=${q(uid)})+
    (SELECT count(*) FROM eclipsay_data.product_events WHERE owner_id=${q(uid)})
  )`));
  assert.equal(remaining, 0);
  const after = await data.exportAccountData(identity);
  assert.equal(after.profile, null);
  assert.equal(after.trainingSessions.length, 0);
  pass("purge removes all application learning data and the authenticated identity remains valid");

  const users = cloudCli(["user", "list", "--nickname", "G6 data controls synthetic", "--limit", "100"]);
  assert.ok(users.some((user) => String(user.Uid) === String(uid)));
  const again = await data.purgeAccountData(identity);
  assert.equal(again.profileMatched, false);
  pass("credential remains and repeated purge is idempotent");
  report.passed = true;
} catch (error) {
  report.failure = { name: error.name, message: String(error.message).slice(0, 240) };
  process.exitCode = 1;
} finally {
  if (uid) {
    try {
      cloudSql(`BEGIN; DELETE FROM eclipsay_data.profiles WHERE owner_id=${q(uid)}; DELETE FROM eclipsay_auth_private.sessions WHERE owner_id=${q(uid)}; COMMIT;`);
      cloudCli(["user", "delete", uid]);
      report.authUserCleaned = true;
    } catch {
      report.authUserCleaned = false;
      report.passed = false;
      process.exitCode = 1;
    }
  }
  if (server) await server.close();
  mkdirSync(path.join(root, "artifacts/g6-account-controls"), { recursive: true });
  writeFileSync(path.join(root, "artifacts/g6-account-controls/live.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, cleanup: report.authUserCleaned ?? null }));
}
