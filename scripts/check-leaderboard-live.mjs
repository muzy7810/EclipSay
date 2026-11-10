import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createServer } from "vite";
import { root, envId, cloudCli, cloudSql, jsonScalar, sqlLiteral as q, assertAuthorizedEnvironment } from "./data/cloud.mjs";
import { applyBusinessMigration, migrationState, leaderboardMigrationId, leaderboardCapMigrationId, migrationSource } from "./data/migrations.mjs";
import { assertIsolatedCheckout } from "./baseline/environment.mjs";

assert.equal(process.argv.length, 2);
assertIsolatedCheckout(root);
const settings = JSON.parse(readFileSync(path.join(root, "artifacts/local-env/auth.json"), "utf8"));
assert.equal(settings.CLOUDBASE_ENV_ID, envId);
Object.assign(process.env, { CLOUDBASE_ENV_ID: envId, CLOUDBASE_PUBLISHABLE_KEY: settings.CLOUDBASE_PUBLISHABLE_KEY, ECLIPSAY_AUTH_COOKIE_SECRET: settings.ECLIPSAY_AUTH_COOKIE_SECRET });
applyBusinessMigration(leaderboardMigrationId);
assert.equal(migrationState(leaderboardMigrationId)?.sha256, migrationSource(leaderboardMigrationId).sha256);
applyBusinessMigration(leaderboardCapMigrationId);
assert.equal(migrationState(leaderboardCapMigrationId)?.sha256, migrationSource(leaderboardCapMigrationId).sha256);
const report = { suite: "g5-leaderboard-live", passed: false, generatedAt: new Date().toISOString(), checks: [], paidProviderCalls: 0, emailsSent: 0, boundary: "Real PG17 and genuine CloudBase user JWTs. Synthetic sessions/evaluations/turns are management-seeded only; no model, speech, email or deployment call." };
const users = [];
const capPrefix = `g5cap-${randomBytes(6).toString("hex")}-`;
const pass = (name) => { report.checks.push({ name, passed: true }); console.log("[leaderboard-live] PASS " + name); };
let server;
function createUser(label) {
  const username = "g5lb" + randomBytes(8).toString("hex");
  const password = randomBytes(12).toString("hex") + "Aa9!";
  const created = cloudCli(["user", "create", username, "--password", password, "--type", "externalUser", "--nickname", `G5 ${label}`, "--description", "eclipsay-g5-leaderboard-disposable"]);
  const uid = created.Data?.Uid ?? created.Uid;
  assert.ok(uid);
  const record = { uid, username, password, label };
  users.push(record);
  return record;
}
function seed(owner, offsetDays, hour, { scored = true } = {}) {
  const sessionId = randomUUID(), turnId = randomUUID(), evaluationId = randomUUID();
  const completed = `((date_trunc('week', timezone('Asia/Shanghai', clock_timestamp())) AT TIME ZONE 'Asia/Shanghai') + interval '${offsetDays} days ${hour} hours')`;
  const status = scored ? "succeeded" : "failed";
  const result = scored ? `'{"contentPerformance":{"totalScore":60}}'::jsonb` : "NULL";
  const errorCode = scored ? "NULL" : "'FIXTURE_FAILED'";
  cloudSql(`BEGIN; INSERT INTO eclipsay_data.training_sessions(id,owner_id,mode,training_language,difficulty,status,started_at,completed_at) VALUES(${q(sessionId)},${q(owner)},'impromptu','zh','普通','completed',${completed}-interval '10 minutes',${completed}); INSERT INTO eclipsay_data.turns(id,owner_id,session_id,turn_index,question,confirmed_answer,question_source) VALUES(${q(turnId)},${q(owner)},${q(sessionId)},0,'测试题目','已确认的有效回答','user_confirmed'); INSERT INTO eclipsay_data.evaluations(id,owner_id,session_id,status,evaluation_version,rubric_version,prompt_version,model_version,result,error_code) VALUES(${q(evaluationId)},${q(owner)},${q(sessionId)},${q(status)},1,'ordinary-r1','r1','fixture',${result},${errorCode}); COMMIT;`);
  return sessionId;
}
function seedCapOwners(count) {
  const completed = `((date_trunc('week', timezone('Asia/Shanghai', clock_timestamp())) AT TIME ZONE 'Asia/Shanghai') + interval '2 days 10 hours')`;
  cloudSql(`BEGIN;
    INSERT INTO eclipsay_data.profiles(owner_id,display_name,leaderboard_opt_in)
      SELECT ${q(capPrefix)}||lpad(i::text,3,'0'),'00 G5 cap '||lpad(i::text,3,'0'),true FROM generate_series(1,${count}) i;
    INSERT INTO eclipsay_data.training_sessions(id,owner_id,mode,training_language,difficulty,status,started_at,completed_at)
      SELECT md5('session-'||${q(capPrefix)}||i)::uuid,${q(capPrefix)}||lpad(i::text,3,'0'),'impromptu','zh','普通','completed',${completed}-interval '10 minutes',${completed} FROM generate_series(1,${count}) i;
    INSERT INTO eclipsay_data.turns(id,owner_id,session_id,turn_index,question,confirmed_answer,question_source)
      SELECT md5('turn-'||${q(capPrefix)}||i)::uuid,${q(capPrefix)}||lpad(i::text,3,'0'),md5('session-'||${q(capPrefix)}||i)::uuid,0,'测试题目','已确认的有效回答','user_confirmed' FROM generate_series(1,${count}) i;
    INSERT INTO eclipsay_data.evaluations(id,owner_id,session_id,status,evaluation_version,rubric_version,prompt_version,model_version,result)
      SELECT md5('evaluation-'||${q(capPrefix)}||i)::uuid,${q(capPrefix)}||lpad(i::text,3,'0'),md5('session-'||${q(capPrefix)}||i)::uuid,'succeeded',1,'ordinary-r1','r1','fixture','{"contentPerformance":{"totalScore":60}}'::jsonb FROM generate_series(1,${count}) i;
    COMMIT;`);
}
try {
  report.environment = assertAuthorizedEnvironment();
  server = await createServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true, hmr: false }, appType: "custom" });
  const provider = await server.ssrLoadModule("/lib/server/auth/cloudbase.ts");
  const data = await server.ssrLoadModule("/lib/server/data/client.ts");
  const leaderboard = await server.ssrLoadModule("/lib/server/leaderboard.ts");
  for (const label of ["A", "B", "C", "D"]) {
    const record = createUser(label);
    const device = randomUUID();
    const tokens = await provider.signInWithPassword({ username: record.username, password: record.password, deviceId: device });
    record.identity = { user: await provider.getCurrentUser(tokens.accessToken, device), accessToken: tokens.accessToken };
    record.profile = await data.ensureCurrentProfile(record.identity);
  }
  const [a, b, c, d] = users;
  for (const record of [a, b, c, d]) record.profile = await data.patchCurrentProfile(record.identity, { leaderboardOptIn: true, displayName: record.profile.displayName, expectedVersion: record.profile.version });
  cloudSql(`UPDATE eclipsay_data.profiles SET is_test=true WHERE owner_id=${q(c.uid)}`);
  seed(a.uid, 0, 9); seed(a.uid, 0, 15); const aTue = seed(a.uid, 1, 10), aOld = seed(a.uid, -7, 10);
  seed(a.uid, 2, 10, { scored: false });
  seed(b.uid, 0, 10); seed(b.uid, 1, 11);
  seed(c.uid, 0, 8); seed(c.uid, 1, 8); seed(c.uid, 2, 8);
  const boardA = await leaderboard.getLeaderboard(a.identity);
  assert.deepEqual(boardA.entries.map(({ displayName, trainingDays, rank }) => ({ displayName, trainingDays, rank })), [
    { displayName: a.profile.displayName, trainingDays: 2, rank: 1 },
    { displayName: b.profile.displayName, trainingDays: 2, rank: 1 },
  ]);
  assert.ok(!boardA.entries.some((item) => item.displayName === c.profile.displayName));
  assert.ok(boardA.entries.every((item) => Object.keys(item).sort().join(",") === "displayName,rank,trainingDays"));
  assert.ok(!JSON.stringify(boardA).includes(a.username));
  assert.equal(boardA.entries.length, 2);
  pass("same-day dedup, multi-day accumulation, ties, test exclusion and privacy projection");

  const boardD = await leaderboard.getLeaderboard(d.identity);
  assert.equal(boardD.me.trainingDays, 0); assert.equal(boardD.me.rank, null);
  assert.ok(!boardD.entries.some((item) => item.displayName === d.profile.displayName));
  pass("joined user with zero effective days is not ranked");

  a.profile = await data.patchCurrentProfile(a.identity, { leaderboardOptIn: false, expectedVersion: a.profile.version });
  const afterLeave = await leaderboard.getLeaderboard(b.identity);
  assert.ok(!afterLeave.entries.some((item) => item.displayName === a.profile.displayName));
  pass("opt-out hides immediately");

  a.profile = await data.patchCurrentProfile(a.identity, { leaderboardOptIn: true, expectedVersion: a.profile.version });
  cloudSql(`DELETE FROM eclipsay_data.training_sessions WHERE owner_id=${q(a.uid)} AND id=${q(aTue)};`);
  const afterDelete = await leaderboard.getLeaderboard(b.identity);
  assert.deepEqual(afterDelete.entries, [
    { displayName: b.profile.displayName, trainingDays: 2, rank: 1 },
    { displayName: a.profile.displayName, trainingDays: 1, rank: 2 },
  ]);
  assert.notEqual(aOld, aTue);
  pass("deleting a day recomputes rank and prior-week training is excluded");

  const events = jsonScalar(`SELECT jsonb_build_object('joined',count(*) FILTER(WHERE kind='leaderboard_joined'),'left',count(*) FILTER(WHERE kind='leaderboard_left')) FROM eclipsay_data.product_events WHERE owner_id=${q(a.uid)}`);
  assert.equal(events.joined, 2); assert.equal(events.left, 1);
  pass("join and leave events are recorded without payloads");

  seedCapOwners(205);
  const capped = await leaderboard.getLeaderboard(a.identity);
  assert.equal(capped.entries.length, 200);
  assert.equal(capped.me.rank, 2);
  assert.ok(!capped.entries.some((item) => item.displayName === a.profile.displayName));
  pass("leaderboard response is capped at the top 200 while the caller keeps a global rank");
  report.passed = true;
} catch (error) {
  report.failure = { name: error.name, message: String(error.message).slice(0, 240) };
  process.exitCode = 1;
} finally {
  try {
    cloudSql(`DELETE FROM eclipsay_data.profiles WHERE owner_id LIKE ${q(capPrefix + "%")}`);
  } catch {
    report.passed = false; process.exitCode = 1;
  }
  for (const record of users) {
    try {
      cloudSql(`BEGIN; DELETE FROM eclipsay_data.profiles WHERE owner_id=${q(record.uid)}; DELETE FROM eclipsay_auth_private.sessions WHERE owner_id=${q(record.uid)}; COMMIT;`);
      cloudCli(["user", "delete", record.uid]);
      record.cleaned = true;
    } catch { record.cleaned = false; report.passed = false; process.exitCode = 1; }
  }
  if (server) await server.close();
  report.cleanup = users.map((record) => ({ label: record.label, cleaned: record.cleaned === true }));
  mkdirSync(path.join(root, "artifacts/g5-leaderboard"), { recursive: true });
  writeFileSync(path.join(root, "artifacts/g5-leaderboard/live.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, checks: report.checks.length, cleanup: report.cleanup, failure: report.failure ?? null }));
}
