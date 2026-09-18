export type PracticeMode = "impromptu" | "concept" | "defense";
export type PracticeStage = "preparing" | "recording" | "thinking" | "complete";
export type QuestionDifficulty = "简单" | "普通" | "困难";

export interface ModeConfig {
  id: PracticeMode;
  name: string;
  description: string;
  flowLabel: string;
  startLabel: string;
  preparationType: "timed" | "research";
  preparationSeconds: number;
  followUpPreparationSeconds: number;
  followUpCount: number;
  preparationHint: string;
  answerLabel: string;
  conversationStyle: string;
  questionGenerationPrompt: string;
  feedbackPrompt: string;
  recommended?: boolean;
}

export interface Turn {
  question: string;
  answer?: string;
  source?: "bank" | "ai" | "fallback";
  questionId?: string;
  topic?: string;
  context?: string;
  difficulty?: QuestionDifficulty;
}

export interface PracticeSession {
  id: string;
  mode: PracticeMode;
  modeName: string;
  difficulty: QuestionDifficulty;
  stage: PracticeStage;
  round: number;
  followUpCount: number;
  turns: Turn[];
  startedAt: string;
}

export const MODES: ModeConfig[] = [
  {
    id: "impromptu",
    name: "即兴表达",
    description: "快速组织观点，应对开放问题与追问",
    flowLabel: "看到问题 → 立即表达 → 2 次追问",
    startLabel: "开始即兴练习",
    preparationType: "timed",
    preparationSeconds: 30,
    followUpPreparationSeconds: 12,
    followUpCount: 2,
    preparationHint: "可以从「观点 · 原因 · 例子」开始组织",
    answerLabel: "开始回答",
    conversationStyle: "开放、自然，逐步要求补充论据、例子或回应反方观点。",
    questionGenerationPrompt: "从广泛主题中生成一个适合即兴表达的开放问题，不限定科技、生活或社会分类。",
    feedbackPrompt: "分析观点明确度、结构、论据、相关性、重复、逻辑跳跃、追问应对和表达简洁度。",
    recommended: true,
  },
  {
    id: "concept",
    name: "概念解释",
    description: "快速理解陌生概念，并把复杂内容讲清楚",
    flowLabel: "获得关键词 → 查阅理解 → 解释 → 知识追问",
    startLabel: "开始概念练习",
    preparationType: "research",
    preparationSeconds: 0,
    followUpPreparationSeconds: 12,
    followUpCount: 2,
    preparationHint: "允许查阅资料。理解后，请用自己的语言向完全不了解它的人解释。",
    answerLabel: "开始解释",
    conversationStyle: "像认真求知的听众，验证准确性、边界条件、相似概念和现实应用。",
    questionGenerationPrompt: "从商业、科技、经济与社会科学中选择一个适合费曼式表达训练的概念。",
    feedbackPrompt: "分析概念准确性、关键遗漏、事实错误、通俗程度、例子质量和追问中的理解稳定性。",
  },
  {
    id: "defense",
    name: "模拟答辩",
    description: "模拟真实面试与答辩，接受连续深度追问",
    flowLabel: "进入场景 → 回答 → 5 轮连续深挖",
    startLabel: "开始模拟答辩",
    preparationType: "timed",
    preparationSeconds: 30,
    followUpPreparationSeconds: 6,
    followUpCount: 5,
    preparationHint: "先明确你的角色、核心结论和可以支撑它的事实",
    answerLabel: "开始答辩",
    conversationStyle: "像审慎但尊重人的面试官或评委，持续验证事实、数据、逻辑与个人贡献。",
    questionGenerationPrompt: "给出一个具体的求职面试、项目答辩、论文或比赛答辩场景和首个问题。",
    feedbackPrompt: "分析回答可信度、细节充分度、逻辑防守、个人贡献、压力应对和连续表达稳定性。",
  },
];

export const DIFFICULTIES: Array<{ id: QuestionDifficulty; stars: 1 | 2 | 3; description: string }> = [
  { id: "简单", stars: 1, description: "熟悉主题，容易形成回答" },
  { id: "普通", stars: 2, description: "需要分析、举例和组织" },
  { id: "困难", stars: 3, description: "需要处理冲突、边界或质疑" },
];

export interface PracticeQuestion {
  id: string;
  text: string;
  topic: string;
  difficulty: QuestionDifficulty;
  context?: string;
}

export interface GeneratedQuestion {
  mode: PracticeMode;
  difficulty: QuestionDifficulty;
  question: string;
  context?: string;
  topic?: string;
}

export const QUESTION_BANK: Record<PracticeMode, PracticeQuestion[]> = {
  impromptu: [
    { id: "i01", text: "一个爱好一定要有实际用处吗？", topic: "个人成长", difficulty: "简单" },
    { id: "i02", text: "如果必须关闭手机一天，你会怎样安排这一天？", topic: "日常生活", difficulty: "简单" },
    { id: "i03", text: "旅行时应该提前做好完整计划，还是保留更多随机性？", topic: "旅行", difficulty: "简单" },
    { id: "i04", text: "朋友之间最重要的是兴趣相同，还是价值观相近？", topic: "人际关系", difficulty: "简单" },
    { id: "i05", text: "坚持阅读纸质书，在今天还有特别价值吗？", topic: "阅读", difficulty: "简单" },
    { id: "i06", text: "大学生有必要刻意培养个人品牌吗？", topic: "校园成长", difficulty: "简单" },
    { id: "i07", text: "一顿好饭更重要的是味道，还是一起吃饭的人？", topic: "生活体验", difficulty: "简单" },
    { id: "i08", text: "AI 会让普通人的表达能力变得更重要，还是更不重要？", topic: "人工智能", difficulty: "普通" },
    { id: "i09", text: "如果一份高薪工作严重影响生活质量，你会如何权衡？", topic: "职业选择", difficulty: "普通" },
    { id: "i10", text: "短视频是在帮助人获取信息，还是在削弱人的思考能力？", topic: "媒介", difficulty: "普通" },
    { id: "i11", text: "学校更应该教会学生知识，还是教会学生学习的方法？", topic: "教育", difficulty: "普通" },
    { id: "i12", text: "远程办公让团队更高效，还是更难建立信任？", topic: "职场", difficulty: "普通" },
    { id: "i13", text: "一家新品牌应该先追求产品质量，还是先追求市场曝光？", topic: "商业", difficulty: "普通" },
    { id: "i14", text: "我们应该主动维持不再亲近的关系吗？", topic: "人际关系", difficulty: "普通" },
    { id: "i15", text: "推荐算法是在帮助我们选择，还是在缩小我们的视野？", topic: "互联网", difficulty: "困难" },
    { id: "i16", text: "为了提高公共安全，可以在多大程度上牺牲个人隐私？", topic: "公共议题", difficulty: "困难" },
    { id: "i17", text: "城市发展应该优先提高效率，还是保护原有生活方式？", topic: "城市与文化", difficulty: "困难" },
    { id: "i18", text: "当多数人的选择可能伤害少数人时，应该如何制定规则？", topic: "社会规则", difficulty: "困难" },
    { id: "i19", text: "企业追求增长和承担社会责任发生冲突时，应优先考虑什么？", topic: "商业伦理", difficulty: "困难" },
    { id: "i20", text: "如果 AI 可以创作优秀作品，人类创作者的价值将体现在哪里？", topic: "文化创作", difficulty: "困难" },
  ],
  concept: [
    { id: "c01", text: "沉没成本", topic: "决策", difficulty: "简单" },
    { id: "c02", text: "幸存者偏差", topic: "思维偏差", difficulty: "简单" },
    { id: "c03", text: "通货膨胀", topic: "经济", difficulty: "简单" },
    { id: "c04", text: "网络效应", topic: "商业", difficulty: "简单" },
    { id: "c05", text: "用户画像", topic: "产品", difficulty: "简单" },
    { id: "c06", text: "MVP（最小可行产品）", topic: "产品", difficulty: "简单" },
    { id: "c07", text: "零和博弈", topic: "博弈", difficulty: "简单" },
    { id: "c08", text: "机会成本", topic: "经济", difficulty: "普通" },
    { id: "c09", text: "边际成本", topic: "经济", difficulty: "普通" },
    { id: "c10", text: "A/B Test", topic: "实验", difficulty: "普通" },
    { id: "c11", text: "API", topic: "技术", difficulty: "普通" },
    { id: "c12", text: "SaaS", topic: "商业", difficulty: "普通" },
    { id: "c13", text: "推荐算法", topic: "技术", difficulty: "普通" },
    { id: "c14", text: "长尾效应", topic: "商业", difficulty: "普通" },
    { id: "c15", text: "大语言模型（LLM）", topic: "人工智能", difficulty: "困难" },
    { id: "c16", text: "规模经济", topic: "经济", difficulty: "困难" },
    { id: "c17", text: "认知失调", topic: "心理学", difficulty: "困难" },
    { id: "c18", text: "纳什均衡", topic: "博弈论", difficulty: "困难" },
    { id: "c19", text: "双边市场", topic: "平台经济", difficulty: "困难" },
    { id: "c20", text: "因果关系与相关关系", topic: "研究方法", difficulty: "困难" },
  ],
  defense: [
    { id: "d01", context: "你正在参加一场实习生面试。", text: "请做一分钟自我介绍，并说明你为什么适合这个岗位。", topic: "求职面试", difficulty: "简单" },
    { id: "d02", context: "你正在参加校园社团负责人竞选。", text: "请介绍你的优势，以及你准备解决的第一个问题。", topic: "竞选答辩", difficulty: "简单" },
    { id: "d03", context: "你需要向团队复盘一次合作经历。", text: "请介绍你的角色、采取的行动和最终结果。", topic: "经历深挖", difficulty: "简单" },
    { id: "d04", context: "老师正在检查你对课程项目的理解。", text: "请说明项目要解决的问题，以及你采用这个方案的原因。", topic: "课程答辩", difficulty: "简单" },
    { id: "d05", context: "你正在向部门负责人汇报一个延期项目。", text: "请解释延期原因、当前风险和下一步计划。", topic: "工作答辩", difficulty: "简单" },
    { id: "d06", context: "你正在申请一项活动预算。", text: "请说明为什么这项投入是必要的，以及预期效果。", topic: "资源争取", difficulty: "简单" },
    { id: "d07", context: "你正在参加产品经理实习生面试。", text: "请介绍一个你做过的项目，并说明你具体负责什么。", topic: "求职面试", difficulty: "普通" },
    { id: "d08", context: "你正在向评委介绍一款面向大学生的 AI 产品。", text: "请说明它解决了什么真实问题，以及用户为什么需要它。", topic: "产品答辩", difficulty: "普通" },
    { id: "d09", context: "你正在进行毕业论文中期答辩。", text: "请说明你的核心研究问题、方法和目前结论。", topic: "论文答辩", difficulty: "普通" },
    { id: "d10", context: "你负责的活动参与人数低于预期。", text: "请复盘主要原因，并说明你会如何重新设计。", topic: "项目复盘", difficulty: "普通" },
    { id: "d11", context: "你正在向管理层提议引入一个新工具。", text: "请说明它能解决什么问题，以及为什么值得现在投入。", topic: "方案答辩", difficulty: "普通" },
    { id: "d12", context: "面试官要求你证明自己的数据分析能力。", text: "请介绍一次你使用数据影响决策的经历。", topic: "能力验证", difficulty: "普通" },
    { id: "d13", context: "你正在向客户解释一次没有达到目标的交付。", text: "请说明问题、责任和补救方案。", topic: "客户沟通", difficulty: "普通" },
    { id: "d14", context: "比赛评委认为你的方案与现有产品差异不大。", text: "请说明你的核心差异和不可替代性。", topic: "比赛答辩", difficulty: "困难" },
    { id: "d15", context: "投资人质疑你的产品可以被通用 AI 工具轻易替代。", text: "请说明用户为什么仍然需要你的产品。", topic: "商业答辩", difficulty: "困难" },
    { id: "d16", context: "论文评委认为你的样本量不足以支持结论。", text: "请解释样本选择，并回应这一质疑。", topic: "论文答辩", difficulty: "困难" },
    { id: "d17", context: "管理层认为你的项目投入过高、回报不确定。", text: "请说明为什么应该继续，以及停止项目的代价。", topic: "项目答辩", difficulty: "困难" },
    { id: "d18", context: "面试官怀疑你夸大了自己在团队项目中的贡献。", text: "请清楚区分个人贡献、团队贡献和可验证的结果。", topic: "经历验证", difficulty: "困难" },
    { id: "d19", context: "评委临时改变条件：预算减少一半、时间缩短三分之一。", text: "请重新确定优先级，并说明你会放弃什么。", topic: "压力决策", difficulty: "困难" },
    { id: "d20", context: "你的方案上线后用户留存明显低于预期。", text: "请判断最可能的问题，并设计验证顺序。", topic: "产品答辩", difficulty: "困难" },
  ],
};

const RECENT_QUESTIONS_KEY = "speakup-recent-questions-v2";

export function getModeConfig(mode: PracticeMode): ModeConfig {
  return MODES.find((item) => item.id === mode) ?? MODES[0];
}

export function getDifficultyMeta(difficulty: QuestionDifficulty) {
  return DIFFICULTIES.find((item) => item.id === difficulty) ?? DIFFICULTIES[1];
}

function readRecentQuestions(): Partial<Record<PracticeMode, string[]>> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(RECENT_QUESTIONS_KEY) ?? "{}") as Partial<Record<PracticeMode, string[]>>;
  } catch {
    return {};
  }
}

export function drawMainQuestion(mode: PracticeMode, difficulty: QuestionDifficulty): PracticeQuestion {
  const pool = QUESTION_BANK[mode].filter((question) => question.difficulty === difficulty);
  const history = readRecentQuestions();
  const recent = history[mode] ?? [];
  const available = pool.filter((question) => !recent.includes(question.id));
  const candidates = available.length ? available : pool;
  const selected = candidates[Math.floor(Math.random() * candidates.length)];

  if (typeof window !== "undefined") {
    history[mode] = [...recent, selected.id].slice(-5);
    window.localStorage.setItem(RECENT_QUESTIONS_KEY, JSON.stringify(history));
  }
  return selected;
}

export function chooseRandomDifficulty(randomValue = Math.random()): QuestionDifficulty {
  if (randomValue < 0.3) return "简单";
  if (randomValue < 0.7) return "普通";
  return "困难";
}

export async function requestGeneratedQuestion(mode: PracticeMode): Promise<GeneratedQuestion> {
  const response = await fetch("/api/question", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mode }),
  });
  const payload = await response.json().catch(() => ({})) as Partial<GeneratedQuestion> & { error?: string };
  if (!response.ok || payload.mode !== mode || !payload.question || !payload.difficulty) {
    throw new Error(payload.error || "题目生成失败，请重试。");
  }
  return payload as GeneratedQuestion;
}

function fallbackGeneratedQuestion(mode: PracticeMode): GeneratedQuestion {
  const difficulty = chooseRandomDifficulty();
  const question = drawMainQuestion(mode, difficulty);
  return { mode, difficulty, question: question.text, context: question.context, topic: question.topic };
}

export function createSession(mode: PracticeMode, generated?: GeneratedQuestion): PracticeSession {
  const modeInfo = getModeConfig(mode);
  const selected = generated?.mode === mode ? generated : fallbackGeneratedQuestion(mode);
  return {
    id: crypto.randomUUID(),
    mode,
    modeName: modeInfo.name,
    difficulty: selected.difficulty,
    stage: "preparing",
    round: 0,
    followUpCount: modeInfo.followUpCount,
    turns: [{ question: selected.question, topic: selected.topic, context: selected.context, difficulty: selected.difficulty, source: generated ? "ai" : "bank" }],
    startedAt: new Date().toISOString(),
  };
}

export function replaceMainQuestion(session: PracticeSession, generated?: GeneratedQuestion): PracticeSession {
  const selected = generated?.mode === session.mode ? generated : fallbackGeneratedQuestion(session.mode);
  return {
    ...session,
    difficulty: selected.difficulty,
    turns: [{ question: selected.question, topic: selected.topic, context: selected.context, difficulty: selected.difficulty, source: generated ? "ai" : "bank" }],
  };
}

function answerExcerpt(session: PracticeSession) {
  const answer = session.turns[session.turns.length - 1]?.answer?.replace(/\s+/g, "").slice(0, 22);
  return answer ? `“${answer}${answer.length >= 22 ? "…" : ""}”` : "刚才的回答";
}

export function createFollowUp(session: PracticeSession): string {
  const excerpt = answerExcerpt(session);
  const index = Math.min(session.round, session.followUpCount - 1);
  const templates: Record<PracticeMode, Array<(value: string) => string>> = {
    impromptu: [
      (value) => `你刚才提到${value}。能否用一个具体例子进一步支持这个判断？`,
      (value) => `如果有人不同意${value}，你认为对方最有力的理由是什么？你会怎样回应？`,
    ],
    concept: [
      (value) => `基于你刚才的解释${value}，请举一个现实中的例子，让完全不了解这个概念的人也能看懂。`,
      (value) => `你刚才把概念解释为${value}。它在什么情况下可能不适用，或者最容易和什么概念混淆？`,
    ],
    defense: [
      (value) => `你刚才提到${value}。其中最关键的事实或数据是什么？`,
      () => "为什么选择这种做法？当时还有哪些方案，你排除了什么？",
      () => "这项结果中，哪些是你的个人贡献？别人可以如何验证？",
      () => "如果核心假设不成立，你会最先调整哪一部分？为什么？",
      () => "如果重新做一次，你认为当前方案最大的缺陷是什么？你会如何修正？",
    ],
  };
  return templates[session.mode][index](excerpt);
}

export function saveSession(session: PracticeSession) {
  window.sessionStorage.setItem("speakup-session", JSON.stringify(session));
}

export function loadSession(): PracticeSession | null {
  const value = window.sessionStorage.getItem("speakup-session");
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as PracticeSession;
    if (!MODES.some((mode) => mode.id === parsed.mode)) return null;
    return parsed;
  } catch {
    return null;
  }
}
