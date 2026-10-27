import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { assertIsolatedCheckout } from "./baseline/environment.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
assertIsolatedCheckout(root);
const savedEnv = { ...process.env };
const originalFetch = globalThis.fetch;
const server = await createServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true } });
const cases = [];
function passed(label) { cases.push(label); }
try {
  const settings = {
    CLOUDBASE_ENV_ID: "fresh-bird-d9gul4kvh7a8b733f",
    ECLIPSAY_APP_ORIGIN: "http://localhost:3210",
    ECLIPSAY_AUTH_COOKIE_SECRET: randomBytes(32).toString("hex"),
  };
  Object.assign(process.env, settings);
  const login = await server.ssrLoadModule("/app/api/auth/sign-in/route.ts");
  const logout = await server.ssrLoadModule("/app/api/auth/sign-out/route.ts");
  const me = await server.ssrLoadModule("/app/api/me/route.ts");
  const http = await server.ssrLoadModule("/lib/server/auth/http.ts");
  const tokens = new Map();
  let calls = 0;
  let mode = "normal";
  let counter = 0;
  const marker = "PRIVATE_PROVIDER_SENTINEL";
  globalThis.fetch = async (url, options) => {
    calls++;
    assert.ok(url.startsWith(`https://${settings.CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com/auth/v1/`));
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.ok(options.signal);
    if (mode === "network") throw new Error(marker);
    if (mode === "oversized") return new Response("x".repeat(65537));
    if (mode === "invalid-json") return new Response(marker);
    if (mode === "bad-success") return Response.json({ access_token: marker, expires_in: "7200" });
    if (mode === "outage") return Response.json({ error: marker, password: marker }, { status: 500 });
    if (mode === "denied") return Response.json({ error: "invalid_username_or_password", error_description: marker }, { status: 400 });
    if (url.endsWith("/signin")) {
      const token = `private-test-token-${++counter}`;
      const username = JSON.parse(options.body).username;
      tokens.set(token, { id: `uid-${username}`, revoked: false });
      return Response.json({ token_type: "Bearer", access_token: token, refresh_token: marker, expires_in: 7200 });
    }
    const headers = new Headers(options.headers);
    const token = headers.get("authorization")?.replace(/^Bearer /, "");
    const session = tokens.get(token);
    if (!session || session.revoked) return Response.json({ error: "invalid_token", error_description: marker }, { status: 401 });
    if (url.endsWith("/user/me")) return Response.json({ sub: session.id, name: "测试用户", status: "ACTIVE", private: marker });
    if (url.endsWith("/user/signout")) { session.revoked = true; return Response.json({}); }
    throw new Error("Unexpected provider endpoint");
  };
  function request(route, { body, origin = settings.ECLIPSAY_APP_ORIGIN, cookie, headers = {}, raw } = {}) {
    return new Request(settings.ECLIPSAY_APP_ORIGIN + route, {
      method: route === "/api/me" ? "GET" : "POST",
      headers: { ...(route !== "/api/me" ? { "Content-Type": "application/json", ...(origin !== undefined ? { Origin: origin } : {}) } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers },
      ...(route !== "/api/me" ? { body: raw ?? JSON.stringify(body ?? {}) } : {}),
    });
  }
  const valid = { username: "alpha", password: "dummy-password" };
  let response = await me.GET(request("/api/me", { headers: { "oai-authenticated-user-id": "forged", Authorization: "Bearer forged" } }));
  assert.equal(response.status, 401);assert.equal(calls, 0);passed("No cookie or forged identity headers cannot authenticate");

  for (const origin of ["https://attacker.example", "null", ""]) {
    const before = calls;
    response = await login.POST(request("/api/auth/sign-in", { body: valid, origin, headers: { "x-forwarded-host": "localhost:3210", "x-forwarded-proto": "http" } }));
    assert.equal(response.status, 403);assert.equal(calls, before);
  }
  passed("Foreign/null/missing origin rejects login before provider call");
  response = await login.POST(request("/api/auth/sign-in", { body: valid, headers: { "sec-fetch-site": "cross-site" } }));
  assert.equal(response.status, 403);passed("Cross-site Fetch Metadata rejected");
  for (const raw of ["null", "[]", "{", '{"username":42,"password":"x"}', '{"username":"x","password":"x","ownerId":"b"}']) {
    response = await login.POST(request("/api/auth/sign-in", { raw }));assert.equal(response.status, 400);
  }
  response = await login.POST(request("/api/auth/sign-in", { body: valid, headers: { "Content-Type": "text/plain" } }));assert.equal(response.status, 415);
  response = await login.POST(request("/api/auth/sign-in", { raw: "x".repeat(8193) }));assert.equal(response.status, 413);
  passed("Malformed bodies, extra identity fields, media type and streaming size bounded");

  delete process.env.ECLIPSAY_AUTH_COOKIE_SECRET;
  response = await login.POST(request("/api/auth/sign-in", { body: valid }));assert.equal(response.status, 503);
  Object.assign(process.env, settings);passed("Missing cookie secret fails closed");
  process.env.ECLIPSAY_APP_ORIGIN = "http://public.example";
  response = await me.GET(request("/api/me"));assert.equal(response.status, 503);
  Object.assign(process.env, settings);passed("Insecure public origin refused");

  mode = "denied";
  response = await login.POST(request("/api/auth/sign-in", { body: valid }));assert.equal(response.status, 401);assert.equal(response.headers.get("set-cookie"), null);
  assert.ok(!(await response.text()).includes(marker));passed("Invalid credentials return safe 401 without cookie");
  for (const [failureMode, status] of [["outage", 502], ["network", 503], ["invalid-json", 502], ["oversized", 502], ["bad-success", 502]]) {
    mode = failureMode;
    response = await login.POST(request("/api/auth/sign-in", { body: valid }));assert.equal(response.status, status);
    assert.equal(response.headers.get("set-cookie"), null);assert.ok(!(await response.text()).includes(marker));
  }
  passed("Provider outage/network/malformed/oversized/invalid-success fails without secrets or session");
  mode = "normal";
  response = await login.POST(request("/api/auth/sign-in", { body: valid }));assert.equal(response.status, 200);
  const cookie = response.headers.get("set-cookie").split(";", 1)[0];
  assert.match(response.headers.get("set-cookie"), /HttpOnly/);assert.match(response.headers.get("set-cookie"), /SameSite=Strict/);assert.match(response.headers.get("set-cookie"), /Max-Age=900/);
  const payload = await response.json();assert.equal(payload.data.user.id, "uid-alpha");
  assert.ok(!JSON.stringify(payload).includes("test-token")&&!JSON.stringify(payload).includes(marker));
  assert.ok(!cookie.includes("test-token"));assert.match(response.headers.get("cache-control"), /no-store/);
  passed("Authenticated login returns provider identity and encrypted HttpOnly bounded session");
  response = await me.GET(request("/api/me", { cookie, headers: { "oai-authenticated-user-id": "attacker" } }));assert.equal(response.status, 200);assert.equal((await response.json()).data.id, "uid-alpha");passed("Current user is revalidated at provider and has whitelisted fields");
  const before = calls;
  for (const candidate of ["eclipsay_session=garbage", cookie.slice(0, -3) + "abc", `${cookie}; ${cookie}`]) {
    response = await me.GET(request("/api/me", { cookie: candidate }));assert.equal(response.status, 401);
  }
  assert.equal(calls, before);passed("Malformed, tampered and duplicate cookies fail before provider request");
  process.env.ECLIPSAY_AUTH_COOKIE_SECRET = randomBytes(32).toString("hex");
  response = await me.GET(request("/api/me", { cookie }));assert.equal(response.status, 401);
  Object.assign(process.env, settings);passed("Cookie cannot be replayed with a different deployment key");
  const oldNow = Date.now;
  try { Date.now = () => oldNow() + 901000;response = await me.GET(request("/api/me", { cookie }));assert.equal(response.status, 401); }
  finally { Date.now = oldNow; }
  passed("Expired application session fails closed");
  response = await logout.POST(request("/api/auth/sign-out", { cookie, origin: "https://attacker.example" }));assert.equal(response.status, 403);
  mode = "outage";
  response = await logout.POST(request("/api/auth/sign-out", { cookie }));assert.equal(response.status, 502);assert.equal(response.headers.get("set-cookie"), null);
  mode = "normal";passed("Foreign logout denied; provider outage never claims successful revocation");
  response = await logout.POST(request("/api/auth/sign-out", { cookie }));assert.equal(response.status, 200);assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
  response = await me.GET(request("/api/me", { cookie }));assert.equal(response.status, 401);
  response = await logout.POST(request("/api/auth/sign-out", { cookie }));assert.equal(response.status, 200);
  response = await logout.POST(request("/api/auth/sign-out"));assert.equal(response.status, 200);passed("Provider revocation rejects old-cookie replay and logout is idempotent");
  process.env.ECLIPSAY_APP_ORIGIN = "https://app.example";
  const secureCookie = http.sessionCookie("test-token", "12345678-1234-1234-1234-123456789012", 10).header;
  assert.match(secureCookie, /^__Host-eclipsay_session=/);assert.match(secureCookie, /; Secure/);assert.ok(!secureCookie.includes("Domain="));
  assert.throws(() => http.sessionCookie("x".repeat(4096), "12345678-1234-1234-1234-123456789012", 10));
  Object.assign(process.env, settings);passed("HTTPS uses host-only secure cookie; oversized provider token rejected");
  response = await login.POST(request("/api/auth/sign-in", { body: valid }));assert.equal(response.status, 200);
  const freshCookie = response.headers.get("set-cookie").split(";", 1)[0];assert.notEqual(freshCookie, cookie);
  passed("New successful login replaces previous session material");
  let limited = false;
  for (let attempt = 0; attempt < 4; attempt++) {
    response = await login.POST(request("/api/auth/sign-in", { body: valid }));
    if (response.status === 429) { limited = true; break; }
    assert.equal(response.status, 200);
  }
  assert.ok(limited);passed("Login has an additional finite instance-level attempt limit");
  const report = {
    generatedAt: new Date().toISOString(),
    commit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim(),
    dirty: Boolean(spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim()),
    passed: true, cases: cases.length, checks: cases,
    boundary: "Offline provider simulation; real user and cross-instance revocation require check:auth:live.",
  };
  mkdirSync(new URL("../artifacts/g1/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../artifacts/g1/auth-offline.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  globalThis.fetch = originalFetch;
  for (const key of ["CLOUDBASE_ENV_ID", "ECLIPSAY_APP_ORIGIN", "ECLIPSAY_AUTH_COOKIE_SECRET"]) {
    if (savedEnv[key] === undefined) delete process.env[key];else process.env[key] = savedEnv[key];
  }
  await server.close();
}
