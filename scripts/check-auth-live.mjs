import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { createServer as createModuleServer } from "vite";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { request as httpRequest } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { assertIsolatedCheckout, baselineEnvironment } from "./baseline/environment.mjs";
import { terminateOwnedProcess } from "./baseline/processes.mjs";

// Authorized test-only integration: creates two synthetic users and deletes only
// their returned UIDs and dependent fixture rows. No mail or model/speech APIs.
const root = fileURLToPath(new URL("../", import.meta.url));
assertIsolatedCheckout(root);
assert.equal(process.argv.length, 2, "No target, credential or cleanup overrides are accepted.");
const envId = "fresh-bird-d9gul4kvh7a8b733f";
const cliPath = path.join(root, "node_modules/@cloudbase/cli/bin/tcb");
function sourceSnapshot() {
  const listed = spawnSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8", windowsHide: true });
  assert.equal(listed.status, 0, "A Git checkout is required.");
  const files = listed.stdout.split("\0").filter(Boolean).sort().map((name) => ({ path: name, sha256: createHash("sha256").update(readFileSync(path.join(root, name))).digest("hex") }));
  return { sha256: createHash("sha256").update(JSON.stringify(files)).digest("hex"), files };
}
const source = sourceSnapshot();
const report = {
  generatedAt: new Date().toISOString(),
  sourceDigest: source.sha256, node: process.version, platform: process.platform,
  commit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim(),
  dirty: Boolean(spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim()),
  envId, passed: false, checks: [], testUserDeleted: false, paidModelSpeechCalls: 0,
  emailsSent: 0,
  recoveryBoundary: "Real PostgreSQL barriers and two synthetic provider identities; only the disposable fixture row is email-hash-bound through management SQL. Email receipt and password reset are separately verified by the user through the browser, not by this script.",
};
const children = [];
let uid;
let secondUid;
let recoveryEmailHash;
let activeCase = "preparation";
let appOutput = "";
const password = randomBytes(12).toString("hex") + "-Aa9!";
const cookieKey = randomBytes(32).toString("hex");
const localSettings = JSON.parse(readFileSync(path.join(root, "artifacts/local-env/auth.json"), "utf8"));
assert.equal(localSettings.CLOUDBASE_ENV_ID, envId);
const publishKey = localSettings.CLOUDBASE_PUBLISHABLE_KEY;
assert.equal(JSON.parse(Buffer.from(publishKey.split(".")[1], "base64url").toString("utf8")).role, "anon");
let moduleServer;
const username = "g1test" + randomBytes(8).toString("hex");
function cli(args) {
  const r = spawnSync(process.execPath, [cliPath, ...args, "--env-id", envId, "--region", "ap-shanghai", "--json", "--yes"], {
    cwd: root, env: { ...process.env, TCB_NO_BROWSER: "true", TCB_IS_INTL: "false" }, encoding: "utf8", timeout: 45000, windowsHide: true,
  });
  assert.ok(!r.error && r.status === 0, "CloudBase management request failed; raw credentials/output withheld.");
  let data;
  try { data = JSON.parse(r.stdout.slice(r.stdout.indexOf("{"), r.stdout.lastIndexOf("}") + 1)); }
  catch { throw new Error("Unrecognized management response; raw output withheld."); }
  assert.ok(data.data && !data.error && !data.data.Error);
  return data.data;
}
async function freePort() {
  const socket = createServer();await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const port = socket.address().port;await new Promise((resolve) => socket.close(resolve));return port;
}
async function start(port, origin) {
  const child = spawn(process.execPath, [path.join(root, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    cwd: root, env: { ...baselineEnvironment(), CLOUDBASE_ENV_ID: envId, CLOUDBASE_PUBLISHABLE_KEY: publishKey, ECLIPSAY_APP_ORIGIN: origin, ECLIPSAY_AUTH_COOKIE_SECRET: cookieKey },
    windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
  });
  children.push(child);
  child.stdout.on("data", (chunk) => { appOutput = (appOutput + chunk).slice(-64000); });
  child.stderr.on("data", (chunk) => { appOutput = (appOutput + chunk).slice(-64000); });
  let spawnError;child.on("error", () => { spawnError = true; });
  const base = `http://127.0.0.1:${port}`;
  for (let attempt = 0; attempt < 80; attempt++) {
    assert.ok(!spawnError && child.exitCode === null, "Owned test app failed to start.");
    try { const r = await fetch(base + "/api/me", { signal: AbortSignal.timeout(1000) });if (r.status === 401) return base; }
    catch { /* Owned server may still be starting. */ }
    await delay(250);
  }
  throw new Error("Owned test app did not become ready.");
}
function passed(label) { report.checks.push({ name: label, passed: true }); }
function forwardedPost(at, route, cookie, origin) {
  // Node fetch normalizes Host to the destination. Use HTTP directly to model
  // a proxy preserving the single public authority across two internal ports.
  return new Promise((resolve, reject) => {
    const outgoing = httpRequest(new URL(route, at), { method: "POST", headers: { "Content-Type": "application/json", Origin: origin, Host: new URL(origin).host, Cookie: cookie }, signal: AbortSignal.timeout(25000) }, (incoming) => {
      incoming.resume();incoming.once("error", reject);
      incoming.once("end", () => resolve(new Response(null, { status: incoming.statusCode, headers: incoming.headers })));
    });
    outgoing.once("error", reject);outgoing.end("{}");
  });
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => {
  // Let the normal exception/finally path finish cleanup where possible.
  process.exitCode = 1;for (const child of children) void terminateOwnedProcess(child);
});
try {
  activeCase = "build the frozen source with isolated offline environment";
  const build = spawnSync(process.execPath, ["--import", new URL("./baseline/offline-network.mjs", import.meta.url).href, path.join(root, "node_modules/next/dist/bin/next"), "build"], {
    cwd: root, env: baselineEnvironment(), encoding: "utf8", windowsHide: true, timeout: 180000, maxBuffer: 4 * 1024 * 1024,
  });
  assert.ok(!build.error && build.status === 0, "The live test must build its own exact source before starting either application instance.");
  assert.equal(sourceSnapshot().sha256, source.sha256, "Source changed while building; no live result may be accepted.");
  report.buildVerified = true;
  activeCase = "verify authorized test environment and fee settings";
  const env = cli(["env", "detail"]);assert.equal(env.EnvId, envId);assert.equal(env.Region, "ap-shanghai");assert.equal(env.EnvStatus, "NORMAL");
  const billing = cli(["env", "list", "--limit", "100"]).find((entry) => entry.EnvId === envId);
  assert.equal(billing.PackageId, "baas_trial");assert.equal(billing.IsAutoRenew, false);assert.equal(billing.EnableOverrun, false);
  activeCase = "create uniquely named synthetic external user";
  const created = cli(["user", "create", username, "--password", password, "--type", "externalUser", "--nickname", "G1隔离测试用户", "--description", "eclipsay-g1-auth-integration-disposable"]);
  uid = created.Data?.Uid ?? created.Uid;
  if (!uid) report.creationResponseShape = Object.fromEntries(Object.entries(created).map(([key, value]) => [key, value && typeof value === "object" ? Object.keys(value) : typeof value]));
  assert.ok(typeof uid === "string" && uid.length > 0 && uid.length < 128);
  report.testUserId = uid;
  passed("Synthetic external user created in the authorized test environment");
  const port = await freePort();const origin = `http://127.0.0.1:${port}`;
  activeCase = "start two independent application instances";
  const base = await start(port, origin);const secondBase = await start(await freePort(), origin);
  const post = (route, body, cookie, source = origin) => fetch(base + route, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: source, ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body), redirect: "error", signal: AbortSignal.timeout(25000),
  });
  const current = (at, cookie) => fetch(at + "/api/me", { headers: cookie ? { Cookie: cookie, "oai-authenticated-user-id": "forged-other-user" } : {}, signal: AbortSignal.timeout(20000) });
  activeCase = "reject missing application session";assert.equal((await current(base)).status, 401);passed(activeCase);
  activeCase = "reject real wrong password";
  let response = await post("/api/auth/sign-in", { username, password: password + "wrong" });assert.equal(response.status, 401);assert.ok(!response.headers.get("set-cookie")?.includes("eclipsay_session="));passed(activeCase);
  activeCase = "complete real password login and protect session material";
  response = await post("/api/auth/sign-in", { username, password });assert.equal(response.status, 200);
  const payload = await response.json();assert.equal(payload.data.user.id, uid);
  const serialized = JSON.stringify(payload);assert.ok(!serialized.includes(password)&&!serialized.includes("access_token")&&!serialized.includes("refresh_token"));
  const cookieHeader = response.headers.get("set-cookie");assert.ok(cookieHeader && cookieHeader.length < 4096);
  assert.match(cookieHeader, /HttpOnly/);assert.match(cookieHeader, /SameSite=Strict/);assert.match(cookieHeader, /Max-Age=28800/);assert.match(response.headers.get("cache-control"), /no-store/);
  const cookie = cookieHeader.split(";", 1)[0];passed(activeCase);
  activeCase = "provider-confirmed current user ignores forged identity headers";
  response = await current(base, cookie);assert.equal(response.status, 200);assert.equal((await response.json()).data.id, uid);passed(activeCase);
  activeCase = "session works across independent app instances sharing the configured key";
  response = await current(secondBase, cookie);assert.equal(response.status, 200);assert.equal((await response.json()).data.id, uid);passed(activeCase);
  activeCase = "reject tampered encrypted cookie";
  assert.equal((await current(base, cookie.slice(0, -4) + "abcd")).status, 401);passed(activeCase);
  activeCase = "reject foreign-origin logout without ending the real session";
  response = await post("/api/auth/sign-out", {}, cookie, "https://attacker.example");assert.equal(response.status, 403);assert.equal((await current(base, cookie)).status, 200);passed(activeCase);
  activeCase = "provider signout succeeds and clears application cookie";
  response = await post("/api/auth/sign-out", {}, cookie);assert.equal(response.status, 200);assert.match(response.headers.get("set-cookie"), /Max-Age=0/);passed(activeCase);
  activeCase = "old-cookie replay is rejected by both application instances after provider signout";
  assert.equal((await current(base, cookie)).status, 401);assert.equal((await current(secondBase, cookie)).status, 401);passed(activeCase);
  activeCase = "repeated logout is idempotent";assert.equal((await post("/api/auth/sign-out", {}, cookie)).status, 200);passed(activeCase);
  activeCase = "login again creates a valid new session";
  response = await post("/api/auth/sign-in", { username, password });assert.equal(response.status, 200);
  const newCookie = response.headers.get("set-cookie").split(";", 1)[0];assert.notEqual(newCookie, cookie);assert.equal((await current(secondBase, newCookie)).status, 200);
  assert.equal((await post("/api/auth/sign-out", {}, newCookie)).status, 200);passed(activeCase);
  // Only the access-window timestamp is shortened in this fixture. Supplier
  // authentication, single-use refresh and all session RPCs remain real.
  Object.assign(process.env, { CLOUDBASE_ENV_ID: envId, CLOUDBASE_PUBLISHABLE_KEY: publishKey, ECLIPSAY_APP_ORIGIN: origin, ECLIPSAY_AUTH_COOKIE_SECRET: cookieKey });
  moduleServer = await createModuleServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true } });
  const provider = await moduleServer.ssrLoadModule("/lib/server/auth/cloudbase.ts");
  const store = await moduleServer.ssrLoadModule("/lib/server/auth/session-store.ts");
  const requestFor = (value) => new Request(origin + "/api/me", { headers: { Cookie: value } });
  const fixture = async (account = username, accessWindow = 900) => {
    const generation = await store.authenticationEpoch();const deviceId = randomUUID();
    const tokens = await provider.signInWithPassword({ username: account, password, deviceId });
    const opened = await store.createStoredSession({ ...tokens, expiresIn: accessWindow }, deviceId, generation);
    const value = opened.header.split(";", 1)[0];
    return { cookie: value, cap: store.sessionCapability(requestFor(value)), accessToken: tokens.accessToken };
  };
  activeCase = "real PostgreSQL CAS permits one cross-process refresh-token consumption";
  const rotating = await fixture(username, 1);await delay(1100);
  const concurrent = await Promise.all(Array.from({ length: 8 }, (_, index) => forwardedPost(index % 2 ? secondBase : base, "/api/auth/refresh", rotating.cookie, origin)));
  report.refreshStatuses = concurrent.map((result) => result.status);
  assert.ok(concurrent.some((result) => result.status === 200));
  assert.ok(concurrent.every((result) => [200, 409].includes(result.status)));
  assert.ok(concurrent.every((result) => !result.headers.get("set-cookie")));
  const rotated = await store.authRpc("read", { p_sid: rotating.cap.sid, p_secret: rotating.cap.secret });
  report.refreshLedger = { status: rotated.status, version: rotated.version, attempts: rotated.refresh_attempts };
  assert.equal(rotated.status, "active");assert.equal(rotated.version, 2);assert.equal(rotated.refresh_attempts, 1);
  assert.equal((await current(base, rotating.cookie)).status, 200);assert.equal((await current(secondBase, rotating.cookie)).status, 200);
  assert.equal((await post("/api/auth/sign-out", {}, rotating.cookie)).status, 200);passed(activeCase);
  activeCase = "real RPC rejects wrong capability, anonymous session opening and anonymous mass revocation";
  const leased = await fixture();const parameters = { p_sid: leased.cap.sid, p_secret: leased.cap.secret };
  const wrong = await store.authRpc("read", { ...parameters, p_secret: randomBytes(32).toString("hex") });assert.ok(!wrong.sealed_state);assert.notEqual(wrong.status, "active");
  await assert.rejects(store.authRpc("open", { ...parameters, p_state: "x".repeat(80), p_expires_at: new Date(Date.now() + 60000).toISOString(), p_generation: await store.authenticationEpoch(), p_email_hash: null }));
  for (const bearer of [publishKey, leased.accessToken]) {
    const removed = await fetch(`https://${envId}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/eclipsay_auth_revoke_all`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${bearer}` }, body: "{}", signal: AbortSignal.timeout(15000) });
    assert.ok(!removed.ok);
  }
  passed(activeCase);
  activeCase = "logout after a real database refresh claim prevents late finish from reviving access";
  const leaseId = randomUUID();
  const claim = await store.authRpc("claim", { ...parameters, p_version: 1, p_lease_id: leaseId });assert.equal(claim.status, "claimed");
  assert.equal((await post("/api/auth/sign-out", {}, leased.cookie)).status, 200);
  const finish = await store.authRpc("finish", { ...parameters, p_version: 1, p_lease_id: leaseId, p_state: claim.sealed_state });assert.notEqual(finish.status, "active");
  assert.equal((await current(secondBase, leased.cookie)).status, 401);passed(activeCase);
  activeCase = "private session table is unavailable through the public data REST route";
  const table = await fetch(`https://${envId}.api.tcloudbasegateway.com/v1/rdb/rest/sessions?select=sid`, { headers: { Authorization: `Bearer ${publishKey}` }, signal: AbortSignal.timeout(15000) });
  assert.ok(!table.ok);passed(activeCase);
  activeCase = "recovery gate revokes old BFF access and refresh across instances while another account remains usable";
  const secondUsername = "g1other" + randomBytes(8).toString("hex");
  const secondCreated = cli(["user", "create", secondUsername, "--password", password, "--type", "externalUser", "--nickname", "G1隔离对照用户", "--description", "eclipsay-g1-auth-integration-disposable"]);
  secondUid = secondCreated.Data?.Uid ?? secondCreated.Uid;assert.ok(typeof secondUid === "string" && secondUid.length > 0 && secondUid.length < 128);
  const recovering = await fixture();const unaffected = await fixture(secondUsername);
  const recoveryParameters = { p_sid: recovering.cap.sid, p_secret: recovering.cap.secret };
  const beforeRecovery = await store.authRpc("read", recoveryParameters);
  const configurationKey = Buffer.from(localSettings.ECLIPSAY_AUTH_COOKIE_SECRET, "hex");
  recoveryEmailHash = createHmac("sha256", configurationKey).update("eclipsay-email-v1:" + username + "@example.invalid").digest("hex");
  const proof = createHmac("sha256", configurationKey).update("eclipsay-recovery-capability-v1").digest("hex");
  // Bind only this disposable fixture row. No message is sent to this reserved
  // address; the email receipt/reset endpoint is separately tested by the user.
  cli(["db", "execute", "--sql", `UPDATE eclipsay_auth_private.sessions SET owner_email_hash='${recoveryEmailHash}' WHERE sid='${recovering.cap.sid}' AND owner_id='${uid.replaceAll("'", "''")}'`]);
  const operation = randomUUID();
  const beginArguments = { p_email_hash: recoveryEmailHash, p_proof: proof, p_operation_id: operation };
  const oldGeneration = await store.authenticationEpoch();
  await assert.rejects(store.authRpc("recover_begin", { ...beginArguments, p_proof: randomBytes(32).toString("hex") }));
  assert.equal(await store.authenticationEpoch(), oldGeneration);
  const began = await store.authRpc("recover_begin", beginArguments);assert.equal(began.status, "revoked");
  assert.equal((await current(base, recovering.cookie)).status, 401);assert.equal((await current(secondBase, recovering.cookie)).status, 401);
  assert.equal((await forwardedPost(secondBase, "/api/auth/refresh", recovering.cookie, origin)).status, 401);
  assert.equal((await current(secondBase, unaffected.cookie)).status, 200);passed(activeCase);
  activeCase = "real recovery barrier rejects old authentication, wrong proof and stale finish operations";
  const blockedOpen = { p_sid: randomUUID(), p_secret: randomBytes(32).toString("hex"), p_state: beforeRecovery.sealed_state, p_expires_at: new Date(Date.now() + 60000).toISOString(), p_generation: await store.authenticationEpoch(), p_email_hash: recoveryEmailHash };
  assert.notEqual((await store.authRpc("open", blockedOpen, recovering.accessToken)).status, "active");
  const nextOperation = randomUUID();
  await store.authRpc("recover_begin", { ...beginArguments, p_operation_id: nextOperation });
  assert.equal((await store.authRpc("recover_finish", beginArguments)).status, "conflict");
  await assert.rejects(store.authRpc("recover_finish", { ...beginArguments, p_operation_id: nextOperation, p_proof: randomBytes(32).toString("hex") }));
  const beforeFinish = await store.authenticationEpoch();
  assert.equal((await store.authRpc("recover_finish", { ...beginArguments, p_operation_id: nextOperation })).status, "finished");
  assert.ok(await store.authenticationEpoch() > beforeFinish);
  assert.equal((await store.authRpc("open", { ...blockedOpen, p_generation: beforeFinish }, recovering.accessToken)).status, "stale_auth");
  assert.equal((await current(base, unaffected.cookie)).status, 200);
  assert.equal((await post("/api/auth/sign-out", {}, unaffected.cookie)).status, 200);passed(activeCase);
  assert.ok(!appOutput.includes(password)&&!appOutput.includes(cookieKey)&&!appOutput.includes(cookie)&&!appOutput.includes(newCookie));
  passed("Application logs do not contain test password, cookie key or session cookies");
  report.passed = true;
} catch (error) {
  report.failure = { step: activeCase, message: "Live authentication integration failed at this step; raw provider output, credentials and session material were withheld." };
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
  for (const disposableUid of [uid, secondUid].filter(Boolean)) {
    try {
      const owner = disposableUid.replaceAll("'", "''");
      cli(["db", "execute", "--sql", `DO $cleanup$ BEGIN IF to_regclass('eclipsay_data.profiles') IS NOT NULL THEN EXECUTE 'DELETE FROM eclipsay_data.profiles WHERE owner_id = $1' USING '${owner}'; END IF; END $cleanup$`]);
      cli(["db", "execute", "--sql", `DELETE FROM eclipsay_auth_private.sessions WHERE owner_id = '${owner}'`]);
      const deleted = cli(["user", "delete", disposableUid]);
      assert.equal(deleted.Data?.SuccessCount ?? deleted.SuccessCount, 1);assert.equal(deleted.Data?.FailedCount ?? deleted.FailedCount, 0);
      if (disposableUid === uid) report.testUserDeleted = true;else report.secondTestUserDeleted = true;
    } catch { report.cleanupFailure = "Only the uniquely created test UID could not be confirmed deleted.";report.passed = false;process.exitCode = 1; }
  }
  if (recoveryEmailHash) {
    try { cli(["db", "execute", "--sql", `DELETE FROM eclipsay_auth_private.recovery_barriers WHERE email_hash='${recoveryEmailHash}'`]); }
    catch { report.recoveryFixtureCleanupFailed = true;report.passed = false;process.exitCode = 1; }
  }
  for (const child of children) {
    try { await terminateOwnedProcess(child); }
    catch { report.processCleanupFailed = true;report.passed = false;process.exitCode = 1; }
  }
  const directory = path.join(root, "artifacts/g1");mkdirSync(directory, { recursive: true });
  try { report.sourceUnchanged = sourceSnapshot().sha256 === source.sha256; }
  catch { report.sourceUnchanged = false; }
  if (!report.sourceUnchanged) { report.passed = false;process.exitCode = 1; }
  writeFileSync(path.join(directory, "auth-live-source-manifest.json"), JSON.stringify(source, null, 2) + "\n");
  writeFileSync(path.join(directory, "auth-live.json"), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
}
