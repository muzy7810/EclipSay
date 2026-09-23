import type { Language } from "../i18n";
import { getFramework } from "./library";
import { IMPROMPTU_QUESTION_TYPE_IDS, QUESTION_TYPES } from "./question-types";
import type {
  ConceptQuestionTypeId,
  FrameworkId,
  FrameworkSnapshot,
  ImpromptuQuestionTypeId,
  QuestionTypeId,
  StepGuidance,
} from "./types";

const CONCEPT_GUIDANCE_ZH: Record<ConceptQuestionTypeId, string[]> = {
  general_concept: [
    "先用一句话给出这个术语的核心定义。",
    "想想可以用什么日常场景把它解释清楚。",
    "准备一个具体例子，让不了解这个概念的人也能听懂。",
    "说明它在什么情况下适用，或者有什么边界。",
  ],
  abstract_concept: [
    "先用最简单的话说明它是什么，暂时不要堆术语。",
    "假设听众完全不了解这个领域，你会怎么解释？",
    "找一个熟悉的事物做类比，说明它们哪里相似。",
    "指出这个类比哪里不够准确，或者最容易误解的地方。",
  ],
  confusable_concept: [
    "先定义当前这个术语。",
    "它最容易和哪个相邻概念混淆？",
    "说明两者最关键的区别是什么。",
    "分别举一个使用场景，让区别变得具体。",
  ],
  mechanism_concept: [
    "先说明它通常从什么现象、输入或条件开始。",
    "中间发生了什么机制，各部分如何相互作用？",
    "最终会产生什么结果或输出？",
    "解释为什么会产生这个结果，把机制和结果连起来。",
  ],
};

export function getFrameworkSelection(questionTypeId: QuestionTypeId) {
  const questionType = QUESTION_TYPES[questionTypeId];
  return {
    recommendedFrameworkId: questionType.recommendedFrameworkId,
    alternativeFrameworkIds: questionType.alternativeFrameworkIds,
  };
}

export function createFrameworkSnapshot(questionTypeId: QuestionTypeId): FrameworkSnapshot {
  const framework = getFramework(QUESTION_TYPES[questionTypeId].recommendedFrameworkId);
  const copy = framework.copy.zh;
  return {
    id: framework.id,
    name: copy.name,
    fullName: copy.fullName,
    steps: copy.steps,
  };
}

export function buildFrameworkGuidance(questionTypeId: QuestionTypeId, language: Language): StepGuidance[] {
  if (language === "en") return [];
  const framework = getFramework(QUESTION_TYPES[questionTypeId].recommendedFrameworkId);
  return framework.copy.zh.steps.map((step) => ({
    stepLabel: step.label,
    prompt: step.instruction,
  }));
}

export function buildConceptGuidance(
  _term: string,
  questionTypeId: ConceptQuestionTypeId,
  language: Language,
): StepGuidance[] {
  if (language === "en") return [];
  const framework = getFramework(QUESTION_TYPES[questionTypeId].recommendedFrameworkId);
  return CONCEPT_GUIDANCE_ZH[questionTypeId].map((prompt, index) => ({
    stepLabel: framework.copy.zh.steps[index]?.label ?? String(index + 1),
    prompt,
  }));
}

export function pickImpromptuQuestionType(randomValue = Math.random()): ImpromptuQuestionTypeId {
  const index = Math.min(Math.floor(randomValue * IMPROMPTU_QUESTION_TYPE_IDS.length), IMPROMPTU_QUESTION_TYPE_IDS.length - 1);
  return IMPROMPTU_QUESTION_TYPE_IDS[Math.max(index, 0)];
}

export function resolveQuestionTypeId(
  mode: "impromptu" | "concept" | "defense",
  value?: QuestionTypeId,
): QuestionTypeId | undefined {
  if (mode === "defense") return undefined;
  if (value) {
    const definition = QUESTION_TYPES[value];
    if (definition?.mode === mode) return value;
  }
  return mode === "concept" ? "general_concept" : "opinion_argument";
}

export function buildQuestionLearningMeta(questionTypeId: QuestionTypeId, language: Language) {
  const selection = getFrameworkSelection(questionTypeId);
  return {
    questionTypeId,
    recommendedFrameworkId: selection.recommendedFrameworkId,
    alternativeFrameworkIds: selection.alternativeFrameworkIds,
    frameworkSnapshot: createFrameworkSnapshot(questionTypeId),
    guidance: buildFrameworkGuidance(questionTypeId, language),
  };
}

export function buildQuestionTypePrompt(questionTypeId: QuestionTypeId) {
  const definition = QUESTION_TYPES[questionTypeId];
  const framework = getFramework(definition.recommendedFrameworkId);
  return {
    typeName: definition.copy.zh.name,
    typeDescription: definition.copy.zh.description,
    generationHint: definition.generationHint,
    frameworkName: framework.copy.zh.name,
    frameworkSteps: framework.copy.zh.steps.map((step) => `${step.label} ${step.name}：${step.instruction}`).join("；"),
  };
}

export function getFrameworkIdName(frameworkId: FrameworkId, language: Language = "zh") {
  const framework = getFramework(frameworkId);
  const copy = framework.copy[language] ?? framework.copy.zh;
  return copy.name;
}