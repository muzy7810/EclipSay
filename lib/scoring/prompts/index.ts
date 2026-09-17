import type { PracticeMode } from "../../practice-session";
import { CONCEPT_SCORING_PROMPT } from "./concept";
import { DEFENSE_SCORING_PROMPT } from "./defense";
import { IMPROMPTU_SCORING_PROMPT } from "./impromptu";
import { buildJsonInstructions, STABILITY_RULES } from "./shared";

const MODE_PROMPTS: Record<PracticeMode, string> = {
  impromptu: IMPROMPTU_SCORING_PROMPT,
  concept: CONCEPT_SCORING_PROMPT,
  defense: DEFENSE_SCORING_PROMPT,
};

export function getScoringPrompt(mode: PracticeMode) {
  return [
    "你是一名严格、稳定、具体的中文表达训练评分员。你必须分析整轮训练，而不是只看主问题。",
    MODE_PROMPTS[mode],
    STABILITY_RULES,
    buildJsonInstructions(mode),
  ].join("\n\n");
}
