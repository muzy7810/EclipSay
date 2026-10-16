import assert from "node:assert/strict";
import { createFollowUp, createSession, type GeneratedQuestion } from "../lib/practice-session";
import { getScoringNames, getUi } from "../lib/i18n";

const generated: GeneratedQuestion = {
  mode: "concept",
  language: "en",
  difficulty: "普通",
  question: "Network Effect",
  generationSource: "local-pool",
};
const session = createSession("concept", generated, "en");
session.turns[0].answer = "A network effect means a service becomes more useful as more people use it.";

assert.equal(session.language, "en");
assert.equal(session.turns[0].question, "Network Effect");
assert.equal(session.turns[0].answer, "A network effect means a service becomes more useful as more people use it.");

assert.equal(session.followUpCount, 0, "Concept explanation is a single-turn mode");
const interview = createSession("defense", undefined, "en");
interview.turns[0].answer = "I helped my team resolve a scheduling disagreement in a university project.";
const followUp = createFollowUp(interview);
assert.match(followUp, /^[A-Za-z]/, "English training should produce an English fallback follow-up");
interview.turns.push({ question: followUp, answer: "I proposed a smaller first version and confirmed a realistic deadline." });
assert.equal(interview.turns[1].question, followUp);
assert.equal(interview.turns[1].answer, "I proposed a smaller first version and confirmed a realistic deadline.");

const feedbackUi = getUi("zh");
const scoringNames = getScoringNames("concept", "zh");
assert.match(feedbackUi.feedback.summary, /综合点评/);
assert.ok(Object.values(scoringNames).every((name) => /[\u3400-\u9fff]/.test(name)));

console.log("English flow checks passed: original English turns are preserved, follow-up language is English, and feedback UI/scoring labels are Chinese.");
