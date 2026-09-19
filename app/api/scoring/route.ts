import type { PracticeMode, QuestionDifficulty } from "@/lib/practice-session";
import { scoreConversation, ScoringServiceError, type ScoringInput } from "@/lib/scoring/scoring-service";
import { enforceRateLimit } from "@/lib/api-rate-limit";

type ScoringRequest = {
  mode?: PracticeMode;
  difficulty?: QuestionDifficulty;
  turns?: Array<{ question?: string; answer?: string }>;
};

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
  return { mode: body.mode, difficulty: body.difficulty, feedbackLanguage: "zh", turns };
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
