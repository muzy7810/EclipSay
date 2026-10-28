import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync } from "node:fs";
import { createServer } from "node:net";
import { request as httpRequest } from "node:http";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { createServer as createModuleServer } from "vite";
import { assertIsolatedCheckout, baselineEnvironment } from "./baseline/environment.mjs";
import { terminateOwnedProcess } from "./baseline/processes.mjs";
import { root, envId, cloudCli, cloudSql, scalar, jsonScalar, sqlLiteral as q, assertAuthorizedEnvironment } from "./data/cloud.mjs";
import { migrationSource, migrationTransaction, migrationState, applyBusinessMigration } from "./data/migrations.mjs";

assert.equal(process.argv.length, 2, "No target, SQL, credentials or cleanup overrides accepted.");
assertIsolatedCheckout(root);
const directory = path.join(root, "artifacts/g1-data");mkdirSync(directory, { recursive: true });
if (existsSync(path.join(directory, "environment.json")) && !existsSync(path.join(directory, "environment-initial.json"))) copyFileSync(path.join(directory, "environment.json"), path.join(directory, "environment-initial.json"));
function snapshot() {
  const r = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8", windowsHide: true });assert.equal(r.status, 0);
  const files = r.stdout.split("\0").filter(Boolean).sort().map((name) => ({ path: name, sha256: createHash("sha256").update(readFileSync(path.join(root, name))).digest("hex") }));
  return { sha256: createHash("sha256").update(JSON.stringify(files)).digest("hex"), files };
}
const source = snapshot();
const commit = spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim();
const report = { generatedAt: new Date().toISOString(), commit, dirty: Boolean(spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim()), sourceDigest: source.sha256, envId, passed: false, checks: [], emailsSent: 0, paidModelSpeechCalls: 0, deletedUsers: 0,
  boundary: "Real PG17 migration/constraints, genuine CloudBase user JWT RPCs and two BFF instances. Management SQL seeds only disposable fixtures and tests constraints; explicit SET ROLE tests database grants/RLS, separately from real JWT gateway tests. No business-write HTTP routes, history UI, paid quota algorithm or backups are claimed." };
let step = "preparation", moduleServer, output = "";
const users = [], children = [], probeIds = [], probeSchemas = [];
const secret = randomBytes(32).toString("hex"), password = randomBytes(12).toString("hex") + "Aa9!";
const settings = JSON.parse(readFileSync(path.join(root, "artifacts/local-env/auth.json"), "utf8"));
assert.equal(settings.CLOUDBASE_ENV_ID, envId);
const publishKey = settings.CLOUDBASE_PUBLISHABLE_KEY;
const passed = (label) => { report.checks.push({ name: label, passed: true });console.log("[data-live] PASS " + label); };
function expectedSql(sql, state) {
  assert.match(state, /^[0-9A-Z]{5}$/);
  cloudSql(`DO $probe$ BEGIN BEGIN EXECUTE ${q(sql)}; RAISE EXCEPTION 'Expected rejection did not occur'; EXCEPTION WHEN SQLSTATE '${state}' THEN NULL; END; END $probe$;`);
}
function probeMigration(sql) {
  const id = "g1_test_" + randomBytes(8).toString("hex");probeIds.push(id);
  return { id, sql, sha256: createHash("sha256").update(sql).digest("hex") };
}
function concurrentSql(sql) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(root, "scripts/data/sql-cli.mjs")], { cwd: root, env: { ...process.env, TCB_NO_BROWSER: "true", TCB_IS_INTL: "false" }, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    children.push(child);let bytes = 0;
    child.stdout.on("data", (chunk) => { bytes += chunk.length; });child.stderr.on("data", (chunk) => { bytes += chunk.length; });
    const timer = setTimeout(() => { void terminateOwnedProcess(child);reject(new Error("Concurrent SQL timed out; outcome must be inspected.")); }, 65000);
    child.once("error", () => { clearTimeout(timer);reject(new Error("Concurrent SQL failed to start.")); });
    child.once("exit", (code) => { clearTimeout(timer);if (code === 0 && bytes < 4 * 1024 * 1024) resolve();else reject(new Error("Concurrent SQL failed; raw output withheld.")); });child.stdin.end(sql);
  });
}
async function freePort() { const server = createServer();await new Promise((done) => server.listen(0, "127.0.0.1", done));const port = server.address().port;await new Promise((done) => server.close(done));return port; }
async function start(port, origin) {
  const child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], { cwd: root, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: { ...baselineEnvironment(), CLOUDBASE_ENV_ID: envId, CLOUDBASE_PUBLISHABLE_KEY: publishKey, ECLIPSAY_APP_ORIGIN: origin, ECLIPSAY_AUTH_COOKIE_SECRET: secret } });
  children.push(child);child.stdout.on("data", (v) => { output = (output + v).slice(-64000); });child.stderr.on("data", (v) => { output = (output + v).slice(-64000); });
  child.on("error", () => { /* Readiness below fails safely. */ });
  const base = `http://127.0.0.1:${port}`;
  for (let n = 0; n < 80; n++) { assert.equal(child.exitCode, null);try { if ((await fetch(base + "/api/me", { signal: AbortSignal.timeout(1000) })).status === 401) return base; } catch { /* Starting. */ }await delay(250); }
  throw new Error("Owned test application did not start.");
}
function request(base, origin, method, body, cookie, extra = {}) {
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(base + "/api/me", { method, signal: AbortSignal.timeout(25000), headers: { Host: new URL(origin).host, Origin: origin, ...(cookie ? { Cookie: cookie } : {}), ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...extra } }, (incoming) => {
      let size = 0;const chunks = [];
      incoming.on("data", (chunk) => { size += chunk.length;if (size > 2 * 1024 * 1024) incoming.destroy(new Error("Response too large"));else chunks.push(chunk); });incoming.once("error", reject);
      incoming.once("end", () => resolve(new Response(Buffer.concat(chunks), { status: incoming.statusCode, headers: incoming.headers })));
    });outgoing.once("error", reject);outgoing.end(body === undefined ? undefined : JSON.stringify(body));
  });
}
function rawRpc(token, operation, parameters) {
  return fetch(`https://${envId}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/eclipsay_data_${operation}`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(parameters), redirect: "error", signal: AbortSignal.timeout(15000) });
}
try {
  step = "authorized environment and immutable migration ledger";report.environment = assertAuthorizedEnvironment();
  report.migration = applyBusinessMigration();const migration = migrationSource();assert.equal(migrationState().sha256, migration.sha256);passed(step);
  step = "eight real tables, ownership policies and cursor indexes exist";
  const catalog = jsonScalar("SELECT jsonb_build_object('tables',(SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='eclipsay_data' AND c.relkind='r'),'rls',(SELECT bool_and(c.relrowsecurity) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='eclipsay_data' AND c.relkind='r'),'cursorIndexes',(SELECT count(*) FROM pg_indexes WHERE schemaname='eclipsay_data' AND indexname LIKE '%owner_cursor_idx'))");
  assert.equal(catalog.tables, 8);assert.equal(catalog.rls, true);assert.equal(catalog.cursorIndexes, 7);passed(step);
  step = "migration checksum drift is rejected and the original ledger is unchanged";
  const originalLedger = migrationState();
  assert.throws(() => cloudSql(migrationTransaction({ ...migration, sha256: "f".repeat(64) })), (error) => error.code === "MIGRATION_CHECKSUM_MISMATCH");
  assert.deepEqual(migrationState(), originalLedger);passed(step);
  step = "an unmanaged existing business schema cannot be silently adopted";
  const unmanagedProbe = migrationTransaction(migration).replace("CREATE SCHEMA IF NOT EXISTS eclipsay_migrations;", "DELETE FROM eclipsay_migrations.versions WHERE id='002_business_foundation';\nCREATE SCHEMA IF NOT EXISTS eclipsay_migrations;").replace(/COMMIT;$/, "ROLLBACK;");
  assert.throws(() => cloudSql(unmanagedProbe), (error) => error.code === "MIGRATION_UNMANAGED_SCHEMA");assert.deepEqual(migrationState(), originalLedger);passed(step);
  step = "failed migration rolls its schema and ledger back atomically";
  const rollbackSchema = "eclipsay_g1_probe_" + randomBytes(8).toString("hex");probeSchemas.push(rollbackSchema);
  const failedMigration = probeMigration(`CREATE SCHEMA ${rollbackSchema}; CREATE TABLE ${rollbackSchema}.probe(id integer); RAISE EXCEPTION 'ECLIPSAY_INTENTIONAL_ROLLBACK';`);
  assert.throws(() => cloudSql(migrationTransaction(failedMigration)), (error) => error.code === "MIGRATION_TEST_ROLLBACK");assert.equal(migrationState(failedMigration.id), null);assert.ok(["false", "f"].includes(scalar(`SELECT (to_regnamespace('${rollbackSchema}') IS NOT NULL)::text`)));passed(step);
  step = "two concurrent migration connections execute the body exactly once";
  const concurrentSchema = "eclipsay_g1_probe_" + randomBytes(8).toString("hex");probeSchemas.push(concurrentSchema);
  cloudSql(`CREATE SCHEMA ${concurrentSchema}; CREATE TABLE ${concurrentSchema}.counter(n integer NOT NULL); INSERT INTO ${concurrentSchema}.counter VALUES(0)`);
  const concurrentMigration = probeMigration(`UPDATE ${concurrentSchema}.counter SET n=n+1; PERFORM pg_sleep(0.5);`);
  await Promise.all([concurrentSql(migrationTransaction(concurrentMigration)), concurrentSql(migrationTransaction(concurrentMigration))]);assert.equal(scalar(`SELECT n::text FROM ${concurrentSchema}.counter`), "1");assert.equal(migrationState(concurrentMigration.id).sha256, concurrentMigration.sha256);passed(step);
  step = "build this exact source in the isolated offline environment";
  const build = spawnSync(process.execPath, ["--import", new URL("./baseline/offline-network.mjs", import.meta.url).href, path.join(root, "node_modules/next/dist/bin/next"), "build"], { cwd: root, env: baselineEnvironment(), encoding: "utf8", windowsHide: true, timeout: 180000, maxBuffer: 4 * 1024 * 1024 });
  assert.ok(!build.error && build.status === 0);assert.equal(snapshot().sha256, source.sha256);report.buildVerified = true;passed(step);
  const port = await freePort(), origin = `http://127.0.0.1:${port}`;
  const base = await start(port, origin), secondBase = await start(await freePort(), origin);
  Object.assign(process.env, { CLOUDBASE_ENV_ID: envId, CLOUDBASE_PUBLISHABLE_KEY: publishKey, ECLIPSAY_APP_ORIGIN: origin, ECLIPSAY_AUTH_COOKIE_SECRET: secret });
  moduleServer = await createModuleServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true } });
  const provider = await moduleServer.ssrLoadModule("/lib/server/auth/cloudbase.ts"), store = await moduleServer.ssrLoadModule("/lib/server/auth/session-store.ts"), data = await moduleServer.ssrLoadModule("/lib/server/data/client.ts");
  step = "two genuine provider identities receive distinct persistent profile roots";
  for (let index = 0; index < 2; index++) {
    const username = "g1data" + randomBytes(8).toString("hex");
    const created = cloudCli(["user", "create", username, "--password", password, "--type", "externalUser", "--nickname", `G1数据测试${index}`, "--description", "eclipsay-g1-data-disposable"]);
    const uid = created.Data?.Uid ?? created.Uid;assert.ok(typeof uid === "string" && uid.length > 0 && uid.length < 128);
    const entry = { uid, username };users.push(entry);
    const deviceId = randomUUID(), tokens = await provider.signInWithPassword({ username, password, deviceId });
    const user = await provider.getCurrentUser(tokens.accessToken, deviceId);assert.equal(user.id, uid);
    const session = await store.createStoredSession(tokens, deviceId, await store.authenticationEpoch());
    entry.identity = { user, accessToken: tokens.accessToken };entry.cookie = session.header.split(";", 1)[0];
    const firstEnsures = await Promise.all(Array.from({ length: 4 }, () => data.ensureCurrentProfile(entry.identity)));
    assert.ok(firstEnsures.every((value) => value.id === uid && value.version === 1 && value.createdAt === firstEnsures[0].createdAt));
    const response = await request(base, origin, "GET", undefined, entry.cookie);assert.equal(response.status, 200);entry.profile = (await response.json()).data;
    assert.equal(entry.profile.id, uid);assert.equal(entry.profile.leaderboardOptIn, false);assert.equal(entry.profile.version, 1);
  }
  const [a, b] = users;assert.notEqual(a.uid, b.uid);report.concurrentFirstEnsuresPerUser = 4;passed(step);
  step = "two instances update one version once and GET never overwrites the saved nickname";
  const changes = await Promise.all([request(base, origin, "PATCH", { displayName: "持久昵称甲", leaderboardOptIn: true, expectedVersion: 1 }, a.cookie), request(secondBase, origin, "PATCH", { displayName: "持久昵称乙", leaderboardOptIn: true, expectedVersion: 1 }, a.cookie)]);
  assert.deepEqual(changes.map((r) => r.status).sort(), [200, 409]);
  const changed = (await (await request(secondBase, origin, "GET", undefined, a.cookie, { "oai-authenticated-user-id": b.uid })).json()).data;
  assert.equal(changed.id, a.uid);assert.equal(changed.version, 2);assert.ok(changed.displayName.startsWith("持久昵称"));assert.equal(changed.leaderboardOptIn, true);
  const optedOut = await request(base, origin, "PATCH", { leaderboardOptIn: false, expectedVersion: 2 }, a.cookie);assert.equal(optedOut.status, 200);assert.equal((await optedOut.json()).data.leaderboardOptIn, false);
  assert.equal((await data.ensureCurrentProfile(a.identity)).displayName, changed.displayName);assert.equal((await data.ensureCurrentProfile(b.identity)).version, 1);passed(step);
  step = "profile routes reject missing sessions, foreign origins and forged system fields";
  assert.equal((await request(base, origin, "PATCH", { displayName: "x", expectedVersion: 3 })).status, 401);
  assert.equal((await request(base, "https://attacker.example", "PATCH", { displayName: "x", expectedVersion: 3 }, a.cookie)).status, 403);
  for (const input of [{ ownerId: b.uid, expectedVersion: 3 }, { displayName: "x", expectedVersion: 3, isTest: false }, { displayName: "x" }, { displayName: "x".repeat(65), expectedVersion: 3 }]) assert.equal((await request(base, origin, "PATCH", input, a.cookie)).status, 400);
  passed(step);
  step = "seed only these two disposable owners with all seven resource kinds";
  for (const entry of users) {
    const ids = Object.fromEntries(data.DATA_RESOURCES.map((name) => [name, randomUUID()]));entry.ids = ids;
    cloudSql(`INSERT INTO eclipsay_data.training_profiles(id,owner_id,status) VALUES(${q(ids.training_profiles)},${q(entry.uid)},'confirmed');
INSERT INTO eclipsay_data.source_fragments(id,owner_id,profile_id,text,source_kind) VALUES(${q(ids.source_fragments)},${q(entry.uid)},${q(ids.training_profiles)},'Synthetic source only','pasted');
INSERT INTO eclipsay_data.training_sessions(id,owner_id,mode,training_language,difficulty,confirmed_profile_id,created_at) VALUES(${q(ids.training_sessions)},${q(entry.uid)},'impromptu','zh','普通',${q(ids.training_profiles)},'2026-10-28T00:00:00.123456Z');
INSERT INTO eclipsay_data.turns(id,owner_id,session_id,turn_index,question,confirmed_answer,question_source) VALUES(${q(ids.turns)},${q(entry.uid)},${q(ids.training_sessions)},0,'Synthetic question','Synthetic answer','synthetic-test');
INSERT INTO eclipsay_data.operations(id,owner_id,session_id,kind,idempotency_key,request_digest) VALUES(${q(ids.operations)},${q(entry.uid)},${q(ids.training_sessions)},'synthetic-evaluation',${q('test-' + randomBytes(8).toString('hex'))},${q('a'.repeat(64))});
INSERT INTO eclipsay_data.evaluations(id,owner_id,session_id,operation_id,rubric_version,prompt_version,model_version) VALUES(${q(ids.evaluations)},${q(entry.uid)},${q(ids.training_sessions)},${q(ids.operations)},'synthetic-v1','synthetic-v1','no-model-call');
INSERT INTO eclipsay_data.product_events(id,owner_id,session_id,evaluation_id,operation_id,training_profile_id,kind,is_test) VALUES(${q(ids.product_events)},${q(entry.uid)},${q(ids.training_sessions)},${q(ids.evaluations)},${q(ids.operations)},${q(ids.training_profiles)},'session_started',true);`);
  }
  passed(step);
  step = "real JWT resource reads isolate both owners and hide foreign IDs as missing";
  for (const resource of data.DATA_RESOURCES) {
    assert.equal((await data.getOwnedResource(a.identity, resource, a.ids[resource])).owner_id, a.uid);
    assert.equal((await data.getOwnedResource(b.identity, resource, b.ids[resource])).owner_id, b.uid);
    for (const id of [b.ids[resource], randomUUID()]) await assert.rejects(data.getOwnedResource(a.identity, resource, id), (error) => error.status === 404);
    const list = await data.listOwnedResources(a.identity, resource);assert.equal(list.length, 1);assert.equal(list[0].id, a.ids[resource]);
    for (const material of ["confirmed_answer", "education", "result", "request_digest", "text"]) assert.ok(!Object.hasOwn(list[0], material));
  }
  assert.equal((await data.getOwnedResource(b.identity, "evaluations", b.ids.evaluations)).result, null);passed(step);
  step = "valid large successful evaluation remains readable without calling a model";
  cloudSql(`UPDATE eclipsay_data.evaluations SET status='succeeded',result=jsonb_build_object('feedback',repeat('x',900000)) WHERE owner_id=${q(a.uid)} AND id=${q(a.ids.evaluations)}`);
  assert.equal((await data.getOwnedResource(a.identity, "evaluations", a.ids.evaluations)).result.feedback.length, 900000);passed(step);
  step = "stable paired cursor preserves timestamp ties and never returns duplicate rows";
  const extraIds = [randomUUID(), randomUUID()];
  cloudSql(`INSERT INTO eclipsay_data.training_sessions(id,owner_id,mode,training_language,difficulty,created_at) VALUES ${extraIds.map((id) => `(${q(id)},${q(a.uid)},'speech','en','普通','2026-10-28T00:00:00.123456Z')`).join(',')}`);
  const page1 = await data.listOwnedResources(a.identity, "training_sessions", { limit: 2 });assert.equal(page1.length, 2);
  const page2 = await data.listOwnedResources(a.identity, "training_sessions", { limit: 2, beforeCreatedAt: page1[1].created_at, beforeId: page1[1].id });assert.equal(page2.length, 1);assert.equal(new Set([...page1, ...page2].map((item) => item.id)).size, 3);passed(step);
  step = "anonymous, forged JWT and invalid direct RPC inputs cannot bypass the adapter";
  for (const token of [publishKey, "forged.invalid.token"]) for (const [op, parameters] of [["profile_ensure", { p_display_name: "x" }], ["get", { p_resource: "training_sessions", p_id: a.ids.training_sessions }], ["list", { p_resource: "training_sessions", p_limit: 20, p_before_created_at: null, p_before_id: null }]]) assert.ok(!(await rawRpc(token, op, parameters)).ok);
  for (const parameters of [{ p_resource: "auth.users", p_limit: 20, p_before_created_at: null, p_before_id: null }, { p_resource: "training_sessions", p_limit: 51, p_before_created_at: null, p_before_id: null }, { p_resource: "training_sessions", p_limit: 20, p_before_created_at: null, p_before_id: randomUUID() }]) assert.ok(!(await rawRpc(a.identity.accessToken, "list", parameters)).ok);
  assert.ok(!(await rawRpc(a.identity.accessToken, "profile_patch", { p_display_name: "x".repeat(65), p_leaderboard_opt_in: null, p_expected_version: 3 })).ok);passed(step);
  step = "RLS applies without owner predicates and system tables deny ordinary writes";
  const claims = JSON.stringify(JSON.parse(Buffer.from(a.identity.accessToken.split('.')[1], 'base64url').toString('utf8')));
  const tableNames = data.DATA_RESOURCES;
  cloudSql(`BEGIN; SELECT set_config('request.jwt.claims',${q(claims)},true); SET LOCAL ROLE authenticated;
DO $permissions$ DECLARE n bigint; name text; BEGIN
  SELECT count(*) INTO n FROM eclipsay_data.profiles; IF n<>1 THEN RAISE EXCEPTION 'Profile RLS mismatch'; END IF;
  FOREACH name IN ARRAY ARRAY[${tableNames.map(q).join(',')}] LOOP
    EXECUTE format('SELECT count(*) FROM eclipsay_data.%I WHERE owner_id<>%L',name,${q(a.uid)}) INTO n; IF n<>0 THEN RAISE EXCEPTION 'Foreign row visible'; END IF;
    IF name IN ('training_profiles','source_fragments') THEN CONTINUE; END IF;
    BEGIN EXECUTE format('INSERT INTO eclipsay_data.%I DEFAULT VALUES',name); RAISE EXCEPTION 'Unexpected insert grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE format('UPDATE eclipsay_data.%I SET id=id',name); RAISE EXCEPTION 'Unexpected update grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
    BEGIN EXECUTE format('DELETE FROM eclipsay_data.%I',name); RAISE EXCEPTION 'Unexpected delete grant'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
  BEGIN UPDATE eclipsay_data.profiles SET owner_id=owner_id; RAISE EXCEPTION 'Owner writable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE eclipsay_data.profiles SET created_at=created_at; RAISE EXCEPTION 'Creation time writable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN UPDATE eclipsay_data.profiles SET version=version; RAISE EXCEPTION 'Version writable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $permissions$; ROLLBACK;`);passed(step);
  step = "every ownership reference rejects cross-owner parents at the database constraint";
  const A = q(a.uid), B = b.ids, S = q(a.ids.training_sessions);
  const invalidReferences = [
    `INSERT INTO eclipsay_data.source_fragments(owner_id,profile_id,text,source_kind) VALUES(${A},${q(B.training_profiles)},'x','pasted')`,
    `INSERT INTO eclipsay_data.training_sessions(owner_id,mode,training_language,difficulty,confirmed_profile_id) VALUES(${A},'speech','zh','普通',${q(B.training_profiles)})`,
    `INSERT INTO eclipsay_data.training_sessions(owner_id,mode,training_language,difficulty,retry_of_session_id) VALUES(${A},'speech','zh','普通',${q(B.training_sessions)})`,
    `INSERT INTO eclipsay_data.turns(owner_id,session_id,turn_index,question,confirmed_answer,question_source) VALUES(${A},${q(B.training_sessions)},1,'x','x','test')`,
    `INSERT INTO eclipsay_data.evaluations(owner_id,session_id,rubric_version,prompt_version,model_version) VALUES(${A},${q(B.training_sessions)},'x','x','x')`,
    `INSERT INTO eclipsay_data.evaluations(owner_id,session_id,operation_id,evaluation_version,rubric_version,prompt_version,model_version) VALUES(${A},${S},${q(B.operations)},2,'x','x','x')`,
    `INSERT INTO eclipsay_data.operations(owner_id,session_id,kind,idempotency_key,request_digest) VALUES(${A},${q(B.training_sessions)},'x',${q(randomUUID())},${q('b'.repeat(64))})`,
    `INSERT INTO eclipsay_data.product_events(owner_id,session_id,kind) VALUES(${A},${q(B.training_sessions)},'session_started')`,
    `INSERT INTO eclipsay_data.product_events(owner_id,session_id,evaluation_id,kind) VALUES(${A},${S},${q(B.evaluations)},'evaluation_succeeded')`,
    `INSERT INTO eclipsay_data.product_events(owner_id,session_id,operation_id,kind) VALUES(${A},${S},${q(B.operations)},'session_started')`,
    `INSERT INTO eclipsay_data.product_events(owner_id,training_profile_id,kind) VALUES(${A},${q(B.training_profiles)},'profile_confirmed')`,
  ];
  for (const invalid of invalidReferences) expectedSql(invalid, "23503");report.crossOwnerReferences = invalidReferences.length;passed(step);
  step = "same-owner wrong-session references, uniqueness and state constraints reject invalid rows";
  const otherOperation = randomUUID();cloudSql(`INSERT INTO eclipsay_data.operations(id,owner_id,session_id,kind,idempotency_key,request_digest) VALUES(${q(otherOperation)},${A},${q(extraIds[0])},'test',${q(randomUUID())},${q('c'.repeat(64))})`);
  expectedSql(`INSERT INTO eclipsay_data.product_events(owner_id,session_id,operation_id,kind) VALUES(${A},${S},${q(otherOperation)},'session_started')`, "23503");
  expectedSql(`INSERT INTO eclipsay_data.evaluations(owner_id,session_id,operation_id,evaluation_version,rubric_version,prompt_version,model_version) VALUES(${A},${S},${q(otherOperation)},2,'x','x','x')`, "23503");
  expectedSql(`INSERT INTO eclipsay_data.turns(owner_id,session_id,turn_index,question,confirmed_answer,question_source) VALUES(${A},${S},0,'x','x','x')`, "23505");
  expectedSql(`INSERT INTO eclipsay_data.evaluations(owner_id,session_id,rubric_version,prompt_version,model_version) VALUES(${A},${S},'x','x','x')`, "23505");
  expectedSql(`INSERT INTO eclipsay_data.operations(owner_id,kind,idempotency_key,request_digest) SELECT owner_id,'different-kind',idempotency_key,request_digest FROM eclipsay_data.operations WHERE id=${q(a.ids.operations)}`, "23505");
  expectedSql(`INSERT INTO eclipsay_data.training_profiles(owner_id,education) VALUES(${A},'{}')`, "23514");
  expectedSql(`INSERT INTO eclipsay_data.training_sessions(owner_id,mode,training_language,difficulty,status) VALUES(${A},'ielts','zh','普通','in_progress')`, "23514");
  expectedSql(`UPDATE eclipsay_data.evaluations SET result='{}' WHERE id=${q(a.ids.evaluations)}`, "23514");
  passed(step);
  step = "reapplying the immutable historical migration ledger preserves rows and later grants";
  const before = jsonScalar(`SELECT jsonb_build_object('profile',to_jsonb(p),'sessions',(SELECT count(*) FROM eclipsay_data.training_sessions WHERE owner_id=${A})) FROM eclipsay_data.profiles p WHERE owner_id=${A}`);
  // Historical SQL is immutable, not a schema reconciler. Replaying 002's raw
  // GRANT statements would revoke permissions intentionally added by 003.
  // The supported entry point checks its ledger and never re-executes it.
  applyBusinessMigration();const after = jsonScalar(`SELECT jsonb_build_object('profile',to_jsonb(p),'sessions',(SELECT count(*) FROM eclipsay_data.training_sessions WHERE owner_id=${A})) FROM eclipsay_data.profiles p WHERE owner_id=${A}`);
  assert.deepEqual(after, before);assert.deepEqual(migrationState(), originalLedger);passed(step);
  for (const value of [password, secret, a.cookie, b.cookie, a.identity.accessToken, b.identity.accessToken]) assert.ok(!output.includes(value));passed("Application logs exclude credentials and provider tokens");
  report.passed = true;
} catch (error) {
  report.failure = { step, message: "Data foundation check failed here; raw SQL, credentials and provider output withheld." };
  if (typeof error?.code === "string" && /^[A-Z_]+$/.test(error.code)) report.failure.code = error.code;
  if (typeof error?.status === "number") report.failure.status = error.status;
  if (typeof error?.actual === "number") report.failure.actual = error.actual;
  if (typeof error?.expected === "number") report.failure.expected = error.expected;
  process.exitCode = 1;
} finally {
  if (moduleServer) {
    try { await moduleServer.close(); }
    catch { report.moduleServerCleanupFailure = true;report.passed = false;process.exitCode = 1; }
  }
  for (const entry of users) {
    try {
      cloudSql(`BEGIN; DELETE FROM eclipsay_data.profiles WHERE owner_id=${q(entry.uid)}; DELETE FROM eclipsay_auth_private.sessions WHERE owner_id=${q(entry.uid)}; COMMIT;`);
      const removed = cloudCli(["user", "delete", entry.uid]);assert.equal(removed.Data?.SuccessCount ?? removed.SuccessCount, 1);assert.equal(removed.Data?.FailedCount ?? removed.FailedCount, 0);report.deletedUsers++;
    } catch { report.cleanupFailure = true;report.passed = false;process.exitCode = 1; }
  }
  try {
    for (const schema of probeSchemas) { assert.match(schema, /^eclipsay_g1_probe_[a-f0-9]{16}$/);cloudSql(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); }
    for (const id of probeIds) cloudSql(`DELETE FROM eclipsay_migrations.versions WHERE id=${q(id)}`);
  } catch { report.probeCleanupFailure = true;report.passed = false;process.exitCode = 1; }
  for (const child of children) { try { await terminateOwnedProcess(child); } catch { report.processCleanupFailure = true;report.passed = false;process.exitCode = 1; } }
  report.sourceUnchanged = snapshot().sha256 === source.sha256;if (!report.sourceUnchanged) { report.passed = false;process.exitCode = 1; }
  writeFileSync(path.join(directory, "live-source-manifest.json"), JSON.stringify(source, null, 2) + "\n");
  writeFileSync(path.join(directory, "live.json"), JSON.stringify(report, null, 2) + "\n");console.log(JSON.stringify(report, null, 2));
}
