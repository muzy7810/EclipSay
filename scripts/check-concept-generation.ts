import assert from "node:assert/strict";
import { CONCEPT_BANK_EN, CONCEPT_BANK_ZH, selectConcept } from "../lib/concept-bank";
import {
  createSession,
  drawMainQuestion,
  requestGeneratedQuestion,
  type GeneratedQuestion,
  type QuestionDifficulty,
} from "../lib/practice-session";
import type { Language } from "../lib/i18n";

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, "window", { value: { localStorage: storage }, configurable: true });

const originalFetch = globalThis.fetch;
globalThis.fetch = async (_input, init) => {
  const body = JSON.parse(String(init?.body ?? "{}")) as {
    mode: string;
    language: Language;
    difficulty: QuestionDifficulty;
    excludeConcepts?: string[];
  };
  assert.equal(body.mode, "concept");
  const selected = selectConcept(body.language, body.difficulty, body.excludeConcepts ?? []);
  return Response.json({
    mode: "concept",
    language: body.language,
    difficulty: body.difficulty,
    question: selected.text,
    topic: selected.topic,
    generationSource: "local-pool",
    fallbackReason: null,
  });
};

const groups: Array<[Language, QuestionDifficulty]> = [
  ["zh", "简单"], ["zh", "普通"], ["zh", "困难"],
  ["en", "简单"], ["en", "普通"], ["en", "困难"],
];

for (const [language, difficulty] of groups) {
  const bank = language === "en" ? CONCEPT_BANK_EN : CONCEPT_BANK_ZH;
  const allowed = new Set(bank.filter((item) => item.difficulty === difficulty).map((item) => item.text));
  const generated: GeneratedQuestion[] = [];
  for (let index = 0; index < 10; index += 1) {
    generated.push(await requestGeneratedQuestion("concept", language, difficulty));
  }
  const terms = generated.map((item) => item.question);
  assert.equal(new Set(terms).size, 10, `${language}/${difficulty} should not repeat within 10 draws`);
  assert.ok(generated.every((item) => item.language === language));
  assert.ok(generated.every((item) => item.difficulty === difficulty));
  assert.ok(generated.every((item) => item.generationSource === "local-pool"));
  assert.ok(terms.every((term) => allowed.has(term)), `${language}/${difficulty} returned a term from another difficulty`);
  assert.ok(terms.every((term) => !/[?？]/.test(term)), `${language}/${difficulty} returned a question instead of a term`);
  console.log(`${language}/${difficulty}: ${terms.join(" | ")}`);
}

storage.clear();
for (const [language, difficulty] of groups) {
  const fallbackTerms = Array.from({ length: 10 }, () => drawMainQuestion("concept", difficulty, language).text);
  assert.equal(new Set(fallbackTerms).size, 10, `${language}/${difficulty} fallback should not repeat within 10 draws`);
}

const englishGenerated: GeneratedQuestion = {
  mode: "concept",
  language: "en",
  difficulty: "普通",
  question: "Opportunity Cost",
  generationSource: "local-pool",
};
const englishSession = createSession("concept", englishGenerated);
assert.equal(englishSession.language, "en", "session language must follow the generated question language");
assert.equal(englishSession.turns[0].question, "Opportunity Cost");

globalThis.fetch = originalFetch;
console.log("Concept generation checks passed: 60 API-path draws, 60 fallback draws, and English session language preservation.");
