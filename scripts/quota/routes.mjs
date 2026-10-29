import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { quotaOffline, pcmWav } from "./offline.mjs";

export async function checkQuotaRoutes(server, pass) {
  const originalFetch = globalThis.fetch, originalSocket = globalThis.WebSocket;
  const quota = quotaOffline("http://localhost:3210");
  const variables = ["DEEPSEEK_API_KEY", "DEEPSEEK_BASE_URL", "TENCENT_ASR_SECRET_ID", "TENCENT_ASR_SECRET_KEY", "TENCENT_SOE_POC_ENABLED", "TENCENT_SOE_APP_ID", "TENCENT_SOE_SECRET_ID", "TENCENT_SOE_SECRET_KEY"];
  const old = variables.map(name => process.env[name]);variables.forEach(name => { process.env[name] = name === "TENCENT_SOE_POC_ENABLED" ? "1" : name === "DEEPSEEK_BASE_URL" ? "https://api.deepseek.com" : "test-only"; });
  let supplierCalls = 0, responder, cookie;
  globalThis.fetch = quota.fetch(async (url, options) => {
    assert.ok(["api.deepseek.com", "asr.ap-guangzhou.tencentcloudapi.com"].includes(new URL(url).hostname));
    supplierCalls++;return responder(url, options);
  });
  const sockets = [];
  globalThis.WebSocket = class {
    handlers = {};closed = false;
    constructor(url) { assert.equal(new URL(url).hostname, "soe.cloud.tencent.com");supplierCalls++;sockets.push(this);queueMicrotask(() => this.emit("message", { data: JSON.stringify({ code: 0 }) })); }
    addEventListener(name, fn) { (this.handlers[name] ??= []).push(fn); }
    emit(name, event) { for (const fn of this.handlers[name] ?? []) fn(event); }
    send(value) { if (typeof value === "string") queueMicrotask(() => this.emit("message", { data: JSON.stringify({ code: 0, final: 1, result: { PronAccuracy: 70 } }) })); }
    close() { this.closed = true;this.emit("close", {}); }
  };
  const turns = [{ question: "Tell me about learning something new.", answer: "I learned to cook using a video and tested the recipe twice." }];
  const criterion = { band: 6, reason: "能够围绕问题说明理由，但具体细节和展开仍然不足。" };
  const model = { contentPerformance: { mode: "impromptu", totalScore: 60,
    dimensions: ["topic_focus", "structure", "content", "coherence"].map((key, index) => ({ key, name: ["主题聚焦度", "结构清晰度", "内容充实度", "表达连贯度"][index], score: 15, maxScore: 25, diagnosis: "观点表达较为清楚。", evidence: "回答说明了学习做饭的具体过程和两次尝试。" })),
    summaryTitle: "理由展开仍然不足", summary: "回答能够围绕问题展开，但是具体理由和细节仍然可以进一步补充。", strength: "能够直接回应问题。", mainProblem: "具体的理由和过程说明仍然不足。", nextStep: "下一次补充一个具体的例子与相应解释。" },
    deliveryAnalysis: { fillerCount: 0, fillerWords: [], repetitionCount: 0, selfCorrectionCount: 0, feedback: "本轮没有明显的填充或无意义重复。" } };
  const jsonModel = value => Response.json({ choices: [{ message: { content: typeof value === "string" ? value : JSON.stringify(value) } }] });
  const routes = {};
  try {
    for (const name of ["question", "follow-up", "scoring", "ielts/score", "transcription", "soe-poc"]) routes[name] = (await server.ssrLoadModule(`/app/api/${name}/route.ts`)).POST;
    const access = await server.ssrLoadModule("/lib/server/quota/request.ts");
    const minted = await access.resolveQuotaActor(new Request("http://localhost:3210/api/question", { method: "POST", headers: { Origin: "http://localhost:3210" } }));cookie = minted.cookie.split(";", 1)[0];
    const make = (name, body, key = randomUUID()) => new Request(`http://localhost:3210/api/${name}`, { method: "POST", headers: { Origin: "http://localhost:3210", Cookie: cookie, "Idempotency-Key": key, ...(body instanceof FormData ? {} : { "Content-Type": "application/json" }) }, body: body instanceof FormData ? body : JSON.stringify(body) });
    const audio = seconds => { const form = new FormData();form.append("audio", new Blob([pcmWav(seconds)], { type: "audio/wav" }), "quota-test.wav");return form; };
    const cases = [
      ["question", { mode: "defense", language: "en" }, 1, () => jsonModel({ question: "Tell me about a time you learned something new.", context: "A general interview." })],
      ["follow-up", { mode: "defense", language: "en", turns }, 1, () => jsonModel("What did you change after testing the recipe?")],
      ["scoring", { mode: "impromptu", difficulty: "普通", turns }, 1, () => jsonModel(model)],
      ["ielts/score", { turns: [{ part: 1, ...turns[0], rawTranscript: turns[0].answer }] }, 1, () => jsonModel({ fluencyCoherence: criterion, lexicalResource: criterion, grammaticalRangeAccuracy: criterion, summary: "能够表达清晰的观点，但支撑仍然可以更加具体。", nextSteps: ["下一次请补充一个具体例子，并解释其作用。"] })],
      ["ielts/score", { turns: [{ part: 1, ...turns[0], rawTranscript: turns[0].answer, soe: { durationSeconds: 5, segments: [{ durationSeconds: 5, pronAccuracy: 70, pronFluency: 70, suggestedScore: 70, words: [] }] } }] }, 2, (_url, options) => JSON.parse(options.body).max_tokens === 500 ? jsonModel({ pronunciation: criterion }) : jsonModel({ fluencyCoherence: criterion, lexicalResource: criterion, grammaticalRangeAccuracy: criterion, summary: "能够表达清晰的观点，但支撑仍然可以更加具体。", nextSteps: ["下一次请补充一个具体例子，并解释其作用。"] })],
      ["transcription", () => audio(600), 12, (_url, options) => { assert.equal(options.headers["X-TC-Action"], "SentenceRecognition");return Response.json({ Response: { Result: "A test transcript", AudioDuration: 50000, WordList: [{ Word: "test", StartTime: 0, EndTime: 1000 }] } }); }],
      ["soe-poc", () => audio(120), 3, () => { throw new Error("SOE must use socket"); }],
    ];
    for (const [name, body, units, provider] of cases) {
      responder = provider;let before = supplierCalls;quota.setLimited(true);
      assert.equal((await routes[name](make(name, typeof body === "function" ? body() : body))).status, 429, name + " rejected by shared quota");assert.equal(supplierCalls, before);
      quota.setLimited(false);const start = quota.trace.length;
      const response = await routes[name](make(name, typeof body === "function" ? body() : body));assert.equal(response.status, 200, name + " valid fixture");
      assert.equal(supplierCalls - before, units, name + " provider calls equals reserved max budget");
      const trace = quota.trace.slice(start);assert.equal(trace[0].op, "reserve");assert.equal(trace[0].units, units);assert.equal(trace.at(-1).op, "finish");
      pass(`Q04 ${name} units=${units}: quota rejection calls zero; successful calls equal budget`);
    }
    assert.ok(sockets.every(socket => socket.closed));
    // A malformed provider score is rejected once. Replaying the same logical
    // operation cannot re-dispatch; only a new, explicit key may assess again.
    responder = () => jsonModel({ ...model, contentPerformance: { ...model.contentPerformance, dimensions: model.contentPerformance.dimensions.map((value, index) => index ? value : { ...value, dependencies: [] }) } });
    const key = randomUUID(), body = cases[2][1], before = supplierCalls;
    let response = await routes.scoring(make("scoring", body, key));assert.equal(response.status, 409);assert.equal((await response.json()).code, "QUOTA_UNKNOWN");assert.equal(supplierCalls - before, 1);
    response = await routes.scoring(make("scoring", body, key));assert.equal(response.status, 409);assert.equal(supplierCalls - before, 1);
    responder = () => jsonModel(model);response = await routes.scoring(make("scoring", body, randomUUID()));assert.equal(response.status, 200);assert.equal(supplierCalls - before, 2);pass("Q04 malformed score: one call then unknown; same key blocked; explicit new operation may succeed");
    const count = supplierCalls, reservations = quota.trace.length;
    delete process.env.CLOUDBASE_ENV_ID;
    assert.equal((await routes.question(make("question", { mode: "concept", language: "en" }))).status, 200);
    assert.equal((await routes["follow-up"](make("follow-up", { mode: "speech", turns: [{ ...turns[0], interactionMode: "none", maxFollowUps: 0 }] }))).status, 200);
    assert.equal(supplierCalls, count);assert.equal(quota.trace.length, reservations);pass("Q04 concept and speech without interaction remain free without cloud config");
  } finally { globalThis.fetch = originalFetch;globalThis.WebSocket = originalSocket;quota.restore();variables.forEach((name, index) => { if (old[index] === undefined) delete process.env[name];else process.env[name] = old[index]; }); }
}
