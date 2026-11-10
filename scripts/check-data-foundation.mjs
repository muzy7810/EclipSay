import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { assertIsolatedCheckout } from "./baseline/environment.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
assertIsolatedCheckout(root);
const savedEnv = { ...process.env }, originalFetch = globalThis.fetch;
const server = await createServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true } });
const cases = [];
const marker = "PRIVATE_SQL_OR_TOKEN_SENTINEL";
const jwt = (role, sub) => `offline.${Buffer.from(JSON.stringify({ role, sub })).toString("base64url")}.signature`;
function passed(label) { cases.push(label); }
try {
  const settings = {
    CLOUDBASE_ENV_ID: "fresh-bird-d9gul4kvh7a8b733f",
    CLOUDBASE_PUBLISHABLE_KEY: jwt("anon"),
    ECLIPSAY_APP_ORIGIN: "http://localhost:3210",
    ECLIPSAY_AUTH_COOKIE_SECRET: randomBytes(32).toString("hex"),
  };
  Object.assign(process.env, settings);
  const data = await server.ssrLoadModule("/lib/server/data/client.ts");
  const me = await server.ssrLoadModule("/app/api/me/route.ts");
  const http = await server.ssrLoadModule("/lib/server/auth/http.ts");
  const auth = await server.ssrLoadModule("/lib/server/auth/session-store.ts");
  const identityA = { user: { id: "uid-a", displayName: "甲用户" }, accessToken: jwt("authenticated", "uid-a") };
  const identityB = { user: { id: "uid-b", displayName: "乙用户" }, accessToken: jwt("authenticated", "uid-b") };
  const identities = new Map([[identityA.accessToken, identityA], [identityB.accessToken, identityB]]);
  const timestamp = "2026-10-28T00:00:00.123456+00:00";
  const profiles = new Map();
  const resources = new Map();
  const capabilities = new Map();
  const calls = [];
  let failure = "normal", replyOverride, wrongProviderOwner = false;
  for (const resource of data.DATA_RESOURCES) {
    const owned = { id: randomUUID(), owner_id: identityA.user.id, created_at: timestamp, status: "synthetic" };
    const other = { id: randomUUID(), owner_id: identityB.user.id, created_at: timestamp, status: "synthetic" };
    resources.set(resource, { owned, other });
  }
  // Both authentication and data RPCs below are explicit in-memory substitutes.
  // No claim about real PostgreSQL RLS, migration or cloud availability follows.
  globalThis.fetch = async (url, options) => {
    const target = new URL(url), headers = new Headers(options.headers);
    assert.equal(target.origin, `https://${settings.CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com`);
    assert.equal(options.cache, "no-store");assert.equal(options.redirect, "error");assert.ok(options.signal);
    const token = headers.get("authorization")?.replace(/^Bearer /, "");
    const identity = identities.get(token), body = options.body === undefined ? undefined : JSON.parse(options.body);
    calls.push({ path: target.pathname, token, body });
    if (target.pathname === "/v1/rdb/rest/rpc/eclipsay_auth_read") {
      assert.equal(token, settings.CLOUDBASE_PUBLISHABLE_KEY);
      const entry = capabilities.get(body.p_sid);
      return Response.json(entry && entry.secret === body.p_secret ? entry.row : { status: "missing" });
    }
    if (target.pathname === "/auth/v1/user/me") {
      assert.ok(identity, "Provider user lookup must use the current user's token");
      return Response.json({ sub: wrongProviderOwner ? identityB.user.id : identity.user.id, name: identity.user.displayName, status: "ACTIVE" });
    }
    assert.match(target.pathname, /^\/v1\/rdb\/rest\/rpc\/eclipsay_data_(profile_ensure|profile_patch|get|list)$/);
    assert.equal(options.method, "POST");assert.ok(identity, "Data calls cannot fall back to anonymous or administrative credentials");
    if (failure === "network") throw new Error(marker);
    if (failure === "missing-migration") return Response.json({ message: marker, code: "PGRST202" }, { status: 404 });
    if (failure === "outage") return Response.json({ message: marker, sql: marker }, { status: 500 });
    if (failure === "bad-json") return new Response(marker);
    if (failure === "oversized") return new Response("x".repeat(2 * 1024 * 1024 + 1));
    if (failure === "http-invalid") return Response.json({ message: marker }, { status: 400 });
    if (failure === "http-conflict") return Response.json({ message: marker }, { status: 409 });
    const operation = target.pathname.split("eclipsay_data_")[1];
    let result;
    if (operation === "profile_ensure") {
      assert.deepEqual(Object.keys(body), ["p_display_name"]);
      if (!profiles.has(identity.user.id)) profiles.set(identity.user.id, { id: identity.user.id, displayName: body.p_display_name,
        leaderboardOptIn: false, version: 1, createdAt: timestamp, updatedAt: timestamp });
      result = { status: "ok", data: { ...profiles.get(identity.user.id), private_column: marker, access_token: marker } };
    } else if (operation === "profile_patch") {
      assert.deepEqual(Object.keys(body).sort(), ["p_display_name", "p_expected_version", "p_leaderboard_opt_in"]);
      const profile = profiles.get(identity.user.id);
      if (body.p_expected_version !== profile.version) result = { status: "conflict" };
      else {
        if (body.p_display_name !== null) profile.displayName = body.p_display_name;
        if (body.p_leaderboard_opt_in !== null) profile.leaderboardOptIn = body.p_leaderboard_opt_in;
        profile.version++;profile.updatedAt = "2026-10-28T00:01:00+00:00";result = { status: "ok", data: { ...profile } };
      }
    } else if (operation === "get") {
      assert.deepEqual(Object.keys(body).sort(), ["p_id", "p_resource"]);
      const fixture = resources.get(body.p_resource);
      result = fixture.owned.id === body.p_id && fixture.owned.owner_id === identity.user.id
        ? { status: "ok", data: { ...fixture.owned } } : { status: "missing" };
    } else {
      assert.deepEqual(Object.keys(body).sort(), ["p_before_created_at", "p_before_id", "p_limit", "p_resource"]);
      result = { status: "ok", items: identity.user.id === identityA.user.id ? [{ ...resources.get(body.p_resource).owned }] : [] };
    }
    return Response.json(replyOverride ? replyOverride(structuredClone(result), operation, body) : result);
  };
  function request(method = "GET", { cookie, body, origin = settings.ECLIPSAY_APP_ORIGIN, headers = {}, raw } = {}) {
    return new Request(settings.ECLIPSAY_APP_ORIGIN + "/api/me", { method,
      headers: { ...(method === "PATCH" ? { "Content-Type": "application/json", ...(origin === null ? {} : { Origin: origin }) } : {}),
        ...(cookie ? { Cookie: cookie } : {}), ...headers }, ...(method === "PATCH" ? { body: raw ?? JSON.stringify(body ?? {}) } : {}) });
  }
  function cookieFor(identity) {
    const sid = randomUUID(), secret = randomBytes(32).toString("hex"), deviceId = randomUUID();
    capabilities.set(sid, { secret, row: { status: "active", owner_id: identity.user.id, version: 1,
      sealed_state: http.sealAuthValue({ accessToken: identity.accessToken, refreshToken: "synthetic-refresh", deviceId,
        owner: identity.user.id, accessExpiresAt: Date.now() + 900000 }, `db-session:${sid}:${identity.user.id}`) } });
    return http.authCookie({ sid, secret }, "session-v2", "session", 28800).header.split(";", 1)[0];
  }
  function safePublic(value) { assert.ok(!JSON.stringify(value).includes(marker)); }
  async function rejectsStatus(promise, status) {
    await assert.rejects(promise, (error) => error.status === status && !error.message.includes(marker) && error.cause === undefined);
  }
  const cookieA = cookieFor(identityA), cookieB = cookieFor(identityB);
  const first = await data.ensureCurrentProfile(identityA);
  assert.deepEqual(first, profiles.get(identityA.user.id));safePublic(first);assert.equal(first.leaderboardOptIn, false);passed("Profile ensure uses user JWT and returns only the six allowed profile fields");
  await data.ensureCurrentProfile({ ...identityA, user: { ...identityA.user, displayName: "供应商改名" } });
  assert.equal(profiles.get(identityA.user.id).displayName, "EclipSay用户");passed("Repeated profile ensure preserves the persisted display name and original settings");
  const second = await data.ensureCurrentProfile(identityB);assert.equal(second.id, identityB.user.id);assert.notEqual(second.id, first.id);passed("Different authenticated tokens create separate profile identities in the offline contract substitute");
  let response = await me.GET(request("GET", { cookie: cookieA, headers: { "oai-authenticated-user-id": "uid-b", Authorization: `Bearer ${identityB.accessToken}` } }));
  assert.equal(response.status, 200);assert.deepEqual((await response.json()).data, first);assert.match(response.headers.get("cache-control"), /no-store/);passed("GET me derives identity from the verified session and retrieves the real-profile-shaped RPC result");
  const verified = await auth.currentStoredIdentity(request("GET", { cookie: cookieA }));assert.equal(verified.user.id, identityA.user.id);assert.equal(verified.accessToken, identityA.accessToken);
  assert.deepEqual(await auth.currentStoredUser(request("GET", { cookie: cookieA })), identityA.user);passed("currentStoredIdentity exposes the verified user token only to server code while currentStoredUser stays compatible");
  const beforeNoCookie = calls.length;response = await me.GET(request("GET", { headers: { "oai-authenticated-user-id": "uid-a", Authorization: `Bearer ${identityA.accessToken}` } }));assert.equal(response.status, 401);assert.equal(calls.length, beforeNoCookie);
  wrongProviderOwner = true;response = await me.GET(request("GET", { cookie: cookieA }));wrongProviderOwner = false;assert.equal(response.status, 401);passed("Unauthenticated or mismatched provider identity cannot reach profile data");
  for (const patch of [{ leaderboardOptIn: true }, { displayName: "fixture@example.test" }, { displayName: "+86 138 0000 0000" }]) {
    response = await me.PATCH(request("PATCH", { cookie: cookieA, body: { ...patch, expectedVersion: 1 } }));
    assert.equal(response.status, 400);
    assert.equal(profiles.get(identityA.user.id).version, 1);
    assert.equal(profiles.get(identityA.user.id).leaderboardOptIn, false);
  }
  passed("The public API rejects an unset or contact-like nickname before it can be published");
  let updated = await data.patchCurrentProfile(identityA, { displayName: "新昵称", leaderboardOptIn: true, expectedVersion: 1 });
  assert.equal(updated.version, 2);assert.equal(updated.displayName, "新昵称");assert.equal(updated.leaderboardOptIn, true);
  updated = await data.patchCurrentProfile(identityA, { leaderboardOptIn: false, expectedVersion: 2 });assert.equal(updated.version, 3);assert.equal(updated.displayName, "新昵称");assert.equal(updated.leaderboardOptIn, false);
  assert.deepEqual(calls.at(-1).body, { p_display_name: null, p_leaderboard_opt_in: false, p_expected_version: 2 });passed("Patch sends null for omitted fields, preserves false and returns the incremented version");
  await rejectsStatus(data.patchCurrentProfile(identityA, { displayName: "stale", expectedVersion: 1 }), 409);assert.equal(profiles.get(identityA.user.id).displayName, "新昵称");passed("Stale expectedVersion returns a safe conflict without overwriting newer settings");
  const badPatches = [{}, { expectedVersion: 3 }, { displayName: "x" }, { displayName: "x", expectedVersion: 0 },
    { displayName: "x", expectedVersion: 1.5 }, { displayName: "x", expectedVersion: "3" }, { displayName: " ", expectedVersion: 3 },
    { displayName: "x".repeat(65), expectedVersion: 3 }, { displayName: "bad\nname", expectedVersion: 3 },
    { leaderboardOptIn: "false", expectedVersion: 3 }, { leaderboardOptIn: null, expectedVersion: 3 }];
  for (const field of ["ownerId", "owner_id", "id", "userId", "email", "createdAt", "updatedAt", "version", "role", "accessToken", "__proto__"]) {
    badPatches.push(JSON.parse(`{"displayName":"safe","expectedVersion":3,"${field}":"forged"}`));
  }
  const beforeBadPatch = calls.length;
  for (const patch of badPatches) { response = await me.PATCH(request("PATCH", { cookie: cookieA, body: patch }));assert.equal(response.status, 400);safePublic(await response.json()); }
  assert.equal(calls.length, beforeBadPatch);passed("PATCH rejects every unapproved field, missing/invalid version, null settings and invalid display names before network");
  for (const origin of ["https://attacker.example", "null", null]) { response = await me.PATCH(request("PATCH", { cookie: cookieA, origin, body: { displayName: "x", expectedVersion: 3 } }));assert.equal(response.status, 403); }
  response = await me.PATCH(request("PATCH", { cookie: cookieA, raw: "{" }));assert.equal(response.status, 400);
  response = await me.PATCH(request("PATCH", { cookie: cookieA, raw: "x".repeat(8193) }));assert.equal(response.status, 413);
  response = await me.PATCH(request("PATCH", { cookie: cookieA, body: { displayName: "x", expectedVersion: 3 }, headers: { "Content-Type": "text/plain" } }));assert.equal(response.status, 415);passed("PATCH keeps same-origin, JSON and 8KB body protections");
  response = await me.PATCH(request("PATCH", { cookie: cookieA, body: { displayName: "页面昵称", expectedVersion: 3 } }));assert.equal(response.status, 200);assert.equal((await response.json()).data.version, 4);
  response = await me.GET(request("GET", { cookie: cookieB }));assert.equal((await response.json()).data.displayName, "EclipSay用户");passed("PATCH me updates only the authenticated profile and leaves the other account unchanged");
  const beforeConfig = calls.length;
  delete process.env.CLOUDBASE_ENV_ID;await rejectsStatus(data.ensureCurrentProfile(identityA), 503);Object.assign(process.env, settings);
  for (const token of [undefined, "", settings.CLOUDBASE_PUBLISHABLE_KEY, jwt("service_role"), "malformed\nheader"]) await rejectsStatus(data.ensureCurrentProfile({ ...identityA, accessToken: token }), 503);
  assert.equal(calls.length, beforeConfig);passed("Missing/wrong environment and missing/anonymous/administrative credentials fail before transport without fallback");
  for (const [value, status] of [["missing-migration", 503], ["outage", 503], ["network", 503], ["bad-json", 503], ["oversized", 503], ["http-invalid", 400], ["http-conflict", 409]]) {
    failure = value;await rejectsStatus(data.ensureCurrentProfile(identityA), status);response = await me.GET(request("GET", { cookie: cookieA }));assert.equal(response.status, status);safePublic(await response.json());
  }
  failure = "normal";passed("Missing migration, provider/transport failure and oversized responses return safe errors without provider-profile fallback");
  for (const bad of [null, [], { status: "ok" }, { status: "ok", data: [] }, { status: "ok", data: { ...first, id: "uid-b" } },
    { status: "ok", data: { ...first, version: "1" } }, { status: "ok", data: { ...first, leaderboardOptIn: "false" } },
    { status: "ok", data: { ...first, updatedAt: "2026-02-30T00:00:00Z" } }, { status: "ok", data: { ...first, displayName: "" } },
    { status: "ok", data: first, message: marker }]) {
    replyOverride = () => bad;await rejectsStatus(data.ensureCurrentProfile(identityA), 503);
  }
  replyOverride = undefined;passed("Malformed success envelopes, foreign profile IDs and invalid profile fields never masquerade as valid data");
  for (const resource of data.DATA_RESOURCES) {
    const fixture = resources.get(resource);assert.deepEqual(await data.getOwnedResource(identityA, resource, fixture.owned.id.toUpperCase()), fixture.owned);
    await rejectsStatus(data.getOwnedResource(identityA, resource, fixture.other.id), 404);
    await rejectsStatus(data.getOwnedResource(identityA, resource, randomUUID()), 404);
    assert.deepEqual(await data.listOwnedResources(identityA, resource), [fixture.owned]);
    assert.deepEqual(calls.at(-1).body, { p_resource: resource, p_limit: 20, p_before_created_at: null, p_before_id: null });
  }
  passed("All seven whitelisted resources use owner-scoped get/list RPCs and indistinguishable missing/foreign row errors");
  const fixture = resources.get("training_sessions");
  const beforeInvalidResource = calls.length;
  for (const resource of ["profiles", "auth.users", "training_sessions;DELETE", "unknown"]) await rejectsStatus(data.getOwnedResource(identityA, resource, fixture.owned.id), 400);
  for (const id of ["", "not-a-uuid", "../secret", `${fixture.owned.id}'`]) await rejectsStatus(data.getOwnedResource(identityA, "training_sessions", id), 400);
  assert.equal(calls.length, beforeInvalidResource);passed("Arbitrary table names, SQL-like resources and malformed identifiers are rejected locally");
  const validCursor = { beforeCreatedAt: timestamp, beforeId: fixture.owned.id, limit: 50 };
  await data.listOwnedResources(identityA, "training_sessions", validCursor);assert.deepEqual(calls.at(-1).body,
    { p_resource: "training_sessions", p_limit: 50, p_before_created_at: timestamp, p_before_id: fixture.owned.id });
  passed("Valid paired cursor preserves PostgreSQL microseconds and bounded page size");
  const beforeInvalidCursor = calls.length;
  for (const options of [{ limit: 0 }, { limit: 51 }, { limit: 1.5 }, { limit: "20" }, { beforeId: fixture.owned.id },
    { beforeCreatedAt: timestamp }, { beforeId: "bad", beforeCreatedAt: timestamp },
    { beforeId: fixture.owned.id, beforeCreatedAt: "2026-02-30T00:00:00Z" },
    { beforeId: fixture.owned.id, beforeCreatedAt: "2026-10-28T24:00:00Z" },
    { beforeId: fixture.owned.id, beforeCreatedAt: "not-a-date" }, { ownerId: "uid-b" }, { userId: "uid-b", limit: 20 }]) {
    await rejectsStatus(data.listOwnedResources(identityA, "training_sessions", options), 400);
  }
  assert.equal(calls.length, beforeInvalidCursor);passed("Unpaired/invalid cursors, invalid limits and forged ownership filters never reach the RPC");
  for (const patch of [{ owner_id: "uid-b" }, { id: randomUUID() }, { created_at: "invalid" }]) {
    replyOverride = (result) => ({ ...result, data: { ...result.data, ...patch } });
    await rejectsStatus(data.getOwnedResource(identityA, "training_sessions", fixture.owned.id), 503);
  }
  for (const items of [[{ ...fixture.owned, owner_id: "uid-b" }], [fixture.owned, fixture.owned], [{ ...fixture.owned, id: "bad" }]]) {
    replyOverride = () => ({ status: "ok", items });await rejectsStatus(data.listOwnedResources(identityA, "training_sessions", { limit: 1 }), 503);
  }
  replyOverride = undefined;passed("Foreign/wrong-ID/malformed resource rows and overlong list pages fail closed even if a supplier replies ok");
  const largeEvaluation = { ...resources.get("evaluations").owned, result: { feedback: "a".repeat(900000) } };
  replyOverride = () => ({ status: "ok", data: largeEvaluation });
  assert.equal((await data.getOwnedResource(identityA, "evaluations", largeEvaluation.id)).result.feedback.length, 900000);
  replyOverride = undefined;passed("Valid evaluation rows near the stored one-megabyte bound remain readable within the bounded response envelope");
  const report = {
    generatedAt: new Date().toISOString(),
    commit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim(),
    dirty: Boolean(spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim()),
    passed: true, cases: cases.length, checks: cases, realCloudCalls: 0, emailsSent: 0,
    boundary: "Offline TypeScript adapter and me-route integration using simulated provider/auth/data RPC contracts. Does not prove real PostgreSQL RLS, migrations, concurrent writes, live JWT validity or cloud availability.",
  };
  mkdirSync(new URL("../artifacts/g1/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../artifacts/g1/data-offline.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  globalThis.fetch = originalFetch;
  for (const key of ["CLOUDBASE_ENV_ID", "CLOUDBASE_PUBLISHABLE_KEY", "ECLIPSAY_APP_ORIGIN", "ECLIPSAY_AUTH_COOKIE_SECRET"]) {
    if (savedEnv[key] === undefined) delete process.env[key];else process.env[key] = savedEnv[key];
  }
  await server.close();
}
