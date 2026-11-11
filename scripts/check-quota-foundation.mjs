import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { createServer } from "vite";
import { root } from "./data/cloud.mjs";
import { assertIsolatedCheckout } from "./baseline/environment.mjs";
import { reportBase, saveReport } from "./quota/harness.mjs";
import { checkQuotaRoutes } from "./quota/routes.mjs";

assert.equal(process.argv.length, 2);assertIsolatedCheckout(root);
const report = reportBase("Offline real quota/request modules with controlled RPC responses. No real PG, locks, JWT validity, clock recovery or cloud availability is proved. No build or paid supplier calls.");
const saved = { ...process.env }, originalFetch = globalThis.fetch;
const server = await createServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true, hmr: false } });
let step = "setup";
const pass = name => report.checks.push({ name, passed: true });
try {
  const publishable = `offline.${Buffer.from(JSON.stringify({ role: "anon" })).toString("base64url")}.${"x".repeat(1100)}`;
  Object.assign(process.env, { CLOUDBASE_ENV_ID: "fresh-bird-d9gul4kvh7a8b733f", ECLIPSAY_APP_ORIGIN: "http://localhost:3210", ECLIPSAY_AUTH_COOKIE_SECRET: randomBytes(32).toString("hex"),
    CLOUDBASE_PUBLISHABLE_KEY: publishable.slice(0, 587), CLOUDBASE_PUBLISHABLE_KEY_SUFFIX: publishable.slice(587) });
  const core = await server.ssrLoadModule("/lib/server/quota/client.ts"), access = await server.ssrLoadModule("/lib/server/quota/request.ts");
  const id = randomUUID(), trace = [];let mode = "normal", sealed, reserve, calls = 0;
  globalThis.fetch = async (url, options) => {
    assert.equal(new URL(url).origin, "https://fresh-bird-d9gul4kvh7a8b733f.api.tcloudbasegateway.com");
    assert.equal(options.headers.Authorization, `Bearer ${publishable}`);assert.equal(options.redirect, "error");assert.equal(options.cache, "no-store");assert.ok(options.signal);
    const op = new URL(url).pathname.split("eclipsay_quota_")[1], body = JSON.parse(options.body);trace.push(op);
    assert.match(body.p_proof, /^[a-f0-9]{64}$/);assert.ok(!JSON.stringify(body).includes("synthetic-private-material"));
    if (mode === "network") throw new Error("PRIVATE_PROVIDER_SQL_TOKEN");
    if (mode === "oversized") return new Response("x".repeat(2 * 1024 * 1024 + 65537));
    if (op === "reserve") {
      reserve = body;
      if (["limited", "busy", "conflict", "unknown", "expired"].includes(mode)) return Response.json({ status: mode });
      if (mode === "cached") return Response.json({ status: "cached", id, sealed_result: sealed });
      return Response.json({ status: "reserved", id });
    }
    if (op === "start") {
      if (mode === "start-failure") throw new Error("PRIVATE_PROVIDER_SQL_TOKEN");
      return Response.json({ status: "running", id });
    }
    if (op === "finish") { sealed = body.p_result;assert.ok(!sealed.includes("synthetic-private-material"));return Response.json({ status: "succeeded", id }); }
    if (op === "release") return Response.json({ status: "released" });
    if (op === "unknown") return Response.json({ status: "unknown" });
    if (op === "recover") return Response.json({ status: "ok", released: 1, unknown: 1, cleared: 1 });
    throw new Error("Unexpected RPC");
  };
  const input = { actor: { kind: "user", id: "synthetic-owner-a" }, kind: "model", idempotencyKey: randomUUID(), units: 1,
    request: { text: "synthetic-private-material" }, run: async () => { calls++;return { feedback: "synthetic-private-material", score: null }; } };
  async function rejects(promise, status, code) { await assert.rejects(promise, error => error.status === status && (!code || error.code === code) && !error.message.includes("PRIVATE_PROVIDER_SQL_TOKEN")); }
  step = "validate before transport";
  for (const units of [0, -1, 1.5, 17, "1", null]) await rejects(core.executePaid({ ...input, units }), 400);
  for (const idempotencyKey of ["short", "x".repeat(129), "bad key with spaces"]) await rejects(core.executePaid({ ...input, idempotencyKey }), 400);
  for (const request of [undefined, NaN, new Date(), [undefined], { value: undefined }]) await rejects(core.executePaid({ ...input, request }), 400);
  assert.equal(trace.length, 0);assert.equal(calls, 0);pass(step);
  step = "reserve/start/run/finish ordering and encrypted whole JSON cache";
  assert.deepEqual(await core.executePaid(input), { feedback: "synthetic-private-material", score: null });
  assert.deepEqual(trace, ["reserve", "start", "finish"]);assert.equal(calls, 1);
  mode = "cached";assert.deepEqual(await core.executePaid(input), { feedback: "synthetic-private-material", score: null });assert.equal(calls, 1);pass(step);
  step = "cache is bound to owner request and ciphertext integrity";
  await rejects(core.executePaid({ ...input, actor: { kind: "user", id: "synthetic-owner-b" } }), 503);
  await rejects(core.executePaid({ ...input, request: { changed: true } }), 503);
  const validSealed = sealed;sealed = sealed.slice(0, -5) + "aaaaa";await rejects(core.executePaid(input), 503);sealed = validSealed;assert.equal(calls, 1);pass(step);
  step = "all reservation rejection states call upstream zero times";
  for (const [state, status, code] of [["limited", 429, "QUOTA_EXCEEDED"], ["busy", 409, "QUOTA_IN_PROGRESS"], ["conflict", 409, "QUOTA_IDEMPOTENCY_CONFLICT"], ["unknown", 409, "QUOTA_UNKNOWN"], ["expired", 409, "QUOTA_RESULT_EXPIRED"]]) {
    mode = state;await rejects(core.executePaid(input), status, code);
  }
  assert.equal(calls, 1);pass(step);
  step = "failed start releases only its lease before any external request";
  mode = "start-failure";trace.length = 0;await rejects(core.executePaid(input), 503);assert.deepEqual(trace, ["reserve", "start", "release"]);assert.equal(calls, 1);pass(step);
  step = "post-start generic error becomes unknown without refund or retry";
  mode = "normal";trace.length = 0;await rejects(core.executePaid({ ...input, run: async () => { calls++;throw new Error("PRIVATE_PROVIDER_SQL_TOKEN"); } }), 409, "QUOTA_UNKNOWN");
  assert.deepEqual(trace, ["reserve", "start", "unknown"]);assert.equal(calls, 2);pass(step);
  step = "explicit proof of not-dispatched releases the reservation";
  trace.length = 0;await rejects(core.executePaid({ ...input, run: async () => { throw new core.QuotaNotExecutedError(); } }), 503, "QUOTA_NOT_EXECUTED");assert.deepEqual(trace, ["reserve", "start", "release"]);pass(step);
  step = "preview budget rejects scoring before dispatch and releases only that reservation";
  {
    const scoring=await server.ssrLoadModule("/lib/scoring/scoring-service.ts");
    const quotaFetch=globalThis.fetch;
    const oldMode=process.env.NODE_ENV, oldKey=process.env.DEEPSEEK_API_KEY, oldUrl=process.env.DEEPSEEK_BASE_URL;
    try {
      Object.assign(process.env,{NODE_ENV:"development",DEEPSEEK_API_KEY:"offline",DEEPSEEK_BASE_URL:"https://api.deepseek.com"});
      globalThis.fetch=async(url,options)=>new URL(url).hostname==="api.deepseek.com"
        ? Promise.reject(new Error("10 CNY acceptance budget exhausted")) : quotaFetch(url,options);
      trace.length=0;
      await rejects(core.executePaid({...input,run:()=>scoring.scoreConversation({
        mode:"defense",difficulty:"普通",trainingLanguage:"zh",feedbackLanguage:"zh",
        turns:[{question:"你负责哪一步？",answer:"我负责测试。"}],
      })}),503,"QUOTA_PREVIEW_BUDGET");
      assert.deepEqual(trace,["reserve","start","release"]);pass(step);
    } finally {
      globalThis.fetch=quotaFetch;
      for(const [key,value] of Object.entries({NODE_ENV:oldMode,DEEPSEEK_API_KEY:oldKey,DEEPSEEK_BASE_URL:oldUrl})){
        if(value===undefined)delete process.env[key];else process.env[key]=value;
      }
    }
  }
  step = "request ordering canonicalization and server units participate in digest";
  await core.executePaid({ ...input, request: { a: 1, b: 2 } });const firstDigest = reserve.p_request_digest;
  await core.executePaid({ ...input, request: { b: 2, a: 1 } });assert.equal(reserve.p_request_digest, firstDigest);
  await core.executePaid({ ...input, request: { a: 1, b: 2 }, units: 12 });assert.notEqual(reserve.p_request_digest, firstDigest);assert.equal(reserve.p_units, 12);
  await core.executePaid({ ...input, units: 16 });assert.equal(reserve.p_units, 16);pass(step);
  step = "low-level callers cannot override server purpose proof";
  await core.quotaRpc("reserve", { p_proof: "forged" });assert.notEqual(reserve.p_proof, "forged");pass(step);
  step = "bounded transport failures expose only safe errors";
  for (const state of ["network", "oversized"]) { mode = state;await rejects(core.executePaid(input), 503); }mode = "normal";pass(step);
  const make = (cookie, source = "http://localhost:3210", key = randomUUID()) => new Request("http://localhost:3210/api/question", { method: "POST", headers: { Origin: source, "Idempotency-Key": key, ...(cookie ? { Cookie: cookie } : {}) } });
  step = "guest cookie is opaque stable HttpOnly and invalid login never downgrades";
  const guest = await access.resolveQuotaActor(make());assert.equal(guest.actor.kind, "guest");assert.match(guest.cookie, /HttpOnly/);assert.match(guest.cookie, /SameSite=Strict/);
  const cookie = guest.cookie.split(";", 1)[0];assert.deepEqual((await access.resolveQuotaActor(make(cookie))).actor, guest.actor);
  assert.notEqual((await access.resolveQuotaActor(make())).actor.id, guest.actor.id);
  await rejects(access.resolveQuotaActor(make("eclipsay_session=invalid")), 401);await rejects(access.resolveQuotaActor(make(cookie, "https://attacker.example")), 403);pass(step);
  step = "HTTP JSON adapter caches whole response and never calls run when denied";
  mode = "limited";let ran = 0;const limited = await access.executePaidResponse(make(cookie), { kind: "model", units: 1, input: {} }, async () => { ran++;return Response.json({}); });assert.equal(limited.status, 429);assert.equal(ran, 0);
  mode = "normal";const result = await access.executePaidResponse(make(cookie), { kind: "model", units: 1, input: {} }, async () => { ran++;return Response.json({ answer: "ok" }, { status: 201 }); });assert.equal(result.status, 201);assert.deepEqual(await result.json(), { answer: "ok" });assert.equal(ran, 1);pass(step);
  step = "six paid route transport and budget matrix";
  await checkQuotaRoutes(server, pass);
  report.passed = true;
} catch (error) {
  report.failure = { step, message: "Quota offline assertion failed; raw provider and credential output withheld." };
  if (typeof error?.actual === "number") report.failure.actual = error.actual;
  if (typeof error?.expected === "number") report.failure.expected = error.expected;
  process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
  for (const key of ["CLOUDBASE_ENV_ID", "CLOUDBASE_PUBLISHABLE_KEY", "CLOUDBASE_PUBLISHABLE_KEY_SUFFIX", "ECLIPSAY_APP_ORIGIN", "ECLIPSAY_AUTH_COOKIE_SECRET"]) { if (saved[key] === undefined) delete process.env[key];else process.env[key] = saved[key]; }
  try { await server.close(); } catch { report.cleanupFailure = true;report.passed = false;process.exitCode = 1; }
  saveReport("offline", report);
}
