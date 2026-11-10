import { enforceRateLimit } from "@/lib/api-rate-limit";
import { readJsonRequest } from "@/lib/api-request";
import { executePaidResponse } from "@/lib/server/quota/request";
import { inputSchema, ieltsScoringUnits, runIeltsScoring } from "@/lib/server/ielts-scoring";

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: "ielts-score", limit: 5 });
  if (limited) return limited;
  const incoming = await readJsonRequest(request, 1_048_576);
  if (incoming.error) return incoming.error;
  const parsed = inputSchema.safeParse(incoming.data);
  if (!parsed.success) return Response.json({ error: "评分数据不完整，请返回检查录音和转写。" }, { status: 400 });
  if (!process.env.DEEPSEEK_API_KEY) return Response.json({ error: "AI 评分服务尚未配置。" }, { status: 503 });
  return executePaidResponse(request, { kind: "model", units: ieltsScoringUnits(parsed.data), input: parsed.data },
    () => runIeltsScoring(parsed.data, request.signal));
}
