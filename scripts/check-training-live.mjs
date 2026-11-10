import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createServer } from "vite";

const baseUrl = process.env.ENGLISH_FLOW_TEST_URL || "http://localhost:5173";
const report = { startedAt: new Date().toISOString(), kind: "Live APIs with synthetic text, NOT microphone/ASR tests", cases: [] };
const server = await createServer({ configFile: false, root: process.cwd(), resolve: { alias: { "@": process.cwd() } }, server: { middlewareMode: true, hmr: false } });
async function post(path, body) {
  const response = await fetch(`${baseUrl}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(90_000) });
  const payload = await response.json();
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}; ${payload.error || "request failed"}`);
  return payload;
}
try {
  const { createSession } = await server.ssrLoadModule("/lib/practice-session.ts");
  const { validateEvaluationResult } = await server.ssrLoadModule("/lib/scoring/schema.ts");
  const modes = process.env.ENGLISH_TEST_MODES?.split(",") ?? ["impromptu", "concept", "defense", "speech"];
  for (const mode of modes) {
    const item = { mode, status: "running", followUps: 0 }; report.cases.push(item);
    try {
      const generated = await post("/api/question", { mode, trainingLanguage: "en", language: "en", difficulty: "普通" });
      const session = createSession(mode, generated, "en");
      assert.ok(!/\p{Script=Han}/u.test(session.turns[0].question), "English question contains Chinese");
      session.turns[0].answer = mode === "defense"
        ? "In a university group project, two members disagreed about our schedule. I asked each person which deadline they could meet, listed the remaining tasks, and suggested a smaller first version. We delivered that version on Friday, then completed the optional section the next week. I learned to clarify constraints before proposing a solution."
        : "I would start by clarifying the central idea in ordinary language, then give a practical example and discuss its limits. In our student group we compared two options using a small trial. The simpler choice saved time, but the other gave us more flexibility. I would consider the people affected rather than assume one option is always best.";
      const original = JSON.stringify(session.turns[0]);
      for (let round = 0; round < session.followUpCount; round++) {
        const task = session.turns[0].task;
        const followUp = await post("/api/follow-up", { mode, difficulty: session.difficulty, trainingLanguage: "en", language: "en", turns: session.turns.map((turn) => ({ ...turn, audience: task?.audience, objective: task?.objective, interactionMode: task?.interactionMode, maxFollowUps: task?.maxFollowUps })) });
        if (mode === "speech" && followUp.shouldAsk === false) break;
        assert.ok(followUp.question && !/\p{Script=Han}/u.test(followUp.question));
        session.turns.push({ question: followUp.question, answer: "I would explain the reason for my choice with one practical example, then check whether the people involved understood the result. If the first approach failed, I would review the constraint before changing the plan." });
        item.followUps++;
      }
      assert.equal(JSON.stringify(session.turns[0]), original);
      if (["impromptu", "concept"].includes(mode)) assert.equal(item.followUps, 0);
      if (mode === "defense") assert.equal(item.followUps, 5);
      const scoring = await post("/api/scoring", { mode, difficulty: session.difficulty, trainingLanguage: "en", feedbackLanguage: "zh", turns: session.turns, task: session.turns[0].task });
      const result = validateEvaluationResult(scoring.result, mode).contentPerformance;
      assert.match(result.summary, /\p{Script=Han}/u);
      item.status = "passed"; item.answerCount = session.turns.length; item.totalScore = result.totalScore;
    } catch (error) { item.status = "failed"; item.error = error.message; }
    console.log(JSON.stringify(item));
  }
} finally {
  await server.close();
  await mkdir("artifacts", { recursive: true });
  await writeFile(`artifacts/english-flow-live${process.env.ENGLISH_TEST_MODES ? "-retry" : ""}.json`, JSON.stringify(report, null, 2));
}
assert.ok(report.cases.every((item) => item.status === "passed"), "See artifacts/english-flow-live.json");
