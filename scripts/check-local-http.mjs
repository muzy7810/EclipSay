import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { assertIsolatedCheckout, baselineEnvironment } from "./baseline/environment.mjs";
import { terminateOwnedProcess } from "./baseline/processes.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
assertIsolatedCheckout(root);
const reservation = createServer();
await new Promise((resolve) => reservation.listen(0, "127.0.0.1", resolve));
const port = reservation.address().port;
await new Promise((resolve) => reservation.close(resolve));

const server = spawn(process.execPath, [
  "--import", new URL("./baseline/offline-network.mjs", import.meta.url).href,
  path.join(root, "node_modules/next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port),
], { cwd: root, env: baselineEnvironment(), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
let output = "";
let spawnError;
server.on("error", (error) => { spawnError = error; });
server.stdout.on("data", (chunk) => { output = (output + chunk).slice(-12000); });
server.stderr.on("data", (chunk) => { output = (output + chunk).slice(-12000); });
const signalHandlers = new Map(["SIGINT", "SIGTERM"].map((signal) => [signal, async () => {
  try { await terminateOwnedProcess(server); }
  finally { process.exit(signal === "SIGINT" ? 130 : 143); }
}]));
for (const [signal, handler] of signalHandlers) process.once(signal, handler);
const base = `http://127.0.0.1:${port}`;
const cases = [];
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (spawnError) throw spawnError;
    if (server.exitCode !== null) throw new Error(`Local server exited: ${output}`);
    try {
      ready = (await fetch(base, { signal: AbortSignal.timeout(1000) })).ok;
    } catch { /* The owned local process may still be starting. */ }
    if (ready) break;
    await delay(250);
  }
  assert.ok(ready, `Local server did not start: ${output}`);
  for (const route of ["/", "/practice", "/feedback", "/ielts/setup", "/ielts/practice", "/ielts/result", "/account", "/account/data", "/help", "/privacy", "/terms"]) {
    const response = await fetch(base + route, { signal: AbortSignal.timeout(10000) });
    assert.equal(response.status, 200, route);
    assert.match(await response.text(), /EclipSay/);
    cases.push(`${route}: HTML 200`);
  }
  const health = await fetch(base + "/api/health", { signal: AbortSignal.timeout(10000) });
  assert.equal(health.status, 503);
  assert.equal(health.headers.get("cache-control"), "no-store, max-age=0");
  const healthBody = await health.json();
  assert.equal(healthBody.status, "degraded");
  assert.equal(healthBody.configured.auth, false);
  cases.push("health endpoint reports missing configuration without exposing secrets");
  const post = (route, body, headers = {}) => fetch(base + route, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
  });
  const concept = await post("/api/question", { mode: "concept", trainingLanguage: "en", difficulty: "普通" });
  assert.equal(concept.status, 200);
  assert.ok((await concept.json()).question);
  cases.push("concept bank: local English question without credentials");
  assert.equal((await post("/api/question", null)).status, 400);
  assert.equal((await post("/api/scoring", {})).status, 400);
  assert.equal((await post("/api/question", {}, { Origin: "https://attacker.invalid" })).status, 403);
  cases.push("malformed and cross-site requests rejected");
  const score = await post("/api/scoring", {
    mode: "defense", difficulty: "普通", trainingLanguage: "en",
    turns: [{ question: "Tell me about yourself.", answer: "I built a course project." }],
  });
  assert.equal(score.status, 503);
  assert.ok((await score.json()).error);
  cases.push("missing provider key: explicit 503, no fake score");
  console.log(JSON.stringify({ passed: cases.length, cases, boundary: "Local production Next build, no paid services; HTTP checks do not prove microphone or rendered browser interaction." }, null, 2));
} catch (error) {
  console.error(output);
  throw error;
} finally {
  await terminateOwnedProcess(server);
  for (const [signal, handler] of signalHandlers) process.removeListener(signal, handler);
}
