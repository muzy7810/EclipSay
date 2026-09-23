import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  server: { middlewareMode: true, hmr: false },
});

try {
  const { CONCEPT_BANK_ZH, pickConceptQuestionType, selectConceptByType } = await server.ssrLoadModule("/lib/concept-bank.ts");
  const { createSession, drawMainQuestion } = await server.ssrLoadModule("/lib/practice-session.ts");
  const { CONCEPT_QUESTION_TYPE_IDS, IMPROMPTU_QUESTION_TYPE_IDS } = await server.ssrLoadModule("/lib/frameworks/index.ts");

  const difficulties = ["简单", "普通", "困难"];
  for (const difficulty of difficulties) {
    for (const type of CONCEPT_QUESTION_TYPE_IDS) {
      const count = CONCEPT_BANK_ZH.filter((item) => item.difficulty === difficulty && item.questionTypeId === type).length;
      assert.ok(count >= 1, `缺少数值：${difficulty}/${type}`);
      const selected = selectConceptByType("zh", difficulty, type, [], 0.5);
      assert.equal(selected.difficulty, difficulty);
      assert.equal(selected.questionTypeId, type);
    }
  }

  const pickedTypes = new Set();
  for (let index = 0; index < 8; index += 1) {
    pickedTypes.add(pickConceptQuestionType("zh", "普通", index / 8));
  }
  for (const type of CONCEPT_QUESTION_TYPE_IDS) {
    assert.ok(pickedTypes.has(type), `题型抽取未覆盖：${type}`);
  }

  const impromptuCases = {
    opinion_argument: "普通",
    cause_analysis: "普通",
    problem_solution: "普通",
    trend_analysis: "困难",
    comparison_choice: "普通",
    experience_story: "普通",
    idea_deepening: "普通",
  };
  for (const [type, difficulty] of Object.entries(impromptuCases)) {
    assert.ok(IMPROMPTU_QUESTION_TYPE_IDS.includes(type));
    const question = drawMainQuestion("impromptu", difficulty, "zh", type);
    assert.equal(question.questionTypeId, type, `即兴题型不匹配：${type}`);
    assert.ok(question.task?.topic, `缺少演讲主题：${type}`);
    assert.ok(question.task?.scenario, `缺少表达场景：${type}`);
    assert.ok(question.task?.audience, `缺少目标听众：${type}`);
    assert.ok(question.task?.objective, `缺少表达目标：${type}`);
  }

  const conceptSession = createSession("concept", {
    mode: "concept",
    difficulty: "普通",
    question: "机会成本",
  }, "zh");
  const conceptTurn = conceptSession.turns[0];
  assert.equal(conceptTurn.questionTypeId, "confusable_concept");
  assert.equal(conceptTurn.recommendedFrameworkId, "contrast");
  assert.equal(conceptTurn.selectedFrameworkId, "contrast");
  assert.equal(conceptTurn.frameworkSnapshot?.id, "contrast");
  assert.equal(conceptTurn.guidance?.length, 4);

  const impromptuSession = createSession("impromptu", {
    mode: "impromptu",
    difficulty: "普通",
    question: "大学生是否应该大量使用 AI 完成作业？",
    questionTypeId: "opinion_argument",
  }, "zh");
  const impromptuTurn = impromptuSession.turns[0];
  assert.equal(impromptuTurn.questionTypeId, "opinion_argument");
  assert.equal(impromptuTurn.recommendedFrameworkId, "prep");
  assert.equal(impromptuTurn.frameworkSnapshot?.id, "prep");
  assert.ok(impromptuTurn.task?.topic);
  assert.ok(impromptuTurn.task?.scenario);
  assert.ok(impromptuTurn.task?.audience);
  assert.ok(impromptuTurn.task?.objective);
  assert.equal(impromptuTurn.guidance?.length, 4);

  console.log("[question types] PASS");
} finally {
  await server.close();
}