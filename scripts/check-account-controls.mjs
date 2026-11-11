import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "vite";
import { root } from "./data/cloud.mjs";

assert.equal(process.argv.length, 2);
const checks = [];
const pass = (name) => checks.push({ name, passed: true });
class MemoryStorage {
  values = new Map();
  get length() { return this.values.size; }
  key(index) { return [...this.values.keys()][index] ?? null; }
  getItem(key) { return this.values.get(String(key)) ?? null; }
  setItem(key, value) { this.values.set(String(key), String(value)); }
  removeItem(key) { this.values.delete(String(key)); }
}

const report = {
  suite: "account-data-controls-offline",
  passed: false,
  checks,
  paidProviderCalls: 0,
  emailsSent: 0,
  boundary: "Deterministic RPC-contract and browser-storage checks. No live database, authentication or deployment is proven.",
};
const savedEnv = { ...process.env };
const originalFetch = globalThis.fetch;
const server = await createServer({ configFile: false, root, resolve: { alias: { "@": root } }, server: { middlewareMode: true, hmr: false } });
try {
  Object.assign(process.env, {
    CLOUDBASE_ENV_ID: "fresh-bird-d9gul4kvh7a8b733f",
    CLOUDBASE_PUBLISHABLE_KEY: "offline.eyJyb2xlIjoiYW5vbiJ9.signature",
    ECLIPSAY_APP_ORIGIN: "http://localhost:3210",
    ECLIPSAY_AUTH_COOKIE_SECRET: "a".repeat(64),
  });
  const data = await server.ssrLoadModule("/lib/server/data/client.ts");
  const guest = await server.ssrLoadModule("/lib/guest-history.ts");
  const identity = { user: { id: "owner-a", displayName: "Synthetic" }, accessToken: "opaque-user-token" };
  const exportPayload = {
    schemaVersion: 1,
    exportedAt: "2026-11-02T10:00:00.000Z",
    profile: { id: "owner-a" },
    trainingProfiles: [{ id: "profile" }],
    sourceFragments: [{ text: "synthetic" }],
    trainingSessions: [{ id: "session" }],
    turns: [{ question: "q", confirmed_answer: "a" }],
    evaluations: [],
    activityEvents: [],
  };
  const requested = [];
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    const body = JSON.parse(options.body || "{}");
    requested.push({ target, method: options.method, authorization: options.headers?.Authorization, body });
    if (target.endsWith("eclipsay_data_account_export")) return Response.json({ status: "ok", data: exportPayload });
    if (target.endsWith("eclipsay_data_account_purge")) return Response.json({
      status: "ok",
      data: {
        schemaVersion: 1, profileMatched: true, trainingProfilesDeleted: 1,
        trainingSessionsDeleted: 1, turnsDeleted: 1, evaluationsDeleted: 0, credentialsDeleted: false,
      },
    });
    return Response.json({ status: "missing" }, { status: 404 });
  };
  assert.deepEqual(await data.exportAccountData(identity), exportPayload);
  assert.equal(requested[0].authorization, "Bearer opaque-user-token");
  assert.deepEqual(requested[0].body, {});
  pass("export uses the authenticated server RPC and accepts the versioned export shape");
  const purged = await data.purgeAccountData(identity);
  assert.equal(purged.credentialsDeleted, false);
  assert.equal(purged.trainingSessionsDeleted, 1);
  assert.deepEqual(requested[1].body, { p_confirmation: "DELETE_MY_LEARNING_DATA" });
  pass("purge requires the dedicated confirmation and never claims credential deletion");

  globalThis.fetch = async () => Response.json({
    status: "ok",
    data: { ...exportPayload, trainingProfiles: "invalid" },
  });
  await assert.rejects(
    () => data.exportAccountData(identity),
    (error) => error?.code === "DATA_UNAVAILABLE",
  );
  pass("malformed export data fails closed");

  const local = new MemoryStorage();
  const session = new MemoryStorage();
  local.setItem(guest.GUEST_HISTORY_KEY, "[]");
  local.setItem("speakup-score:one", "{}");
  local.setItem("unrelated-local", "keep");
  session.setItem(guest.GUEST_ACCESS_KEY, "yes");
  session.setItem("speakup-session", "{}");
  session.setItem("eclipsay:training-bindings:v1", "{}");
  session.setItem("eclipsay:ielts:score:v5:one", "{}");
  session.setItem("unrelated-session", "keep");
  guest.clearGuestLocalData(local, session);
  assert.equal(local.getItem(guest.GUEST_HISTORY_KEY), null);
  assert.equal(local.getItem("speakup-score:one"), null);
  assert.equal(local.getItem("unrelated-local"), "keep");
  assert.equal(session.getItem(guest.GUEST_ACCESS_KEY), null);
  assert.equal(session.getItem("speakup-session"), null);
  assert.equal(session.getItem("unrelated-session"), "keep");
  pass("browser cleanup removes only EclipSay guest and training keys");

  Object.assign(process.env, {
    DEEPSEEK_API_KEY: "offline-model-key",
    DEEPSEEK_BASE_URL: "https://api.deepseek.com",
    TENCENT_ASR_APP_ID: "offline-app",
    TENCENT_ASR_SECRET_ID: "offline-secret-id",
    TENCENT_ASR_SECRET_KEY: "offline-secret-key",
  });
  const healthRoute = await server.ssrLoadModule("/app/api/health/route.ts");
  const healthResponse = healthRoute.GET();
  const health = await healthResponse.json();
  assert.equal(healthResponse.status, 200);
  assert.equal(health.status, "ok");
  assert.deepEqual(health.configured, { auth: true, model: true, asr: true });
  assert.ok(!JSON.stringify(health).includes("offline-secret"));
  process.env.ECLIPSAY_AUTH_COOKIE_SECRET = "<redacted>";
  assert.equal(healthRoute.GET().status, 503);
  pass("health validates account configuration without returning secrets");

  const migration = readFileSync(new URL("../infra/migrations/012_account_controls.sql", import.meta.url), "utf8");
  assert.match(migration, /eclipsay_data_account_export/);
  assert.match(migration, /eclipsay_data_account_purge/);
  assert.match(migration, /DELETE_MY_LEARNING_DATA/);
  assert.match(migration, /credentialsDeleted',false/);
  assert.ok(!/DELETE FROM auth\./i.test(migration));
  assert.match(migration, /GRANT EXECUTE[\s\S]*TO authenticated/);
  pass("migration exports/deletes application data only and grants authenticated execution");

  report.passed = true;
} catch (error) {
  report.failure = { name: error.name, message: "Account controls assertion failed; inspect locally without printing private data." };
  process.exitCode = 1;
} finally {
  globalThis.fetch = originalFetch;
  for (const key of ["CLOUDBASE_ENV_ID", "CLOUDBASE_PUBLISHABLE_KEY", "ECLIPSAY_APP_ORIGIN", "ECLIPSAY_AUTH_COOKIE_SECRET",
    "DEEPSEEK_API_KEY", "DEEPSEEK_BASE_URL", "TENCENT_ASR_APP_ID", "TENCENT_ASR_SECRET_ID", "TENCENT_ASR_SECRET_KEY"]) {
    if (savedEnv[key] === undefined) delete process.env[key]; else process.env[key] = savedEnv[key];
  }
  await server.close();
  mkdirSync("artifacts/g6-account-controls", { recursive: true });
  writeFileSync("artifacts/g6-account-controls/offline.json", JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ passed: report.passed, checks: checks.length }));
}
