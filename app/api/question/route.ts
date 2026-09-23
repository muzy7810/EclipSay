import type { PracticeMode, QuestionDifficulty } from "@/lib/practice-session";
import type { Language } from "@/lib/i18n";
import { getQuestionLanguageInstruction } from "@/lib/prompt-language";
import { pickConceptQuestionType, selectConceptByType } from "@/lib/concept-bank";
import { buildFrameworkGuidance, buildQuestionTypePrompt, createFrameworkSnapshot, getFrameworkSelection, pickImpromptuQuestionType } from "@/lib/frameworks/selection";
import type { StepGuidance } from "@/lib/frameworks/types";
import { getFramework } from "@/lib/frameworks/library";
import { BASIC_IMPROMPTU_TOPIC_PROMPT, BASIC_REFERENCE_FRAMEWORK_IDS, getBasicFrameworkSnapshot, selectReferenceFrameworkForTopic } from "@/lib/basic-training";
import { buildFallbackImpromptuTask, getImpromptuTaskGenerationHint, type ImpromptuTask } from "@/lib/impromptu-task";
import { enforceRateLimit } from "@/lib/api-rate-limit";

type QuestionRequest = { mode?: PracticeMode; trainingLanguage?: Language; language?: Language; difficulty?: QuestionDifficulty; excludeConcepts?: string[]; excludeTopics?: string[] };
type DeepSeekResponse = { choices?: Array<{ message?: { content?: string } }> };
type DeepSeekErrorResponse = { error?: { code?: string | null; message?: string; type?: string } };

const MODE_PROMPTS: Record<PracticeMode, string> = {
  impromptu: "生成一个适合即兴表达的开放问题。主题范围要广，重点是让用户快速形成观点并给出理由。不要生成知识问答题。",
  concept: "从经济学、商业、金融、管理、市场营销、心理学、社会学、哲学、历史、政治学、法律、传播学、教育、语言学、计算机、人工智能、数学、统计、物理、生物、环境、医学健康、文化艺术和跨学科通识中，选择一个适合费曼式表达训练的简短术语或名词短语。只输出术语本身作为 question，不要把它写成完整问句、解释指令或例子。中文术语通常 2—8 个汉字，英文术语通常 1—5 个单词。禁止问号、请解释、什么是、为什么、如何理解、举例说明，以及 What is、Explain、Why、How、Describe 等句式。context 使用空字符串，topic 写该术语所属领域。",
  defense: "生成一道通用求职面试主问题。系统完全不知道用户的简历、实习、项目、社团、比赛、获奖或工作经历，因此题目必须对任何真实背景都可回答，不得预设用户拥有某段经历、职责、成果或动机。允许用户从自己的学习、课程项目、社团、学生工作、实习、兼职、个人项目等真实经历中自行选择素材。问题要像真实面试官，不要做成泛泛的“谈谈你的看法”。优先覆盖自我介绍、经历说明、动机、行为经历、问题解决、团队合作、学习能力、沟通能力、职业选择。每次只生成一个核心问题，不得同时堆叠多个问题。context 写简短面试场景，question 只写一个面试官问题。",
};

const IMPROMPTU_TASK_PROMPT_ZH = "你不是在生成一道问答题。你正在生成一个完整的即兴演讲任务。任务必须让用户在一个具体场景中、面对明确的目标听众，围绕一个主题完成一段即兴表达。topic 默认采用主题、命题或讨论议题形式，不要默认使用“你认为……吗？”“你觉得……？”“你会如何……？”等问答式结构。scenario 必须真实、自然、有代入感。audience 必须明确用户正在对谁讲话。objective 必须说明这段表达希望达到什么效果，例如说服、解释、分享、分析、引发思考、提出建议或讲述经历。";
const DIFFICULTY_PROMPTS: Record<QuestionDifficulty, string> = {
  简单: "主题常见、理解门槛低、问题具体；用户无需复杂背景知识即可开始回答，后续追问压力较低。",
  普通: "需要一定的观点组织、解释和论证，保持正常成年人或大学生的默认训练强度。",
  困难: "题目更开放或复杂，需要处理冲突、权衡、抽象概念、边界条件或较高压力的质疑。",
};

const INTERVIEW_DIFFICULTY_PROMPTS: Record<QuestionDifficulty, string> = {
  简单: "使用常见、直接、开放且任何背景都可回答的面试问题，以经历复述、自我介绍、基本动机或学习能力为主。不得预设某种经历、行业、岗位或成果；一次只问一个核心问题。",
  普通: "让用户自行选择一段真实经历，说明背景、行动和结果，或解释决策、个人贡献和职业选择。不得预设具体经历或成果；一次只问一个核心问题。",
  困难: "仍使用常见且可回答的面试问题，但要求更明确的个人贡献、结果衡量、取舍或反思。困难来自回答深度和追问压力，不来自虚构复杂经历或专业考试；一次只问一个核心问题。",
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
    return JSON.parse(object) as {
      type?: string;
      question?: string;
      context?: string;
      topic?: string;
      scenario?: string;
      audience?: string;
      objective?: string;
      referenceFrameworkId?: string;
      guidance?: Array<{ stepLabel?: string; prompt?: string }>;
    };
  } catch {
    return null;
  }
}

function normalizeGuidance(value: unknown, fallback: StepGuidance[]): StepGuidance[] {
  if (!Array.isArray(value)) return fallback;
  const normalized = value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const record = item as Record<string, unknown>;
    const stepLabel = typeof record.stepLabel === "string" ? record.stepLabel.trim() : "";
    const prompt = typeof record.prompt === "string" ? record.prompt.trim() : "";
    if (!stepLabel || !prompt) return [];
    return [{ stepLabel, prompt }];
  }).slice(0, fallback.length || 4);
  return normalized.length ? normalized : fallback;
}

function publicErrorMessage(status: number) {
  if (status === 401) return "AI 题目生成服务尚未正确配置。";
  if (status === 402) return "AI 服务余额不足，请稍后再试。";
  if (status === 429) return "题目生成请求较多，请稍后再试。";
  return "题目暂时没有生成成功，请重试。";
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: "question", limit: 24 });
  if (limited) return limited;

  let body: QuestionRequest;
  try {
    body = await request.json() as QuestionRequest;
  } catch {
    return Response.json({ error: "请求内容无法读取。" }, { status: 400 });
  }

  if (!body.mode || !(body.mode in MODE_PROMPTS)) {
    return Response.json({ error: "训练模式无效。" }, { status: 400 });
  }
  if (body.excludeConcepts && (!Array.isArray(body.excludeConcepts) || body.excludeConcepts.length > 36 || body.excludeConcepts.some((value) => typeof value !== "string" || value.length > 100))) {
    return Response.json({ error: "最近题目列表格式不正确。" }, { status: 400 });
  }
  if (body.excludeTopics && (!Array.isArray(body.excludeTopics) || body.excludeTopics.length > 20 || body.excludeTopics.some((value) => typeof value !== "string" || value.length > 40))) {
    return Response.json({ error: "最近主题列表格式不正确。" }, { status: 400 });
  }

  const language: Language = (body.trainingLanguage ?? body.language) === "en" ? "en" : "zh";
  const difficulty = body.difficulty && (body.difficulty === "简单" || body.difficulty === "普通" || body.difficulty === "困难") ? body.difficulty : chooseDifficulty();
  if (body.mode === "concept") {
    const excludedConcepts = Array.isArray(body.excludeConcepts)
      ? body.excludeConcepts.filter((value): value is string => typeof value === "string").slice(-36)
      : [];
    const questionTypeId = pickConceptQuestionType(language, difficulty);
    const selected = selectConceptByType(language, difficulty, questionTypeId, excludedConcepts);
    const frameworkSelection = getFrameworkSelection(questionTypeId);
    const frameworkSnapshot = createFrameworkSnapshot(questionTypeId);
    console.info("concept_generation", {
      requestedLanguage: language,
      requestedDifficulty: difficulty,
      generatedConcept: selected.text,
      questionTypeId,
      recommendedFrameworkId: frameworkSelection.recommendedFrameworkId,
      generationSource: "local-pool",
      fallbackReason: null,
      excludedCount: excludedConcepts.length,
    });
    return Response.json({
      mode: body.mode,
      language,
      difficulty,
      question: selected.text,
      topic: selected.text,
      questionTypeId,
      recommendedFrameworkId: frameworkSelection.recommendedFrameworkId,
      frameworkSnapshot,
      generationSource: "local-pool",
      fallbackReason: null,
    });
  }
  const difficultyPrompt = body.mode === "defense" ? INTERVIEW_DIFFICULTY_PROMPTS[difficulty] : DIFFICULTY_PROMPTS[difficulty];
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return Response.json({ error: "AI 题目生成服务尚未连接。" }, { status: 503 });

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  const isBasicImpromptu = body.mode === "impromptu" && language === "zh";
  // Phase 3.5 keeps the complex task generator in code for a future Mock Speech mode,
  // but it is no longer part of the basic impromptu path.
  const isZhImpromptuTask = false;
  const questionTypeId = body.mode === "impromptu" && !isBasicImpromptu ? pickImpromptuQuestionType() : undefined;
  const questionTypePrompt = questionTypeId ? buildQuestionTypePrompt(questionTypeId) : null;
  const frameworkSelection = questionTypeId ? getFrameworkSelection(questionTypeId) : null;
  const guidanceFallback = questionTypeId ? buildFrameworkGuidance(questionTypeId, language) : [];
  const taskGenerationHint = isZhImpromptuTask && questionTypeId ? getImpromptuTaskGenerationHint(questionTypeId) : null;
  const basicFrameworkOptions = BASIC_REFERENCE_FRAMEWORK_IDS.map((frameworkId) => {
    const framework = getFramework(frameworkId);
    return `${frameworkId}：${framework.copy.zh.name}（${framework.copy.zh.fullName}）`;
  }).join("\n");
  const excludedTopics = Array.isArray(body.excludeTopics)
    ? body.excludeTopics.filter((value): value is string => typeof value === "string").slice(-20)
    : [];
  const basicTopicExclusion = isBasicImpromptu && excludedTopics.length
    ? `最近已经使用过以下主题，请避免重复：${excludedTopics.join("、")}`
    : "";
  const prompt = [
    `训练模式：${body.mode}`,
    `本次难度：${difficulty}`,
    `模式要求：${isBasicImpromptu ? BASIC_IMPROMPTU_TOPIC_PROMPT : isZhImpromptuTask ? IMPROMPTU_TASK_PROMPT_ZH : MODE_PROMPTS[body.mode]}`,
    `难度要求：${difficultyPrompt}`,
    basicTopicExclusion,
    ...(isBasicImpromptu ? [
      "可选参考框架：",
      basicFrameworkOptions,
    ] : [
      questionTypePrompt ? `本次题型：${questionTypePrompt.typeName}` : "",
      questionTypePrompt ? `题型说明：${questionTypePrompt.typeDescription}` : "",
      questionTypePrompt ? `出题约束：${taskGenerationHint ?? questionTypePrompt.generationHint}` : "",
      questionTypePrompt ? `推荐框架：${questionTypePrompt.frameworkName}` : "",
      questionTypePrompt ? `框架步骤：${questionTypePrompt.frameworkSteps}` : "",
    ]),
    getQuestionLanguageInstruction(language),
    "生成一道新的训练题，不要解释评分标准。",
    isBasicImpromptu
      ? "只输出 JSON：{\"topic\":\"...\",\"referenceFrameworkId\":\"...\"}。topic 必须是一个词或简短主题短语，不要写成问句，不要包含场景、听众、目标或分析指令。referenceFrameworkId 必须从给定参考框架中选择一个。"
      : isZhImpromptuTask
        ? "只输出 JSON：{\"type\":\"...\",\"topic\":\"...\",\"scenario\":\"...\",\"audience\":\"...\",\"objective\":\"...\",\"guidance\":[{\"stepLabel\":\"P\",\"prompt\":\"...\"}]}。topic 必须是主题、命题或讨论议题，不要写成问答句；scenario 必须是真实自然的表达场景；audience 必须明确听众是谁；objective 说明这段表达希望达到什么效果。guidance 是当前任务的简短思考提示，不是完整演讲稿。"
        : body.mode === "impromptu"
          ? "只输出 JSON：{\"question\":\"...\",\"context\":\"\",\"topic\":\"...\",\"guidance\":[{\"stepLabel\":\"P\",\"prompt\":\"...\"}]}。guidance 是当前题目的思考提示，不是完整答案；每一步只给一个短的思考方向，必须与推荐框架步骤对应，不得直接写出用户要说的完整段落。question 只能包含一个核心问题。"
          : "只输出 JSON：{\"question\":\"...\",\"context\":\"...\",\"topic\":\"...\"}。即兴表达和概念解释的 context 使用空字符串；模拟面试必须填写 context，且 context 应是简短真实的求职面试场景；question 必须只包含一个核心问题，不得把多个连带问题写在一起。",
  ].filter(Boolean).join("\n");

  try {
    const response = await fetch(`${process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.DEEPSEEK_MODEL || "deepseek-flash",
        messages: [
          { role: "system", content: "你是中文表达训练产品的出题教练。严格区分三种训练模式，并按照指定难度控制题目的认知负荷。" },
          { role: "user", content: prompt },
        ],
        thinking: { type: "disabled" },
        max_tokens: isBasicImpromptu ? 120 : body.mode === "impromptu" ? 420 : 220,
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

    if (isBasicImpromptu) {
      const topic = parsed?.topic?.trim() || parsed?.question?.trim();
      const forbidden = /[?？]|请|假设|你是否|为什么|如何|分析|说服|围绕/;
      if (!topic || topic.length > 20 || forbidden.test(topic)) {
        return Response.json({ error: "AI 返回的主题不符合基础即兴要求，请重试。" }, { status: 502 });
      }
      const requestedFrameworkId = parsed?.referenceFrameworkId?.trim();
      const frameworkId = BASIC_REFERENCE_FRAMEWORK_IDS.find((id) => id === requestedFrameworkId)
        ?? selectReferenceFrameworkForTopic(topic);
      const frameworkSnapshot = getBasicFrameworkSnapshot(frameworkId);
      return Response.json({
        mode: body.mode,
        language,
        difficulty,
        question: topic,
        topic,
        recommendedFrameworkId: frameworkId,
        frameworkSnapshot,
        generationSource: "ai",
        fallbackReason: null,
      });
    }
    if (isZhImpromptuTask) {
      const topic = parsed?.topic?.trim() || parsed?.question?.trim();
      if (!topic || topic.length > 500) {
        return Response.json({ error: "AI 返回的演讲任务格式不完整，请重试。" }, { status: 502 });
      }
      if (!questionTypeId || !frameworkSelection) {
        return Response.json({ error: "AI 返回的题型信息不完整，请重试。" }, { status: 502 });
      }
      const fallbackTask = buildFallbackImpromptuTask(topic, questionTypeId);
      const task: ImpromptuTask = {
        topic,
        scenario: parsed?.scenario?.trim() || fallbackTask.scenario,
        audience: parsed?.audience?.trim() || fallbackTask.audience,
        objective: parsed?.objective?.trim() || fallbackTask.objective,
      };
      const guidance = normalizeGuidance(parsed?.guidance, guidanceFallback);
      return Response.json({
        mode: body.mode,
        language,
        difficulty,
        question: task.topic,
        context: task.scenario,
        topic: task.topic,
        task,
        questionTypeId,
        recommendedFrameworkId: frameworkSelection.recommendedFrameworkId,
        alternativeFrameworkIds: frameworkSelection.alternativeFrameworkIds,
        guidance,
        generationSource: "ai",
        fallbackReason: null,
      });
    }

    const question = parsed?.question?.trim();
    if (!question || question.length > 500) {
      return Response.json({ error: "AI 返回的题目格式不完整，请重试。" }, { status: 502 });
    }

    const guidance = questionTypeId ? normalizeGuidance(parsed?.guidance, guidanceFallback) : undefined;
    return Response.json({
      mode: body.mode,
      language,
      difficulty,
      question,
      context: parsed?.context?.trim() || undefined,
      topic: parsed?.topic?.trim() || undefined,
      ...(questionTypeId && frameworkSelection ? {
        questionTypeId,
        recommendedFrameworkId: frameworkSelection.recommendedFrameworkId,
        alternativeFrameworkIds: frameworkSelection.alternativeFrameworkIds,
        guidance,
      } : {}),
      generationSource: "ai",
      fallbackReason: null,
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
