import assert from "node:assert/strict";
import { createServer } from "vite";

const baseUrl = process.env.SPEECH_INTERACTION_TEST_URL || "http://localhost:5173";

async function generateSpeechTask() {
  const response = await fetch(`${baseUrl}/api/question`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "speech", trainingLanguage: "zh", difficulty: "普通" }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
  assert.ok(["none", "optional", "qa"].includes(result.task?.interactionMode));
  assert.ok(Number.isInteger(result.task?.maxFollowUps));
  return result;
}

async function ask(turn, extraTurns = []) {
  const response = await fetch(`${baseUrl}/api/follow-up`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode: "speech", difficulty: "普通", turns: [turn, ...extraTurns] }),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || `HTTP ${response.status}`);
  if (result.shouldAsk === true) assert.match(result.question, /[？?]$/);
  return result;
}

const server = await createServer({ configFile: false, root: process.cwd(), resolve: { alias: { "@": process.cwd() } }, server: { middlewareMode: true, hmr: false } });
try {
  const { createSession, drawMainQuestion } = await server.ssrLoadModule("/lib/practice-session.ts");
  const originalRandom = Math.random;
  Math.random = () => 0;
  const welcome = drawMainQuestion("speech", "简单", "zh");
  Math.random = originalRandom;
  assert.equal(welcome.interactionMode, "none");
  assert.equal(welcome.maxFollowUps, 0);
  const welcomeSession = createSession("speech", {
    mode: "speech", difficulty: welcome.difficulty, question: welcome.text, context: welcome.context, topic: welcome.topic,
    task: { topic: welcome.topic, scenario: welcome.context, audience: welcome.audience, objective: welcome.objective, duration: welcome.duration, interactionMode: welcome.interactionMode, maxFollowUps: welcome.maxFollowUps },
  }, "zh");
  assert.equal(welcomeSession.followUpCount, 0);
} finally {
  await server.close();
}

const generatedTask = await generateSpeechTask();

for (const ceremonial of [
  ["欢迎致辞", "欢迎三位新同事加入团队，希望大家接下来合作愉快。"],
  ["开幕致辞", "感谢各位参加今天的活动，现在我宣布活动正式开始。"],
  ["感谢致辞", "感谢所有志愿者和合作伙伴的支持，谢谢大家。"],
]) {
  const result = await ask({
    question: ceremonial[0], answer: ceremonial[1], context: "正式仪式现场", topic: ceremonial[0], audience: "现场来宾", objective: "完成简短礼仪性致辞", interactionMode: "none", maxFollowUps: 0,
  });
  assert.deepEqual(result, { shouldAsk: false });
}

const qaBase = {
  question: "介绍新的 AI 协作方案",
  context: "部门会议上介绍即将试运行的新工作流",
  topic: "AI 协作方案",
  audience: "需要实际使用这套流程的一线员工",
  objective: "获得理解并推动试运行",
  interactionMode: "qa",
  maxFollowUps: 2,
};
const qaResult = await ask({ ...qaBase, answer: "下周开始，所有周报先由 AI 生成初稿，使用率会纳入效率评估。" });
assert.equal(qaResult.shouldAsk, true);

const optionalWithGap = await ask({
  question: "分享一种学习方法", answer: "我建议大家每天做间隔复习，这会让记忆更牢。", context: "校内经验分享会", topic: "间隔复习", audience: "准备期末考试的学生", objective: "分享可尝试的学习方法", interactionMode: "optional", maxFollowUps: 1,
});
assert.equal(typeof optionalWithGap.shouldAsk, "boolean");

const answers = [
  "系统会自动分派居民诉求，紧急事项会优先标记。",
  "上线后每位工作人员每天还需要手工核对一次分类结果。",
  "所有居民信息会上传云端保存一年，方便后续查询。",
];
const changedQuestions = [];
for (const answer of answers) {
  const result = await ask({ question: "介绍居民诉求分类系统", answer, context: "社区系统说明会", topic: "诉求分类系统", audience: "负责受理和处理投诉的社区工作人员", objective: "推动系统上线", interactionMode: "qa", maxFollowUps: 2 });
  if (result.shouldAsk) changedQuestions.push(result.question);
}
assert.ok(new Set(changedQuestions).size >= 2, "同一场景不同演讲没有产生明显变化");

const audiences = ["需要实际执行新流程的一线员工", "负责进度与人员安排的部门管理者", "决定是否批准预算的公司高层"];
const audienceQuestions = [];
for (const audience of audiences) {
  const result = await ask({ ...qaBase, audience, answer: "方案需要采购年度软件账号，下个月开始试运行，可以把周报整理时间缩短一半。" });
  if (result.shouldAsk) audienceQuestions.push(result.question);
}
assert.ok(new Set(audienceQuestions).size >= 2, "同一回答不同听众没有产生明显变化");

console.log(`[speech none] welcome/opening/thanks -> no interaction`);
console.log(`[speech generated] ${generatedTask.question} -> ${generatedTask.task.interactionMode}/${generatedTask.task.maxFollowUps}`);
console.log(`[speech qa] ${qaResult.question}`);
console.log(`[speech optional] ${optionalWithGap.shouldAsk ? optionalWithGap.question : "no natural question"}`);
console.log(`[speech changed answers] ${changedQuestions.join(" | ")}`);
console.log(`[speech changed audiences] ${audienceQuestions.join(" | ")}`);
console.log("[speech interaction] PASS");
