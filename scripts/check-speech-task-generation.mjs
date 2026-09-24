import assert from "node:assert/strict";

const baseUrl = process.env.SPEECH_TASK_TEST_URL || "http://localhost:5173";
const difficulties = ["简单", "普通", "困难"];
const validSpeechDurations = new Set([60, 90, 120, 180, 240, 300]);
const shellPatterns = [
  /你所在的公司最近(?:进行了|发生了|上线了|调整了)/,
  /你所在的行业最近发生了(?:一些)?变化/,
  /新员工加入了你的部门/,
  /公司准备采用\s*AI\s*提高效率/i,
];

const tasks = [];
for (let index = 0; index < 20; index += 1) {
  const response = await fetch(`${baseUrl}/api/question`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      mode: "speech",
      trainingLanguage: "zh",
      difficulty: difficulties[index % difficulties.length],
      excludeTopics: tasks.map((item) => item.topic).filter(Boolean).slice(-20),
    }),
  });
  const result = await response.json();
  assert.equal(response.ok, true, `task ${index + 1}: ${result.error || response.status}`);
  const task = result.task;
  assert.ok(task?.scenario?.length >= 80, `task ${index + 1}: background too thin`);
  assert.ok(task?.audience?.length >= 30, `task ${index + 1}: audience too generic`);
  assert.ok(task?.objective?.length >= 30, `task ${index + 1}: objective too vague`);
  assert.ok(!shellPatterns.some((pattern) => pattern.test(task.scenario)), `task ${index + 1}: shell background`);
  assert.ok(validSpeechDurations.has(task.speechDurationSeconds), `task ${index + 1}: invalid speech duration`);
  assert.equal(task.preparationDurationSeconds, undefined, `task ${index + 1}: preparation must be untimed`);
  assert.ok(["none", "optional", "qa"].includes(task.interactionMode), `task ${index + 1}: invalid interaction mode`);
  assert.ok(Number.isInteger(task.maxFollowUps), `task ${index + 1}: invalid follow-up limit`);
  if (task.interactionMode === "none") assert.ok(task.speechDurationSeconds <= 90, `task ${index + 1}: ceremonial task too long`);
  if (task.interactionMode === "qa" && task.maxFollowUps >= 2) assert.ok(task.speechDurationSeconds >= 180, `task ${index + 1}: complex Q&A task too short`);
  if (task.interactionMode === "qa" && task.maxFollowUps >= 3) assert.ok(task.speechDurationSeconds >= 240, `task ${index + 1}: high-complexity task too short`);
  tasks.push({
    number: index + 1,
    difficulty: result.difficulty,
    question: result.question,
    topic: result.topic,
    ...task,
  });
}

const uniqueTopics = new Set(tasks.map((item) => item.topic));
assert.ok(uniqueTopics.size >= 15, `insufficient topic variety: ${uniqueTopics.size}/20`);

console.log(JSON.stringify({
  count: tasks.length,
  uniqueTopics: uniqueTopics.size,
  interactionModes: tasks.reduce((counts, item) => ({ ...counts, [item.interactionMode]: (counts[item.interactionMode] || 0) + 1 }), {}),
  speechDurations: tasks.reduce((counts, item) => ({ ...counts, [item.speechDurationSeconds]: (counts[item.speechDurationSeconds] || 0) + 1 }), {}),
  samples: tasks.slice(0, 10),
}, null, 2));
console.log("[speech task generation] PASS");
