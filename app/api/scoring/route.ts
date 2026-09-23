import type { PracticeMode, QuestionDifficulty } from "@/lib/practice-session";
import { FRAMEWORK_LIBRARY } from "@/lib/frameworks/library";
import { QUESTION_TYPES } from "@/lib/frameworks/question-types";
import type { FrameworkId, FrameworkSnapshot, QuestionTypeId } from "@/lib/frameworks/types";
import type { ImpromptuTask } from "@/lib/impromptu-task";
import { scoreConversation, ScoringServiceError, type ScoringInput } from "@/lib/scoring/scoring-service";
import { enforceRateLimit } from "@/lib/api-rate-limit";

type ScoringRequest = {
  mode?: PracticeMode;
  difficulty?: QuestionDifficulty;
  turns?: Array<{ question?: string; answer?: string }>;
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
  if (!topic || !scenario || !audience || !objective) return undefined;
  return { topic, scenario, audience, objective };
}

function parseQuestionTypeId(value: unknown): QuestionTypeId | undefined {
  return typeof value === "string" && value in QUESTION_TYPES ? value as QuestionTypeId : undefined;
}

function parseFrameworkId(value: unknown): FrameworkId | undefined {
  return typeof value === "string" && value in FRAMEWORK_LIBRARY ? value as FrameworkId : undefined;
}

function parseFrameworkSnapshot(value: unknown): FrameworkSnapshot | undefined {
  if (!isRecord(value) || typeof value.id !== "string" || !(value.id in FRAMEWORK_LIBRARY)) return undefined;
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

const VALID_MODES: PracticeMode[] = ["impromptu", "concept", "defense"];
const VALID_DIFFICULTIES: QuestionDifficulty[] = ["简单", "普通", "困难"];

function parseRequest(body: ScoringRequest): ScoringInput | null {
  if (!body.mode || !VALID_MODES.includes(body.mode)) return null;
  if (!body.difficulty || !VALID_DIFFICULTIES.includes(body.difficulty)) return null;
  if (!body.turns || body.turns.length < 1 || body.turns.length > 6) return null;

  const turns = body.turns.map((turn) => ({
    question: turn.question?.trim() ?? "",
    answer: turn.answer?.trim() ?? "",
  }));
  if (turns.some((turn) => !turn.question || !turn.answer || turn.question.length > 1000 || turn.answer.length > 6000)) {
    return null;
  }
  if (turns.reduce((total, turn) => total + turn.question.length + turn.answer.length, 0) > 18_000) return null;
  return {
    mode: body.mode,
    difficulty: body.difficulty,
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

  let body: ScoringRequest;
  try {
    body = await request.json() as ScoringRequest;
  } catch {
    return Response.json({ error: "评分请求无法读取。" }, { status: 400 });
  }

  const input = parseRequest(body);
  if (!input) return Response.json({ error: "评分所需的完整对话不存在或格式不正确。" }, { status: 400 });

  try {
    return Response.json({ result: await scoreConversation(input) });
  } catch (error) {
    if (error instanceof ScoringServiceError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    return Response.json({ error: "评分生成失败，请重新生成。" }, { status: 500 });
  }
}
