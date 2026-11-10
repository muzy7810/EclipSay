import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
import { createServer } from "vite";

const values = new Map();
globalThis.window = { localStorage: {
  getItem: (key) => values.get(key) ?? null,
  setItem: (key, value) => values.set(key, String(value)),
} };

const server = await createServer({ configFile: false, root: process.cwd(), resolve: { alias: { "@": process.cwd() } }, server: { middlewareMode: true, hmr: false } });
try {
  const { drawMainQuestion } = await server.ssrLoadModule("/lib/practice-session.ts");
  const { part1Topics, topicSets } = await server.ssrLoadModule("/lib/ielts/question-bank.ts");
  const { createQuestionSelection } = await server.ssrLoadModule("/lib/ielts/questions.ts");
  const { BASIC_IMPROMPTU_TOPICS, BASIC_IMPROMPTU_TOPICS_EN } = await server.ssrLoadModule("/lib/basic-training.ts");
  const { CONCEPT_BANK_ZH, CONCEPT_BANK_EN } = await server.ssrLoadModule("/lib/concept-bank.ts");

  for (const [name, items] of Object.entries({
    basicZh: BASIC_IMPROMPTU_TOPICS, basicEn: BASIC_IMPROMPTU_TOPICS_EN,
    conceptZh: CONCEPT_BANK_ZH, conceptEn: CONCEPT_BANK_EN,
  })) {
    assert.equal(new Set(items.map((item) => item.id)).size, items.length, `${name}: duplicate ID`);
    assert.equal(new Set(items.map((item) => item.text.trim().toLowerCase())).size, items.length, `${name}: duplicate text`);
    assert.ok(items.every((item) => ["简单", "普通", "困难"].includes(item.difficulty)), `${name}: invalid difficulty`);
    if (name.endsWith("En")) assert.ok(items.every((item) => !/[\u4e00-\u9fff]/.test(item.text)), `${name}: mixed language`);
  }

  const source = fs.readFileSync("lib/practice-session.ts", "utf8");
  const syntax = ts.createSourceFile("practice-session.ts", source, ts.ScriptTarget.Latest, true);
  const legacyCounts = {};
  function inspectLegacy(node) {
    if (ts.isVariableDeclaration(node) && ["QUESTION_BANK", "ENGLISH_QUESTION_BANK"].includes(node.name.getText(syntax))) {
      const bankName = node.name.getText(syntax);
      for (const mode of node.initializer.properties) {
        const ids = [];
        for (const entry of mode.initializer.elements) {
          const fields = Object.fromEntries(entry.properties.map((field) => [field.name.getText(syntax), field.initializer]));
          const id = fields.id?.text;
          assert.ok(id && fields.text?.text?.trim(), `${bankName}/${mode.name.text}: empty item`);
          assert.ok(["简单", "普通", "困难"].includes(fields.difficulty?.text), `${bankName}/${mode.name.text}: invalid difficulty`);
          if (bankName === "ENGLISH_QUESTION_BANK") assert.ok(!/[\u4e00-\u9fff]/.test(fields.text.text), `${bankName}/${mode.name.text}: mixed language`);
          if (mode.name.text === "speech") assert.ok(fields.context && fields.audience && fields.objective && fields.speechDurationSeconds, `${bankName}/speech: incomplete task`);
          ids.push(id);
        }
        assert.equal(new Set(ids).size, ids.length, `${bankName}/${mode.name.text}: duplicate ID`);
        legacyCounts[`${bankName}/${mode.name.text}`] = ids.length;
      }
    }
    ts.forEachChild(node, inspectLegacy);
  }
  inspectLegacy(syntax);

  assert.equal(part1Topics.length, 54);
  assert.equal(topicSets.length, 56);
  assert.equal(new Set(part1Topics.map((item) => item.id)).size, part1Topics.length);
  assert.equal(new Set(topicSets.map((item) => item.id)).size, topicSets.length);
  const directQuestions = [...part1Topics.flatMap((item) => item.questions), ...topicSets.flatMap((item) => [item.cue, ...item.part3])];
  assert.equal(new Set(directQuestions.map((text) => text.toLowerCase().replace(/[^a-z0-9]/g, ""))).size, directQuestions.length, "IELTS: duplicate direct question");
  for (const item of part1Topics) {
    assert.equal(item.questions.length, 3, `Part 1: ${item.id}`);
    assert.ok(item.questions.every((text) => text.trim() && !/[\u4e00-\u9fff]/.test(text)), item.id);
  }
  for (const item of topicSets) {
    assert.equal(item.prompts.length, 4, `Part 2 prompts: ${item.id}`);
    assert.equal(item.part3.length, 3, `Part 3 questions: ${item.id}`);
    assert.ok([item.cue, ...item.prompts, ...item.part3].every((text) => text.trim() && !/[\u4e00-\u9fff]/.test(text)), item.id);
  }

  for (const mode of ["impromptu", "concept", "defense", "speech"]) {
    for (const language of ["zh", "en"]) {
      for (const difficulty of ["简单", "普通", "困难"]) {
        const draws = Array.from({ length: 3 }, () => drawMainQuestion(mode, difficulty, language));
        // Concept explanation intentionally draws from one reviewed pool;
        // difficulty is internal metadata, not a user-selected filter.
        assert.ok(draws.every((question) => (mode === "concept" || question.difficulty === difficulty) && question.text.trim()), `${mode}/${language}/${difficulty}`);
        assert.ok(draws.every((question) => language === "zh" || !/[\u4e00-\u9fff]/.test(`${question.text} ${question.context ?? ""}`)), `${mode}/${language}/${difficulty}: mixed language`);
        assert.notEqual(draws[0].id, draws[1].id, `${mode}/${language}/${difficulty}: immediate repeat`);
        assert.notEqual(draws[1].id, draws[2].id, `${mode}/${language}/${difficulty}: immediate repeat`);
        console.log(`SAMPLE ${mode}/${language}/${difficulty}: ${draws.map((item) => item.text.slice(0, 52)).join(" | ")}`);
      }
    }
  }

  for (const scope of ["part1", "part2", "part3", "full_mock"]) {
    const recentPart1 = [];
    const recentTopic = [];
    for (let i = 0; i < 12; i++) {
      const selection = createQuestionSelection(scope);
      const turns = selection.turns;
      assert.equal(turns.length, scope === "part1" || scope === "part3" ? 3 : scope === "part2" ? 1 : 10);
      if (scope === "part1" || scope === "full_mock") {
        assert.equal(selection.questionSet.part1TopicIds.length, scope === "full_mock" ? 2 : 1);
        for (const id of selection.questionSet.part1TopicIds) {
          assert.ok(!recentPart1.includes(id), `${scope}: recently repeated Part 1 topic ${id}`);
          recentPart1.push(id); if (recentPart1.length > 8) recentPart1.shift();
        }
      }
      if (scope !== "part1") {
        const id = selection.questionSet.part2SetId;
        assert.ok(!recentTopic.includes(id), `${scope}: recently repeated Part 2/3 set ${id}`);
        recentTopic.push(id); if (recentTopic.length > 8) recentTopic.shift();
        assert.ok(turns.filter((turn) => turn.part === 3).every((turn) => turn.topicId === id));
      }
    }
    console.log(`IELTS ${scope}: 12 draws, structure and recent-topic exclusion OK`);
  }

  console.log(JSON.stringify({ basicTopics: { zh: BASIC_IMPROMPTU_TOPICS.length, en: BASIC_IMPROMPTU_TOPICS_EN.length }, concepts: { zh: CONCEPT_BANK_ZH.length, en: CONCEPT_BANK_EN.length }, legacyCounts, ielts: { part1Topics: part1Topics.length, part2Sets: topicSets.length, part3Questions: topicSets.length * 3 } }));
} finally {
  await server.close();
}
