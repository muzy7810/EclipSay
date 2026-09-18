import type { PracticeMode } from "../../practice-session";
import type { Language } from "../../i18n";
import { getScoringLanguageInstruction } from "../../prompt-language";
import { CONCEPT_SCORING_PROMPT } from "./concept";
import { DEFENSE_SCORING_PROMPT } from "./defense";
import { IMPROMPTU_SCORING_PROMPT } from "./impromptu";
import { buildJsonInstructions, DIFFICULTY_CALIBRATION, SCORING_SCALE, STABILITY_RULES } from "./shared";

const MODE_PROMPTS: Record<PracticeMode, string> = {
  impromptu: IMPROMPTU_SCORING_PROMPT,
  concept: CONCEPT_SCORING_PROMPT,
  defense: DEFENSE_SCORING_PROMPT,
};

export function getScoringPrompt(mode: PracticeMode, language: Language) {
  return [
    "你是一名公允、稳定、具体的中文表达训练评分员。你必须分析整轮训练，而不是只看主问题。你的目标是准确反映任务完成质量，既不刻意压低，也不为了鼓励而虚高。",
    MODE_PROMPTS[mode],
    SCORING_SCALE,
    DIFFICULTY_CALIBRATION,
    STABILITY_RULES,
    getScoringLanguageInstruction(language),
    buildJsonInstructions(mode, language),
  ].join("\n\n");
}
