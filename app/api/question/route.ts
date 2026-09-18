import { env } from "cloudflare:workers";
import type { PracticeMode, QuestionDifficulty } from "@/lib/practice-session";

type QuestionRequest = { mode?: PracticeMode };
type DeepSeekResponse = { choices?: Array<{ message?: { content?: string } }> };
type DeepSeekErrorResponse = { error?: { code?: string | null; message?: string; type?: string } };

const MODE_PROMPTS: Record<PracticeMode, string> = {
  impromptu: "生成一个适合即兴表达的开放问题。主题范围要广，重点是让用户快速形成观点并给出理由。不要生成知识问答题。",
  concept: "选择一个适合费曼式表达训练的概念或术语，让用户用自己的语言解释。概念可来自商业、科技、经济、社会科学或日常认知。只把概念本身作为 question。",
  defense: "生成一道通用求职面试题，覆盖自我介绍、经历深挖、行为面试、情景面试、岗位理解等范围。问题和追问必须允许用户使用校园、实习、兼职或项目经历回答，不默认用户有全职工作经验。不得生成非求职面试类的学术、竞赛、创业或复杂项目汇报场景，不要求用户虚构复杂背景，也不要求算法、编程、金融、法律等专业知识。context 写简短面试场景，question 写面试官问题。",
};

const DIFFICULTY_PROMPTS: Record<QuestionDifficulty, string> = {
  简单: "主题常见、理解门槛低、问题具体；用户无需复杂背景知识即可开始回答，后续追问压力较低。",
  普通: "需要一定的观点组织、解释和论证，保持正常成年人或大学生的默认训练强度。",
  困难: "题目更开放或复杂，需要处理冲突、权衡、抽象概念、边界条件或较高压力的质疑。",
};

const INTERVIEW_DIFFICULTY_PROMPTS: Record<QuestionDifficulty, string> = {
  简单: "使用常规求职面试问题，聚焦自我介绍、校园经历、优势、动机或学习能力；不要求专业知识，不预设复杂项目。",
  普通: "使用常见行为面试或情景面试问题，要求用户结合真实经历说明背景、行动和结果；不要求专业知识或虚构项目。",
  困难: "主问题仍是常见求职面试问题，但可以要求用户面对更直接的质疑、权衡或结果追问；不要变成算法、编程、金融、法律等专业考试。",
};

function chooseDifficulty(randomValue = Math.random()): QuestionDifficulty {
  if (randomValue < 0.3) return "简单";
  if (randomValue < 0.7) return "普通";
  return "困难";
}

function extractJson(content: string) {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? content;
  const object = fenced.match(/\{[\s\S]*\}/)?.[0];
  if (!object) return null;
  try {
    return JSON.parse(object) as { question?: string; context?: string; topic?: string };
  } catch {
    return null;
  }
}

function publicErrorMessage(status: number) {
  if (status === 401) return "AI 题目生成服务尚未正确配置。";
  if (status === 402) return "AI 服务余额不足，请稍后再试。";
  if (status === 429) return "题目生成请求较多，请稍后再试。";
  return "题目暂时没有生成成功，请重试。";
}

export async function POST(request: Request) {
  let body: QuestionRequest;
  try {
    body = await request.json() as QuestionRequest;
  } catch {
    return Response.json({ error: "请求内容无法读取。" }, { status: 400 });
  }

  if (!body.mode || !(body.mode in MODE_PROMPTS)) {
    return Response.json({ error: "训练模式无效。" }, { status: 400 });
  }

  const difficulty = chooseDifficulty();
  const difficultyPrompt = body.mode === "defense" ? INTERVIEW_DIFFICULTY_PROMPTS[difficulty] : DIFFICULTY_PROMPTS[difficulty];
  const apiKey = env.DEEPSEEK_API_KEY;
  if (!apiKey) return Response.json({ error: "AI 题目生成服务尚未连接。" }, { status: 503 });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  const prompt = [
    `训练模式：${body.mode}`,
    `本次难度：${difficulty}`,
    `模式要求：${MODE_PROMPTS[body.mode]}`,
    `难度要求：${difficultyPrompt}`,
    "生成一道新的中文训练题，不要解释评分标准。",
    "只输出 JSON：{\"question\":\"...\",\"context\":\"...\",\"topic\":\"...\"}。即兴表达和概念解释的 context 使用空字符串；模拟面试必须填写 context，且 context 应是简短真实的求职面试场景。",
  ].join("\n");

  try {
    const response = await fetch(`${env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: env.DEEPSEEK_MODEL || "deepseek-flash",
        messages: [
          { role: "system", content: "你是中文表达训练产品的出题教练。严格区分三种训练模式，并按照指定难度控制题目的认知负荷。" },
          { role: "user", content: prompt },
        ],
        thinking: { type: "disabled" },
        max_tokens: 220,
        stream: false,
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const providerError = await response.json().catch(() => ({})) as DeepSeekErrorResponse;
      console.error("deepseek_question_failed", {
        status: response.status,
        code: providerError.error?.code ?? "unknown",
        type: providerError.error?.type ?? "unknown",
        message: providerError.error?.message?.slice(0, 240) ?? "No provider message",
      });
      return Response.json({ error: publicErrorMessage(response.status) }, { status: 502 });
    }

    const payload = await response.json() as DeepSeekResponse;
    const parsed = extractJson(payload.choices?.[0]?.message?.content?.trim() ?? "");
    const question = parsed?.question?.trim();
    if (!question || question.length > 500) {
      return Response.json({ error: "AI 返回的题目格式不完整，请重试。" }, { status: 502 });
    }

    return Response.json({
      mode: body.mode,
      difficulty,
      question,
      context: parsed?.context?.trim() || undefined,
      topic: parsed?.topic?.trim() || undefined,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      return Response.json({ error: "题目生成超时，请重试。" }, { status: 504 });
    }
    console.error("deepseek_question_transport_failed", error instanceof Error ? error.message : "Unknown transport error");
    return Response.json({ error: "题目生成服务暂时无法连接。" }, { status: 502 });
  } finally {
    clearTimeout(timeout);
  }
}
