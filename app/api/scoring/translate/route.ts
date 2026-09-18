import { env } from "cloudflare:workers";
import type { Language } from "@/lib/i18n";
import { parseScoringText, validateScoringResult, type ScoringResult } from "@/lib/scoring/schema";

type TranslationRequest = {
  result?: unknown;
  targetLanguage?: Language;
};

type DeepSeekResponse = {
  choices?: Array<{ message?: { content?: string } }>;
};

function sameScores(original: ScoringResult, translated: ScoringResult) {
  return original.totalScore === translated.totalScore
    && JSON.stringify(original.dimensions.map((item) => ({ key: item.key, score: item.score, maxScore: item.maxScore })))
      === JSON.stringify(translated.dimensions.map((item) => ({ key: item.key, score: item.score, maxScore: item.maxScore })));
}

export async function POST(request: Request) {
  let body: TranslationRequest;
  try {
    body = await request.json() as TranslationRequest;
  } catch {
    return Response.json({ error: "点评本地化请求无法读取。" }, { status: 400 });
  }

  const targetLanguage: Language = body.targetLanguage === "en" ? "en" : "zh";
  let original: ScoringResult;
  try {
    original = validateScoringResult(body.result, body.result && typeof body.result === "object" && "mode" in body.result ? (body.result as ScoringResult).mode : "impromptu");
  } catch {
    return Response.json({ error: "评分结果格式不正确。" }, { status: 400 });
  }

  const apiKey = env.DEEPSEEK_API_KEY;
  if (!apiKey) return Response.json({ error: "DeepSeek AI 尚未完成连接。" }, { status: 503 });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  try {
    const response = await fetch(`${env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"}/chat/completions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: env.DEEPSEEK_MODEL || "deepseek-flash",
        messages: [
          {
            role: "system",
            content: "You are a feedback localization assistant. Localize only the AI feedback text, not the scores or user answers.",
          },
          {
            role: "user",
            content: [
              `Translate or localize the following AI feedback JSON into ${targetLanguage === "en" ? "natural, idiomatic English" : "自然、地道的中文"}。`,
              "Only change these fields: summaryTitle, summary, strength, mainProblem, nextStep, and each dimension's diagnosis and evidence.",
              "Do not change mode, totalScore, dimension key/name/score/maxScore, and do not translate the original conversation content.",
              "Return only valid JSON with the exact same structure.",
              "---",
              JSON.stringify(original),
            ].join("\n"),
          },
        ],
        response_format: { type: "json_object" },
        thinking: { type: "disabled" },
        temperature: 0,
        max_tokens: 1200,
        stream: false,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      return Response.json({ error: "点评本地化生成失败，请重试。" }, { status: 502 });
    }

    const payload = await response.json() as DeepSeekResponse;
    const content = payload.choices?.[0]?.message?.content;
    if (!content?.trim()) return Response.json({ error: "点评本地化生成失败，请重试。" }, { status: 502 });

    const translated = parseScoringText(content, original.mode);
    if (!sameScores(original, translated)) {
      return Response.json({ error: "点评本地化改变了原有评分，请重试。" }, { status: 502 });
    }
    return Response.json({ result: translated });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return Response.json({ error: "点评本地化请求超时，请重试。" }, { status: 504 });
    }
    return Response.json({ error: "点评本地化服务暂时不可用，请重试。" }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}