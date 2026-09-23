import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  root: process.cwd(),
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
      const count = CONCEPT_BANK_ZH.filter((item) => item.difficulty === difficulty && item.questionTypeId === type).length;
      assert.ok(count >= 1, `缺少数值：${difficulty}/${type}`);
      const selected = selectConceptByType("zh", difficulty, type, [], 0.5);
      assert.equal(selected.difficulty, difficulty);
      assert.equal(selected.questionTypeId, type);
    }
  }

  for (const difficulty of difficulties) {
    const topic = drawMainQuestion("impromptu", difficulty, "zh");
    assert.ok(
      BASIC_IMPROMPTU_TOPICS.some((item) => item.text === topic.text && item.difficulty === difficulty),
      `基础即兴主题不在对应难度池：${difficulty}/${topic.text}`,
    );
    assert.ok(topic.text.length <= 20, `主题过长：${topic.text}`);
    assert.ok(!/[?？]/.test(topic.text), `主题不应是问句：${topic.text}`);
    assert.equal(topic.questionTypeId, undefined);
    assert.equal(topic.task, undefined);
    const frameworkId = selectReferenceFrameworkForTopic(topic.text);
    assert.ok(BASIC_REFERENCE_FRAMEWORK_IDS.includes(frameworkId), `无效参考框架：${frameworkId}`);
    assert.ok(FRAMEWORK_LIBRARY[frameworkId], `框架库缺少：${frameworkId}`);
  }

  const impromptuTurn = createSession("impromptu", undefined, "zh").turns[0];
  assert.ok(impromptuTurn.question);
  assert.ok(impromptuTurn.recommendedFrameworkId);
  assert.ok(impromptuTurn.frameworkSnapshot);
  assert.equal(impromptuTurn.task, undefined);
  assert.equal(impromptuTurn.questionTypeId, undefined);
  assert.equal(impromptuTurn.alternativeFrameworkIds, undefined);
  assert.equal(impromptuTurn.selectedFrameworkId, undefined);

  const conceptTurn = createSession("concept", undefined, "zh").turns[0];
  assert.ok(conceptTurn.question);
  assert.ok(conceptTurn.recommendedFrameworkId);
  assert.ok(conceptTurn.frameworkSnapshot);
  assert.equal(conceptTurn.alternativeFrameworkIds, undefined);
  assert.equal(conceptTurn.selectedFrameworkId, undefined);

  console.log("[question types] PASS");
} finally {
  await server.close();
}