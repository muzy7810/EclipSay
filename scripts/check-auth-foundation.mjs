import assert from "node:assert/strict";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { assertIsolatedCheckout } from "./baseline/environment.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
assertIsolatedCheckout(root);
const savedEnv = { ...process.env };
const originalFetch = globalThis.fetch;
const server = await createServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true, hmr: false, watch: { ignored: ["**/artifacts/**", "**/.next*/**"] } } });
const cases = [];
const marker = "PRIVATE_PROVIDER_SENTINEL";
const password = "SyntheticPassword-123";
function passed(label) { cases.push(label); }
function deferred() { let resolve; const promise = new Promise((done) => { resolve = done; }); return { promise, resolve }; }
try {
  const settings = {
    CLOUDBASE_ENV_ID: "fresh-bird-d9gul4kvh7a8b733f",
    CLOUDBASE_PUBLISHABLE_KEY: "offline." + Buffer.from(JSON.stringify({ role: "anon" })).toString("base64url") + ".signature",
    ECLIPSAY_APP_ORIGIN: "http://localhost:3210",
    ECLIPSAY_AUTH_COOKIE_SECRET: randomBytes(32).toString("hex"),
  };
  Object.assign(process.env, settings);
  const routes = {};
  for (const route of ["sign-in", "sign-out", "verification", "sign-up", "recover", "captcha", "captcha/verify", "refresh"]) {
    routes[route] = await server.ssrLoadModule(`/app/api/auth/${route}/route.ts`);
  }
  const me = await server.ssrLoadModule("/app/api/me/route.ts");
  const avatar = await server.ssrLoadModule("/app/api/me/avatar/route.ts");
  const training = await server.ssrLoadModule("/lib/server/training.ts");
  let trainingRows=[];
  const http = await server.ssrLoadModule("/lib/server/auth/http.ts");
  const store = await server.ssrLoadModule("/lib/server/auth/session-store.ts");
  const { validatedPassword } = await server.ssrLoadModule("/lib/server/auth/verification.ts");
  for (const value of ["Abcdef12", "abcDEF12", "abc123!@", "A1!bcdef", "Abcdef1!", "aA123456"]) assert.equal(validatedPassword(value), value);
  for (const value of [undefined, 12345678, "", "1234567", "abcdefgh", "ABCDEFGH", "12345678", "12345678a", "!!!!!!!!!", "!Abc1234", "abc12345", "a".repeat(33)]) assert.throws(() => validatedPassword(value));
  passed("Password validation matches the provider length, first-character and three-category rules");
  const rows = new Map();
  const tokens = new Map();
  const refreshTokens = new Map();
  const verifications = new Map();
  const verifiedEmails = new Map();
  const captchas = new Map();
  const users = new Map();
  const profiles = new Map();
  const recoveryBarriers = new Map();
  let generation = 1;
  let mode = "normal";
  let rpcMode = "normal";
  let counter = 0;
  let requestCounter = 0;
  let supplierRefreshes = 0;
  let providerCalls = 0;
  let rpcCalls = 0;
  let refreshHook;
  const endpointCalls = new Map();
  const digest = (value) => createHash("sha256").update(value).digest("hex");
  const recoveryProofHash = digest(createHmac("sha256", Buffer.from(settings.ECLIPSAY_AUTH_COOKIE_SECRET, "hex")).update("eclipsay-recovery-capability-v1").digest("hex"));
  const invalidToken = () => Response.json({ error: "invalid_token", error_description: marker }, { status: 401 });
  function issue(user, deviceId) {
    const token = `private-access-${++counter}`;
    const refreshToken = `private-refresh-${counter}`;
    const state = { id: user.id, email: user.email, deviceId, revoked: false, refreshToken };
    tokens.set(token, state);refreshTokens.set(refreshToken, { ...state, used: false });
    return { token_type: "Bearer", access_token: token, refresh_token: refreshToken, expires_in: 7200 };
  }
  function userFor(username) {
    if (!users.has(username)) users.set(username, { id: `uid-${username}`, email: username.includes("@") ? username : undefined, password });
    return users.get(username);
  }
  function revoke(row, status = "revoked") {
    row.status = status;row.sealed_state = "";row.version++;row.lease_id = null;row.lease_until = null;
  }
  function rowResult(row, status = row.status) {
    return { status, owner_id: row.owner_id, version: row.version, expires_at: row.expires_at, lease_until: row.lease_until,
      ...(["active", "refreshing"].includes(row.status) ? { sealed_state: row.sealed_state } : {}) };
  }
  function matchingRow(body) {
    const row = rows.get(body.p_sid);
    return row && row.secret_hash === digest(body.p_secret ?? "") ? row : null;
  }
  // This is an explicit in-memory substitute for the public RPC CONTRACT in
  // 001_auth_sessions.sql. It is not PostgreSQL, SQL/RLS or a live-service test.
  function simulateRpc(name, body, bearer) {
    const auth = tokens.get(bearer);
    if (bearer !== settings.CLOUDBASE_PUBLISHABLE_KEY && (!auth || auth.revoked)) return invalidToken();
    if (name === "epoch") return Response.json({ generation });
    if (name === "open") {
      if (!auth || auth.revoked) return invalidToken();
      if (body.p_generation !== generation) return Response.json({ status: "stale_auth" });
      if (body.p_email_hash && recoveryBarriers.get(body.p_email_hash)?.blockedUntil > Date.now()) return Response.json({ status: "recovering" });
      if (rows.has(body.p_sid)) return Response.json({ status: "conflict" });
      assert.match(body.p_sid, /^[a-f0-9-]{36}$/);assert.match(body.p_secret, /^[a-f0-9]{64}$/);
      assert.ok(!body.p_state.includes("private-access") && !body.p_state.includes("private-refresh"));
      const row = { sid: body.p_sid, secret_hash: digest(body.p_secret), owner_id: auth.id, owner_email_hash: body.p_email_hash,
        sealed_state: body.p_state, expires_at: body.p_expires_at, version: 1, status: "active", lease_id: null, lease_until: null };
      rows.set(row.sid, row);return Response.json(rowResult(row));
    }
    if (name === "revoke_all") {
      if (!auth || auth.revoked) return invalidToken();
      generation++;
      for (const row of rows.values()) if (row.owner_id === auth.id && !["revoked", "reauth"].includes(row.status)) revoke(row);
      return Response.json({ status: "revoked", generation });
    }
    if (name === "recover_begin" || name === "recover_finish") {
      if (!/^[a-f0-9]{64}$/.test(body.p_email_hash ?? "") || !/^[a-f0-9]{64}$/.test(body.p_proof ?? "")
        || digest(body.p_proof) !== recoveryProofHash || !/^[a-f0-9-]{36}$/.test(body.p_operation_id ?? "")) {
        return Response.json({ message: marker }, { status: 403 });
      }
      generation++;
      if (name === "recover_begin") {
        recoveryBarriers.set(body.p_email_hash, { operationId: body.p_operation_id, blockedUntil: Date.now() + 300000 });
        for (const row of rows.values()) if (row.owner_email_hash === body.p_email_hash && !["revoked", "reauth"].includes(row.status)) revoke(row);
        return Response.json({ status: "revoked", generation });
      }
      const barrier = recoveryBarriers.get(body.p_email_hash);
      if (!barrier || barrier.operationId !== body.p_operation_id) return Response.json({ status: "conflict" });
      barrier.blockedUntil = Date.now();return Response.json({ status: "finished", generation });
    }
    const row = matchingRow(body);
    if (name === "revoke") {
      if (row && !["revoked", "reauth"].includes(row.status)) revoke(row);
      return Response.json({ status: "revoked" });
    }
    if (!row) return Response.json({ status: "missing" });
    if (Date.parse(row.expires_at) <= Date.now()) { if (!["revoked", "reauth"].includes(row.status)) revoke(row);return Response.json({ status: "expired" }); }
    if (row.status === "refreshing" && Date.parse(row.lease_until) <= Date.now()) revoke(row, "reauth");
    if (name === "read") return Response.json(rowResult(row));
    if (["revoked", "reauth"].includes(row.status)) return Response.json(rowResult(row));
    if (name === "claim") {
      if (row.status === "refreshing") return Response.json(rowResult(row, "busy"));
      if (row.version > body.p_version) return Response.json(rowResult(row, "cached"));
      if (row.version !== body.p_version) return Response.json({ status: "conflict" });
      row.status = "refreshing";row.lease_id = body.p_lease_id;row.lease_until = new Date(Date.now() + 45000).toISOString();
      return Response.json({ ...rowResult(row, "claimed"), lease_id: row.lease_id });
    }
    if (name === "finish") {
      if (row.status !== "refreshing" || row.version !== body.p_version || row.lease_id !== body.p_lease_id) return Response.json({ status: "conflict" });
      row.sealed_state = body.p_state;row.status = "active";row.version++;row.lease_id = null;row.lease_until = null;
      return Response.json(rowResult(row));
    }
    throw new Error(`Unexpected simulated RPC: ${name}`);
  }
  globalThis.fetch = async (url, options) => {
    const target = new URL(url);
    assert.equal(target.origin, `https://${settings.CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com`);
    assert.equal(options.cache, "no-store");assert.equal(options.redirect, "error");assert.ok(options.signal);
    const headers = new Headers(options.headers);
    const bearer = headers.get("authorization")?.replace(/^Bearer /, "");
    const body = options.body ? JSON.parse(options.body) : undefined;
    endpointCalls.set(target.pathname, (endpointCalls.get(target.pathname) ?? 0) + 1);
    if (target.pathname === "/v1/rdb/rest/rpc/eclipsay_data_profile_ensure") {
      // Profile RPC is also an explicit offline substitute, not a live SQL test.
      rpcCalls++;assert.equal(options.method, "POST");
      const user = tokens.get(bearer);if (!user || user.revoked) return invalidToken();
      if (!profiles.has(user.id)) {
        const timestamp = new Date().toISOString();
        profiles.set(user.id, { id: user.id, displayName: body.p_display_name, leaderboardOptIn: false,
          version: 1, createdAt: timestamp, updatedAt: timestamp });
      }
      return Response.json({ status: "ok", data: { ...profiles.get(user.id), private: marker } });
    }
    if(target.pathname.endsWith("eclipsay_training_action")){
      const user=tokens.get(bearer);if(!user||user.revoked)return invalidToken();
      assert.equal(body.p_action,"list");return Response.json({status:"ok",data:{items:trainingRows,nextCursor:{beforeCreatedAt:"2026-11-07T00:00:00Z",beforeId:"00000000-0000-4000-8000-000000000001"}}});
    }
    if (["eclipsay_data_profile_patch","eclipsay_data_avatar_get","eclipsay_data_avatar_patch"].some(name=>target.pathname.endsWith(name))) {
      const user=tokens.get(bearer);if(!user||user.revoked)return invalidToken();
      if(mode==="profile-outage")return Response.json({}, {status:503});
      const profile=profiles.get(user.id);if(!profile)return Response.json({status:"missing"});
      if(!target.pathname.endsWith("avatar_get")){
        if(profile.version!==body.p_expected_version)return Response.json({status:"conflict"});
        if(body.p_display_name!==undefined)profile.displayName=body.p_display_name;
        if(body.p_avatar!==undefined)profile.avatarData=body.p_avatar;
        profile.version++;
      }
      return Response.json({status:"ok",data:target.pathname.includes("avatar_")?{avatarData:profile.avatarData||"",version:profile.version}:profile});
    }
    if (target.pathname.startsWith("/v1/rdb/rest/rpc/eclipsay_auth_")) {
      rpcCalls++;assert.equal(options.method, "POST");
      if (rpcMode === "outage") return Response.json({ message: marker }, { status: 503 });
      if (rpcMode === "network") throw new Error(marker);
      return simulateRpc(target.pathname.split("eclipsay_auth_")[1], body, bearer);
    }
    assert.ok(target.pathname.startsWith("/auth/v1/"));providerCalls++;
    if (mode === "network") throw new Error(marker);
    if (mode === "invalid-argument") return Response.json({ error: "INVALID_ARGUMENT", error_description: marker }, { status: 400 });
    if (mode === "oversized") return new Response("x".repeat(65537));
    if (mode === "invalid-json") return new Response(marker);
    if (mode === "bad-success") return Response.json({ access_token: marker, expires_in: "7200" });
    if (mode === "outage") return Response.json({ error: marker, password: marker }, { status: 500 });
    if (mode === "not-configured") return Response.json({ error: "unimplemented", error_description: marker }, { status: 501 });
    if (mode === "denied") return Response.json({ error: "invalid_username_or_password", error_description: marker }, { status: 400 });
    if (mode === "captcha-required") return Response.json({ error: "captcha_required", error_description: marker }, { status: 400 });
    const deviceId = headers.get("x-device-id");
    if (target.pathname === "/auth/v1/signin") {
      assert.equal(bearer, undefined);const user = userFor(body.username);
      if (body.password !== user.password) return Response.json({ error: "invalid_username_or_password" }, { status: 400 });
      return Response.json(issue(user, deviceId));
    }
    if (target.pathname === "/auth/v1/verification") {
      assert.equal(bearer, undefined);
      assert.ok(["email", "recovery"].includes(body.usage));assert.equal(body.target, body.usage === "email" ? "ANY" : "USER");
      if (body.target === "USER" && !users.has(body.email)) return Response.json({ error: "user_not_found" }, { status: 400 });
      const id = `private-verification-${++counter}`;
      verifications.set(id, { email: body.email, usage: body.usage, deviceId, used: false, expiresAt: Date.now() + 600000 });
      return Response.json({ verification_id: id, expires_in: 600, is_user: users.has(body.email) });
    }
    if (target.pathname === "/auth/v1/verification/verify") {
      const flow = verifications.get(body.verification_id);
      if (!flow || flow.deviceId !== deviceId || flow.used || flow.expiresAt <= Date.now() || body.verification_code !== "123456") return Response.json({ error: "invalid_verification_code" }, { status: 400 });
      flow.used = true;const token = `private-verified-${++counter}`;verifiedEmails.set(token, { ...flow, used: false });
      return Response.json({ verification_token: token, expires_in: 600 });
    }
    if (["/auth/v1/signup", "/auth/v1/reset"].includes(target.pathname)) {
      if (mode === "reset-network-before" && target.pathname === "/auth/v1/reset") throw new Error(marker);
      const flow = verifiedEmails.get(body.verification_token);
      const usage = target.pathname.endsWith("signup") ? "email" : "recovery";
      if (!flow || flow.used || flow.email !== body.email || flow.usage !== usage || flow.deviceId !== deviceId) return Response.json({ error: "invalid_verification_token" }, { status: 400 });
      flow.used = true;
      if (usage === "email") {
        if (users.has(body.email)) return Response.json({ error: "already_exists" }, { status: 400 });
        const user = { id: `uid-${body.email}`, email: body.email, password: body.password };users.set(body.email, user);return Response.json(issue(user, deviceId));
      }
      users.get(body.email).password = body.new_password;
      if (mode === "reset-network-after") throw new Error(marker);
      return Response.json({});
    }
    if (target.pathname === "/auth/v1/captcha/data") {
      const token = `private-captcha-${++counter}`;captchas.set(token, { deviceId, used: false });
      return Response.json({ data: "data:image/gif;base64,R0lGODlh", type: "image", token, expires_in: 300 });
    }
    if (target.pathname === "/auth/v1/captcha/data/verify") {
      const challenge = captchas.get(body.token);
      if (!challenge || challenge.used || challenge.deviceId !== deviceId || body.key !== "AB12") return Response.json({ error: "invalid_captcha" }, { status: 400 });
      challenge.used = true;return Response.json({ captcha_token: `private-captcha-verified-${++counter}`, expires_in: 300 });
    }
    if (target.pathname === "/auth/v1/token") {
      supplierRefreshes++;assert.equal(bearer, undefined);assert.equal(body.grant_type, "refresh_token");
      const old = refreshTokens.get(body.refresh_token);
      if (!old || old.used || old.revoked || old.deviceId !== deviceId) return Response.json({ error: "invalid_grant" }, { status: 400 });
      old.used = true;const result = issue(old, deviceId);if (refreshHook) await refreshHook(result);return Response.json(result);
    }
    const session = tokens.get(bearer);
    if (!session || session.revoked) return invalidToken();
    if (target.pathname === "/auth/v1/user/me") return Response.json({ sub: session.id, name: "测试用户", ...(session.email ? { email: session.email } : {}), status: "ACTIVE", private: marker });
    if (target.pathname === "/auth/v1/user/signout") { session.revoked = true;refreshTokens.get(session.refreshToken).revoked = true;return Response.json({}); }
    if (target.pathname === "/auth/v1/user/revoke/all") {
      assert.equal(options.method, "DELETE");
      for (const token of tokens.values()) if (token.id === session.id) token.revoked = true;
      for (const token of refreshTokens.values()) if (token.id === session.id) token.revoked = true;
      return Response.json({});
    }
    throw new Error(`Unexpected simulated provider endpoint: ${target.pathname}`);
  };
  function request(route, { body, origin = settings.ECLIPSAY_APP_ORIGIN, cookie, headers = {}, raw, client } = {}) {
    const get = route === "/api/me";
    return new Request(settings.ECLIPSAY_APP_ORIGIN + route, {
      method: get ? "GET" : "POST",
      headers: { ...(!get ? { "Content-Type": "application/json", ...(origin === null ? {} : { Origin: origin }) } : {}),
        "x-forwarded-for": client ?? `192.0.2.${++requestCounter}`, ...(cookie ? { Cookie: cookie } : {}), ...headers },
      ...(!get ? { body: raw ?? JSON.stringify(body ?? {}) } : {}),
    });
  }
  async function post(route, options = {}) { return routes[route].POST(request(`/api/auth/${route}`, options)); }
  function cookieOf(response, suffix = "session") {
    const entries = response.headers.getSetCookie();
    const header = entries.find((value) => value.startsWith(`eclipsay_${suffix}=`) || value.startsWith(`__Host-eclipsay_${suffix}=`));
    assert.ok(header, `Expected ${suffix} cookie`);return header.split(";", 1)[0];
  }
  function noNewSession(response) {
    const writes = response.headers.getSetCookie();
    assert.ok(writes.every((value) => !/^(?:__Host-)?eclipsay_session=/.test(value) || /; Max-Age=0(?:;|$)/.test(value)), "Failures must never establish an application session");
  }
  function clearsCaptcha(response) {
    assert.ok(response.headers.getSetCookie().some((value) => /^(?:__Host-)?eclipsay_captcha=;/.test(value) && /; Max-Age=0(?:;|$)/.test(value)));
    noNewSession(response);
  }
  function noSecrets(value) { assert.ok(!/PRIVATE_PROVIDER_SENTINEL|private-(access|refresh|verification|verified|captcha)/.test(typeof value === "string" ? value : JSON.stringify(value))); }
  const valid = { username: "alpha", password };
  async function loginCookie(username = "alpha") { const response = await post("sign-in", { body: { username, password: userFor(username).password } });assert.equal(response.status, 200);return cookieOf(response); }
  function stateFor(cookie) {
    const cap = http.readAuthCookie(request("/api/me", { cookie }), "session-v2", "session");
    const row = rows.get(cap.sid);const state = http.openAuthValue(row.sealed_state, `db-session:${cap.sid}:${row.owner_id}`);return { cap, row, state };
  }
  function expireAccess(cookie) { const value = stateFor(cookie);value.state.accessExpiresAt = Date.now() - 1;value.row.sealed_state = http.sealAuthValue(value.state, `db-session:${value.cap.sid}:${value.row.owner_id}`);return value; }
  async function verificationCookie(email, purpose = "register") { const response = await post("verification", { body: { email, purpose } });assert.equal(response.status, 200);noSecrets(await response.json());return cookieOf(response, "verification"); }

  let response = await me.GET(request("/api/me", { headers: { "oai-authenticated-user-id": "forged", Authorization: "Bearer forged" } }));
  assert.equal(response.status, 401);assert.equal(providerCalls + rpcCalls, 0);passed("No cookie and forged identity headers cannot authenticate");
  for (const origin of ["https://attacker.example", "null", null]) {
    const before = providerCalls + rpcCalls;response = await post("sign-in", { body: valid, origin, headers: { "x-forwarded-host": "localhost:3210", "x-forwarded-proto": "http" } });
    assert.equal(response.status, 403);assert.equal(providerCalls + rpcCalls, before);
  }
  response = await post("sign-in", { body: valid, headers: { "sec-fetch-site": "cross-site" } });assert.equal(response.status, 403);passed("Foreign/null/missing origin and cross-site Fetch Metadata fail before network");
  for (const raw of ["null", "[]", "{", '{"username":42,"password":"x"}', '{"username":"x","password":"x","ownerId":"b"}']) { response = await post("sign-in", { raw });assert.equal(response.status, 400); }
  response = await post("sign-in", { body: valid, headers: { "Content-Type": "text/plain" } });assert.equal(response.status, 415);
  response = await post("sign-in", { raw: "x".repeat(8193) });assert.equal(response.status, 413);passed("Malformed bodies, extra identities, media type and streaming size are bounded");
  delete process.env.ECLIPSAY_AUTH_COOKIE_SECRET;response = await post("sign-in", { body: valid });assert.equal(response.status, 503);Object.assign(process.env, settings);
  process.env.ECLIPSAY_APP_ORIGIN = "http://public.example";response = await me.GET(request("/api/me"));assert.equal(response.status, 503);Object.assign(process.env, settings);passed("Missing cookie key and insecure public origin fail closed");
  mode = "denied";response = await post("sign-in", { body: valid });assert.equal(response.status, 401);clearsCaptcha(response);noSecrets(await response.text());
  for (const [failure, status] of [["outage", 502], ["network", 503], ["invalid-json", 502], ["oversized", 502], ["bad-success", 502], ["not-configured", 503]]) {
    mode = failure;response = await post("sign-in", { body: valid });assert.equal(response.status, status);noNewSession(response);noSecrets(await response.text());
  }
  mode = "captcha-required";response = await post("sign-in", { body: valid });assert.equal(response.status, 429);clearsCaptcha(response);assert.equal((await response.json()).error.code, "AUTH_CAPTCHA_REQUIRED");
  mode = "normal";passed("Credentials, provider failures and captcha requirements return safe distinct errors without sessions");
  response = await post("sign-in", { body: valid });assert.equal(response.status, 200);const cookie = cookieOf(response);const header = response.headers.getSetCookie()[0];
  assert.match(header, /HttpOnly/);assert.match(header, /SameSite=Strict/);assert.match(header, /Max-Age=28800/);assert.match(response.headers.get("cache-control"), /no-store/);
  const payload = await response.json();assert.equal(payload.data.user.id, "uid-alpha");noSecrets(payload);noSecrets(cookie);
  const initial = stateFor(cookie);assert.deepEqual(Object.keys(initial.cap).sort(), ["expiresAt", "secret", "sid"]);assert.ok(!("accessToken" in initial.cap));passed("Login keeps tokens in sealed shared state and issues only an encrypted capability cookie");
  response = await me.GET(request("/api/me", { cookie, headers: { "oai-authenticated-user-id": "attacker" } }));assert.equal(response.status, 200);assert.deepEqual((await response.json()).data, profiles.get("uid-alpha"));passed("Current user is revalidated and its persisted profile has only allowed fields");
  const beforeMalformed = providerCalls + rpcCalls;
  const oldCookie = http.sessionCookie("old-private-token", "12345678-1234-1234-1234-123456789012", 900).header.split(";", 1)[0];
  for (const candidate of ["eclipsay_session=garbage", cookie.slice(0, -3) + "abc", `${cookie}; ${cookie}`, oldCookie]) { response = await me.GET(request("/api/me", { cookie: candidate }));assert.equal(response.status, 401); }
  assert.equal(providerCalls + rpcCalls, beforeMalformed);passed("Malformed, duplicate, tampered and legacy token-only cookies fail before network");
  process.env.ECLIPSAY_AUTH_COOKIE_SECRET = randomBytes(32).toString("hex");response = await me.GET(request("/api/me", { cookie }));assert.equal(response.status, 401);Object.assign(process.env, settings);
  process.env.ECLIPSAY_APP_ORIGIN = "https://different.example";response = await me.GET(request("/api/me", { cookie }));assert.equal(response.status, 401);Object.assign(process.env, settings);passed("Capability cannot be replayed with a different key or application origin");
  const oldNow = Date.now;
  try { Date.now = () => oldNow() + 28801000;response = await me.GET(request("/api/me", { cookie }));assert.equal(response.status, 401); }
  finally { Date.now = oldNow; }passed("Expired application capability cannot access shared state");
  for (const failure of ["outage", "network"]) {
    rpcMode = failure;response = await me.GET(request("/api/me", { cookie }));assert.equal(response.status, 503);noSecrets(await response.text());
    response = await post("sign-in", { body: valid });assert.equal(response.status, 503);
  }
  rpcMode = "normal";delete process.env.CLOUDBASE_PUBLISHABLE_KEY;response = await me.GET(request("/api/me", { cookie }));assert.equal(response.status, 503);
  const beforeWrongRole = rpcCalls;
  process.env.CLOUDBASE_PUBLISHABLE_KEY = "offline." + Buffer.from(JSON.stringify({ role: "service_role" })).toString("base64url") + ".signature";
  response = await me.GET(request("/api/me", { cookie }));assert.equal(response.status, 503);assert.equal(rpcCalls, beforeWrongRole);
  Object.assign(process.env, settings);passed("Unavailable database, missing key or administrative runtime key fails closed with no in-memory fallback");
  const foreign = await loginCookie("beta");assert.notEqual(stateFor(foreign).row.owner_id, initial.row.owner_id);
  const wrongCapability = http.authCookie({ sid: initial.cap.sid, secret: stateFor(foreign).cap.secret }, "session-v2", "session", 28800).header.split(";", 1)[0];
  response = await me.GET(request("/api/me", { cookie: wrongCapability }));assert.equal(response.status, 401);passed("Another session secret cannot read an existing capability");

  for (const body of [{ email: "invalid", purpose: "register" }, { email: "new@example.test", purpose: "signup" }, { email: "new@example.test", purpose: "register", userId: "forged" }]) {
    const before = providerCalls;response = await post("verification", { body });assert.equal(response.status, 400);assert.equal(providerCalls, before);
  }
  const registerFlow = await verificationCookie("new@example.test");
  response = await post("verification", { cookie: registerFlow, body: { email: "other@example.test", purpose: "recover" } });assert.equal(response.status, 429);passed("Email/purpose validation, extra fields and resend cooldown apply before sending");
  const codeBody = { code: "123456", password };
  const beforeBinding = providerCalls;
  for (const body of [{ ...codeBody, email: "attacker@example.test" }, { ...codeBody, purpose: "recover" }, { ...codeBody, verificationToken: "forged" }]) {
    response = await post("sign-up", { cookie: registerFlow, body });assert.equal(response.status, 400);
  }
  response = await post("recover", { cookie: registerFlow, body: codeBody });assert.equal(response.status, 400);assert.equal(providerCalls, beforeBinding);
  const expiredFlow = http.authCookie({ email: "new@example.test", purpose: "register", deviceId: initial.state.deviceId, verificationId: "private-expired", sentAt: Date.now() - 601000 }, "email-flow-v1", "verification", -1).header.split(";", 1)[0];
  response = await post("sign-up", { cookie: expiredFlow, body: codeBody });assert.equal(response.status, 400);assert.equal(providerCalls, beforeBinding);passed("Signup/recovery cannot swap email, purpose, supplied verification tokens or expired flow cookies");
  response = await post("sign-up", { cookie: registerFlow, body: { ...codeBody, code: "000000" } });assert.equal(response.status, 400);
  const beforeNickname=providerCalls;
  for(const nickname of ["","EclipSay用户","mail@example.test","138 1234 5678",42]){response=await post("sign-up",{cookie:registerFlow,body:{...codeBody,nickname}});assert.equal(response.status,400);}
  assert.equal(providerCalls,beforeNickname);passed("Invalid registration nickname is rejected before consuming verification code or creating an account");
  response = await post("sign-up", { cookie: registerFlow, body: {...codeBody,nickname:"新练习者"} });assert.equal(response.status, 200);const newUserCookie = cookieOf(response);const registered=await response.json();noSecrets(registered);assert.equal(registered.data.user.displayName,"新练习者");
  response=await me.GET(request("/api/me",{cookie:newUserCookie}));assert.equal((await response.json()).data.displayName,"新练习者");passed("Registration persists nickname in the authenticated profile and subsequent account read");
  const avatarRequest=(method,owner,body,origin=settings.ECLIPSAY_APP_ORIGIN,cookie=newUserCookie)=>new Request(settings.ECLIPSAY_APP_ORIGIN+"/api/me/avatar",{method,headers:{Cookie:cookie,"X-EclipSay-Owner":owner,Origin:origin,...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  const registeredOwner=stateFor(newUserCookie).row.owner_id;
  response=await avatar.GET(avatarRequest("GET",registeredOwner));assert.equal(response.status,200);assert.equal((await response.json()).data.avatarData,"");
  response=await avatar.GET(avatarRequest("GET","other-owner"));assert.equal(response.status,409);
  response=await avatar.GET(avatarRequest("GET",registeredOwner,undefined,settings.ECLIPSAY_APP_ORIGIN,""));assert.equal(response.status,401);
  for(const body of [{avatarData:"data:image/svg+xml;base64,PHN2Zz4=",expectedVersion:2},{avatarData:"",expectedVersion:2,ownerId:"other"}]){response=await avatar.PATCH(avatarRequest("PATCH",registeredOwner,body));assert.equal(response.status,400);}
  response=await avatar.PATCH(avatarRequest("PATCH",registeredOwner,{avatarData:"",expectedVersion:2},"https://foreign.example.test"));assert.equal(response.status,403);
  response=await avatar.PATCH(avatarRequest("PATCH",registeredOwner,{avatarData:"",expectedVersion:2}));assert.equal(response.status,200);
  response=await avatar.PATCH(avatarRequest("PATCH",registeredOwner,{avatarData:"",expectedVersion:2}));assert.equal(response.status,409);
  passed("Avatar endpoint enforces real session flow, owner expectation, origin, file validation and optimistic version conflicts");
  const listRequest=scope=>new Request(settings.ECLIPSAY_APP_ORIGIN+"/api/training-sessions?scope="+scope,{headers:{Cookie:newUserCookie}});
  const draft={session:{id:"00000000-0000-4000-8000-000000000001",owner_id:registeredOwner},turns:[],evaluations:[]};
  const formal={session:{id:"00000000-0000-4000-8000-000000000002",owner_id:registeredOwner},turns:[{owner_id:registeredOwner,session_id:"00000000-0000-4000-8000-000000000002",confirmed_answer:"Confirmed"}],evaluations:[]};
  trainingRows=[draft,formal];assert.deepEqual((await training.trainingList(listRequest("history"))).items,[formal]);assert.deepEqual((await training.trainingList(listRequest("drafts"))).items,[draft]);
  trainingRows=[draft];const filtered=await training.trainingList(listRequest("history"));assert.equal(filtered.items.length,0);assert.ok(filtered.nextCursor);
  trainingRows=[{...formal,session:{...formal.session,owner_id:"foreign"}}];await assert.rejects(training.trainingList(listRequest("history")),e=>e.status===503);
  trainingRows=[{...formal,turns:[{...formal.turns[0],owner_id:"foreign"}]}];await assert.rejects(training.trainingList(listRequest("history")),e=>e.status===503);
  passed("Training list separates persisted-answer history from drafts without deleting data or losing pagination and rejects foreign projections");
  const emptySnapshot={id:"legacy-draft",mode:"concept",modeName:"概念解释",trainingLanguage:"zh",language:"zh",difficulty:"普通",stage:"preparing",round:0,followUpCount:0,turns:[{question:"Synthetic empty draft"}],startedAt:"2026-11-07T00:00:00Z"};
  await assert.rejects(training.trainingWrite(new Request(settings.ECLIPSAY_APP_ORIGIN+"/api/training-sessions/import",{method:"POST",headers:{Cookie:newUserCookie,Origin:settings.ECLIPSAY_APP_ORIGIN,"Content-Type":"application/json","Idempotency-Key":"empty-import"},body:JSON.stringify({snapshot:emptySnapshot})}),"import"),e=>e.status===400);
  passed("Authenticated empty guest import fails before any training mutation RPC");
  await assert.rejects(training.trainingWrite(new Request(settings.ECLIPSAY_APP_ORIGIN+"/api/training-sessions/import",{method:"POST",headers:{Cookie:newUserCookie,Origin:settings.ECLIPSAY_APP_ORIGIN,"Content-Type":"application/json","Idempotency-Key":"changed-owner","X-EclipSay-Owner":"previous-owner"},body:JSON.stringify({snapshot:emptySnapshot})}),"import"),e=>e.status===409);
  passed("Stale account confirmation cannot write a guest record into the newly active account");
  const outageFlow=await verificationCookie("profile-outage@example.test");mode="profile-outage";
  response=await post("sign-up",{cookie:outageFlow,body:{...codeBody,nickname:"资料重试"}});mode="normal";
  assert.equal(response.status,200);assert.ok(cookieOf(response));assert.ok((await response.json()).data.profileWarning);passed("Profile save outage after account creation returns a logged-in success with an explicit retry warning");
  assert.equal(stateFor(newUserCookie).row.owner_id, "uid-new@example.test");
  response = await post("sign-up", { cookie: registerFlow, body: codeBody });assert.equal(response.status, 400);passed("Correct bound email code registers a real-provider-shaped user; invalid and reused codes fail");
  const recoverFlow = await verificationCookie("new@example.test", "recover");
  const beforeRecoveryPurpose = providerCalls;
  response = await post("sign-up", { cookie: recoverFlow, body: codeBody });assert.equal(response.status, 400);assert.equal(providerCalls, beforeRecoveryPurpose);
  passed("A recovery flow cannot be repurposed as a registration credential");
  const beforeRecovery = endpointCalls.get("/v1/rdb/rest/rpc/eclipsay_auth_recover_begin") ?? 0;
  const beforeRecoveryLogin = endpointCalls.get("/auth/v1/signin") ?? 0;
  response = await post("recover", { cookie: recoverFlow, body: { code: "123456", password: "ChangedPassword-456" } });assert.equal(response.status, 200);noSecrets(await response.json());
  assert.equal(users.get("new@example.test").password, "ChangedPassword-456");
  assert.equal(endpointCalls.get("/v1/rdb/rest/rpc/eclipsay_auth_recover_begin"), beforeRecovery + 1);
  assert.equal(endpointCalls.get("/v1/rdb/rest/rpc/eclipsay_auth_recover_finish"), 1);
  assert.equal(endpointCalls.get("/auth/v1/signin") ?? 0, beforeRecoveryLogin);assert.equal(endpointCalls.get("/auth/v1/user/revoke/all") ?? 0, 0);
  response = await me.GET(request("/api/me", { cookie: newUserCookie }));assert.equal(response.status, 401);
  response = await post("sign-in", { body: { username: "new@example.test", password } });assert.equal(response.status, 401);
  assert.ok(await loginCookie("new@example.test"));passed("Recovery revokes BFF sessions before reset and completes without requiring new-password login or supplier-wide revoke");
  for (const failure of ["reset-network-before", "reset-network-after"]) {
    const email = `${failure}@example.test`;const account = userFor(email);
    const partialCookie = await loginCookie(email);const oldSupplier = issue(account, initial.state.deviceId);
    const partialFlow = await verificationCookie(email, "recover");
    mode = failure;response = await post("recover", { cookie: partialFlow, body: { code: "123456", password: "ChangedAgain-789" } });mode = "normal";
    assert.equal(response.status, 503);const partialResult = await response.json();assert.equal(partialResult.error.code, "AUTH_RECOVERY_INCOMPLETE");noSecrets(partialResult);noNewSession(response);
    assert.equal(account.password, failure === "reset-network-after" ? "ChangedAgain-789" : password);
    response = await me.GET(request("/api/me", { cookie: partialCookie }));assert.equal(response.status, 401);
    const barrier = recoveryBarriers.get(store.emailFingerprint(email));assert.ok(barrier.blockedUntil > Date.now());
    await assert.rejects(store.createStoredSession({ accessToken: oldSupplier.access_token, refreshToken: oldSupplier.refresh_token, expiresIn: 7200 }, initial.state.deviceId, generation), (error) => error.status === 409);
    response = await post("sign-in", { body: { username: email, password: account.password } });assert.equal(response.status, 409);noNewSession(response);
  }
  passed("Reset request failure and lost successful response both revoke old cookies first and block subsequent old-auth session opening");
  const barrierEmail = "barrier@example.test";const barrierCookie = await loginCookie(barrierEmail);
  const firstOperation = await store.beginAccountRecovery(barrierEmail);const currentOperation = await store.beginAccountRecovery(barrierEmail);
  const liveBarrier = recoveryBarriers.get(store.emailFingerprint(barrierEmail));
  await assert.rejects(store.finishAccountRecovery(barrierEmail, firstOperation), (error) => error.status === 503);
  assert.equal(liveBarrier.operationId, currentOperation);assert.ok(liveBarrier.blockedUntil > Date.now());
  await assert.rejects(store.finishAccountRecovery(barrierEmail, randomUUID()), (error) => error.status === 503);assert.ok(liveBarrier.blockedUntil > Date.now());
  const beforeWrongProof = generation;
  await assert.rejects(store.authRpc("recover_finish", { p_email_hash: store.emailFingerprint(barrierEmail), p_proof: "a".repeat(64), p_operation_id: currentOperation }), (error) => error.status === 503);
  assert.equal(generation, beforeWrongProof);assert.ok(liveBarrier.blockedUntil > Date.now());
  const lateAuth = issue(userFor(barrierEmail), initial.state.deviceId);const lateGeneration = generation;
  await store.finishAccountRecovery(barrierEmail, currentOperation);assert.ok(liveBarrier.blockedUntil <= Date.now());assert.ok(generation > lateGeneration);
  await assert.rejects(store.createStoredSession({ accessToken: lateAuth.access_token, refreshToken: lateAuth.refresh_token, expiresIn: 7200 }, initial.state.deviceId, lateGeneration), (error) => error.status === 409);
  response = await me.GET(request("/api/me", { cookie: barrierCookie }));assert.equal(response.status, 401);
  passed("Recovery proof and current operation control barrier completion; stale/wrong operations cannot unlock and finish epoch rejects late auth");
  const existingRecovery = await verificationCookie("new@example.test", "recover");
  const missingRecovery = await verificationCookie("missing@example.test", "recover");
  assert.equal(existingRecovery.length, missingRecovery.length);
  for (const candidate of [existingRecovery, missingRecovery]) {
    const value = http.readAuthCookie(request("/api/me", { cookie: candidate }), "email-flow-v1", "verification");
    assert.equal(Buffer.byteLength(JSON.stringify(value), "utf8"), 2048);
  }
  passed("Existing and missing recovery accounts receive equal-length 2048-byte padded challenges without public membership fields");
  response = await post("captcha");assert.equal(response.status, 200);const captchaCookie = cookieOf(response, "captcha");const challenge = await response.json();assert.match(challenge.data.imageData, /^data:image\/gif;base64,/);noSecrets(challenge);
  response = await post("captcha/verify", { cookie: captchaCookie, body: { answer: "NOPE" } });assert.equal(response.status, 400);clearsCaptcha(response);
  response = await post("captcha/verify", { cookie: captchaCookie, body: { answer: "AB12", token: "forged" } });assert.equal(response.status, 400);
  response = await post("captcha/verify", { cookie: captchaCookie, body: { answer: "AB12" } });assert.equal(response.status, 200);noSecrets(await response.json());const verifiedCaptchaCookie = cookieOf(response, "captcha");
  const verifiedCaptcha = http.readAuthCookie(request("/api/me", { cookie: verifiedCaptchaCookie }), "captcha-v1", "captcha");assert.equal(verifiedCaptcha.stage, "verified");
  response = await post("sign-in", { cookie: verifiedCaptchaCookie, body: valid });assert.equal(response.status, 200);passed("Captcha image is public while challenge/verified credentials remain encrypted and inputs are bounded");

  const refreshCookie = await loginCookie("refresh-user");const expired = expireAccess(refreshCookie);
  response = await me.GET(request("/api/me", { cookie: refreshCookie }));assert.equal(response.status, 401);passed("Expired access window requires controlled refresh even while capability is valid");
  const beforeRefreshBody = supplierRefreshes;
  response = await post("refresh", { cookie: refreshCookie, body: { refreshToken: "forged" } });assert.equal(response.status, 400);assert.equal(supplierRefreshes, beforeRefreshBody);
  response = await post("refresh", { cookie: refreshCookie, raw: "{" });assert.equal(response.status, 400);assert.equal(supplierRefreshes, beforeRefreshBody);passed("Refresh accepts only a bounded JSON empty object and never client tokens");
  const entered = deferred();const release = deferred();refreshHook = async () => { entered.resolve();await release.promise; };
  const firstRefresh = post("refresh", { cookie: refreshCookie });await entered.promise;
  const competitors = await Promise.all(Array.from({ length: 9 }, () => post("refresh", { cookie: refreshCookie })));
  assert.ok(competitors.every((item) => item.status === 409));assert.equal(supplierRefreshes, beforeRefreshBody + 1);
  release.resolve();response = await firstRefresh;refreshHook = undefined;assert.equal(response.status, 200);assert.equal(response.headers.get("set-cookie"), null);noSecrets(await response.json());
  assert.equal(expired.row.status, "active");assert.equal(expired.row.version, 2);assert.ok(refreshTokens.get(expired.state.refreshToken).used);
  response = await me.GET(request("/api/me", { cookie: refreshCookie }));assert.equal(response.status, 200);
  response = await post("refresh", { cookie: refreshCookie });assert.equal(response.status, 200);assert.equal(supplierRefreshes, beforeRefreshBody + 1);passed("Ten concurrent refreshes consume one supplier token using simulated RPC CAS; fresh state is reused without rotating cookie");
  const unknownCookie = await loginCookie("unknown-user");const unknown = expireAccess(unknownCookie);const refreshesBeforeUnknown = supplierRefreshes;
  refreshHook = async () => { throw new Error(marker); };response = await post("refresh", { cookie: unknownCookie });refreshHook = undefined;
  assert.equal(response.status, 503);noSecrets(await response.text());assert.equal(unknown.row.status, "revoked");assert.equal(supplierRefreshes, refreshesBeforeUnknown + 1);
  response = await post("refresh", { cookie: unknownCookie });assert.equal(response.status, 401);assert.equal(supplierRefreshes, refreshesBeforeUnknown + 1);passed("Unknown refresh outcome revokes local capability and never automatically replays consumed token");
  const raceCookie = await loginCookie("race-user");const racing = expireAccess(raceCookie);const raceEntered = deferred();const raceRelease = deferred();let racingToken;
  refreshHook = async (result) => { racingToken = result.access_token;raceEntered.resolve();await raceRelease.promise; };
  const racingRefresh = post("refresh", { cookie: raceCookie });await raceEntered.promise;
  response = await post("sign-out", { cookie: raceCookie });assert.equal(response.status, 200);assert.equal(racing.row.status, "revoked");raceRelease.resolve();
  response = await racingRefresh;refreshHook = undefined;assert.equal(response.status, 401);assert.equal(racing.row.status, "revoked");assert.ok(tokens.get(racingToken).revoked);
  response = await me.GET(request("/api/me", { cookie: raceCookie }));assert.equal(response.status, 401);passed("Logout racing refresh finish cannot resurrect revoked shared state or newly issued supplier token");
  const leaseCookie = await loginCookie("lease-user");const lease = expireAccess(leaseCookie);lease.row.status = "refreshing";lease.row.lease_id = "12345678-1234-1234-1234-123456789012";lease.row.lease_until = new Date(Date.now() - 1).toISOString();
  const beforeLease = supplierRefreshes;response = await post("refresh", { cookie: leaseCookie });assert.equal(response.status, 401);assert.equal(lease.row.status, "reauth");assert.equal(supplierRefreshes, beforeLease);passed("Expired refresh lease fails to reauthentication without reusing a possibly consumed token");
  response = await post("sign-out", { cookie, origin: "https://attacker.example" });assert.equal(response.status, 403);
  const logoutCookie = await loginCookie("logout-user");mode = "outage";response = await post("sign-out", { cookie: logoutCookie });assert.equal(response.status, 502);assert.equal(response.headers.get("set-cookie"), null);mode = "normal";
  response = await me.GET(request("/api/me", { cookie: logoutCookie }));assert.equal(response.status, 401);passed("Foreign logout is rejected and supplier outage never claims success while shared access is revoked");
  response = await post("sign-out", { cookie });assert.equal(response.status, 200);assert.match(response.headers.get("set-cookie"), /Max-Age=0/);
  response = await me.GET(request("/api/me", { cookie }));assert.equal(response.status, 401);
  response = await post("sign-out", { cookie });assert.equal(response.status, 200);response = await post("sign-out");assert.equal(response.status, 200);passed("Revoked capability replay is rejected and logout remains idempotent");
  process.env.ECLIPSAY_APP_ORIGIN = "https://app.example";const secureCookie = http.authCookie({ sid: initial.cap.sid, secret: initial.cap.secret }, "session-v2", "session", 28800).header;
  assert.match(secureCookie, /^__Host-eclipsay_session=/);assert.match(secureCookie, /; Secure/);assert.ok(!secureCookie.includes("Domain="));
  assert.throws(() => http.authCookie({ value: "x".repeat(4096) }, "session-v2", "session", 28800));Object.assign(process.env, settings);passed("HTTPS uses host-only Secure cookies and rejects oversized encrypted cookie payloads");
  assert.notEqual(await loginCookie(), cookie);passed("New login creates fresh independent capability material");
  let limited = false;
  for (let attempt = 0; attempt < 12; attempt++) { response = await post("sign-in", { body: valid, client: "192.0.2.250" });if (response.status === 429) { limited = true;break; }assert.equal(response.status, 200); }
  assert.ok(limited);passed("Login retains an additional finite per-instance attempt limit");
  mode = "invalid-argument";
  const provider = await server.ssrLoadModule("/lib/server/auth/cloudbase.ts");
  for (const operation of [
    () => provider.signUpWithEmail({ email: "isolated@example.test", password, verificationToken: "private-token", deviceId: valid.deviceId ?? "test-device" }),
    () => provider.resetPasswordWithEmail({ email: "isolated@example.test", password, verificationToken: "private-token", deviceId: "test-device" }),
  ]) await assert.rejects(operation, error => error.code === "AUTH_SUBMISSION_INVALID" && !error.message.includes(marker));
  await assert.rejects(() => provider.verifyEmailCode({ verificationId: "private-verification", code: "123456", deviceId: "test-device" }), error => error.code === "AUTH_VERIFICATION_INVALID");
  mode = "normal";passed("Generic signup/reset parameter rejection never mislabels an already verified email code; verification errors retain their specific guidance");
  const report = {
    generatedAt: new Date().toISOString(),
    commit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim(),
    dirty: Boolean(spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim()),
    passed: true, cases: cases.length, checks: cases,
    boundary: "Offline application integration with simulated CloudBase auth AND in-memory RPC-contract substitutes. No real PostgreSQL/RLS, cloud authentication, email receipt, cross-process/database locking or live recovery is proven by this report.",
    realCloudCalls: 0, emailsSent: 0,
  };
  mkdirSync(new URL("../artifacts/g1/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../artifacts/g1/auth-offline.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  globalThis.fetch = originalFetch;
  for (const key of ["CLOUDBASE_ENV_ID", "CLOUDBASE_PUBLISHABLE_KEY", "ECLIPSAY_APP_ORIGIN", "ECLIPSAY_AUTH_COOKIE_SECRET"]) {
    if (savedEnv[key] === undefined) delete process.env[key];else process.env[key] = savedEnv[key];
  }
  await server.close();
}
