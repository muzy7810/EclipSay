// Real provider smoke test against the compiled Worker, on loopback only.
// Uses an existing synthetic English WAV; never searches for personal recordings.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { readFile, writeFile, mkdir, stat } from "node:fs/promises";
import { parseEnv } from "node:util";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

const base = "http://127.0.0.1:8787";
const preflightOnly = process.argv.includes("--preflight-only");
const env = parseEnv(await readFile(".env.local", "utf8"));
const secretValues = Object.entries(env).filter(([name, value]) => /secret|api_?key/i.test(name) && value.length >= 8).map(([, value]) => value);
function redact(text) { for (const secret of secretValues) text = text.split(secret).join("[redacted]"); return text; }
await mkdir("artifacts", { recursive: true });
const report = {
  startedAt: new Date().toISOString(),
  scope: "Compiled Worker + existing local server configuration + synthetic English audio. NOT a phone/microphone/production deployment acceptance.",
  base,
  buildTimestamp: (await stat("dist/server/wrangler.json")).mtime.toISOString(),
  cases: [],
  liveCalls: [],
  emulatorStartupRestarts: [],
  raw: {},
};
for (const name of ["DEEPSEEK_API_KEY", "TENCENT_ASR_APP_ID", "TENCENT_ASR_SECRET_ID", "TENCENT_ASR_SECRET_KEY"]) assert.ok(env[name], `${name} missing`);
assert.equal(env.TENCENT_SOE_POC_ENABLED, "1", "SOE must already be enabled; this script does not modify configuration");
const audio = await readFile("artifacts/english-flow-synthetic.wav");
assert.equal(audio.toString("ascii", 0, 4), "RIFF");
assert.equal(audio.toString("ascii", 8, 12), "WAVE");
let pcmBytes = 0;
for (let offset = 12; offset + 8 <= audio.length;) {
  const size = audio.readUInt32LE(offset + 4);
  assert.ok(offset + 8 + size <= audio.length);
  if (audio.toString("ascii", offset, offset + 4) === "fmt ") {
    assert.equal(audio.readUInt16LE(offset + 8), 1);
    assert.equal(audio.readUInt16LE(offset + 10), 1);
    assert.equal(audio.readUInt32LE(offset + 12), 16000);
    assert.equal(audio.readUInt16LE(offset + 22), 16);
  }
  if (audio.toString("ascii", offset, offset + 4) === "data") pcmBytes = size;
  offset += 8 + size + (size % 2);
}
assert.ok(pcmBytes > 0);
report.audio = { source: "existing synthetic fixture", seconds: pcmBytes / 32000, bytes: audio.length };
// Do not accidentally run against an existing preview that may have other bindings.
let occupied = false;
try { await fetch(base, { signal: AbortSignal.timeout(800) }); occupied = true; } catch { /* expected when no preview is running */ }
assert.equal(occupied, false, "Port 8787 is already serving; stop that preview explicitly before this test");
let workerLog = "";
const worker = spawn(process.execPath, [
  "--import", "./scripts/sites-env.mjs", "./node_modules/wrangler/bin/wrangler.js", "dev",
  "--config", "dist/server/wrangler.json", "--local", "--ip", "127.0.0.1", "--port", "8787",
  "--inspector-port", "0", "--env-file", resolve(".env.local"), "--log-level", preflightOnly ? "info" : "error",
  "--show-interactive-dev-session=false",
], { cwd: process.cwd(), windowsHide: true, stdio: ["ignore", "pipe", "pipe"], env: {
  ...process.env,
  WRANGLER_REGISTRY_PATH: resolve(".sites-runtime/release-preview/wrangler-registry"),
  MINIFLARE_REGISTRY_PATH: resolve(".sites-runtime/release-preview/miniflare-registry"),
  WRANGLER_LOG_PATH: resolve(".sites-runtime/release-preview/logs"),
} });
worker.stdout.on("data", (chunk) => { workerLog += chunk.toString(); });
worker.stderr.on("data", (chunk) => { workerLog += chunk.toString(); });
let spawnError;
worker.on("error", (error) => { spawnError = error; });

async function check(name, operation) {
  const started = performance.now();
  try {
    const detail = await operation();
    const item = { name, status: "passed", elapsedMs: Math.round(performance.now() - started), ...detail };
    report.cases.push(item); console.log(JSON.stringify(item)); return true;
  } catch (error) {
    const item = { name, status: "failed", elapsedMs: Math.round(performance.now() - started), error: redact(error.message) };
    report.cases.push(item); console.log(JSON.stringify(item)); return false;
  }
}
async function request(path, init = {}) {
  const start = performance.now();
  const response = await fetch(base + path, { ...init, signal: AbortSignal.timeout(100_000) });
  const text = await response.text();
  let body;
  try { body = JSON.parse(text); } catch { body = { error: text.slice(0, 200) }; }
  return { response, body, elapsedMs: Math.round(performance.now() - start) };
}
async function json(path, body) {
  const result = await request(path, { method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify(body) });
  report.liveCalls.push({ path, status: result.response.status, elapsedMs: result.elapsedMs });
  assert.equal(result.response.status, 200, `${path}: HTTP ${result.response.status}: ${result.body.error || "unknown"}`);
  return result.body;
}
function wavForm(asr = false) {
  const form = new FormData(); form.append("audio", new Blob([audio], { type: "audio/wav" }), "synthetic-release.wav");
  if (asr) { form.append("trainingLanguage", "en"); form.append("recordingDurationMs", String(Math.round(report.audio.seconds * 1000))); }
  return form;
}
function assertBand(value) { assert.ok(typeof value === "number" && Number.isFinite(value) && value >= 1 && value <= 9 && Number.isInteger(value * 2)); }
try {
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (spawnError) throw spawnError;
    if (worker.exitCode !== null) throw new Error(`Worker exited: ${worker.exitCode}`);
    try { ready = (await fetch(base, { signal: AbortSignal.timeout(800) })).ok; } catch { /* bounded startup wait */ }
    if (ready) break;
    await delay(300);
  }
  assert.ok(ready, "Compiled Worker did not become ready");
  await check("compiled routes", async () => {
    for (const path of ["/", "/practice", "/feedback", "/ielts/setup", "/ielts/practice", "/ielts/result"]) {
      const r = await fetch(base + path, { signal: AbortSignal.timeout(10_000) }); await r.arrayBuffer(); assert.equal(r.status, 200, path);
    }
    return { routes: 6 };
  });
  await check("invalid/cross-site requests rejected before paid service", async () => {
    let r = await request("/api/question", { method: "POST", headers: { "Content-Type": "application/json" }, body: "null" }); assert.equal(r.response.status, 400);
    r = await request("/api/scoring", { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://invalid.example" }, body: "{}" }); assert.equal(r.response.status, 403);
    const form = new FormData(); form.append("audio", new Blob([new Uint8Array()], { type: "audio/wav" }), "empty.wav");
    r = await request("/api/soe-poc", { method: "POST", body: form });
    // Wrangler swaps its local proxy target during startup. Only retry this
    // harmless, invalid file on its exact restart response; never retry a paid
    // provider call or mask an application's 503/missing configuration error.
    for (let retry = 0; retry < 2 && r.response.status === 503 && r.body.error?.startsWith("Your worker restarted mid-request."); retry++) {
      report.emulatorStartupRestarts.push({ path: "/api/soe-poc", status: 503, message: r.body.error });
      r = await request("/api/soe-poc", { method: "POST", body: form });
    }
    assert.equal(r.response.status, 422, `empty audio: ${r.body.error}`);
  });
  await check("compiled local concept bank", async () => {
    const body = await json("/api/question", { mode: "concept", difficulty: "普通", trainingLanguage: "en" });
    assert.ok(JSON.stringify(body).length > 20);
  });
  if (!preflightOnly) {
  const results = await Promise.all([
    check("real ASR on synthetic English", async () => {
      const r = await request("/api/transcription", { method: "POST", headers: { Origin: base }, body: wavForm(true) });
      report.liveCalls.push({ path: "/api/transcription", status: r.response.status, elapsedMs: r.elapsedMs, serverTiming: r.response.headers.get("server-timing") });
      assert.equal(r.response.status, 200, `ASR HTTP ${r.response.status}: ${r.body.error}`);
      assert.ok(typeof r.body.transcript === "string" && r.body.transcript.match(/[a-z]+/gi)?.length >= 15);
      report.raw.asr = r.body;
      return { words: r.body.transcript.match(/[a-z]+/gi).length, timingSource: r.body.timing?.source };
    }),
    check("real SOE on same synthetic English", async () => {
      const r = await request("/api/soe-poc", { method: "POST", headers: { Origin: base }, body: wavForm() });
      report.liveCalls.push({ path: "/api/soe-poc", status: r.response.status, elapsedMs: r.elapsedMs, serverTiming: r.response.headers.get("server-timing") });
      assert.equal(r.response.status, 200, `SOE HTTP ${r.response.status}: ${r.body.error}`);
      assert.ok(r.body.segments?.length >= 1);
      for (const segment of r.body.segments) { assert.ok(typeof segment.result?.PronAccuracy === "number"); assert.ok(Array.isArray(segment.rawMessages) && segment.rawMessages.length > 0); }
      report.raw.soe = r.body;
      return { segments: r.body.segments.length, accuracy: r.body.segments[0].result.PronAccuracy, fluency: r.body.segments[0].result.PronFluency, suggestedScore: r.body.segments[0].result.SuggestedScore, words: r.body.segments[0].result.Words?.length };
    }),
  ]);
  if (results[0]) {
    const transcript = report.raw.asr.transcript;
    const question = "Do you think public libraries are still important?";
    report.question = question;
    await check("ordinary English score from real transcript", async () => {
      const body = await json("/api/scoring", { mode: "impromptu", difficulty: "普通", trainingLanguage: "en", feedbackLanguage: "zh", turns: [{ question, answer: transcript, deliveryObservation: { rawTranscript: transcript, recordingDurationMs: Math.round(report.audio.seconds * 1000), timing: report.raw.asr.timing || { source: "none" } } }] });
      const score = body.result?.contentPerformance;
      assert.ok(score && Number.isFinite(score.totalScore) && score.totalScore >= 0 && score.totalScore <= 100);
      assert.ok(typeof score.summary === "string" && score.summary.length > 0);
      report.raw.ordinaryScore = body;
      return { totalScore: score.totalScore, dimensions: score.dimensions?.length };
    });
    if (results[1]) await check("IELTS four criteria from real transcript and fresh SOE", async () => {
      const raw = report.raw.soe;
      const numberOrNull = (value) => typeof value === "number" ? value : null;
      const soe = { durationSeconds: raw.durationSeconds, segments: raw.segments.map((segment) => ({ durationSeconds: segment.durationSeconds, pronAccuracy: numberOrNull(segment.result.PronAccuracy), pronFluency: numberOrNull(segment.result.PronFluency), suggestedScore: numberOrNull(segment.result.SuggestedScore), words: (segment.result.Words || []).map((w) => ({ word: String(w.Word || ""), pronAccuracy: numberOrNull(w.PronAccuracy), pronFluency: numberOrNull(w.PronFluency) })) })) };
      const score = await json("/api/ielts/score", { turns: [{ part: 3, question, answer: transcript, rawTranscript: transcript, soe }] });
      for (const criterion of ["fluencyCoherence", "lexicalResource", "grammaticalRangeAccuracy", "pronunciation"]) { assertBand(score[criterion]?.band); assert.ok(score[criterion].reason?.length > 0); }
      assertBand(score.overallBand);
      report.raw.ieltsScore = score;
      return { criteria: [score.fluencyCoherence.band, score.lexicalResource.band, score.grammaticalRangeAccuracy.band, score.pronunciation.band], overall: score.overallBand };
    });
  }
  }
} catch (error) {
  report.cases.push({ name: "setup", status: "failed", error: redact(error.message) });
} finally {
  if (worker.pid && worker.exitCode === null) {
    if (process.platform === "win32") spawnSync("taskkill", ["/PID", String(worker.pid), "/T", "/F"], { windowsHide: true, stdio: "ignore" });
    else worker.kill("SIGTERM");
  }
  report.finishedAt = new Date().toISOString();
  report.passed = report.cases.length >= (preflightOnly ? 3 : 7) && report.cases.every((c) => c.status === "passed");
  report.privacy = { workerLogSecretMatches: secretValues.filter((v) => workerLog.includes(v)).length, savedLogsRedacted: true };
  await writeFile("artifacts/minimal-release-worker.log", redact(workerLog));
  await writeFile(`artifacts/minimal-release-${preflightOnly ? "preflight" : "live"}.json`, redact(JSON.stringify(report, null, 2)));
  console.log(JSON.stringify({ passed: report.passed, cases: report.cases.length, apiRequests: report.liveCalls, privacy: report.privacy }));
  if (!report.passed || report.privacy.workerLogSecretMatches > 0) process.exitCode = 1;
}
