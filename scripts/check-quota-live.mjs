import assert from "node:assert/strict";
import { createHmac, randomUUID, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createServer } from "node:http";
import { setTimeout as delay } from "node:timers/promises";
import { root, envId, cloudSql, scalar, jsonScalar, sqlLiteral as q, assertAuthorizedEnvironment } from "./data/cloud.mjs";
import { assertIsolatedCheckout } from "./baseline/environment.mjs";
import { reportBase, saveReport, sourceSnapshot, startWorker } from "./quota/harness.mjs";
import { migrationSource, quotaMigrationId, quotaLeaseMigrationId } from "./data/migrations.mjs";

assert.equal(process.argv.length, 2);assertIsolatedCheckout(root);
const report = reportBase("Real shared PG quota RPCs in two independent processes, synthetic trusted server actors and a loopback counting upstream. No real account creation or provider/model/speech requests, no Next build. Route transport interception is verified separately offline.");
const source = sourceSnapshot();report.sourceDigest = source.sha256;
const settings = JSON.parse(readFileSync(path.join(root, "artifacts/local-env/auth.json"), "utf8"));assert.equal(settings.CLOUDBASE_ENV_ID, envId);
const macKey = Buffer.from(settings.ECLIPSAY_AUTH_COOKIE_SECRET, "hex");
const actors = [], workers = [], counts = new Map();let step = "preflight";
const server = createServer(async (request, response) => {
  try {
    assert.equal(request.method, "POST");let text = "";
    for await (const chunk of request) { text += chunk;if (text.length > 2048) throw new Error(); }
    const { label } = JSON.parse(text);assert.match(label, /^[a-zA-Z0-9-]{1,80}$/);
    counts.set(label, (counts.get(label) ?? 0) + 1);await delay(80);
    response.writeHead(200, { "Content-Type": "application/json" });response.end(JSON.stringify({ label, invocation: counts.get(label), score: null }));
  } catch { response.writeHead(400);response.end(); }
});
function actor(kind = "user") {
  const value = { kind, id: "quota-test-" + randomUUID() };
  return registerActor(value);
}
function registerActor(value) {
  const { kind } = value;
  const hash = createHmac("sha256", macKey).update("eclipsay-quota-actor-v1:" + kind + ":" + value.id).digest("hex");
  actors.push({ ...value, hash });return value;
}
function hashOf(value) { return actors.find(entry => entry.id === value.id).hash; }
const pass = name => report.checks.push({ name, passed: true });
let one, two, counterUrl;
function input(value, label = randomUUID(), extra = {}) { return { actor: value, kind: "model", idempotencyKey: randomUUID(), request: { label }, units: 1, counterUrl, label, ...extra }; }
const opRow = id => jsonScalar(`SELECT jsonb_build_object('state',state,'units',units,'day',quota_day,'cache',sealed_result IS NOT NULL) FROM eclipsay_quota_private.operations WHERE id=${q(id)}`);
try {
  report.environment = assertAuthorizedEnvironment();
  report.migrations = [];
  for (const name of [quotaMigrationId, quotaLeaseMigrationId]) {
    const expected = migrationSource(name), applied = scalar(`SELECT sha256 FROM eclipsay_migrations.versions WHERE id=${q(name)}`);
    assert.equal(applied, expected.sha256);report.migrations.push({ id: name, sha256: expected.sha256 });
  }
  pass("004/005 deployed migration ledger matches immutable source SHA256");
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));counterUrl = `http://127.0.0.1:${server.address().port}/count`;
  const runtime = { CLOUDBASE_ENV_ID: envId, CLOUDBASE_PUBLISHABLE_KEY: settings.CLOUDBASE_PUBLISHABLE_KEY, ECLIPSAY_AUTH_COOKIE_SECRET: settings.ECLIPSAY_AUTH_COOKIE_SECRET, ECLIPSAY_APP_ORIGIN: "http://127.0.0.1:31998" };
  workers.push(await startWorker(runtime));workers.push(await startWorker(runtime));assert.notEqual(workers[0].child.pid, workers[1].child.pid);
  [one, two] = workers.map(worker => worker.call);report.workerProcesses = 2;
  step = "Q01 one remaining actor unit with twelve cross-process different keys";
  const limitedActor = actor();
  cloudSql(`INSERT INTO eclipsay_quota_private.buckets(kind,quota_day,scope,actor_hash,used) SELECT 'model',(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date,'user',${q(hashOf(limitedActor))},user_daily-1 FROM eclipsay_quota_private.policies WHERE kind='model'`);
  const limitedInput = input(limitedActor, "actor-race");
  const race = await Promise.all(Array.from({ length: 12 }, (_, index) => (index % 2 ? one : two)("execute", { ...limitedInput, idempotencyKey: randomUUID() })));
  assert.equal(race.filter(value => value.status === 200).length, 1);assert.ok(race.every(value => [200, 429].includes(value.status)));assert.equal(counts.get("actor-race"), 1);pass(step);
  step = "Q02 same key calls once caches whole JSON and rejects changed content";
  const cachedActor = actor(), cachedInput = input(cachedActor, "idempotency-race");
  const same = await Promise.all(Array.from({ length: 12 }, (_, index) => (index % 2 ? one : two)("execute", cachedInput)));
  assert.ok(same.some(value => value.status === 200));assert.ok(same.every(value => value.status === 200 || (value.status === 409 && value.code === "QUOTA_IN_PROGRESS")));
  assert.equal(counts.get("idempotency-race"), 1);
  const replay = await two("execute", cachedInput);assert.equal(replay.status, 200);assert.equal(replay.data.score, null);assert.equal(counts.get("idempotency-race"), 1);
  const conflict = await one("execute", { ...cachedInput, request: { changed: true } });assert.equal(conflict.code, "QUOTA_IDEMPOTENCY_CONFLICT");
  const other = await one("execute", { ...cachedInput, actor: actor(), label: "other-owner" });assert.equal(other.status, 200);assert.equal(counts.get("other-owner"), 1);pass(step);
  step = "Q03 reserved crash expiry refunds but running crash expiry stays unknown";
  for (const state of ["reserved", "running"]) {
    const scenario = input(actor(), "crash-" + state), inspection = await one("inspect", scenario);assert.equal(inspection.status, 200);
    const parameters = inspection.data;
    const reserved = await one("rpc", { name: "reserve", parameters });assert.equal(reserved.data.status, "reserved");const id = reserved.data.id;
    if (state === "running") assert.equal((await two("rpc", { name: "start", parameters: { p_id: id, p_lease_id: parameters.p_lease_id } })).data.status, "running");
    cloudSql(`UPDATE eclipsay_quota_private.operations SET lease_until=clock_timestamp()-interval '1 second' WHERE id=${q(id)} AND actor_hash=${q(hashOf(scenario.actor))}`);
    assert.equal((await one("rpc", { name: "recover", parameters: {} })).data.status, "ok");
    assert.equal(opRow(id).state, state === "reserved" ? "released" : "unknown");
    if (state === "running") {
      assert.equal((await two("execute", scenario)).code, "QUOTA_UNKNOWN");assert.equal(counts.get(scenario.label) ?? 0, 0);
      assert.equal((await one("rpc", { name: "finish", parameters: { p_id: id, p_lease_id: parameters.p_lease_id, p_result: "a".repeat(80) } })).data.status, "unknown");
      assert.equal((await one("rpc", { name: "release", parameters: { p_id: id, p_lease_id: parameters.p_lease_id } })).data.status, "conflict");
    } else assert.equal((await two("execute", scenario)).status, 200);
  }
  pass(step);
  step = "Q03 unknown upstream result never refunds or dispatches a second call";
  const unknownInput = input(actor(), "unknown-upstream", { failAfterCall: true });assert.equal((await one("execute", unknownInput)).code, "QUOTA_UNKNOWN");
  assert.equal((await two("execute", unknownInput)).code, "QUOTA_UNKNOWN");assert.equal(counts.get("unknown-upstream"), 1);pass(step);
  step = "cache expiry keeps the executed key closed rather than replaying it";
  const cachedParameters = (await one("inspect", cachedInput)).data;
  cloudSql(`UPDATE eclipsay_quota_private.operations SET cache_expires_at=clock_timestamp()-interval '1 second' WHERE actor_hash=${q(hashOf(cachedActor))} AND key_hash=${q(cachedParameters.p_key_hash)}`);
  assert.equal((await one("rpc", { name: "recover", parameters: {} })).data.status, "ok");
  assert.equal((await two("execute", cachedInput)).code, "QUOTA_RESULT_EXPIRED");assert.equal(counts.get("idempotency-race"), 1);pass(step);
  step = "server budget accepts twelve ASR units and rejects seventeen locally (actual segmented calls verified offline)";
  const budget = input(actor(), "asr-budget", { kind: "asr", units: 12 });assert.equal((await one("execute", budget)).status, 200);
  assert.equal((await one("execute", { ...budget, idempotencyKey: randomUUID(), units: 17 })).status, 400);pass(step);
  step = "Q03 prior Shanghai day unknown key remains closed on today's quota";
  const prior = input(actor(), "prior-day"), priorParameters = (await one("inspect", prior)).data;
  cloudSql(`BEGIN; SELECT 1 FROM eclipsay_quota_private.gate WHERE singleton FOR UPDATE;
INSERT INTO eclipsay_quota_private.operations(actor_kind,actor_hash,kind,key_hash,request_digest,units,quota_day,state,lease_id)
VALUES('user',${q(hashOf(prior.actor))},'model',${q(priorParameters.p_key_hash)},${q(priorParameters.p_request_digest)},1,(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date-1,'unknown',${q(priorParameters.p_lease_id)});
INSERT INTO eclipsay_quota_private.buckets(kind,quota_day,scope,actor_hash,used) VALUES('model',(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date-1,'global',repeat('0',64),1) ON CONFLICT(kind,quota_day,scope,actor_hash) DO UPDATE SET used=eclipsay_quota_private.buckets.used+1;
COMMIT;`);
  assert.equal((await two("execute", prior)).code, "QUOTA_UNKNOWN");assert.equal(counts.get("prior-day") ?? 0, 0);pass(step);
  step = "Q05 fresh guests cannot reset the shared global remaining unit";
  const preloadActor = actor(), preloadHash = hashOf(preloadActor);
  // The synthetic preload is recorded atomically as owned unknown operations.
  // Cleanup can recover its exact delta even if this response is lost. No
  // policy is changed and other actors' concurrent charges are preserved.
  cloudSql(`DO $preload$ DECLARE d date; remaining integer; part integer; original_used integer; maximum integer; BEGIN
PERFORM 1 FROM eclipsay_quota_private.gate WHERE singleton FOR UPDATE;
d:=(clock_timestamp() AT TIME ZONE 'Asia/Shanghai')::date;
INSERT INTO eclipsay_quota_private.buckets(kind,quota_day,scope,actor_hash,used) VALUES('model',d,'global',repeat('0',64),0) ON CONFLICT DO NOTHING;
SELECT used INTO original_used FROM eclipsay_quota_private.buckets WHERE kind='model' AND quota_day=d AND scope='global';
SELECT global_daily INTO maximum FROM eclipsay_quota_private.policies WHERE kind='model';
remaining:=maximum-1-original_used; IF remaining<0 THEN RAISE EXCEPTION 'Global quota already exhausted'; END IF;
WHILE remaining>0 LOOP
 part:=LEAST(remaining,16);
 INSERT INTO eclipsay_quota_private.operations(actor_kind,actor_hash,kind,key_hash,request_digest,units,quota_day,state,lease_id)
 VALUES('user',${q(preloadHash)},'model',encode(sha256(convert_to(gen_random_uuid()::text,'UTF8')),'hex'),repeat('a',64),part,d,'unknown',gen_random_uuid());
 remaining:=remaining-part;
END LOOP;
UPDATE eclipsay_quota_private.buckets SET used=maximum-1 WHERE kind='model' AND quota_day=d AND scope='global';
END $preload$;`);
  report.injectedGlobalUnits = Number(scalar(`SELECT COALESCE(sum(units),0)::text FROM eclipsay_quota_private.operations WHERE actor_hash=${q(preloadHash)}`));
  const freshGuests = [];
  for (let index = 0; index < 12; index++) {
    const minted = await one("guest", {});assert.equal(minted.status, 200);assert.equal(minted.data.actor.kind, "guest");freshGuests.push(registerActor(minted.data.actor));
  }
  assert.equal(new Set(freshGuests.map(value => value.id)).size, 12);
  const guestCalls = await Promise.all(freshGuests.map((value, index) => (index % 2 ? one : two)("execute", input(value, "guest-global"))));
  assert.equal(guestCalls.filter(value => value.status === 200).length, 1);assert.ok(guestCalls.every(value => [200, 429].includes(value.status)));assert.equal(counts.get("guest-global"), 1);pass(step);
  step = "bare anonymous JWT cannot authorize quota settlement or actor forgery";
  const denied = await fetch(`https://${envId}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/eclipsay_quota_recover`, { method: "POST", redirect: "error", signal: AbortSignal.timeout(10000), headers: { "Content-Type": "application/json", Authorization: `Bearer ${settings.CLOUDBASE_PUBLISHABLE_KEY}` }, body: JSON.stringify({ p_proof: randomBytes(32).toString("hex") }) });
  assert.ok([400, 401, 403].includes(denied.status));
  const deniedBody = await denied.json();assert.match(JSON.stringify(deniedBody), /42501/);report.invalidProofRejected = { status: denied.status, sqlState: "42501" };pass(step);
  for (const worker of workers) for (const value of [settings.ECLIPSAY_AUTH_COOKIE_SECRET, settings.CLOUDBASE_PUBLISHABLE_KEY]) assert.ok(!worker.logs().includes(value));
  report.syntheticUpstreamCalls = [...counts.values()].reduce((sum, value) => sum + value, 0);report.passed = true;
} catch (error) {
  report.failure = { step, message: "Quota live assertion failed; credentials, raw SQL and upstream output withheld." };
  for (const field of ["actual", "expected", "status"]) if (typeof error?.[field] === "number") report.failure[field] = error[field];
  if (typeof error?.code === "string" && /^[A-Z_]+$/.test(error.code)) report.failure.code = error.code;
  process.exitCode = 1;
} finally {
  for (const worker of workers) try { await worker.stop(); } catch { report.processCleanupFailure = true;report.passed = false;process.exitCode = 1; }
  try {
    if (actors.length) {
      const hashes = actors.map(entry => q(entry.hash)).join(",");
      cloudSql(`BEGIN; SELECT 1 FROM eclipsay_quota_private.gate WHERE singleton FOR UPDATE;
DO $cleanup$ DECLARE r record; n integer; BEGIN
FOR r IN SELECT kind,quota_day,sum(units)::integer AS units FROM eclipsay_quota_private.operations WHERE actor_hash IN (${hashes}) AND state<>'released' GROUP BY kind,quota_day LOOP
 UPDATE eclipsay_quota_private.buckets SET used=used-r.units WHERE kind=r.kind AND quota_day=r.quota_day AND scope='global' AND used>=r.units;
 GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Owned quota cleanup accounting mismatch'; END IF;
END LOOP; END $cleanup$;
DELETE FROM eclipsay_quota_private.operations WHERE actor_hash IN (${hashes});
DELETE FROM eclipsay_quota_private.buckets WHERE scope IN ('user','guest') AND actor_hash IN (${hashes}); COMMIT;`);
      assert.equal(scalar(`SELECT ((SELECT count(*) FROM eclipsay_quota_private.operations WHERE actor_hash IN (${hashes}))+(SELECT count(*) FROM eclipsay_quota_private.buckets WHERE scope IN ('user','guest') AND actor_hash IN (${hashes})))::text`), "0");report.cleanedActors = actors.length;report.globalDeltaRestored = true;
    }
  } catch { report.ledgerCleanupFailure = true;report.passed = false;process.exitCode = 1; }
  await new Promise(resolve => server.close(resolve));
  report.sourceUnchanged = sourceSnapshot().sha256 === source.sha256;if (!report.sourceUnchanged) { report.passed = false;process.exitCode = 1; }
  saveReport("live", report);
}
