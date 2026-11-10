import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  resolve: { alias: { "@": process.cwd() } },
  server: { middlewareMode: true, hmr: false },
});

try {
  const { CONCEPT_BANK_ZH, selectConceptByType } = await server.ssrLoadModule("/lib/concept-bank.ts");
  const { createSession, drawMainQuestion } = await server.ssrLoadModule("/lib/practice-session.ts");
  const { BASIC_IMPROMPTU_TOPICS, BASIC_REFERENCE_FRAMEWORK_IDS, selectReferenceFrameworkForTopic } = await server.ssrLoadModule("/lib/basic-training.ts");
  const { CONCEPT_QUESTION_TYPE_IDS, FRAMEWORK_LIBRARY } = await server.ssrLoadModule("/lib/frameworks/index.ts");

  const difficulties = ["简单", "普通", "困难"];
  for (const difficulty of difficulties) {
    for (const type of CONCEPT_QUESTION_TYPE_IDS) {
      const count = CONCEPT_BANK_ZH.filter((item) => item.questionTypeId === type).length;
      assert.ok(count >= 1, `缺少数值：${difficulty}/${type}`);
      const selected = selectConceptByType("zh", difficulty, type, [], 0.5);
      assert.ok(difficulties.includes(selected.difficulty));
      assert.equal(selected.questionTypeId, type);
    }
  }

  for (const difficulty of difficulties) {
    const topic = drawMainQuestion("impromptu", difficulty, "zh");
    assert.ok(
      BASIC_IMPROMPTU_TOPICS.some((item) => item.text === topic.text && item.difficulty === difficulty),
      `基础即兴主题不在对应难度池：${difficulty}/${topic.text}`,
    );
    assert.ok(topic.text.length <= 60, `问题过长：${topic.text}`);
    assert.ok(/[?？]$/.test(topic.text), `即兴题应是自然问句：${topic.text}`);
    assert.equal(topic.questionTypeId, undefined);
    assert.equal(topic.task, undefined);
    const frameworkId = selectReferenceFrameworkForTopic(topic.text);
    assert.ok(BASIC_REFERENCE_FRAMEWORK_IDS.includes(frameworkId), `无效参考框架：${frameworkId}`);
    assert.ok(FRAMEWORK_LIBRARY[frameworkId], `框架库缺少：${frameworkId}`);
  }

  const impromptuTurn = createSession("impromptu", undefined, "zh").turns[0];
  const impromptuTurnEn = createSession("impromptu", undefined, "en").turns[0];
  assert.ok(impromptuTurn.question);
  assert.ok(impromptuTurnEn.question);
  assert.ok(impromptuTurnEn.recommendedFrameworkId);
  assert.ok(impromptuTurnEn.frameworkSnapshot);
  assert.ok(impromptuTurnEn.question.split(/\s+/).length <= 40);
  assert.ok(impromptuTurnEn.frameworkSnapshot.steps.every((step) => !/[\u4e00-\u9fff]/.test(`${step.name}${step.instruction}`)));
  assert.equal(impromptuTurnEn.questionTypeId, undefined);
  assert.equal(impromptuTurnEn.alternativeFrameworkIds, undefined);
  assert.ok(impromptuTurn.recommendedFrameworkId);
  assert.ok(impromptuTurn.frameworkSnapshot);
  assert.equal(impromptuTurn.task, undefined);
  assert.equal(impromptuTurn.questionTypeId, undefined);
  assert.equal(impromptuTurn.alternativeFrameworkIds, undefined);
  assert.equal(impromptuTurn.selectedFrameworkId, undefined);

  const conceptTurn = createSession("concept", undefined, "zh").turns[0];
  const conceptTurnEn = createSession("concept", undefined, "en").turns[0];
  assert.ok(conceptTurn.question);
  assert.ok(conceptTurnEn.frameworkSnapshot);
  assert.ok(conceptTurnEn.frameworkSnapshot.steps.every((step) => !/[\u4e00-\u9fff]/.test(`${step.name}${step.instruction}`)));
  assert.ok(conceptTurn.recommendedFrameworkId);
  assert.ok(conceptTurn.frameworkSnapshot);
  assert.equal(conceptTurn.alternativeFrameworkIds, undefined);
  assert.equal(conceptTurn.selectedFrameworkId, undefined);

  const speechSession = createSession("speech", undefined, "zh");
  const speechSessionEn = createSession("speech", undefined, "en");
  const speechTurn = speechSession.turns[0];
  const speechTurnEn = speechSessionEn.turns[0];
  assert.ok(speechTurn.context && speechTurn.question && speechTurn.topic);
  assert.ok(speechTurnEn.context && speechTurnEn.question && speechTurnEn.topic);
  assert.ok(speechTurn.task?.scenario && speechTurn.task?.audience && speechTurn.task?.objective && speechTurn.task?.duration);
  assert.ok(speechTurnEn.task?.scenario && speechTurnEn.task?.audience && speechTurnEn.task?.objective && speechTurnEn.task?.duration);
  assert.ok([60, 90, 120, 180, 240, 300].includes(speechTurn.task?.speechDurationSeconds));
  assert.ok([60, 90, 120, 180, 240, 300].includes(speechTurnEn.task?.speechDurationSeconds));
  assert.equal(speechTurn.task?.preparationDurationSeconds, undefined);
  assert.equal(speechTurnEn.task?.preparationDurationSeconds, undefined);
  assert.ok(["none", "optional", "qa"].includes(speechTurn.task?.interactionMode));
  assert.ok(Number.isInteger(speechTurn.task?.maxFollowUps) && speechSession.followUpCount === speechTurn.task.maxFollowUps);
  assert.ok(["none", "optional", "qa"].includes(speechTurnEn.task?.interactionMode));
  assert.ok(Number.isInteger(speechTurnEn.task?.maxFollowUps) && speechSessionEn.followUpCount === speechTurnEn.task.maxFollowUps);
  assert.ok(speechTurn.question.length <= 40);
  assert.ok(speechTurnEn.question.length <= 100);
  assert.equal(speechTurn.recommendedFrameworkId, undefined);
  assert.equal(speechTurnEn.frameworkSnapshot, undefined);

  console.log("[question types] PASS");
} finally {
  await server.close();
}
