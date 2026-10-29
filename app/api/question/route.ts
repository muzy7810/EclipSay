import type { PracticeMode, QuestionDifficulty } from "@/lib/practice-session";
import type { Language } from "@/lib/i18n";
import { getQuestionLanguageInstruction } from "@/lib/prompt-language";
import { pickConceptQuestionType, selectConceptByType } from "@/lib/concept-bank";
import { buildFrameworkGuidance, buildQuestionTypePrompt, getFrameworkSelection, pickImpromptuQuestionType } from "@/lib/frameworks/selection";
import type { StepGuidance } from "@/lib/frameworks/types";
import { getFramework } from "@/lib/frameworks/library";
import { BASIC_REFERENCE_FRAMEWORK_IDS, getBasicFrameworkSnapshot, getBasicImpromptuTopicPrompt, selectReferenceFrameworkForTopic } from "@/lib/basic-training";
import { buildFallbackImpromptuTask, getImpromptuTaskGenerationHint, type ImpromptuTask } from "@/lib/impromptu-task";
import { enforceRateLimit } from "@/lib/api-rate-limit";
import { readJsonRequest } from "@/lib/api-request";
import { executePaidResponse } from "@/lib/server/quota/request";

type QuestionRequest = { mode?: PracticeMode; trainingLanguage?: Language; language?: Language; difficulty?: QuestionDifficulty; excludeConcepts?: string[]; excludeTopics?: string[] };
type DeepSeekResponse = { choices?: Array<{ message?: { content?: string } }> };
type DeepSeekErrorResponse = { error?: { code?: string | null; message?: string; type?: string } };

const MODE_PROMPTS: Record<PracticeMode, string> = {
  impromptu: "生成一个适合即兴表达的开放问题。主题范围要广，重点是让用户快速形成观点并给出理由。不要生成知识问答题。",
  concept: "概念解释从统一审核词库抽取，不调用 AI 出题；用户可先查阅资料，再用通俗语言解释。",
  defense: "生成一道通用求职面试主问题。系统完全不知道用户的简历、实习、项目、社团、比赛、获奖或工作经历，因此题目必须对任何真实背景都可回答，不得预设用户拥有某段经历、职责、成果或动机。允许用户从自己的学习、课程项目、社团、学生工作、实习、兼职、个人项目等真实经历中自行选择素材。问题要像真实面试官，不要做成泛泛的“谈谈你的看法”。优先覆盖自我介绍、经历说明、动机、行为经历、问题解决、团队合作、学习能力、沟通能力、职业选择。每次只生成一个核心问题，不得同时堆叠多个问题。context 写简短面试场景，question 只写一个面试官问题。",
  speech: `生成一张完整、真实、约 10 秒可读懂的模拟演讲任务卡，不是笼统作文题。
基础字段：title（一句简短的演讲任务）、role（讲话者身份）、audience（具体听众）、scenario（1—3 句必要事实）、goal（讲话后希望达成的结果）、duration（时长）。场景只保留影响演讲内容的问题或冲突、必要原因及当前影响；不得写成长故事或无关时间线。
虚构产品、课程、活动或规则时，给出足以理解变化的具体信息。role、audience、scenario、goal 互不重复，不替用户写论点或演讲稿。
mustAddress 可选：仅在投诉、危机、规则变化、利益冲突、决策说明或质疑回应需要明确回应点时，列出 2—4 个简短要点。欢迎、介绍、轻度动员、一般信息说明通常省略，不为填满 JSON 强行生成。每一个回应点都必须能直接根据任务卡已提供的信息回应；禁止要求用户自行编造任务卡没有提供的事实、政策、承诺、数字、服务或处理方案。如果回应需要的事实缺失，先把必要事实补进 scenario；若无法简短补全，就删除该回应点。
简单：信息介绍、欢迎或轻度动员。普通：解释变化并回应一般疑虑。困难：利益冲突、危机沟通、明显反对意见或说服任务。难度来自沟通压力与取舍，不来自长背景或专业术语。
场景保持多样，不要连续集中在校园社团、社区新规或公司例会；适合普通大学生或年轻职场用户理解。输出前检查：用户只看这张卡，能否立即知道自己是谁、向谁说、为何说以及希望实现什么。`,
};

const IMPROMPTU_TASK_PROMPT_ZH = "你不是在生成一道问答题。你正在生成一个完整的即兴演讲任务。任务必须让用户在一个具体场景中、面对明确的目标听众，围绕一个主题完成一段即兴表达。topic 默认采用主题、命题或讨论议题形式，不要默认使用“你认为……吗？”“你觉得……？”“你会如何……？”等问答式结构。scenario 必须真实、自然、有代入感。audience 必须明确用户正在对谁讲话。objective 必须说明这段表达希望达到什么效果，例如说服、解释、分享、分析、引发思考、提出建议或讲述经历。";
const DIFFICULTY_PROMPTS: Record<QuestionDifficulty, string> = {
  简单: "个人经验、偏好或日常判断；只问一个简短核心问题。",
  普通: "给出两个合理立场，适合比较利弊；题干长度接近简单题。",
  困难: "呈现价值、利益或目标冲突，没有明显最优答案；可讨论条件、边界或取舍，但不要增加题干长度。",
};

const INTERVIEW_DIFFICULTY_PROMPTS: Record<QuestionDifficulty, string> = {
  简单: "使用常见、直接、开放且任何背景都可回答的面试问题，以经历复述、自我介绍、基本动机或学习能力为主。不得预设某种经历、行业、岗位或成果；一次只问一个核心问题。",
  普通: "让用户自行选择一段真实经历，说明背景、行动和结果，或解释决策、个人贡献和职业选择。不得预设具体经历或成果；一次只问一个核心问题。",
  困难: "仍使用常见且可回答的面试问题，但要求更明确的个人贡献、结果衡量、取舍或反思。困难来自回答深度和追问压力，不来自虚构复杂经历或专业考试；一次只问一个核心问题。",
};

const SPEECH_DIFFICULTY_PROMPTS: Record<QuestionDifficulty, string> = {
  简单: "信息介绍、欢迎或轻度动员；场景简短，通常不生成 mustAddress；推荐 60—90 秒。",
  普通: "解释具体变化、回应一般疑虑；场景简短，仅必要时生成 mustAddress；推荐 90—180 秒。",
  困难: "利益冲突、危机沟通、明显反对意见或说服；难点来自沟通取舍，不来自长背景或专业术语；推荐 180—240 秒。",
};

function chooseDifficulty(randomValue = Math.random()): QuestionDifficulty {
  if (randomValue < 1 / 3) return "简单";
  if (randomValue < 2 / 3) return "普通";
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
      title?: string;
      role?: string;
      goal?: string;
      mustAddress?: string[];
      background?: string;
      duration?: string;
      speechDurationSeconds?: number;
      interactionMode?: string;
      maxFollowUps?: number;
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

function nearestDuration(value: unknown, allowed: readonly number[]) {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return allowed.reduce((nearest, candidate) => Math.abs(candidate - value) < Math.abs(nearest - value) ? candidate : nearest);
}

function speechDurationLabel(seconds: number, language: Language) {
  const ranges: Record<number, [string, string]> = {
    60: ["45—60 秒", "45–60 seconds"],
    90: ["60—90 秒", "60–90 seconds"],
    120: ["1.5—2 分钟", "1.5–2 minutes"],
    180: ["2—3 分钟", "2–3 minutes"],
    240: ["3—4 分钟", "3–4 minutes"],
    300: ["4—5 分钟", "4–5 minutes"],
  };
  return ranges[seconds]?.[language === "en" ? 1 : 0] ?? (language === "en" ? `${seconds} seconds` : `${seconds} 秒`);
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: "question", limit: 24 });
  if (limited) return limited;

  const incoming = await readJsonRequest(request);
  if (incoming.error) return incoming.error;
  const body = incoming.data as QuestionRequest;

  if (typeof body.mode !== "string" || !Object.hasOwn(MODE_PROMPTS, body.mode)) {
    return Response.json({ error: "训练模式无效。" }, { status: 400 });
  }
  if (body.excludeConcepts && (!Array.isArray(body.excludeConcepts) || body.excludeConcepts.length > 36 || body.excludeConcepts.some((value) => typeof value !== "string" || value.length > 100))) {
    return Response.json({ error: "最近题目列表格式不正确。" }, { status: 400 });
  }
  if (body.excludeTopics && (!Array.isArray(body.excludeTopics) || body.excludeTopics.length > 20 || body.excludeTopics.some((value) => typeof value !== "string" || value.length > 40))) {
    return Response.json({ error: "最近主题列表格式不正确。" }, { status: 400 });
  }

  const language: Language = (body.trainingLanguage ?? body.language) === "en" ? "en" : "zh";
  const hasWrongLanguage = (...values: Array<string | undefined>) => language === "en" && values.some((value) => value && /[\u3400-\u9fff]/.test(value));
  const difficulty = body.difficulty && (body.difficulty === "简单" || body.difficulty === "普通" || body.difficulty === "困难") ? body.difficulty : chooseDifficulty();
  if (body.mode === "concept") {
    const excludedConcepts = Array.isArray(body.excludeConcepts)
      ? body.excludeConcepts.filter((value): value is string => typeof value === "string").slice(-36)
      : [];
    const questionTypeId = pickConceptQuestionType(language, difficulty);
    const selected = selectConceptByType(language, difficulty, questionTypeId, excludedConcepts);
    const frameworkSelection = getFrameworkSelection(questionTypeId);
    const frameworkSnapshot = getBasicFrameworkSnapshot(frameworkSelection.recommendedFrameworkId, language);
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
      difficulty: selected.difficulty,
      question: selected.text,
      topic: selected.topic,
      questionTypeId,
      recommendedFrameworkId: frameworkSelection.recommendedFrameworkId,
      frameworkSnapshot,
      generationSource: "local-pool",
      fallbackReason: null,
    });
  }
  const difficultyPrompt = body.mode === "defense" ? INTERVIEW_DIFFICULTY_PROMPTS[difficulty] : body.mode === "speech" ? SPEECH_DIFFICULTY_PROMPTS[difficulty] : DIFFICULTY_PROMPTS[difficulty];
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) return Response.json({ error: "AI 题目生成服务尚未连接。" }, { status: 503 });

  const isBasicImpromptu = body.mode === "impromptu";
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
    const copy = framework.copy[language] ?? framework.copy.zh;
    return `${frameworkId}: ${copy.name} (${copy.fullName})`;
  }).join("\n");
  const excludedTopics = Array.isArray(body.excludeTopics)
    ? body.excludeTopics.filter((value): value is string => typeof value === "string").slice(-20)
    : [];
  const basicTopicExclusion = isBasicImpromptu && excludedTopics.length
    ? language === "en"
      ? `Avoid repeating these recently used topics: ${excludedTopics.join(", ")}.`
      : `最近已经使用过以下主题，请避免重复：${excludedTopics.join("、")}`
    : "";
  const speechTopicExclusion = body.mode === "speech" && excludedTopics.length
    ? language === "en"
      ? `Avoid repeating or closely paraphrasing these recent speech scenarios: ${excludedTopics.join(", ")}. Choose a different setting and conflict.`
      : `最近已使用以下演讲场景，请避免重复或近义改写，改选不同场景与沟通问题：${excludedTopics.join("、")}`
    : "";
  const prompt = [
    `训练模式：${body.mode}`,
    `本次难度：${difficulty}`,
    `模式要求：${isBasicImpromptu ? getBasicImpromptuTopicPrompt(language) : isZhImpromptuTask ? IMPROMPTU_TASK_PROMPT_ZH : MODE_PROMPTS[body.mode]}`,
    body.mode === "speech" ? `时长由任务复杂度决定，speechDurationSeconds 从 60、90、120、180、240、300 中选择；duration 与其一致。大部分任务为 60—180 秒，不要靠增加背景凑时长。准备不限时。
互动设置：欢迎、感谢、一般介绍通常为 none 且 maxFollowUps=0；可能自然互动的分享用 optional、maxFollowUps=0—1；明确问答或质询的汇报与提案用 qa、maxFollowUps=1—3。不得强行加互动。
输出前检查场景是否不超过 3 句、约 10 秒可读懂；删去不影响讲话的事实；核对字段没有重复；mustAddress 没必要时省略。若有 mustAddress，逐项核对其所需事实是否已在任务卡中提供，缺失则补进 scenario 或删除该项。` : "",
    `难度要求：${difficultyPrompt}`,
    basicTopicExclusion,
    speechTopicExclusion,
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
      ? language === "en"
        ? "Return only JSON: {\"topic\":\"...\",\"referenceFrameworkId\":\"...\"}. topic must be one concise natural question with one central issue. referenceFrameworkId must be one of the provided framework IDs."
        : "只输出 JSON：{\"topic\":\"...\",\"referenceFrameworkId\":\"...\"}。topic 必须是一句自然问句且只问一个核心问题；referenceFrameworkId 必须从给定参考框架中选择一个。"
      : isZhImpromptuTask
        ? "只输出 JSON：{\"type\":\"...\",\"topic\":\"...\",\"scenario\":\"...\",\"audience\":\"...\",\"objective\":\"...\",\"guidance\":[{\"stepLabel\":\"P\",\"prompt\":\"...\"}]}。topic 必须是主题、命题或讨论议题，不要写成问答句；scenario 必须是真实自然的表达场景；audience 必须明确听众是谁；objective 说明这段表达希望达到什么效果。guidance 是当前任务的简短思考提示，不是完整演讲稿。"
        : body.mode === "impromptu"
          ? "只输出 JSON：{\"question\":\"...\",\"context\":\"\",\"topic\":\"...\",\"guidance\":[{\"stepLabel\":\"P\",\"prompt\":\"...\"}]}。guidance 是当前题目的思考提示，不是完整答案；每一步只给一个短的思考方向，必须与推荐框架步骤对应，不得直接写出用户要说的完整段落。question 只能包含一个核心问题。"
          : body.mode === "speech"
            ? "只输出 JSON：{\"title\":\"...\",\"role\":\"...\",\"audience\":\"...\",\"scenario\":\"...\",\"goal\":\"...\",\"duration\":\"...\",\"speechDurationSeconds\":120,\"topic\":\"...\",\"interactionMode\":\"none|optional|qa\",\"maxFollowUps\":0,\"mustAddress\":[\"...\"]}。mustAddress 可省略；只有必要时给出 2—4 项。不要输出准备时长。title 是一句简短任务；role、audience、scenario、goal 不重复。scenario 为 1—3 句必要事实。"
            : "只输出 JSON：{\"question\":\"...\",\"context\":\"...\",\"topic\":\"...\"}。模拟面试必须填写 context，且 context 应是简短真实的求职面试场景；question 必须只包含一个核心问题，不得把多个连带问题写在一起。",
  ].filter(Boolean).join("\n");

  return executePaidResponse(request, { kind: "model", units: 1, input: body }, async () => {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    const response = await fetch(`${process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"}/chat/completions`, {
      method: "POST",
      redirect: "error", cache: "no-store",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: process.env.DEEPSEEK_MODEL || "deepseek-flash",
        messages: [
          { role: "system", content: language === "en"
            ? "You create English speaking practice tasks. Every user-visible text field in the JSON must be natural English, never Chinese. Match the requested mode and difficulty."
            : "你是表达训练产品的出题教练。严格区分各训练模式，并按照指定难度控制题目的认知负荷。" },
          { role: "user", content: prompt },
        ],
        thinking: { type: "disabled" },
        max_tokens: isBasicImpromptu ? 120 : body.mode === "impromptu" ? 420 : body.mode === "speech" ? 900 : 220,
        stream: false,
      }),
      signal: AbortSignal.any([controller.signal, request.signal]),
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
  const maxTopicLength = language === "en" ? 130 : 45;
      if (!topic || topic.length > maxTopicLength || !/[?？]$/.test(topic) || (topic.match(/[?？]/g)?.length ?? 0) !== 1 || hasWrongLanguage(topic)) {
        return Response.json({ error: "AI 返回的主题不符合基础即兴要求，请重试。" }, { status: 502 });
      }
      const requestedFrameworkId = parsed?.referenceFrameworkId?.trim();
      const frameworkId = BASIC_REFERENCE_FRAMEWORK_IDS.find((id) => id === requestedFrameworkId)
        ?? selectReferenceFrameworkForTopic(topic, language);
      const frameworkSnapshot = getBasicFrameworkSnapshot(frameworkId, language);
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

    if (body.mode === "speech") {
      const question = (parsed?.title ?? parsed?.question)?.trim();
      const background = (parsed?.scenario ?? parsed?.background ?? parsed?.context)?.trim();
      const role = parsed?.role?.trim();
      const audience = parsed?.audience?.trim();
      const objective = (parsed?.goal ?? parsed?.objective)?.trim();
      const mustAddress = parsed?.mustAddress;
      const interactionMode = parsed?.interactionMode;
      const maxFollowUps = parsed?.maxFollowUps;
      const requestedSpeechDuration = nearestDuration(parsed?.speechDurationSeconds, [60, 90, 120, 180, 240, 300]);
      let speechDurationSeconds = requestedSpeechDuration;
      if (speechDurationSeconds && interactionMode === "none") speechDurationSeconds = Math.min(speechDurationSeconds, 90);
      if (speechDurationSeconds && interactionMode === "qa" && typeof maxFollowUps === "number") {
        if (maxFollowUps >= 3) speechDurationSeconds = Math.max(speechDurationSeconds, 240);
        else if (maxFollowUps >= 2) speechDurationSeconds = Math.max(speechDurationSeconds, 180);
      }
      if (speechDurationSeconds && difficulty === "简单") speechDurationSeconds = Math.min(speechDurationSeconds, 90);
      if (speechDurationSeconds && difficulty === "普通") speechDurationSeconds = Math.min(speechDurationSeconds, 180);
      const duration = speechDurationSeconds ? speechDurationLabel(speechDurationSeconds, language) : parsed?.duration?.trim();
      const topic = parsed?.topic?.trim() || question;
      const maxQuestionLength = language === "en" ? 100 : 40;
      const validSpeechDuration = typeof speechDurationSeconds === "number";
      const validInteraction = interactionMode === "none"
        ? maxFollowUps === 0
        : interactionMode === "optional"
          ? Number.isInteger(maxFollowUps) && maxFollowUps! >= 0 && maxFollowUps! <= 1
          : interactionMode === "qa"
            ? Number.isInteger(maxFollowUps) && maxFollowUps! >= 1 && maxFollowUps! <= 3
            : false;
      const validMustAddress = mustAddress === undefined || (Array.isArray(mustAddress) && mustAddress.length >= 2 && mustAddress.length <= 4 && mustAddress.every((point) => typeof point === "string" && point.trim().length > 0 && point.length <= 120));
      if (!question || question.length > maxQuestionLength || !role || !background || !audience || !objective || !duration || !topic || !validSpeechDuration || !validInteraction || !validMustAddress || hasWrongLanguage(question, role, background, audience, objective, duration, topic, ...(mustAddress ?? []))) {
        return Response.json({ error: "AI 返回的演讲任务结构不完整，请重试。" }, { status: 502 });
      }
      const task: ImpromptuTask = {
        topic,
        title: question,
        role,
        scenario: background,
        audience,
        goal: objective,
        objective,
        ...(mustAddress ? { mustAddress: mustAddress.map((point) => point.trim()) } : {}),
        duration,
        speechDurationSeconds,
        interactionMode: interactionMode as NonNullable<ImpromptuTask["interactionMode"]>,
        maxFollowUps,
      };
      return Response.json({
        mode: body.mode,
        language,
        difficulty,
        question,
        context: background,
        topic,
        task,
        generationSource: "ai",
        fallbackReason: null,
      });
    }

    const question = parsed?.question?.trim();
    if (!question || question.length > 500 || hasWrongLanguage(question, parsed?.context, parsed?.topic)) {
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
  });
}
