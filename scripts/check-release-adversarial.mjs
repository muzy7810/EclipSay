import assert from "node:assert/strict";
import { createServer } from "vite";
import { quotaOffline } from "./quota/offline.mjs";

const server = await createServer({ configFile: false, root: process.cwd(), resolve: { alias: { "@": process.cwd() } }, server: { middlewareMode: true, hmr: false } });
const originalFetch = globalThis.fetch;
const quota = quotaOffline();
const variables = ["DEEPSEEK_API_KEY", "TENCENT_SOE_POC_ENABLED", "TENCENT_ASR_APP_ID", "TENCENT_ASR_SECRET_ID", "TENCENT_ASR_SECRET_KEY"];
const previous = variables.map((name) => process.env[name]);
variables.forEach((name) => { process.env[name] = name === "TENCENT_SOE_POC_ENABLED" ? "1" : "test-only"; });
let sequence = 0;
let providerCalls = 0;
const checks = [];
function request(path, body, options = {}) {
  return new Request(`http://localhost/api/${path}`, { method: "POST", ...options,
    headers: { "Content-Type": "application/json", Origin: "http://localhost", "x-real-ip": `test-${sequence++}`, ...options.headers },
    body: JSON.stringify(body) });
}
try {
  globalThis.fetch = async () => { providerCalls++; throw new Error("Unexpected paid provider call"); };
  const routes = {};
  for (const path of ["question", "follow-up", "scoring", "ielts/score"]) {
    routes[path] = (await server.ssrLoadModule(`/app/api/${path}/route.ts`)).POST;
    const invalid = [null, [], "invalid", 4, {}, { mode: "__proto__" }, { mode: "constructor" }];
    if (path === "question") invalid.push({ mode: "concept", excludeConcepts: [null] });
    else invalid.push({ mode: "defense", difficulty: "普通", turns: [null] }, { mode: "defense", difficulty: "普通", turns: [{ question: 12, answer: "Hello" }] }, { mode: "defense", difficulty: "普通", turns: { length: 1 } });
    for (const value of invalid) {
      const response = await routes[path](request(path, value));
      assert.equal(response.status, 400, `${path}: malformed body must be 400`);
      assert.equal(typeof (await response.json()).error, "string");
    }
    assert.equal((await routes[path](request(path, {}, { headers: { origin: "https://attacker.example" } }))).status, 403);
    assert.equal((await routes[path](request(path, {}, { headers: { "Content-Type": "text/plain" } }))).status, 415);
    assert.equal((await routes[path](request(path, {}, { headers: { "content-length": "2000000" } }))).status, 413);
    checks.push(`${path}: malformed types, prototype keys, cross-site origin, content type, declared body limit`);
  }
  assert.equal(providerCalls, 0, "Invalid requests must not spend API credits");
  const { readJsonRequest, readFormRequest } = await server.ssrLoadModule("/lib/api-request.ts");
  const { rejectCrossSiteRequest } = await server.ssrLoadModule("/lib/api-request.ts");
  const originCases = [
    ["Next internal address", "http://localhost:8790/api/test", { host: "127.0.0.1:8790", origin: "http://127.0.0.1:8790" }, true],
    ["TLS proxy", "http://localhost:3000/api/test", { host: "preview.example", origin: "https://preview.example" }, true],
    ["IPv6 authority", "http://localhost:8790/api/test", { host: "[::1]:8790", origin: "http://[::1]:8790" }, true],
    ["default HTTPS port", "http://localhost/api/test", { host: "preview.example:443", origin: "https://preview.example" }, true],
    ["different host", "http://localhost/api/test", { host: "preview.example", origin: "https://attacker.example" }, false],
    ["different port", "http://localhost/api/test", { host: "preview.example:8443", origin: "https://preview.example" }, false],
    ["spoofed forwarding", "http://localhost/api/test", { host: "preview.example", origin: "https://attacker.example", "x-forwarded-host": "attacker.example", "x-forwarded-proto": "https", forwarded: "host=attacker.example;proto=https" }, false],
    ["URL cannot override Host", "https://attacker.example/api/test", { host: "preview.example", origin: "https://attacker.example" }, false],
    ["invalid authority", "http://localhost/api/test", { host: "preview.example,attacker.example", origin: "https://preview.example" }, false],
    ["opaque Origin", "http://localhost/api/test", { host: "preview.example", origin: "null" }, false],
    ["non-HTTP Origin", "http://localhost/api/test", { host: "preview.example", origin: "file://preview.example" }, false],
    ["Origin path", "http://localhost/api/test", { host: "preview.example", origin: "https://preview.example/path" }, false],
    ["HTTP downgrade", "https://preview.example/api/test", { host: "preview.example", origin: "http://preview.example" }, false],
    ["cross-site Fetch Metadata", "http://localhost/api/test", { host: "preview.example", origin: "https://preview.example", "sec-fetch-site": "cross-site" }, false],
    ["URL fallback without Host", "https://preview.example/api/test", { origin: "https://preview.example" }, true],
  ];
  for (const [name, url, headers, allowed] of originCases) {
    assert.equal(rejectCrossSiteRequest(new Request(url, { headers })) === null, allowed, name);
  }
  checks.push(`${originCases.length} origin cases: Next authority, TLS proxy, ports, spoofed forwarding and invalid origins`);
  assert.equal((await readJsonRequest(request("question", { huge: "x".repeat(1000) }), 100)).error.status, 413);
  const malformedJson = new Request("http://localhost/api/question", { method: "POST", headers: { "content-type": "application/json" }, body: "{" });
  assert.equal((await readJsonRequest(malformedJson)).error.status, 400);
  const form = new FormData(); form.append("audio", new Blob([new Uint8Array(200)]), "test.wav");
  // Materialize the multipart fixture: Node's synthetic FormData producer can
  // enqueue after cancellation, unlike a real incoming HTTP request stream.
  const encoded = new Response(form);
  assert.equal((await readFormRequest(new Request("http://localhost/api/transcription", { method: "POST", headers: { "content-type": encoded.headers.get("content-type") }, body: await encoded.arrayBuffer() }), 100)).error.status, 413);
  checks.push("actual JSON/multipart byte limits without Content-Length; malformed JSON");

  // A malformed WAV sample rate used to make fallback chunk length zero,
  // leaving its for-loop unable to advance.
  const transcriptionRoute = (await server.ssrLoadModule("/app/api/transcription/route.ts")).POST;
  const wav = new Uint8Array(46); const wavView = new DataView(wav.buffer);
  const label = (offset, value) => [...value].forEach((char, index) => { wav[offset + index] = char.charCodeAt(0); });
  label(0, "RIFF"); label(8, "WAVE"); label(12, "fmt "); wavView.setUint32(16, 16, true);
  wavView.setUint16(20, 1, true); wavView.setUint16(22, 1, true); wavView.setUint32(24, 0, true);
  wavView.setUint16(34, 16, true); label(36, "data"); wavView.setUint32(40, 2, true);
  globalThis.fetch = async () => new Response("Missing", { status: 404 });
  const wavForm = new FormData(); wavForm.append("audio", new Blob([wav], { type: "audio/wav" }), "invalid.wav");
  assert.equal((await transcriptionRoute(new Request("http://localhost/api/transcription", { method: "POST", body: wavForm }))).status, 422);
  checks.push("malformed WAV with zero sample rate rejected before fallback chunk loop");

  const { convertAudioBlobToWav } = await server.ssrLoadModule("/lib/audio-to-wav.ts");
  const priorWindow = globalThis.window; const priorTimer = globalThis.setTimeout;
  let contextClosed = false;
  try {
    globalThis.window = { AudioContext: class {
      decodeAudioData() { return new Promise(() => {}); }
      close() { contextClosed = true; return new Promise(() => {}); }
    } };
    globalThis.setTimeout = (callback, ms, ...args) => priorTimer(callback, ms === 20_000 ? 1 : ms, ...args);
    await assert.rejects(convertAudioBlobToWav(new Blob(["audio"])), /录音文件处理失败/);
    assert.equal(contextClosed, true);
  } finally { globalThis.window = priorWindow; globalThis.setTimeout = priorTimer; }
  checks.push("audio decode timeout settles even when browser context close never resolves (accelerated clock)");

  const { enforceRateLimit } = await server.ssrLoadModule("/lib/api-rate-limit.ts");
  for (let i = 0; i < 120; i++) assert.equal(enforceRateLimit(request("test", {}), { scope: "rotating-ip", limit: 6 }), null);
  assert.equal(enforceRateLimit(request("test", {}), { scope: "rotating-ip", limit: 6 }).status, 429);
  checks.push("rotating spoofed IP headers cannot bypass per-instance aggregate ceiling");

  const { ieltsScoreSchema } = await server.ssrLoadModule("/lib/ielts/score-result.ts");
  assert.equal(ieltsScoreSchema.safeParse({ beta: true, overallBand: 6 }).success, false);
  const criterion = { band: 6, reason: "Real feedback" };
  const score = { beta: true, overallBand: 6, fluencyCoherence: criterion, lexicalResource: criterion, grammaticalRangeAccuracy: criterion, pronunciation: criterion, summary: "Summary", nextStep: "Next step" };
  assert.equal(ieltsScoreSchema.safeParse(score).success, true);
  assert.equal(ieltsScoreSchema.safeParse({ ...score, pronunciation: { ...criterion, band: 12 } }).success, false);
  checks.push("corrupt IELTS cache/network score rejected before rendering; valid score retained");

  const { createSession, createFollowUp } = await server.ssrLoadModule("/lib/practice-session.ts");
  const { createQuestionSelection } = await server.ssrLoadModule("/lib/ielts/questions.ts");
  const storedWindow = globalThis.window; const originalRandom = Math.random;
  try {
    for (const corrupted of ["null", "7", '{"concept:zh:普通":[null,5]}']) {
      globalThis.window = { localStorage: { getItem: () => corrupted, setItem: () => { throw new Error("Blocked storage"); } } };
      for (const mode of ["impromptu", "concept", "defense", "speech"]) assert.ok(createSession(mode).turns[0].question);
    }
    Math.random = () => 0;
    const full = createQuestionSelection("full_mock");
    assert.equal(new Set(full.questionSet.part1TopicIds).size, 2);
    for (const language of ["zh", "en"]) {
      const session = createSession("speech", undefined, language); session.followUpCount = 3;
      for (let round = 0; round < 3; round++) { session.round = round; assert.equal(typeof createFollowUp(session), "string"); }
    }
  } finally { globalThis.window = storedWindow; Math.random = originalRandom; }
  checks.push("corrupt/blocked optional topic storage cannot block training; full mock retains distinct Part 1 topics; third speech fallback exists");

  const turns = [{ question: "Tell me about learning something new.", answer: "I learned to cook using a video and tested the recipe twice." }];
  globalThis.fetch = quota.fetch(async () => Response.json({ choices: [{ message: { content: turns[0].question } }] }));
  let rejected = await routes["follow-up"](request("follow-up", { mode: "defense", turns, language: "en" }));
  assert.equal(rejected.status, 409);assert.equal((await rejected.json()).code, "QUOTA_UNKNOWN");
  globalThis.fetch = quota.fetch(async () => Response.json({ choices: [{ message: { content: "What did you learn? How did you learn it?" } }] }));
  rejected = await routes["follow-up"](request("follow-up", { mode: "defense", turns, language: "en" }));
  assert.equal(rejected.status, 409);assert.equal((await rejected.json()).code, "QUOTA_UNKNOWN");
  globalThis.fetch = quota.fetch(async () => Response.json({ choices: [{ message: { content: "What did you change after testing the recipe?" } }] }));
  assert.equal((await routes["follow-up"](request("follow-up", { mode: "defense", turns, language: "en" }))).status, 200);
  checks.push("repeated and multi-question follow-ups rejected; grounded single question accepted");

  for (const [path, body] of [
    ["question", { mode: "impromptu" }],
    ["follow-up", { mode: "defense", turns }],
    ["scoring", { mode: "impromptu", difficulty: "普通", turns }],
    ["ielts/score", { turns: [{ part: 1, ...turns[0], rawTranscript: turns[0].answer }] }],
  ]) {
    const controller = new AbortController();
    let opened;
    const started = new Promise((resolve) => { opened = resolve; });
    let upstreamSignal;
    globalThis.fetch = quota.fetch(async (_url, init) => new Promise((_resolve, reject) => {
      upstreamSignal = init.signal;
      init.signal.addEventListener("abort", () => reject(new DOMException("Cancelled", "AbortError")), { once: true });
      opened();
    }));
    const pending = routes[path](request(path, body, { signal: controller.signal }));
    await started; controller.abort(); await pending;
    assert.equal(upstreamSignal.aborted, true);
    checks.push(`${path}: cancelled browser request aborts upstream provider`);
  }
  console.log(JSON.stringify({ passed: checks.length, checks, boundary: "Simulated providers; no real service calls or network attacks." }, null, 2));
} finally {
  globalThis.fetch = originalFetch;
  quota.restore();
  variables.forEach((name, i) => { if (previous[i] === undefined) delete process.env[name]; else process.env[name] = previous[i]; });
  await server.close();
}
