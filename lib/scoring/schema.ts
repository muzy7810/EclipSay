import { z } from "zod";
import type { PracticeMode } from "../practice-session";

export const SCORING_DIMENSIONS: Record<PracticeMode, Array<{ key: string; name: string }>> = {
  impromptu: [
    { key: "clarity", name: "观点明确度" },
    { key: "structure", name: "结构清晰度" },
    { key: "evidence", name: "论据充分度" },
    { key: "followup", name: "追问应对能力" },
  ],
  concept: [
    { key: "accuracy", name: "理解准确度" },
    { key: "plainness", name: "通俗解释能力" },
    { key: "examples", name: "例子恰当度" },
    { key: "stability", name: "理解稳定度" },
  ],
  defense: [
    { key: "answer_quality", name: "回答质量" },
    { key: "structure_logic", name: "结构与逻辑" },
    { key: "credibility_ownership", name: "可信度与个人贡献" },
    { key: "followup_response", name: "追问应对" },
  ],
};

const dimensionSchema = z.object({
  key: z.string().min(1).max(40),
  name: z.string().min(1).max(40),
  score: z.number().int().min(0).max(25),
  maxScore: z.literal(25),
  diagnosis: z.string().trim().min(4).max(160),
  evidence: z.string().trim().min(8).max(360),
}).strict();

export const scoringResultSchema = z.object({
  mode: z.enum(["impromptu", "concept", "defense"]),
  totalScore: z.number().int().min(0).max(100),
  dimensions: z.array(dimensionSchema).length(4),
  summaryTitle: z.string().trim().min(4).max(140),
  summary: z.string().trim().min(12).max(420),
  strength: z.string().trim().max(420),
  mainProblem: z.string().trim().min(8).max(420),
  nextStep: z.string().trim().min(8).max(500),
}).strict();

export type ScoringResult = z.infer<typeof scoringResultSchema>;

function repairTotalScore(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const candidate = { ...(value as Record<string, unknown>) };
  if (!Array.isArray(candidate.dimensions)) return candidate;
  const scores = candidate.dimensions.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return Number.NaN;
    return (item as Record<string, unknown>).score;
  });
  if (scores.every((score) => typeof score === "number" && Number.isInteger(score) && score >= 0 && score <= 25)) {
    candidate.totalScore = (scores as number[]).reduce((sum, score) => sum + score, 0);
  }
  return candidate;
}

function normalizeModelResult(value: unknown, expectedMode: PracticeMode) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const candidate = { ...(value as Record<string, unknown>) };
  delete candidate.type;
  if (!("mode" in candidate)) candidate.mode = expectedMode;
  return candidate;
}

export function validateScoringResult(value: unknown, expectedMode: PracticeMode): ScoringResult {
  const result = scoringResultSchema.parse(repairTotalScore(normalizeModelResult(value, expectedMode)));
  if (result.mode !== expectedMode) throw new Error("评分模式不匹配。");

  const expected = SCORING_DIMENSIONS[expectedMode];
  result.dimensions.forEach((dimension, index) => {
    const expectedDimension = expected[index];
    if (dimension.key !== expectedDimension.key || dimension.name !== expectedDimension.name) {
      throw new Error("评分维度与当前训练模式不匹配。");
    }
  });
  return result;
}

export function parseScoringText(content: string, expectedMode: PracticeMode): ScoringResult {
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("评分结果不是有效 JSON。");
  return validateScoringResult(JSON.parse(trimmed.slice(start, end + 1)), expectedMode);
}
