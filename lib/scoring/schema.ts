import { z } from "zod";
import type { PracticeMode } from "../practice-session";

export const SCORING_DIMENSIONS: Record<PracticeMode, Array<{ key: string; name: string }>> = {
  impromptu: [
    { key: "topic_focus", name: "主题聚焦度" },
    { key: "structure", name: "结构清晰度" },
    { key: "content", name: "内容充实度" },
    { key: "coherence", name: "表达连贯度" },
  ],
  concept: [
    { key: "accuracy", name: "理解准确度" },
    { key: "plainness", name: "通俗解释能力" },
    { key: "examples", name: "例子恰当度" },
    { key: "completeness", name: "完整度与边界" },
  ],
  defense: [
    { key: "answer_quality", name: "回答质量" },
    { key: "structure_logic", name: "结构与逻辑" },
    { key: "credibility_ownership", name: "可信度与个人贡献" },
    { key: "followup_response", name: "追问应对" },
  ],
  speech: [
    { key: "task_completion", name: "任务完成度" },
    { key: "structure_progression", name: "结构与推进" },
    { key: "audience_purpose", name: "听众与目标意识" },
    { key: "content_response", name: "内容与回应质量" },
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

const frameworkDiagnosisStepSchema = z.object({
  label: z.string().min(1).max(12),
  name: z.string().min(1).max(60),
  status: z.enum(["used", "partial", "missing"]),
  evidence: z.string().trim().max(240),
  suggestion: z.string().trim().max(240),
}).strict();

const frameworkDiagnosisSchema = z.object({
  frameworkId: z.string().min(1).max(60),
  frameworkName: z.string().min(1).max(80),
  summary: z.string().trim().min(8).max(240),
  steps: z.array(frameworkDiagnosisStepSchema).min(1).max(8),
  nextUse: z.string().trim().min(8).max(300),
}).strict();
export const scoringResultSchema = z.object({
  mode: z.enum(["impromptu", "concept", "defense", "speech"]),
  totalScore: z.number().int().min(0).max(100),
  dimensions: z.array(dimensionSchema).length(4),
  summaryTitle: z.string().trim().min(4).max(140),
  summary: z.string().trim().min(12).max(420),
  strength: z.string().trim().max(420),
  mainProblem: z.string().trim().min(8).max(420),
  mainIssueEvidence: z.string().trim().max(360).optional(),
  nextStep: z.string().trim().min(8).max(500),
  frameworkDiagnosis: frameworkDiagnosisSchema.optional(),
}).strict();

export type ScoringResult = z.infer<typeof scoringResultSchema>;

export const deliveryAnalysisSchema = z.object({
  fillerCount: z.number().int().min(0).max(200),
  fillerWords: z.array(z.object({
    word: z.string().trim().min(1).max(30),
    count: z.number().int().min(1).max(100),
  }).strict()).max(20),
  repetitionCount: z.number().int().min(0).max(200),
  selfCorrectionCount: z.number().int().min(0).max(200),
  // The model may have no delivery evidence (e.g. typed answers). The displayed
  // wording is generated locally from verified delivery metrics.
  feedback: z.string().trim().max(360),
}).strict();

const speakingRateSchema = z.object({
  value: z.number().int().min(0).max(2000),
  unit: z.enum(["chars_per_minute", "words_per_minute"]),
  level: z.enum(["slow", "normal", "fast"]),
}).strict();

const pauseAnalysisSchema = z.object({
  status: z.enum(["available", "unavailable"]),
  source: z.enum(["word", "sentence"]).optional(),
  pauseCount: z.number().int().min(0).optional(),
  significantPauseCount: z.number().int().min(0).optional(),
  longPauseCount: z.number().int().min(0).optional(),
  averagePauseMs: z.number().int().min(0).optional(),
  longestPauseMs: z.number().int().min(0).optional(),
  totalPauseMs: z.number().int().min(0).optional(),
}).strict();

export const deliveryPerformanceSchema = z.object({
  status: z.enum(["available", "unavailable"]),
  metricsVersion: z.literal(1).optional(),
  recordingDurationMs: z.number().int().min(0).optional(),
  effectiveUnitCount: z.number().int().min(0).optional(),
  speakingRate: speakingRateSchema.optional(),
  fluency: z.object({
    fillerCandidateCount: z.number().int().min(0),
    fillerCount: z.number().int().min(0),
    fillerWords: z.array(z.object({ word: z.string(), count: z.number().int().min(1) }).strict()),
    repetitionCandidateCount: z.number().int().min(0),
    repetitionCount: z.number().int().min(0),
    selfCorrectionCount: z.number().int().min(0),
    feedback: z.string(),
  }).strict().optional(),
  pauseAnalysis: pauseAnalysisSchema.optional(),
}).strict();

export const evaluationResultSchema = z.object({
  schemaVersion: z.literal(2),
  contentPerformance: scoringResultSchema,
  deliveryPerformance: deliveryPerformanceSchema,
  backgroundConsistency:z.object({version:z.literal(1),ruleVersion:z.literal(2).optional(),boundary:z.string().max(500),observations:z.array(z.object({turnIndex:z.number().int().min(0).max(5),sourceRefs:z.array(z.string().max(100)).max(20),backgroundQuote:z.string().max(600),answerQuote:z.string().max(600),status:z.enum(['needs_clarification','insufficient_evidence']),observation:z.string().max(600)}).strict()).max(6)}).strict().optional(),
}).strict();

export type DeliveryAnalysis = z.infer<typeof deliveryAnalysisSchema>;
export type EvaluationResult = z.infer<typeof evaluationResultSchema>;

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

function asText(value: unknown) {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === "string").join(" ");
  return undefined;
}

const DIMENSION_SOURCE_KEYS = ["dimensions", "scores", "dimensionScores", "dimension_scores", "criteria"] as const;

function hasScoringShape(value: Record<string, unknown>) {
  return DIMENSION_SOURCE_KEYS.some((key) => key in value)
    || "totalScore" in value
    || "score" in value
    || "overallScore" in value
    || "total_score" in value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function unwrapModelResult(value: unknown, depth = 0): unknown {
  if (depth >= 4) return value;
  if (Array.isArray(value)) {
    return value.length === 1 ? unwrapModelResult(value[0], depth + 1) : value;
  }
  if (!isRecord(value)) return value;
  const candidate = value;
  for (const key of ["result", "data", "evaluation", "feedback", "report", "response"]) {
    const nested = candidate[key];
    if (!isRecord(nested) && !Array.isArray(nested)) continue;
    const unwrapped = unwrapModelResult(nested, depth + 1);
    if (isRecord(unwrapped) && hasScoringShape(unwrapped)) return unwrapped;
  }
  return candidate;
}

const DIMENSION_SOURCE_FIELDS = new Set([
  "key",
  "name",
  "score",
  "value",
  "points",
  "maxScore",
  "max_score",
  "diagnosis",
  "feedback",
  "comment",
  "evidence",
  "reason",
  "explanation",
  "quote",
]);

function preserveUnknownFields(
  normalized: Record<string, unknown>,
  source: Record<string, unknown>,
  ignored: Set<string>,
) {
  for (const [key, value] of Object.entries(source)) {
    if (key === "type" || ignored.has(key) || Object.prototype.hasOwnProperty.call(normalized, key)) continue;
    normalized[key] = value;
  }
  return normalized;
}

function normalizeDimensions(value: unknown, expectedMode: PracticeMode) {
  const expected = SCORING_DIMENSIONS[expectedMode];
  const source = Array.isArray(value)
    ? value
    : value && typeof value === "object"
      ? expected.map((dimension) => {
          const record = value as Record<string, unknown>;
          return record[dimension.key] ?? record[dimension.name];
        })
      : [];
  return source.map((raw, index) => {
    const item = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const fallback = expected[index];
    const rawKey = asText(item.key);
    const rawName = asText(item.name);
    const keyMatches = rawKey === fallback?.key;
    const nameMatches = rawName === fallback?.name;
    const normalized: Record<string, unknown> = {
      key: keyMatches || !rawKey ? fallback?.key : nameMatches ? fallback?.key : rawKey,
      name: keyMatches || !rawName ? fallback?.name : nameMatches ? fallback?.name : rawName,
      score: item.score ?? item.value ?? item.points,
      maxScore: item.maxScore ?? item.max_score ?? 25,
      diagnosis: asText(item.diagnosis) ?? asText(item.feedback) ?? asText(item.comment),
      evidence: asText(item.evidence) ?? asText(item.reason) ?? asText(item.explanation) ?? asText(item.quote),
    };
    return preserveUnknownFields(normalized, item, DIMENSION_SOURCE_FIELDS);
  });
}

function normalizeModelResult(value: unknown, expectedMode: PracticeMode) {
  const unwrapped = unwrapModelResult(value);
  if (!unwrapped || typeof unwrapped !== "object" || Array.isArray(unwrapped)) return unwrapped;
  const candidate = unwrapped as Record<string, unknown>;

  const normalized: Record<string, unknown> = {
    mode: asText(candidate.mode) ?? expectedMode,
    totalScore: candidate.totalScore ?? candidate.score ?? candidate.overallScore ?? candidate.total_score,
    dimensions: normalizeDimensions(
      candidate.dimensions
        ?? candidate.scores
        ?? candidate.dimensionScores
        ?? candidate.dimension_scores
        ?? candidate.criteria,
      expectedMode,
    ),
    summaryTitle: asText(candidate.summaryTitle) ?? asText(candidate.summary_title) ?? asText(candidate.title),
    summary: asText(candidate.summary) ?? asText(candidate.overallFeedback) ?? asText(candidate.overall_feedback),
    strength: asText(candidate.strength) ?? asText(candidate.strengths),
    mainProblem: asText(candidate.mainProblem) ?? asText(candidate.main_problem) ?? asText(candidate.keyIssue) ?? asText(candidate.weakness),
    mainIssueEvidence: asText(candidate.mainIssueEvidence) ?? asText(candidate.main_issue_evidence) ?? asText(candidate.problemEvidence) ?? asText(candidate.problem_evidence),
    nextStep: asText(candidate.nextStep) ?? asText(candidate.next_step) ?? asText(candidate.suggestion) ?? asText(candidate.suggestions),
  };

  return preserveUnknownFields(normalized, candidate, new Set([
    "mode",
    "totalScore",
    "score",
    "overallScore",
    "total_score",
    "dimensions",
    "scores",
    "dimensionScores",
    "dimension_scores",
    "criteria",
    "summaryTitle",
    "summary_title",
    "title",
    "summary",
    "overallFeedback",
    "overall_feedback",
    "strength",
    "strengths",
    "mainProblem",
    "main_problem",
    "keyIssue",
    "weakness",
    "mainIssueEvidence",
    "main_issue_evidence",
    "problemEvidence",
    "problem_evidence",
    "nextStep",
    "next_step",
    "suggestion",
    "suggestions",
  ]));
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

function parseJsonText(content: string) {
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  const start = trimmed.indexOf("{");
  const end = trimmed.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("评分结果不是有效 JSON。");
  return JSON.parse(trimmed.slice(start, end + 1)) as unknown;
}

export function parseEvaluationModelText(content: string, expectedMode: PracticeMode) {
  const value = parseJsonText(content);
  if (!isRecord(value)) throw new Error("评分结果不是有效对象。");
  return {
    contentPerformance: validateScoringResult(value.contentPerformance, expectedMode),
    deliveryAnalysis: deliveryAnalysisSchema.parse(value.deliveryAnalysis),
  };
}

export function validateEvaluationResult(value: unknown, expectedMode: PracticeMode): EvaluationResult {
  if (isRecord(value) && value.schemaVersion === 2) {
    const parsed = evaluationResultSchema.parse(value);
    if (parsed.contentPerformance.mode !== expectedMode) throw new Error("评分模式不匹配。");
    validateScoringResult(parsed.contentPerformance, expectedMode);
    return parsed;
  }
  return {
    schemaVersion: 2,
    contentPerformance: validateScoringResult(value, expectedMode),
    deliveryPerformance: { status: "unavailable" },
  };
}
