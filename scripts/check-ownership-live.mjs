import assert from "node:assert/strict";
import { fork, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { createServer } from "vite";
import { root, envId, cloudCli, cloudSql, scalar, sqlLiteral as q, assertAuthorizedEnvironment } from "./data/cloud.mjs";
import { migrationSource, migrationState, migrationTransaction, applyBusinessMigration, ownershipMigrationId } from "./data/migrations.mjs";
import { baselineEnvironment, assertIsolatedCheckout } from "./baseline/environment.mjs";
import { terminateOwnedProcess } from "./baseline/processes.mjs";

assert.equal(process.argv.length, 2);assertIsolatedCheckout(root);
function snapshot() {
  const result = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8", windowsHide: true });assert.equal(result.status, 0);
  const files = result.stdout.split("\0").filter(Boolean).sort().map((name) => ({ path: name, sha256: createHash("sha256").update(readFileSync(path.join(root, name))).digest("hex") }));
  return { sha256: createHash("sha256").update(JSON.stringify(files)).digest("hex"), files };
}
const source = snapshot(), directory = path.join(root, "artifacts/g1-ownership");mkdirSync(directory, { recursive: true });
const report = { generatedAt: new Date().toISOString(), commit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).stdout.trim(),
  dirty: Boolean(spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" }).stdout.trim()), sourceDigest: source.sha256,
  passed: false, checks: [], envId, deletedUsers: 0, emailsSent: 0, paidModelSpeechCalls: 0,
  boundary: "Two independent Node processes execute the real Request access facade, stored-session provider verification and genuine user-JWT CloudBase RPCs. IPC is test transport, not a delivered business HTTP endpoint. Management SQL only seeds synthetic confirmed/session fixtures and separately probes database role/RLS. Direct DML has ownership/state/version guards; caller CAS is guaranteed by fixed RPCs." };
let step = "preflight", server, logs = "";
const users = [], children = [], settings = JSON.parse(readFileSync(path.join(root, "artifacts/local-env/auth.json"), "utf8"));
const password = randomBytes(12).toString("hex") + "Aa9!", secret = randomBytes(32).toString("hex"), origin = "http://127.0.0.1:31997";
const runtime = { CLOUDBASE_ENV_ID: envId, CLOUDBASE_PUBLISHABLE_KEY: settings.CLOUDBASE_PUBLISHABLE_KEY, ECLIPSAY_AUTH_COOKIE_SECRET: secret, ECLIPSAY_APP_ORIGIN: origin };
const passed = (name) => { report.checks.push({ name, passed: true });console.log("[ownership-live] PASS " + name); };
async function worker() {
  const child = fork(path.join(root, "scripts/data/ownership-worker.mjs"), [], { cwd: root, env: { ...baselineEnvironment(), ...runtime, ECLIPSAY_OWNERSHIP_TEST_WORKER: "1" }, windowsHide: true, silent: true });children.push(child);
  child.stdout.on("data", (chunk) => { logs = (logs + chunk).slice(-64000); });child.stderr.on("data", (chunk) => { logs = (logs + chunk).slice(-64000); });
  const pending = new Map();let count = 0;
  child.on("message", (message) => { if (message.id && pending.has(message.id)) { const entry = pending.get(message.id);pending.delete(message.id);clearTimeout(entry.timer);entry.resolve(message); } });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Worker readiness failed")), 15000);
    child.on("message", (message) => { if (message.ready) { clearTimeout(timer);resolve(); } });child.once("error", () => { clearTimeout(timer);reject(new Error("Worker failed")); });
  });
  return (operation, user, args = [], body, extra = {}) => new Promise((resolve, reject) => {
    const id = String(++count), timer = setTimeout(() => { pending.delete(id);reject(new Error("Worker request timed out; write outcome may be unknown")); }, 25000);
    pending.set(id, { resolve, timer });
    child.send({ id, operation, args, request: { url: origin + "/internal-acceptance", method: body === undefined ? "GET" : "POST",
      headers: { Origin: origin, ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(user ? { Cookie: user.cookie } : {}), ...extra }, body } });
  });
}
async function raw(token, operation, body) {
  const response = await fetch(`https://${envId}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/eclipsay_data_${operation}`, {
    method: "POST", signal: AbortSignal.timeout(15000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  });
  return { status: response.status, ok: response.ok, body: await response.json() };
}
try {
  assert.equal(settings.CLOUDBASE_ENV_ID, envId);report.environment = assertAuthorizedEnvironment();
  assert.equal(migrationState(ownershipMigrationId)?.sha256, migrationSource(ownershipMigrationId).sha256);passed("Authorized test PG17 and immutable 003 ledger match current source");
  step = "003 checksum drift and missing 002 dependency are rejected atomically";
  const original002 = migrationState(), original003 = migrationState(ownershipMigrationId);
  assert.throws(() => cloudSql(migrationTransaction({ ...migrationSource(ownershipMigrationId), sha256: "f".repeat(64) })), (error) => error.code === "MIGRATION_CHECKSUM_MISMATCH");
  const dependencyProbe = migrationTransaction(migrationSource(ownershipMigrationId)).replace("CREATE SCHEMA IF NOT EXISTS eclipsay_migrations;", "DELETE FROM eclipsay_migrations.versions WHERE id='002_business_foundation';\nCREATE SCHEMA IF NOT EXISTS eclipsay_migrations;").replace(/COMMIT;$/, "ROLLBACK;");
  assert.throws(() => cloudSql(dependencyProbe), (error) => error.code === "MIGRATION_CHECKSUM_MISMATCH");
  assert.deepEqual(migrationState(), original002);assert.deepEqual(migrationState(ownershipMigrationId), original003);passed(step);
  Object.assign(process.env, runtime);
  server = await createServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true, hmr: false } });
  const provider = await server.ssrLoadModule("/lib/server/auth/cloudbase.ts"), store = await server.ssrLoadModule("/lib/server/auth/session-store.ts"), data = await server.ssrLoadModule("/lib/server/data/client.ts");
  step = "create exactly two disposable real identities";
  for (let n = 0; n < 2; n++) {
    const username = "g1owner" + randomBytes(8).toString("hex"), result = cloudCli(["user", "create", username, "--password", password, "--type", "externalUser", "--nickname", "Ownership synthetic", "--description", "eclipsay-g1-ownership-disposable"]);
    const uid = result.Data?.Uid ?? result.Uid;assert.ok(typeof uid === "string" && uid.length > 0);const entry = { uid };users.push(entry);
    const deviceId = randomUUID(), tokens = await provider.signInWithPassword({ username, password, deviceId });
    const user = await provider.getCurrentUser(tokens.accessToken, deviceId);assert.equal(user.id, uid);
    const session = await store.createStoredSession(tokens, deviceId, await store.authenticationEpoch());entry.cookie = session.header.split(";", 1)[0];entry.identity = { user, accessToken: tokens.accessToken };
    await data.ensureCurrentProfile(entry.identity);
  }
  const [a, b] = users, one = await worker(), two = await worker();assert.notEqual(children[0].pid, children[1].pid);report.workerProcesses = 2;passed(step);
  step = "request facade creates owned drafts and rejects all forged ownership headers";
  for (const entry of users) {
    const result = await one("createRequestOwnedDraft", entry, [], { education: [{ label: "Synthetic education" }] }, { "x-user-id": entry === a ? b.uid : a.uid, Authorization: "Bearer forged", "oai-authenticated-user-id": entry === a ? b.uid : a.uid });
    assert.equal(result.status, 200);assert.equal(result.data.owner_id, entry.uid);assert.equal(result.data.version, 1);entry.draft = result.data;
  }
  passed(step);
  step = "A/B owned reads lists and foreign or nonexistent resources share 404";
  for (const [entry, other] of [[a, b], [b, a]]) {
    assert.equal((await two("getRequestOwnedResource", entry, ["training_profiles", entry.draft.id])).status, 200);
    for (const id of [other.draft.id, randomUUID()]) for (const [op, args, body] of [
      ["getRequestOwnedResource", ["training_profiles", id]], ["patchRequestOwnedDraft", [id], { expectedVersion: 999, skills: [] }],
      ["deleteRequestOwnedDraft", [id], { expectedVersion: 999 }], ["createRequestOwnedFragment", [id], { expectedVersion: 999, text: "x", sourceKind: "pasted" }],
      ["listRequestOwnedRelated", ["training_profiles", id, "source_fragments"]],
    ]) { const result = await one(op, entry, args, body);assert.equal(result.status, 404);assert.equal(result.code, "DATA_NOT_FOUND"); }
    const list = await one("listRequestOwnedResources", entry, ["training_profiles"]);assert.equal(list.status, 200);assert.ok(list.data.every((row) => row.owner_id === entry.uid));
  }
  passed(step);
  step = "anonymous requests cannot call any access action even with forged headers";
  const calls = [
    ["getRequestOwnedResource", ["training_profiles", a.draft.id]], ["listRequestOwnedResources", ["training_profiles"]],
    ["listRequestOwnedRelated", ["training_profiles", a.draft.id, "source_fragments"]], ["createRequestOwnedDraft", [], {}],
    ["patchRequestOwnedDraft", [a.draft.id], { expectedVersion: 1, skills: [] }], ["deleteRequestOwnedDraft", [a.draft.id], { expectedVersion: 1 }],
    ["createRequestOwnedFragment", [a.draft.id], { expectedVersion: 1, text: "x", sourceKind: "pasted" }],
    ["deleteRequestOwnedFragment", [a.draft.id, randomUUID()], { expectedVersion: 1 }],
  ];
  for (const [op, args, body] of calls) assert.equal((await one(op, null, args, body, { "x-user-id": a.uid, Authorization: `Bearer ${a.identity.accessToken}` })).status, 401);passed(step);
  step = "protected fields malformed versions and cross-origin writes never mutate drafts";
  for (const field of ["ownerId", "owner_id", "id", "status", "version", "created_at", "updated_at", "profile_id"]) {
    assert.equal((await one("createRequestOwnedDraft", a, [], { [field]: b.uid })).status, 400);
    assert.equal((await one("patchRequestOwnedDraft", a, [a.draft.id], { expectedVersion: 1, skills: [], [field]: b.uid })).status, 400);
  }
  for (const version of [null, 0, -1, 1.5, "1", Number.MAX_SAFE_INTEGER]) assert.equal((await one("patchRequestOwnedDraft", a, [a.draft.id], { expectedVersion: version, skills: [] })).status, 400);
  assert.equal((await one("patchRequestOwnedDraft", a, [a.draft.id], { expectedVersion: 1, skills: [] }, { Origin: "https://foreign.example" })).status, 403);passed(step);
  step = "two processes competing at one draft version admit exactly one patch";
  const patches = await Promise.all([one("patchRequestOwnedDraft", a, [a.draft.id], { expectedVersion: 1, skills: ["first"] }), two("patchRequestOwnedDraft", a, [a.draft.id], { expectedVersion: 1, skills: ["second"] })]);
  assert.deepEqual(patches.map((r) => r.status).sort(), [200, 409]);assert.equal((await one("getRequestOwnedResource", a, ["training_profiles", a.draft.id])).data.version, 2);passed(step);
  step = "source creation preserves whitespace and increments parent version exactly once";
  const fragment = await one("createRequestOwnedFragment", a, [a.draft.id], { expectedVersion: 2, text: "  Synthetic source  ", sourceKind: "pasted" });
  assert.equal(fragment.status, 200);assert.equal(fragment.data.data.text, "  Synthetic source  ");assert.equal(fragment.data.parentVersion, 3);a.fragment = fragment.data.data;
  const bf = await one("createRequestOwnedFragment", b, [b.draft.id], { expectedVersion: 1, text: "B source", sourceKind: "user_edited" });assert.equal(bf.status, 200);b.fragment = bf.data.data;passed(step);
  step = "foreign child wrong parent and missing child are uniformly 404 without version changes";
  const other = await one("createRequestOwnedDraft", a, [], {});assert.equal(other.status, 200);a.other = other.data;
  for (const [parent, id] of [[a.draft.id, b.fragment.id], [a.other.id, a.fragment.id], [b.draft.id, a.fragment.id], [a.draft.id, randomUUID()]]) {
    const result = await one("deleteRequestOwnedFragment", a, [parent, id], { expectedVersion: 999 });assert.equal(result.status, 404);
  }
  assert.equal((await one("getRequestOwnedResource", a, ["training_profiles", a.draft.id])).data.version, 3);passed(step);
  step = "related pagination stays bound to owner and parent and excludes material";
  assert.deepEqual((await one("listRequestOwnedRelated", a, ["training_profiles", a.other.id, "source_fragments"])).data, []);
  const extra = await one("createRequestOwnedFragment", a, [a.draft.id], { expectedVersion: 3, text: "second", sourceKind: "uploaded" });assert.equal(extra.status, 200);
  const first = await two("listRequestOwnedRelated", a, ["training_profiles", a.draft.id, "source_fragments", { limit: 1 }]);assert.equal(first.status, 200);assert.equal(first.data.length, 1);assert.ok(!Object.hasOwn(first.data[0], "text"));
  const second = await one("listRequestOwnedRelated", a, ["training_profiles", a.draft.id, "source_fragments", { limit: 1, beforeCreatedAt: first.data[0].created_at, beforeId: first.data[0].id }]);assert.equal(second.data.length, 1);assert.notEqual(first.data[0].id, second.data[0].id);assert.ok([...first.data, ...second.data].every((row) => row.profile_id === a.draft.id));passed(step);
  step = "two processes competing to delete a fragment commit once and increment once";
  const deletions = await Promise.all([one("deleteRequestOwnedFragment", a, [a.draft.id, a.fragment.id], { expectedVersion: 4 }), two("deleteRequestOwnedFragment", a, [a.draft.id, extra.data.data.id], { expectedVersion: 4 })]);
  assert.deepEqual(deletions.map((r) => r.status).sort(), [200, 409]);assert.equal((await one("getRequestOwnedResource", a, ["training_profiles", a.draft.id])).data.version, 5);passed(step);
  step = "confirmed profile and fragment reject mutations including raw user RPC";
  cloudSql(`UPDATE eclipsay_data.training_profiles SET status='confirmed' WHERE owner_id=${q(b.uid)} AND id=${q(b.draft.id)}`);
  const confirmed = (await one("getRequestOwnedResource", b, ["training_profiles", b.draft.id])).data;
  for (const [op, args, body] of [["patchRequestOwnedDraft", [b.draft.id], { expectedVersion: confirmed.version, skills: [] }], ["deleteRequestOwnedDraft", [b.draft.id], { expectedVersion: confirmed.version }],
    ["createRequestOwnedFragment", [b.draft.id], { expectedVersion: confirmed.version, text: "x", sourceKind: "pasted" }], ["deleteRequestOwnedFragment", [b.draft.id, b.fragment.id], { expectedVersion: confirmed.version }]]) assert.equal((await two(op, b, args, body)).status, 409);
  for (const [op, body] of [["training_profile_patch", { p_id: b.draft.id, p_expected_version: confirmed.version, p_education: [], p_experiences: null, p_skills: null }],
    ["training_profile_delete", { p_id: b.draft.id, p_expected_version: confirmed.version }], ["source_fragment_create", { p_profile_id: b.draft.id, p_expected_version: confirmed.version, p_text: "x", p_source_kind: "pasted" }],
    ["source_fragment_delete", { p_profile_id: b.draft.id, p_id: b.fragment.id, p_expected_version: confirmed.version }]]) assert.equal((await raw(b.identity.accessToken, op, body)).body.status, "conflict");
  passed(step);
  step = "draft parent cascade deletes all fragments and stale retries return 404";
  const third = await one("createRequestOwnedFragment", a, [a.draft.id], { expectedVersion: 5, text: "third", sourceKind: "pasted" });assert.equal(third.status, 200);
  assert.equal((await one("listRequestOwnedRelated", a, ["training_profiles", a.draft.id, "source_fragments"])).data.length, 2);
  const removal = await one("deleteRequestOwnedDraft", a, [a.draft.id], { expectedVersion: 6 });assert.equal(removal.status, 200);
  for (const id of [a.fragment.id, extra.data.data.id]) assert.equal((await two("getRequestOwnedResource", a, ["source_fragments", id])).status, 404);
  assert.equal((await two("getRequestOwnedResource", a, ["source_fragments", third.data.data.id])).status, 404);
  assert.equal((await two("deleteRequestOwnedDraft", a, [a.draft.id], { expectedVersion: 6 })).status, 404);passed(step);
  step = "parent deletion versus child creation never leaves orphans or partial commits";
  const race = await Promise.all([one("deleteRequestOwnedDraft", a, [a.other.id], { expectedVersion: 1 }), two("createRequestOwnedFragment", a, [a.other.id], { expectedVersion: 1, text: "race", sourceKind: "pasted" })]);
  assert.equal(race.filter((r) => r.status === 200).length, 1);assert.ok(race.every((r) => [200, 404, 409].includes(r.status)));
  assert.equal(scalar(`SELECT count(*)::text FROM eclipsay_data.source_fragments f LEFT JOIN eclipsay_data.training_profiles p ON p.owner_id=f.owner_id AND p.id=f.profile_id WHERE f.owner_id=${q(a.uid)} AND p.id IS NULL`), "0");passed(step);
  step = "session relation matrix binds all four system children to owned parent";
  for (const entry of users) {
    const id = randomUUID();entry.sessionId = id;
    cloudSql(`INSERT INTO eclipsay_data.training_sessions(id,owner_id,mode,training_language,difficulty) VALUES(${q(id)},${q(entry.uid)},'speech','zh','普通');
INSERT INTO eclipsay_data.turns(owner_id,session_id,turn_index,question,confirmed_answer,question_source) VALUES(${q(entry.uid)},${q(id)},0,'synthetic','synthetic','test');
INSERT INTO eclipsay_data.evaluations(owner_id,session_id,rubric_version,prompt_version,model_version) VALUES(${q(entry.uid)},${q(id)},'test','test','test');
INSERT INTO eclipsay_data.operations(owner_id,session_id,kind,idempotency_key,request_digest) VALUES(${q(entry.uid)},${q(id)},'test',${q(randomUUID())},${q('a'.repeat(64))});
INSERT INTO eclipsay_data.product_events(owner_id,session_id,kind,is_test) VALUES(${q(entry.uid)},${q(id)},'session_started',true);`);
  }
  for (const name of ["turns", "evaluations", "operations", "product_events"]) for (const [entry, other] of [[a, b], [b, a]]) {
    const own = await one("listRequestOwnedRelated", entry, ["training_sessions", entry.sessionId, name]);assert.equal(own.status, 200);assert.equal(own.data.length, 1);assert.equal(own.data[0].session_id, entry.sessionId);
    for (const id of [other.sessionId, randomUUID()]) assert.equal((await two("listRequestOwnedRelated", entry, ["training_sessions", id, name])).status, 404);
  }
  passed(step);
  step = "anonymous and forged JWT cannot execute any newly exposed RPC";
  const rpcCases = [["training_profile_create", { p_education: [], p_experiences: [], p_skills: [] }], ["training_profile_patch", { p_id: b.draft.id, p_expected_version: 1, p_education: [], p_experiences: null, p_skills: null }],
    ["training_profile_delete", { p_id: b.draft.id, p_expected_version: 1 }], ["source_fragment_create", { p_profile_id: b.draft.id, p_expected_version: 1, p_text: "x", p_source_kind: "pasted" }],
    ["source_fragment_delete", { p_profile_id: b.draft.id, p_id: b.fragment.id, p_expected_version: 1 }], ["children", { p_parent_resource: "training_sessions", p_parent_id: b.sessionId, p_resource: "turns", p_limit: 20, p_before_created_at: null, p_before_id: null }]];
  for (const token of [settings.CLOUDBASE_PUBLISHABLE_KEY, "forged.invalid.token"]) for (const [op, body] of rpcCases) assert.ok(!(await raw(token, op, body)).ok);passed(step);
  step = "direct real user RPC requires CAS and cannot override owner or protected fields";
  for (const [op, body] of rpcCases.slice(1, 5)) {
    const response = await raw(b.identity.accessToken, op, { ...body, p_expected_version: null });assert.equal(response.body.status, "invalid");
  }
  assert.ok(!(await raw(a.identity.accessToken, "training_profile_create", { p_education: [], p_experiences: [], p_skills: [], p_owner_id: b.uid })).ok);passed(step);
  step = "database authenticated role independently enforces system write denials and confirmed guards";
  // Keep an explicit foreign fixture for every table. Earlier cascade/race
  // checks may have deleted A's drafts; an empty table cannot prove isolation.
  const retained = await one("createRequestOwnedDraft", a, [], {});assert.equal(retained.status, 200);
  const retainedFragment = await one("createRequestOwnedFragment", a, [retained.data.id], { expectedVersion: 1, text: "retained foreign fixture", sourceKind: "pasted" });assert.equal(retainedFragment.status, 200);
  assert.equal(scalar(`SELECT count(DISTINCT owner_id)::text FROM eclipsay_data.training_profiles WHERE owner_id IN (${q(a.uid)},${q(b.uid)})`), "2");
  assert.equal(scalar(`SELECT count(DISTINCT owner_id)::text FROM eclipsay_data.source_fragments WHERE owner_id IN (${q(a.uid)},${q(b.uid)})`), "2");
  const claims = JSON.stringify(JSON.parse(Buffer.from(b.identity.accessToken.split(".")[1], "base64url").toString("utf8")));
  cloudSql(`BEGIN; SELECT set_config('request.jwt.claims',${q(claims)},true); SET LOCAL ROLE authenticated;
DO $probe$ DECLARE name text; n bigint; BEGIN
FOREACH name IN ARRAY ARRAY['training_profiles','source_fragments','training_sessions','turns','evaluations','operations','product_events'] LOOP
 EXECUTE format('SELECT count(*) FROM eclipsay_data.%I',name) INTO n; IF n<>1 THEN RAISE EXCEPTION 'Missing own fixture or foreign row visible'; END IF;
 EXECUTE format('SELECT count(*) FROM eclipsay_data.%I WHERE owner_id<>%L',name,${q(b.uid)}) INTO n; IF n<>0 THEN RAISE EXCEPTION 'RLS leak'; END IF;
END LOOP;
FOREACH name IN ARRAY ARRAY['training_sessions','turns','evaluations','operations','product_events'] LOOP
 BEGIN EXECUTE format('INSERT INTO eclipsay_data.%I DEFAULT VALUES',name); RAISE EXCEPTION 'Insert granted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN EXECUTE format('UPDATE eclipsay_data.%I SET id=id',name); RAISE EXCEPTION 'Update granted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN EXECUTE format('DELETE FROM eclipsay_data.%I',name); RAISE EXCEPTION 'Delete granted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END LOOP;
BEGIN UPDATE eclipsay_data.training_profiles SET skills='[]' WHERE id=${q(b.draft.id)}; RAISE EXCEPTION 'Confirmed mutated'; EXCEPTION WHEN check_violation THEN NULL; END;
BEGIN DELETE FROM eclipsay_data.training_profiles WHERE id=${q(b.draft.id)}; RAISE EXCEPTION 'Confirmed deleted'; EXCEPTION WHEN check_violation THEN NULL; END;
BEGIN DELETE FROM eclipsay_data.source_fragments WHERE id=${q(b.fragment.id)}; RAISE EXCEPTION 'Confirmed source deleted'; EXCEPTION WHEN check_violation THEN NULL; END;
BEGIN INSERT INTO eclipsay_data.source_fragments(owner_id,profile_id,text,source_kind) VALUES(${q(b.uid)},${q(b.draft.id)},'confirmed parent','pasted'); RAISE EXCEPTION 'Confirmed source created'; EXCEPTION WHEN check_violation THEN NULL; END;
BEGIN UPDATE eclipsay_data.training_profiles SET version=version; RAISE EXCEPTION 'Version writable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
BEGIN UPDATE eclipsay_data.source_fragments SET profile_id=profile_id; RAISE EXCEPTION 'Parent writable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $probe$; ROLLBACK;`);passed(step);
  step = "direct authenticated draft DML guards ownership immutable fields and exact version increments";
  const aClaims = JSON.stringify(JSON.parse(Buffer.from(a.identity.accessToken.split(".")[1], "base64url").toString("utf8")));
  cloudSql(`BEGIN; SELECT set_config('request.jwt.claims',${q(aClaims)},true); SET LOCAL ROLE authenticated;
DO $probe$ DECLARE p uuid; f uuid; v bigint; BEGIN
INSERT INTO eclipsay_data.training_profiles(owner_id) VALUES(${q(a.uid)}) RETURNING id INTO p;
UPDATE eclipsay_data.training_profiles SET skills='["direct synthetic"]' WHERE id=p;
SELECT version INTO v FROM eclipsay_data.training_profiles WHERE id=p; IF v<>2 THEN RAISE EXCEPTION 'Patch version mismatch'; END IF;
INSERT INTO eclipsay_data.source_fragments(owner_id,profile_id,text,source_kind) VALUES(${q(a.uid)},p,'direct synthetic','pasted') RETURNING id INTO f;
SELECT version INTO v FROM eclipsay_data.training_profiles WHERE id=p; IF v<>3 THEN RAISE EXCEPTION 'Source insert version mismatch'; END IF;
DELETE FROM eclipsay_data.source_fragments WHERE id=f;
SELECT version INTO v FROM eclipsay_data.training_profiles WHERE id=p; IF v<>4 THEN RAISE EXCEPTION 'Source delete version mismatch'; END IF;
DELETE FROM eclipsay_data.training_profiles WHERE id=p;
BEGIN INSERT INTO eclipsay_data.training_profiles(owner_id) VALUES(${q(b.uid)}); RAISE EXCEPTION 'Foreign owner accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
BEGIN INSERT INTO eclipsay_data.source_fragments(owner_id,profile_id,text,source_kind) VALUES(${q(a.uid)},${q(b.draft.id)},'foreign parent','pasted'); RAISE EXCEPTION 'Foreign parent accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
BEGIN UPDATE eclipsay_data.training_profiles SET owner_id=owner_id; RAISE EXCEPTION 'Owner writable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
BEGIN UPDATE eclipsay_data.training_profiles SET status='confirmed'; RAISE EXCEPTION 'Status writable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
BEGIN UPDATE eclipsay_data.training_profiles SET created_at=created_at; RAISE EXCEPTION 'Created time writable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
BEGIN UPDATE eclipsay_data.source_fragments SET text=text; RAISE EXCEPTION 'Source writable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $probe$; ROLLBACK;`);
  assert.equal((await one("getRequestOwnedResource", a, ["training_profiles", retained.data.id])).data.version, 2);passed(step);
  step = "repeated migration ledger application preserves 003 grants and saved rows";
  const before = migrationState(ownershipMigrationId);assert.equal(applyBusinessMigration(ownershipMigrationId).disposition, "already_applied");assert.deepEqual(migrationState(ownershipMigrationId), before);
  assert.equal((await two("getRequestOwnedResource", b, ["training_profiles", b.draft.id])).data.version, confirmed.version);passed(step);
  for (const value of [password, secret, a.cookie, b.cookie, a.identity.accessToken, b.identity.accessToken]) assert.ok(!logs.includes(value));passed("Worker output excludes runtime credentials and user tokens");report.passed = true;
} catch (error) {
  report.failure = { step, message: "Ownership check failed; raw SQL, provider output and credentials withheld." };
  if (typeof error?.code === "string" && /^[A-Z_]+$/.test(error.code)) report.failure.code = error.code;
  for (const key of ["status", "actual", "expected"]) if (typeof error?.[key] === "number") report.failure[key] = error[key];
  process.exitCode = 1;
} finally {
  if (server) try { await server.close(); } catch { report.moduleCleanupFailure = true;report.passed = false;process.exitCode = 1; }
  for (const child of children) try { await terminateOwnedProcess(child); } catch { report.processCleanupFailure = true;report.passed = false;process.exitCode = 1; }
  for (const entry of users) try {
    cloudSql(`BEGIN; DELETE FROM eclipsay_data.profiles WHERE owner_id=${q(entry.uid)}; DELETE FROM eclipsay_auth_private.sessions WHERE owner_id=${q(entry.uid)}; COMMIT;`);
    const deleted = cloudCli(["user", "delete", entry.uid]);assert.equal(deleted.Data?.SuccessCount ?? deleted.SuccessCount, 1);assert.equal(deleted.Data?.FailedCount ?? deleted.FailedCount, 0);report.deletedUsers++;
  } catch { report.cleanupFailure = true;report.passed = false;process.exitCode = 1; }
  report.sourceUnchanged = snapshot().sha256 === source.sha256;if (!report.sourceUnchanged) { report.passed = false;process.exitCode = 1; }
  writeFileSync(path.join(directory, "live-source-manifest.json"), JSON.stringify(source, null, 2) + "\n");
  writeFileSync(path.join(directory, "live.json"), JSON.stringify(report, null, 2) + "\n");console.log(JSON.stringify(report, null, 2));
}
