import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { assertIsolatedCheckout, baselineEnvironment } from "./baseline/environment.mjs";
import { terminateOwnedProcess } from "./baseline/processes.mjs";

// Authorized test-only integration: creates one synthetic user and deletes only
// the UID returned by that creation. Never sends email or calls model/speech APIs.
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
};
const children = [];
let uid;
let activeCase = "preparation";
let appOutput = "";
const password = randomBytes(12).toString("hex") + "-Aa9!";
const cookieKey = randomBytes(32).toString("hex");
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
    cwd: root, env: { ...baselineEnvironment(), CLOUDBASE_ENV_ID: envId, ECLIPSAY_APP_ORIGIN: origin, ECLIPSAY_AUTH_COOKIE_SECRET: cookieKey },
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
  let response = await post("/api/auth/sign-in", { username, password: password + "wrong" });assert.equal(response.status, 401);assert.equal(response.headers.get("set-cookie"), null);passed(activeCase);
  activeCase = "complete real password login and protect session material";
  response = await post("/api/auth/sign-in", { username, password });assert.equal(response.status, 200);
  const payload = await response.json();assert.equal(payload.data.user.id, uid);
  const serialized = JSON.stringify(payload);assert.ok(!serialized.includes(password)&&!serialized.includes("access_token")&&!serialized.includes("refresh_token"));
  const cookieHeader = response.headers.get("set-cookie");assert.ok(cookieHeader && cookieHeader.length < 4096);
  assert.match(cookieHeader, /HttpOnly/);assert.match(cookieHeader, /SameSite=Strict/);assert.match(cookieHeader, /Max-Age=900/);assert.match(response.headers.get("cache-control"), /no-store/);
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
  assert.ok(!appOutput.includes(password)&&!appOutput.includes(cookieKey)&&!appOutput.includes(cookie)&&!appOutput.includes(newCookie));
  passed("Application logs do not contain test password, cookie key or session cookies");
  report.passed = true;
} catch {
  report.failure = { step: activeCase, message: "Live authentication integration failed at this step; raw provider output, credentials and session material were withheld." };
  process.exitCode = 1;
} finally {
  if (uid) {
    try {
      const deleted = cli(["user", "delete", uid]);
      assert.equal(deleted.Data?.SuccessCount ?? deleted.SuccessCount, 1);assert.equal(deleted.Data?.FailedCount ?? deleted.FailedCount, 0);
      report.testUserDeleted = true;
    } catch { report.cleanupFailure = "Only the uniquely created test UID could not be confirmed deleted.";report.passed = false;process.exitCode = 1; }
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
