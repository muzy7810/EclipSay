import type { DeliveryObservation, PracticeMode, QuestionDifficulty } from "@/lib/practice-session";
import type { Language } from "@/lib/i18n";
import { FRAMEWORK_LIBRARY } from "@/lib/frameworks/library";
import { QUESTION_TYPES } from "@/lib/frameworks/question-types";
import type { FrameworkId, FrameworkSnapshot, QuestionTypeId } from "@/lib/frameworks/types";
import type { ImpromptuTask } from "@/lib/impromptu-task";
import { scoreConversation, ScoringServiceError, type ScoringInput } from "@/lib/scoring/scoring-service";
import { enforceRateLimit } from "@/lib/api-rate-limit";
import { readJsonRequest } from "@/lib/api-request";
import { executePaidResponse } from "@/lib/server/quota/request";
import { exceedsOrdinaryScoringLimits, ORDINARY_SCORING_ANSWER_LIMIT, ORDINARY_SCORING_QUESTION_LIMIT, ORDINARY_SCORING_TOTAL_LIMIT } from "@/lib/server/ordinary-scoring";

type ScoringRequest = {
  mode?: PracticeMode;
  difficulty?: QuestionDifficulty;
  trainingLanguage?: Language;
  feedbackLanguage?: Language;
  turns?: Array<{ question?: string; answer?: string; deliveryObservation?: DeliveryObservation }>;
  task?: ImpromptuTask;
  questionTypeId?: QuestionTypeId;
  recommendedFrameworkId?: FrameworkId;
  selectedFrameworkId?: FrameworkId;
  frameworkSnapshot?: FrameworkSnapshot;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseTask(value: unknown): ImpromptuTask | undefined {
  if (!isRecord(value)) return undefined;
  const topic = typeof value.topic === "string" ? value.topic.trim() : "";
  const scenario = typeof value.scenario === "string" ? value.scenario.trim() : "";
  const audience = typeof value.audience === "string" ? value.audience.trim() : "";
  const objective = typeof value.objective === "string" ? value.objective.trim() : "";
  const duration = typeof value.duration === "string" ? value.duration.trim() : "";
  const interactionMode = value.interactionMode === "none" || value.interactionMode === "optional" || value.interactionMode === "qa"
    ? value.interactionMode
    : undefined;
  const maxFollowUpsValue = Number(value.maxFollowUps);
  const maxFollowUps = Number.isInteger(maxFollowUpsValue) && maxFollowUpsValue >= 0 && maxFollowUpsValue <= 3
    ? maxFollowUpsValue
    : undefined;
  if (!topic || !scenario || !audience || !objective) return undefined;
  return { topic, scenario, audience, objective, ...(duration ? { duration } : {}), interactionMode, maxFollowUps };
}

function parseQuestionTypeId(value: unknown): QuestionTypeId | undefined {
  return typeof value === "string" && Object.hasOwn(QUESTION_TYPES, value) ? value as QuestionTypeId : undefined;
}

function parseFrameworkId(value: unknown): FrameworkId | undefined {
  return typeof value === "string" && Object.hasOwn(FRAMEWORK_LIBRARY, value) ? value as FrameworkId : undefined;
}

function parseFrameworkSnapshot(value: unknown): FrameworkSnapshot | undefined {
  if (!isRecord(value) || typeof value.id !== "string" || !(Object.hasOwn(FRAMEWORK_LIBRARY, value.id))) return undefined;
  if (typeof value.name !== "string" || typeof value.fullName !== "string" || !Array.isArray(value.steps)) return undefined;
  const steps = value.steps.flatMap((step) => {
    if (!isRecord(step)) return [];
    const label = typeof step.label === "string" ? step.label.trim() : "";
    const name = typeof step.name === "string" ? step.name.trim() : "";
    const instruction = typeof step.instruction === "string" ? step.instruction.trim() : "";
    return label && name && instruction ? [{ label, name, instruction }] : [];
  });
  if (!steps.length) return undefined;
  return { id: value.id as FrameworkId, name: value.name.trim(), fullName: value.fullName.trim(), steps };
}

function parseDeliveryObservation(value: unknown): DeliveryObservation | undefined {
  if (!isRecord(value) || typeof value.rawTranscript !== "string") return undefined;
  const rawTranscript = value.rawTranscript.trim();
  const recordingDurationMs = Number(value.recordingDurationMs);
  if (!rawTranscript || rawTranscript.length > 6000 || !Number.isFinite(recordingDurationMs) || recordingDurationMs <= 0 || recordingDurationMs > 3_600_000) return undefined;
  const asrAudioDurationMs = Number(value.asrAudioDurationMs);
  let timing: DeliveryObservation["timing"] = { source: "none" };
  if (isRecord(value.timing) && ["none", "sentence", "word"].includes(String(value.timing.source))) {
    const source = value.timing.source as "none" | "sentence" | "word";
    const segments = Array.isArray(value.timing.segments) ? value.timing.segments.slice(0, 5000).flatMap((segment) => {
      if (!isRecord(segment) || typeof segment.text !== "string") return [];
      const startMs = Number(segment.startMs);
      const endMs = Number(segment.endMs);
      return Number.isFinite(startMs) && Number.isFinite(endMs) && startMs >= 0 && endMs >= startMs
        ? [{ text: segment.text.slice(0, 100), startMs, endMs }]
        : [];
    }) : undefined;
    timing = { source, ...(segments?.length ? { segments } : {}) };
  }
  return {
    rawTranscript,
    recordingDurationMs: Math.round(recordingDurationMs),
    ...(Number.isFinite(asrAudioDurationMs) && asrAudioDurationMs > 0 ? { asrAudioDurationMs: Math.round(asrAudioDurationMs) } : {}),
    timing,
  };
}

const VALID_MODES: PracticeMode[] = ["impromptu", "concept", "defense", "speech"];
const VALID_DIFFICULTIES: QuestionDifficulty[] = ["简单", "普通", "困难"];

function parseRequest(body: ScoringRequest): ScoringInput | null {
  if (!body.mode || !VALID_MODES.includes(body.mode)) return null;
  if (!body.difficulty || !VALID_DIFFICULTIES.includes(body.difficulty)) return null;
  if (!Array.isArray(body.turns) || body.turns.length < 1 || body.turns.length > 6) return null;
  if (body.turns.some((turn) => !isRecord(turn) || typeof turn.question !== "string" || typeof turn.answer !== "string")) return null;

  const turns = body.turns.map((turn) => ({
    question: turn.question?.trim() ?? "",
    answer: turn.answer?.trim() ?? "",
    deliveryObservation: parseDeliveryObservation(turn.deliveryObservation),
  }));
  if (turns.some((turn) => !turn.question || !turn.answer || turn.question.length > ORDINARY_SCORING_QUESTION_LIMIT || turn.answer.length > ORDINARY_SCORING_ANSWER_LIMIT)) {
    return null;
  }
  if (turns.reduce((total, turn) => total + turn.question.length + turn.answer.length, 0) > ORDINARY_SCORING_TOTAL_LIMIT) return null;
  return {
    mode: body.mode,
    difficulty: body.difficulty,
    trainingLanguage: body.trainingLanguage === "en" ? "en" : "zh",
    // 结果页的固定标题和 AI 点评统一使用中文；题目、回答和引用证据仍按原文传入，
    // 评分 prompt 会明确要求引用内容不得翻译或改写。
    feedbackLanguage: "zh",
    turns,
    task: parseTask(body.task),
    questionTypeId: parseQuestionTypeId(body.questionTypeId),
    recommendedFrameworkId: parseFrameworkId(body.recommendedFrameworkId),
    selectedFrameworkId: parseFrameworkId(body.selectedFrameworkId),
    frameworkSnapshot: parseFrameworkSnapshot(body.frameworkSnapshot),
  };
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: "scoring", limit: 8 });
  if (limited) return limited;

  const incoming = await readJsonRequest(request);
  if (incoming.error) return incoming.error;
  const body = incoming.data as ScoringRequest;

  const input = parseRequest(body);
  if (!input) return Response.json({
    error: exceedsOrdinaryScoringLimits(body)
      ? `回答或对话超过评分上限：单轮回答最多 ${ORDINARY_SCORING_ANSWER_LIMIT} 字，整场题目与回答合计最多 ${ORDINARY_SCORING_TOTAL_LIMIT} 字。内容未被截断，请返回开始新的面试。`
      : "评分所需的完整对话不存在或格式不正确。",
  }, { status: 400 });
  if (!process.env.DEEPSEEK_API_KEY) return Response.json({ error: "评分暂时不可用，请稍后重试。" }, { status: 503 });

  return executePaidResponse(request, { kind: "model", units: 1, input: body }, async () => {
  try {
    return Response.json({ result: await scoreConversation(input, request.signal) });
  } catch (error) {
    if (error instanceof ScoringServiceError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "评分生成失败，请重新生成。" }, { status: 500 });
  }
  });
}
