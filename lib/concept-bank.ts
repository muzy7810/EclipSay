import type { PracticeQuestion, QuestionDifficulty } from "./practice-session";
import type { Language } from "./i18n";
import { getConceptQuestionTypeId } from "./frameworks/concept-types";
import { CONCEPT_QUESTION_TYPE_IDS } from "./frameworks/question-types";
import type { ConceptQuestionTypeId } from "./frameworks/types";
import { AUDITED_CONCEPTS_ZH } from "./concept-catalog";

const enEasy = [
  "Procrastination", "Conformity Bias", "Stereotype", "Supply and Demand", "Inflation", "Brand Effect", "Emotional Value", "Information Gap", "Attention Economy", "Growth Mindset",
  "Peer Pressure", "Habit Loop", "Herd Mentality", "First Impression", "Digital Divide", "Compound Interest", "Public Goods", "Halo Effect", "Default Option",
  "Flow State", "80/20 Rule", "Learning Curve", "User Persona", "Word-of-Mouth Marketing", "Digital Native", "Loss Aversion",
];

const enNormal = [
  "Opportunity Cost", "Sunk Cost", "Confirmation Bias", "Matthew Effect", "Path Dependence", "Marginal Utility", "Economies of Scale", "Network Effect", "Social Mobility", "Cultural Relativism",
  "Information Asymmetry", "Comparative Advantage", "Cognitive Dissonance", "Anchoring Effect", "Zero-Sum Game", "Survivorship Bias", "Elasticity of Supply and Demand", "Game Theory", "Prisoner's Dilemma", "Default Effect",
  "Framing Effect", "Social Capital", "Institutional Cost", "Transaction Cost", "Signaling", "Social Exchange Theory", "Behavioral Economics", "Price Elasticity", "Externality", "Moral Hazard", "Marginal Cost", "Filter Bubble", "Long Tail Effect", "Flywheel Effect",
];

const enHard = [
  "Adverse Selection", "Principal-Agent Problem", "Network Externality", "Diminishing Marginal Utility", "Nash Equilibrium", "Bayesian Updating", "Pareto Efficiency", "Entropy", "Emergence", "Path Dependence Lock-In",
  "Counterfactual Reasoning", "Endogeneity", "Selection Bias", "Tragedy of the Commons", "Diminishing Returns", "Non-Convex Optimization", "Complex System", "Self-Organization", "Chaos Theory", "Incentive Compatibility",
  "Mechanism Design", "Risk Premium", "Option Value", "Total Factor Productivity", "Coase Theorem", "Public Choice", "Incomplete Contract", "Information Rent", "Subgame Perfect Equilibrium", "Steady-State Equilibrium",
];

function build(items: string[], difficulty: QuestionDifficulty, prefix: string, language: Language): PracticeQuestion[] {
  return items.map((text, index) => ({
    id: `${prefix}_${difficulty}_${index}`,
    text,
    topic: "通识概念",
    difficulty,
    questionTypeId: getConceptQuestionTypeId(text, language),
  }));
}

export const CONCEPT_BANK_ZH: PracticeQuestion[] = [
  ...AUDITED_CONCEPTS_ZH.map(({ name, category, internalDifficulty }, index) => ({
    id: `czh_audited_${index}`,
    text: name,
    topic: category,
    difficulty: internalDifficulty ?? "普通",
    questionTypeId: getConceptQuestionTypeId(name, "zh"),
  })),
];

export const CONCEPT_BANK_EN: PracticeQuestion[] = [
  ...build(enEasy, "简单", "cen", "en"),
  ...build(enNormal, "普通", "cen", "en"),
  ...build(enHard, "困难", "cen", "en"),
];

function candidatesForType(
  language: Language,
  difficulty: QuestionDifficulty,
  questionTypeId: ConceptQuestionTypeId,
  excludedConcepts: string[],
) {
  const bank = language === "en" ? CONCEPT_BANK_EN : CONCEPT_BANK_ZH;
  const typedPool = bank.filter((question) => question.questionTypeId === questionTypeId);
  const pool = typedPool;
  const excluded = new Set(excludedConcepts.map((value) => value.trim().toLocaleLowerCase()));
  const available = pool.filter((question) => !excluded.has(question.text.trim().toLocaleLowerCase()));
  return available.length ? available : pool;
}

function pickFromPool<T>(pool: T[], randomValue: number): T {
  const index = Math.min(Math.floor(randomValue * pool.length), pool.length - 1);
  return pool[Math.max(index, 0)];
}

export function selectConcept(
  language: Language,
  difficulty: QuestionDifficulty,
  excludedConcepts: string[] = [],
  randomValue = Math.random(),
): PracticeQuestion {
  const bank = language === "en" ? CONCEPT_BANK_EN : CONCEPT_BANK_ZH;
  const pool = bank;
  const excluded = new Set(excludedConcepts.map((value) => value.trim().toLocaleLowerCase()));
  const available = pool.filter((question) => !excluded.has(question.text.trim().toLocaleLowerCase()));
  const candidates = available.length ? available : pool;
  return pickFromPool(candidates, randomValue);
}

export function pickConceptQuestionType(
  language: Language,
  difficulty: QuestionDifficulty,
  randomValue = Math.random(),
): ConceptQuestionTypeId {
  const bank = language === "en" ? CONCEPT_BANK_EN : CONCEPT_BANK_ZH;
  const available = CONCEPT_QUESTION_TYPE_IDS.filter((type) => (
    bank.some((question) => question.questionTypeId === type)
  ));
  return pickFromPool(available, randomValue);
}

export function selectConceptByType(
  language: Language,
  difficulty: QuestionDifficulty,
  questionTypeId: ConceptQuestionTypeId,
  excludedConcepts: string[] = [],
  randomValue = Math.random(),
): PracticeQuestion {
  return pickFromPool(candidatesForType(language, difficulty, questionTypeId, excludedConcepts), randomValue);
}
