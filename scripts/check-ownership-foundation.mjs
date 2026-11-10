import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { assertIsolatedCheckout } from "./baseline/environment.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
assertIsolatedCheckout(root);
const originalFetch = globalThis.fetch, savedEnv = { ...process.env };
const server = await createServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true } });
const checks = [], calls = [];
const marker = "PRIVATE_OWNERSHIP_SQL_OR_TOKEN";
const jwt = (role, sub) => `offline.${Buffer.from(JSON.stringify({ role, sub })).toString("base64url")}.signature`;
const passed = (label) => checks.push(label);
try {
  const settings = { CLOUDBASE_ENV_ID: "fresh-bird-d9gul4kvh7a8b733f", CLOUDBASE_PUBLISHABLE_KEY: jwt("anon"),
    ECLIPSAY_APP_ORIGIN: "http://localhost:3210", ECLIPSAY_AUTH_COOKIE_SECRET: randomBytes(32).toString("hex") };
  Object.assign(process.env, settings);
  const access = await server.ssrLoadModule("/lib/server/data/access.ts");
  const data = await server.ssrLoadModule("/lib/server/data/client.ts");
  const http = await server.ssrLoadModule("/lib/server/auth/http.ts");
  const identities = ["owner-a", "owner-b"].map((id) => ({ user: { id, displayName: id }, accessToken: jwt("authenticated", id) }));
  const [a, b] = identities, tokens = new Map(identities.map((identity) => [identity.accessToken, identity]));
  const capabilities = new Map(), resources = new Map(data.DATA_RESOURCES.map((name) => [name, new Map()]));
  const stamp = "2026-10-28T00:00:00.123456+00:00";
  let failure = "normal", providerMismatch = false, replyOverride;
  function seed(name, owner, fields = {}) {
    const row = { id: randomUUID(), owner_id: owner.user.id, created_at: stamp, ...fields };
    resources.get(name).set(row.id, row);return row;
  }
  function draft(owner, fields = {}) { return seed("training_profiles", owner, { status: "draft", version: 1,
    education: [], experiences: [], skills: [], updated_at: stamp, ...fields }); }
  const drafts = [draft(a), draft(b)], anotherDraft = draft(a), confirmed = draft(a, { status: "confirmed" });
  const sessions = [seed("training_sessions", a), seed("training_sessions", b)];
  const children = new Map();
  for (const name of ["turns", "evaluations", "operations", "product_events"]) {
    children.set(name, [seed(name, a, { session_id: sessions[0].id }), seed(name, b, { session_id: sessions[1].id })]);
  }
  const fragments = [seed("source_fragments", a, { profile_id: drafts[0].id, source_kind: "pasted", text: marker }),
    seed("source_fragments", b, { profile_id: drafts[1].id, source_kind: "pasted", text: marker })];
  function owned(name, id, identity) { const value = resources.get(name).get(id);return value?.owner_id === identity.user.id ? value : undefined; }
  function metadata(row) {
    return Object.fromEntries(Object.entries(row).filter(([key]) => !["text", "education", "experiences", "skills", "result", "idempotency_key", "request_digest"].includes(key)));
  }
  function page(rows, body) {
    return rows.filter((row) => !body.p_before_created_at || row.created_at < body.p_before_created_at
      || (row.created_at === body.p_before_created_at && row.id < body.p_before_id))
      .sort((left, right) => right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id))
      .slice(0, body.p_limit).map((row) => metadata(row));
  }
  // These maps simulate the RPC contract, including ownership and CAS. They are
  // deliberately not a PostgreSQL engine and do not establish real RLS safety.
  globalThis.fetch = async (url, options) => {
    const target = new URL(url), token = new Headers(options.headers).get("authorization")?.replace(/^Bearer /, "");
    assert.equal(target.origin, `https://${settings.CLOUDBASE_ENV_ID}.api.tcloudbasegateway.com`);
    assert.equal(options.cache, "no-store");assert.equal(options.redirect, "error");assert.ok(options.signal);
    const body = options.body === undefined ? undefined : JSON.parse(options.body), identity = tokens.get(token);
    calls.push({ path: target.pathname, token, body });
    if (target.pathname === "/v1/rdb/rest/rpc/eclipsay_auth_read") {
      assert.equal(token, settings.CLOUDBASE_PUBLISHABLE_KEY);
      if (failure === "auth-store") throw new Error(marker);
      const cap = capabilities.get(body.p_sid);
      return Response.json(cap?.secret === body.p_secret && !cap.revoked ? cap.row : { status: "missing" });
    }
    if (target.pathname === "/auth/v1/user/me") {
      if (failure === "provider") throw new Error(marker);
      assert.ok(identity);
      return Response.json({ sub: providerMismatch ? b.user.id : identity.user.id, name: identity.user.displayName, status: "ACTIVE" });
    }
    assert.equal(options.method, "POST");assert.ok(identity, "Data RPC must use the verified current user's JWT");
    assert.ok(!Object.keys(body).some((key) => /owner|identity|token|user_id/.test(key)), "RPC input must not carry a caller-selected owner");
    if (failure === "data-network") throw new Error(marker);
    if (failure === "data-outage") return Response.json({ message: marker, sql: marker }, { status: 500 });
    if (failure === "missing-migration") return Response.json({ message: marker }, { status: 404 });
    const operation = target.pathname.split("/rpc/eclipsay_data_")[1];assert.ok(operation);
    let result;
    const missing = { status: "missing" }, conflict = { status: "conflict" };
    if (operation === "get") {
      const row = owned(body.p_resource, body.p_id, identity);result = row ? { status: "ok", data: structuredClone(row) } : missing;
    } else if (operation === "list") {
      result = { status: "ok", items: page([...resources.get(body.p_resource).values()].filter((row) => row.owner_id === identity.user.id), body) };
    } else if (operation === "children") {
      const parent = owned(body.p_parent_resource, body.p_parent_id, identity);
      const field = body.p_parent_resource === "training_profiles" ? "profile_id" : "session_id";
      result = parent ? { status: "ok", items: page([...resources.get(body.p_resource).values()]
        .filter((row) => row.owner_id === identity.user.id && row[field] === parent.id), body) } : missing;
    } else if (operation === "training_profile_create") {
      assert.deepEqual(Object.keys(body).sort(), ["p_education", "p_experiences", "p_skills"]);
      result = { status: "ok", data: structuredClone(draft(identity, { education: body.p_education, experiences: body.p_experiences, skills: body.p_skills })) };
    } else if (operation === "training_profile_patch" || operation === "training_profile_delete") {
      const row = owned("training_profiles", body.p_id, identity);
      if (!row) result = missing;
      else if (row.status !== "draft" || row.version !== body.p_expected_version) result = conflict;
      else if (operation === "training_profile_delete") {
        resources.get("training_profiles").delete(row.id);
        for (const [id, fragment] of resources.get("source_fragments")) if (fragment.profile_id === row.id) resources.get("source_fragments").delete(id);
        result = { status: "ok", id: row.id };
      } else {
        for (const name of ["education", "experiences", "skills"]) if (body[`p_${name}`] !== null) row[name] = body[`p_${name}`];
        row.version++;result = { status: "ok", data: structuredClone(row) };
      }
    } else if (operation === "source_fragment_create" || operation === "source_fragment_delete") {
      const parent = owned("training_profiles", body.p_profile_id, identity);
      const child = operation === "source_fragment_delete" ? owned("source_fragments", body.p_id, identity) : undefined;
      if (!parent || (operation === "source_fragment_delete" && (!child || child.profile_id !== parent.id))) result = missing;
      else if (parent.status !== "draft" || parent.version !== body.p_expected_version) result = conflict;
      else {
        parent.version++;
        if (operation === "source_fragment_create") result = { status: "ok", parent_version: parent.version,
          data: structuredClone(seed("source_fragments", identity, { profile_id: parent.id, text: body.p_text, source_kind: body.p_source_kind })) };
        else { resources.get("source_fragments").delete(child.id);result = { status: "ok", id: child.id, parent_version: parent.version }; }
      }
    } else assert.fail(`Unexpected RPC ${operation}`);
    return Response.json(replyOverride ? replyOverride(structuredClone(result), operation) : result);
  };
  function cookieFor(identity, { expired = false } = {}) {
    const sid = randomUUID(), secret = randomBytes(32).toString("hex");
    capabilities.set(sid, { secret, row: { status: "active", owner_id: identity.user.id, version: 1,
      sealed_state: http.sealAuthValue({ accessToken: identity.accessToken, refreshToken: "offline-refresh", deviceId: randomUUID(), owner: identity.user.id,
        accessExpiresAt: Date.now() + (expired ? -1 : 900000) }, `db-session:${sid}:${identity.user.id}`) } });
    return { sid, cookie: http.authCookie({ sid, secret }, "session-v2", "session", 28800).header.split(";", 1)[0] };
  }
  const capA = cookieFor(a), capB = cookieFor(b);
  function request(method = "GET", { cookie = capA.cookie, body = {}, origin = settings.ECLIPSAY_APP_ORIGIN, headers = {}, raw } = {}) {
    return new Request(settings.ECLIPSAY_APP_ORIGIN + "/api/ownership-offline", { method,
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(method === "GET" ? {} : { "Content-Type": "application/json", ...(origin === null ? {} : { Origin: origin }) }), ...headers },
      ...(method === "GET" ? {} : { body: raw ?? JSON.stringify(body) }) });
  }
  async function rejected(promise, status) {
    await assert.rejects(promise, (error) => error.status === status && !error.message.includes(marker) && error.cause === undefined);
  }
  const dataCalls = () => calls.filter((call) => /\/rpc\/eclipsay_data_/.test(call.path));
  const writes = [
    (options) => access.createRequestOwnedDraft(request("POST", options)),
    (options) => access.patchRequestOwnedDraft(request("PATCH", options), drafts[0].id),
    (options) => access.deleteRequestOwnedDraft(request("DELETE", options), drafts[0].id),
    (options) => access.createRequestOwnedFragment(request("POST", options), drafts[0].id),
    (options) => access.deleteRequestOwnedFragment(request("DELETE", options), drafts[0].id, fragments[0].id),
  ];
  const validBodies = [{}, { expectedVersion: 1, skills: [] }, { expectedVersion: 1 },
    { expectedVersion: 1, text: "片段", sourceKind: "pasted" }, { expectedVersion: 1 }];
  const readFns = [
    (req) => access.getRequestOwnedResource(req, "training_profiles", drafts[0].id),
    (req) => access.listRequestOwnedResources(req, "training_profiles"),
    (req) => access.listRequestOwnedRelated(req, "training_profiles", drafts[0].id, "source_fragments"),
  ];
  const beforeAnonymous = dataCalls().length;
  for (const read of readFns) await rejected(read(request("GET", { cookie: null, headers: { Authorization: `Bearer ${a.accessToken}`, "oai-authenticated-user-id": a.user.id } })), 401);
  for (let i = 0; i < writes.length; i++) await rejected(writes[i]({ cookie: null, body: validBodies[i] }), 401);
  assert.equal(dataCalls().length, beforeAnonymous);passed("All eight request entry points reject header-only identity without reaching data RPCs");
  for (const read of readFns) {
    const before = calls.length;
    await read(request("GET", { headers: { Authorization: `Bearer ${b.accessToken}`, "oai-authenticated-user-id": b.user.id, "x-owner-id": b.user.id } }));
    assert.deepEqual(calls.slice(before).map((call) => call.path), ["/v1/rdb/rest/rpc/eclipsay_auth_read", "/auth/v1/user/me", dataCalls().at(-1).path]);
    assert.equal(dataCalls().at(-1).token, a.accessToken);
  }
  passed("Every read resolves the shared cookie and provider anew; forged bearer and owner headers cannot select identity");
  for (const name of data.DATA_RESOURCES) {
    const foreign = [...resources.get(name).values()].find((row) => row.owner_id === b.user.id);
    assert.ok(foreign);await rejected(access.getRequestOwnedResource(request(), name, foreign.id), 404);
    await rejected(access.getRequestOwnedResource(request(), name, randomUUID()), 404);
    const rows = await access.listRequestOwnedResources(request(), name);
    assert.ok(rows.every((row) => row.owner_id === a.user.id));
  }
  const bRows = await access.listRequestOwnedResources(request("GET", { cookie: capB.cookie,
    headers: { Authorization: `Bearer ${a.accessToken}`, "oai-authenticated-user-id": a.user.id } }), "training_profiles");
  assert.deepEqual(bRows.map((row) => row.id), [drafts[1].id]);assert.equal(dataCalls().at(-1).token, b.accessToken);
  passed("Seven resource get/list facades remain scoped to the cookie owner; foreign and nonexistent IDs share 404");
  for (const [parentName, parentId, childName] of [["training_profiles", drafts[0].id, "source_fragments"],
    ...["turns", "evaluations", "operations", "product_events"].map((name) => ["training_sessions", sessions[0].id, name])]) {
    const rows = await access.listRequestOwnedRelated(request(), parentName, parentId, childName);
    assert.equal(rows.length, 1);assert.equal(rows[0].owner_id, a.user.id);
    assert.equal(rows[0][parentName === "training_profiles" ? "profile_id" : "session_id"], parentId);
    assert.ok(!JSON.stringify(rows).includes(marker));
  }
  for (const id of [drafts[1].id, randomUUID()]) await rejected(access.listRequestOwnedRelated(request(), "training_profiles", id, "source_fragments"), 404);
  assert.deepEqual(await access.listRequestOwnedRelated(request(), "training_profiles", anotherDraft.id, "source_fragments"), []);
  passed("All allowed parent-child reads bind both owner and exact parent, preserving missing/foreign versus empty semantics");
  const beforeBadRead = dataCalls().length;
  for (const [parent, child] of [["profiles", "source_fragments"], ["training_profiles", "turns"], ["training_sessions", "source_fragments"]]) {
    await rejected(access.listRequestOwnedRelated(request(), parent, drafts[0].id, child), 400);
  }
  for (const options of [{ ownerId: b.user.id }, { identity: b }, { beforeCreatedAt: stamp }, { beforeId: randomUUID() }, { limit: 51 }]) {
    await rejected(access.listRequestOwnedResources(request(), "training_profiles", options), 400);
    await rejected(access.listRequestOwnedRelated(request(), "training_profiles", drafts[0].id, "source_fragments", options), 400);
  }
  await rejected(access.getRequestOwnedResource(request(), "auth.users", drafts[0].id), 400);
  await rejected(access.getRequestOwnedResource(request(), "training_profiles", "not-uuid"), 400);
  assert.equal(dataCalls().length, beforeBadRead);passed("Arbitrary resources, parent-child pairs, forged owner filters and malformed cursors fail before data transport");
  for (let i = 0; i < writes.length; i++) {
    for (const options of [{ origin: null }, { origin: "https://attacker.example" }, { headers: { "sec-fetch-site": "cross-site" } }]) {
      await rejected(writes[i]({ body: validBodies[i], ...options }), 403);
    }
    await rejected(writes[i]({ raw: "{" }), 400);
    await rejected(writes[i]({ raw: "[]" }), 400);
    await rejected(writes[i]({ body: validBodies[i], headers: { "Content-Type": "text/plain" } }), 415);
    await rejected(writes[i]({ raw: "x".repeat(8193) }), 413);
  }
  assert.equal(dataCalls().length, beforeBadRead);passed("All five write facades enforce same-origin, JSON object/content type and streamed 8 KB limit before data calls");
  const prohibited = ["owner", "ownerId", "owner_id", "identity", "accessToken", "id", "status", "version", "created_at", "createdAt", "updated_at", "profile_id", "profileId", "userId", "__proto__"];
  for (let i = 0; i < writes.length; i++) {
    for (const key of prohibited) await rejected(writes[i]({ body: { ...validBodies[i], ...JSON.parse(`{"${key}":"forged"}`) } }), 400);
  }
  assert.equal(dataCalls().length, beforeBadRead);passed("Every write rejects all owner, identity, ID, lifecycle, timestamp and parent fields outside its exact body allowlist");
  for (const body of [{ education: null }, { skills: {} }, { experiences: Array.from({ length: 101 }, () => ({})) }]) await rejected(writes[0]({ body }), 400);
  for (const body of [{ skills: [] }, { expectedVersion: 1 }, { expectedVersion: 0, skills: [] }, { expectedVersion: 1.2, skills: [] },
    { expectedVersion: Number.MAX_SAFE_INTEGER, skills: [] }, { expectedVersion: "1", skills: [] }, { expectedVersion: 1, education: null }]) await rejected(writes[1]({ body }), 400);
  for (const body of [{}, { expectedVersion: -1 }, { expectedVersion: Number.MAX_SAFE_INTEGER }]) {
    await rejected(writes[2]({ body }), 400);await rejected(writes[4]({ body }), 400);
  }
  for (const body of [{ expectedVersion: 1, text: "", sourceKind: "pasted" }, { expectedVersion: 1, text: " \n ", sourceKind: "pasted" },
    { expectedVersion: 1, text: "a\0b", sourceKind: "pasted" }, { expectedVersion: 1, text: "ok", sourceKind: "unknown" }, { text: "ok", sourceKind: "pasted" }]) await rejected(writes[3]({ body }), 400);
  assert.equal(dataCalls().length, beforeBadRead);passed("Array bounds, required CAS versions, safe increment range and fragment content/source validation reject invalid bodies locally");
  const created = await access.createRequestOwnedDraft(request("POST", { body: { education: [{ school: "合成学校" }], skills: ["合成技能"] }, headers: { Authorization: `Bearer ${b.accessToken}` } }), b);
  assert.equal(created.owner_id, a.user.id);assert.equal(created.version, 1);assert.equal(created.status, "draft");assert.deepEqual(created.experiences, []);
  assert.equal(dataCalls().at(-1).token, a.accessToken);
  let updated = await access.patchRequestOwnedDraft(request("PATCH", { body: { expectedVersion: 1, experiences: [{ role: "合成职责" }] } }), created.id);
  assert.equal(updated.version, 2);assert.deepEqual(updated.skills, ["合成技能"]);
  assert.deepEqual(dataCalls().at(-1).body, { p_id: created.id, p_expected_version: 1, p_education: null, p_experiences: [{ role: "合成职责" }], p_skills: null });
  passed("Create derives owner from verified cookie and patch sends omitted fields as null without accepting an extra caller identity");
  const race = await Promise.allSettled(["甲", "乙"].map((skill) => access.patchRequestOwnedDraft(request("PATCH", { body: { expectedVersion: 2, skills: [skill] } }), created.id)));
  assert.equal(race.filter((item) => item.status === "fulfilled").length, 1);
  assert.equal(race.find((item) => item.status === "rejected").reason.status, 409);
  assert.equal(resources.get("training_profiles").get(created.id).version, 3);
  passed("Simulated atomic RPC CAS permits one of two same-version patches and reports the stale contender as 409");
  for (const id of [drafts[1].id, randomUUID()]) {
    await rejected(access.patchRequestOwnedDraft(request("PATCH", { body: { expectedVersion: 1, skills: [] } }), id), 404);
    await rejected(access.deleteRequestOwnedDraft(request("DELETE", { body: { expectedVersion: 1 } }), id), 404);
    await rejected(access.createRequestOwnedFragment(request("POST", { body: { expectedVersion: 1, text: "a", sourceKind: "pasted" } }), id), 404);
  }
  for (const fn of [
    () => access.patchRequestOwnedDraft(request("PATCH", { body: { expectedVersion: 1, skills: [] } }), confirmed.id),
    () => access.deleteRequestOwnedDraft(request("DELETE", { body: { expectedVersion: 1 } }), confirmed.id),
    () => access.createRequestOwnedFragment(request("POST", { body: { expectedVersion: 1, text: "a", sourceKind: "pasted" } }), confirmed.id),
  ]) await rejected(fn(), 409);
  passed("Cross-owner/missing drafts stay indistinguishable and confirmed records cannot be changed through draft or fragment writes");
  const fragment = await access.createRequestOwnedFragment(request("POST", { body: { expectedVersion: 3, text: "  合成片段  ", sourceKind: "user_edited" } }), created.id);
  assert.equal(fragment.data.text, "  合成片段  ");assert.equal(fragment.parentVersion, 4);assert.equal(fragment.data.profile_id, created.id);
  await rejected(access.patchRequestOwnedDraft(request("PATCH", { body: { expectedVersion: 3, skills: [] } }), created.id), 409);
  await rejected(access.deleteRequestOwnedFragment(request("DELETE", { body: { expectedVersion: 4 } }), created.id, fragments[1].id), 404);
  await rejected(access.deleteRequestOwnedFragment(request("DELETE", { body: { expectedVersion: 4 } }), anotherDraft.id, fragment.data.id), 404);
  assert.ok(resources.get("source_fragments").has(fragment.data.id));
  const removed = await access.deleteRequestOwnedFragment(request("DELETE", { body: { expectedVersion: 4 } }), created.id, fragment.data.id);
  assert.deepEqual(removed, { id: fragment.data.id, parentVersion: 5 });
  await rejected(access.deleteRequestOwnedDraft(request("DELETE", { body: { expectedVersion: 4 } }), created.id), 409);
  const cascade = await access.createRequestOwnedFragment(request("POST", { body: { expectedVersion: 5, text: "待级联", sourceKind: "uploaded" } }), created.id);
  assert.deepEqual(await access.deleteRequestOwnedDraft(request("DELETE", { body: { expectedVersion: 6 } }), created.id), { id: created.id });
  assert.ok(!resources.get("source_fragments").has(cascade.data.id));
  passed("Fragment writes preserve evidence whitespace, increment parent CAS, reject mixed parents/owners, and simulated draft deletion cascades its fragments");
  const paged = await access.listRequestOwnedRelated(request(), "training_sessions", sessions[0].id, "turns", { limit: 1, beforeCreatedAt: stamp, beforeId: "ffffffff-ffff-ffff-ffff-ffffffffffff" });
  assert.equal(paged.length, 1);assert.equal(dataCalls().at(-1).body.p_before_created_at, stamp);
  passed("Related pagination forwards the bounded pair cursor without losing PostgreSQL microseconds");
  const beforeInvalidSession = dataCalls().length;
  const expiredCap = cookieFor(a, { expired: true }), revokedCap = cookieFor(a);
  capabilities.get(revokedCap.sid).revoked = true;
  for (const cap of [expiredCap, revokedCap]) {
    await rejected(access.listRequestOwnedResources(request("GET", { cookie: cap.cookie }), "training_profiles"), 401);
  }
  providerMismatch = true;await rejected(access.listRequestOwnedResources(request(), "training_profiles"), 401);providerMismatch = false;
  assert.equal(dataCalls().length, beforeInvalidSession);passed("Expired/revoked sessions and provider-owner mismatches cannot reach business data");
  for (const value of ["auth-store", "provider", "data-network", "data-outage", "missing-migration"]) {
    failure = value;await rejected(access.listRequestOwnedResources(request(), "training_profiles"), 503);
  }
  failure = "normal";delete process.env.CLOUDBASE_ENV_ID;
  await rejected(access.listRequestOwnedResources(request(), "training_profiles"), 503);Object.assign(process.env, settings);
  passed("Auth store, provider, data transport, missing migration and configuration failures return safe errors without local data fallback");
  for (const change of [{ owner_id: b.user.id }, { profile_id: drafts[1].id }, { id: "invalid" }]) {
    replyOverride = (result) => ({ ...result, items: result.items.map((row) => ({ ...row, ...change })) });
    await rejected(access.listRequestOwnedRelated(request(), "training_profiles", drafts[0].id, "source_fragments"), 503);
  }
  replyOverride = () => ({ status: "ok", items: [{ ...fragments[0] }, { ...fragments[0] }] });
  await rejected(access.listRequestOwnedRelated(request(), "training_profiles", drafts[0].id, "source_fragments", { limit: 1 }), 503);
  replyOverride = () => ({ status: "ok", data: { ...drafts[0], owner_id: b.user.id } });
  await rejected(access.createRequestOwnedDraft(request("POST")), 503);
  replyOverride = undefined;passed("Wrong-owner, wrong-parent, malformed and excessive provider results fail closed even when the envelope says ok");
  const report = { generatedAt: new Date().toISOString(),
    commit: spawnSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim(),
    dirty: Boolean(spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8", windowsHide: true }).stdout.trim()),
    passed: true, cases: checks.length, checks, realCloudCalls: 0, emailsSent: 0,
    boundary: "Offline Request -> encrypted session capability -> simulated auth/provider -> real TypeScript access/client -> simulated data RPCs. Simulated ownership, CAS and cascade do not prove real PostgreSQL RLS, grants, constraints, locking, JWT validity or cloud availability." };
  mkdirSync(new URL("../artifacts/g1/", import.meta.url), { recursive: true });
  writeFileSync(new URL("../artifacts/g1/ownership-offline.json", import.meta.url), JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify(report, null, 2));
} finally {
  globalThis.fetch = originalFetch;
  for (const name of ["CLOUDBASE_ENV_ID", "CLOUDBASE_PUBLISHABLE_KEY", "ECLIPSAY_APP_ORIGIN", "ECLIPSAY_AUTH_COOKIE_SECRET"]) {
    if (savedEnv[name] === undefined) delete process.env[name];else process.env[name] = savedEnv[name];
  }
  await server.close();
}
