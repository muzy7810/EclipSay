import type { PracticeMode } from "../../practice-session";
import type { Language } from "../../i18n";
import { getScoringLanguageInstruction } from "../../prompt-language";
import { CONCEPT_SCORING_PROMPT } from "./concept";
import { DEFENSE_SCORING_PROMPT } from "./defense";
import { IMPROMPTU_SCORING_PROMPT } from "./impromptu";
import { BASIC_DIFFICULTY_CALIBRATION, BASIC_SCORING_SCALE, BASIC_STABILITY_RULES, buildJsonInstructions, DIFFICULTY_CALIBRATION, SCORING_SCALE, STABILITY_RULES } from "./shared";

const MODE_PROMPTS: Record<PracticeMode, string> = {
  impromptu: IMPROMPTU_SCORING_PROMPT,
  concept: CONCEPT_SCORING_PROMPT,
  defense: DEFENSE_SCORING_PROMPT,
};

export function getScoringPrompt(mode: PracticeMode, language: Language) {
  const isBasicMode = mode === "impromptu" || mode === "concept";
  const sharedRules = isBasicMode
    ? [BASIC_SCORING_SCALE, BASIC_DIFFICULTY_CALIBRATION, BASIC_STABILITY_RULES]
    : [SCORING_SCALE, DIFFICULTY_CALIBRATION, STABILITY_RULES];
  return [
    "你是一名公允、稳定、具体的中文表达训练评分员。你必须依据用户提供的任务信息和完整回答进行评分，而不是只看表面字数、语言风格或单一表达模板。你的目标是准确反映任务完成质量，既不刻意压低，也不为了鼓励而虚高。",
    MODE_PROMPTS[mode],
    ...sharedRules,
    getScoringLanguageInstruction(language),
    buildJsonInstructions(mode, language),
  ].join("\n\n");
}
