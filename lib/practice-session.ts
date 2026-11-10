import { archiveGuestSnapshot } from "@/lib/guest-history";
import type { Language } from "./i18n";
import { selectConcept, selectConceptByType } from "./concept-bank";
import { getConceptQuestionTypeId } from "./frameworks/concept-types";
import { getFrameworkSelection } from "./frameworks/selection";
import { QUESTION_TYPES } from "./frameworks/question-types";
import type { ConceptQuestionTypeId, FrameworkId, FrameworkSnapshot, QuestionTypeId, StepGuidance } from "./frameworks/types";
import type { ImpromptuTask } from "./impromptu-task";
import { getBasicFrameworkSnapshot, selectBasicImpromptuTopic, selectReferenceFrameworkForTopic } from "./basic-training";
import type { CareerIntent, InterviewCompletionReason } from "./background-contract";
export type PracticeMode = "impromptu" | "concept" | "defense" | "speech";
export type PlannedPracticeMode = "ielts" | "thesis_defense";
export type TrainingModeId = PracticeMode | PlannedPracticeMode;
export type PracticeStage = "preparing" | "recording" | "thinking" | "complete";
export type QuestionDifficulty = "简单" | "普通" | "困难";
export type TrainingGroup = "basic" | "specialized";
export type ModeAvailability = "available" | "coming_soon";

export interface DeliveryTimingSegment {
  text: string;
  startMs: number;
  endMs: number;
}

export interface DeliveryObservation {
  rawTranscript: string;
  recordingDurationMs: number;
  asrAudioDurationMs?: number;
  timing?: {
    source: "none" | "sentence" | "word";
    segments?: DeliveryTimingSegment[];
  };
}

export interface ModeProductConfig {
  id: TrainingModeId;
  group: TrainingGroup;
  supportedLanguages: Language[];
  defaultTrainingLanguage: Language;
  availability: ModeAvailability;
}

export interface ModeConfig extends ModeProductConfig {
  id: PracticeMode;
  name: string;
  description: string;
  flowLabel: string;
  startLabel: string;
  preparationType: "timed" | "research" | "untimed";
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
  evidenceRefs?: string[];
  interviewFocus?: string;
  question: string;
  answer?: string;
  source?: "bank" | "ai" | "fallback";
  questionId?: string;
  topic?: string;
  context?: string;
  difficulty?: QuestionDifficulty;
  questionTypeId?: QuestionTypeId;
  recommendedFrameworkId?: FrameworkId;
  selectedFrameworkId?: FrameworkId;
  alternativeFrameworkIds?: FrameworkId[];
  frameworkSnapshot?: FrameworkSnapshot;
  guidance?: StepGuidance[];
  task?: ImpromptuTask;
  deliveryObservation?: DeliveryObservation;
}

export interface PracticeSession {
  personalized?: boolean;
  id: string;
  mode: PracticeMode;
  modeName: string;
  trainingLanguage: Language;
  // 兼容旧 session；新代码统一使用 trainingLanguage。
  language: Language;
  difficulty: QuestionDifficulty;
  stage: PracticeStage;
  round: number;
  followUpCount: number;
  plannedFollowUpCount?: number;
  completionReason?: InterviewCompletionReason;
  careerIntent?: CareerIntent;
  turns: Turn[];
  startedAt: string;
  retryOfSessionId?: string;
}

export const MODES: ModeConfig[] = [
  {
    id: "impromptu",
    group: "basic",
    supportedLanguages: ["zh", "en"],
    defaultTrainingLanguage: "zh",
    availability: "available",
    name: "即兴表达",
    description: "围绕一个主题快速组织观点，把自己的想法讲清楚",
    flowLabel: "看到主题 → 组织表达 → 完成评分",
    startLabel: "开始即兴练习",
    preparationType: "timed",
    preparationSeconds: 60,
    followUpPreparationSeconds: 12,
    followUpCount: 0,
    preparationHint: "可以从「观点 · 原因 · 例子」开始组织",
    answerLabel: "开始回答",
    conversationStyle: "围绕一个主题形成有结构的完整表达，重点检查观点、理由、例子和总结。",
    questionGenerationPrompt: "生成一个自然、简短且只含一个核心问题的即兴题；难度来自论证深度，不来自字数或生僻词。",
    feedbackPrompt: "分析观点明确、结构清晰、论据充分和表达连贯。",
    recommended: true,
  },
  {
    id: "concept",
    group: "basic",
    supportedLanguages: ["zh", "en"],
    defaultTrainingLanguage: "zh",
    availability: "available",
    name: "概念解释",
    description: "理解一个陌生概念，并尝试用简单的话解释清楚",
    flowLabel: "获得术语 → 查阅理解 → 解释 → 完成评分",
    startLabel: "开始概念练习",
    preparationType: "research",
    preparationSeconds: 0,
    followUpPreparationSeconds: 12,
    followUpCount: 0,
    preparationHint: "允许查阅资料。理解后，请用自己的语言向完全不了解它的人解释。",
    answerLabel: "开始解释",
    conversationStyle: "用清晰语言解释术语，重点覆盖定义、通俗解释、例子和应用边界。",
    questionGenerationPrompt: "从统一审核词库抽取定义稳定的概念，允许先查阅资料，再用定义、通俗解释、例子和应用边界说明。",
    feedbackPrompt: "分析理解准确、通俗易懂、例子恰当和结构完整。",
  },
  {
    id: "defense",
    group: "specialized",
    supportedLanguages: ["zh", "en"],
    defaultTrainingLanguage: "zh",
    availability: "available",
    // 历史内部 ID：代表“模拟面试”，不要与 thesis_defense 混淆。
    name: "模拟面试",
    description: "模拟真实求职面试，在连续追问中训练临场表达与应对能力",
    flowLabel: "进入面试 → 回答 → 5 轮连续追问",
    startLabel: "开始模拟面试",
    preparationType: "timed",
    preparationSeconds: 30,
    followUpPreparationSeconds: 6,
    followUpCount: 5,
    preparationHint: "先梳理真实经历中的背景、行动和结果，再组织回答",
    answerLabel: "开始回答",
    conversationStyle: "像真实面试官，只根据候选人上一轮明确说过的信息追问，不虚构经历、职责或结果。",
    questionGenerationPrompt: "生成不预设任何简历和经历的通用面试主问题，让用户从真实学习、项目、社团或实习经历中自行选择素材。",
    feedbackPrompt: "分析回答质量、结构与逻辑、可信度与个人贡献、追问应对。",
  },
  {
    id: "speech",
    group: "specialized",
    supportedLanguages: ["zh", "en"],
    defaultTrainingLanguage: "zh",
    availability: "available",
    name: "模拟演讲",
    description: "面对具体场景和目标听众，完整组织并完成一段演讲",
    flowLabel: "理解场景 → 完成演讲 → 2 轮听众追问",
    startLabel: "开始模拟演讲",
    preparationType: "untimed",
    preparationSeconds: 0,
    followUpPreparationSeconds: 10,
    followUpCount: 2,
    preparationHint: "先明确听众、表达目标和核心信息，再组织开头、主体和结尾",
    answerLabel: "开始演讲",
    conversationStyle: "围绕具体场景、目标听众和表达目标完成一段完整演讲，并回应听众对内容的追问。",
    questionGenerationPrompt: "生成含标题、身份、听众、简短场景、目标和时长的任务卡；仅在需要回应争议时添加 mustAddress。",
    feedbackPrompt: "分析任务完成度、结构推进、听众与目标意识，以及内容和回应质量。",
  },
];

const PLANNED_MODES: ModeProductConfig[] = [
  {
    id: "ielts",
    group: "specialized",
    supportedLanguages: ["en"],
    defaultTrainingLanguage: "en",
    availability: "available",
  },
  {
    id: "thesis_defense",
    group: "specialized",
    supportedLanguages: ["zh"],
    defaultTrainingLanguage: "zh",
    availability: "coming_soon",
  },
];

export const MODE_CATALOG: ModeProductConfig[] = [
  ...MODES.map(({ id, group, supportedLanguages, defaultTrainingLanguage, availability }) => ({
    id, group, supportedLanguages, defaultTrainingLanguage, availability,
  })),
  ...PLANNED_MODES,
];

export function getModeProductConfig(id: TrainingModeId) {
  return MODE_CATALOG.find((mode) => mode.id === id);
}

export function isPracticeMode(id: TrainingModeId): id is PracticeMode {
  return MODES.some((mode) => mode.id === id);
}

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
  audience?: string;
  objective?: string;
  duration?: string;
  speechDurationSeconds?: number;
  preparationDurationSeconds?: number;
  interactionMode?: "none" | "optional" | "qa";
  maxFollowUps?: number;
  questionTypeId?: QuestionTypeId;
  task?: ImpromptuTask;
}

export interface GeneratedQuestion {
  mode: PracticeMode;
  difficulty: QuestionDifficulty;
  question: string;
  language?: Language;
  context?: string;
  topic?: string;
  questionTypeId?: QuestionTypeId;
  recommendedFrameworkId?: FrameworkId;
  selectedFrameworkId?: FrameworkId;
  alternativeFrameworkIds?: FrameworkId[];
  frameworkSnapshot?: FrameworkSnapshot;
  guidance?: StepGuidance[];
  task?: ImpromptuTask;
  generationSource?: "ai" | "local-pool" | "fallback";
  fallbackReason?: string;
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
    { id: "i21", text: "为什么越来越多年轻人选择晚婚？", topic: "社会现象", difficulty: "普通", questionTypeId: "cause_analysis" },
    { id: "i22", text: "为什么短视频容易让人沉迷？", topic: "媒介", difficulty: "普通", questionTypeId: "cause_analysis" },
    { id: "i23", text: "如何减少大学生拖延？", topic: "个人成长", difficulty: "普通", questionTypeId: "problem_solution" },
    { id: "i24", text: "如何看待 AI Agent 的快速发展？", topic: "人工智能", difficulty: "困难", questionTypeId: "trend_analysis" },
    { id: "i25", text: "讲一次你解决困难的经历。", topic: "个人经历", difficulty: "简单", questionTypeId: "experience_story" },
    { id: "i26", text: "分享一次失败给你的启发。", topic: "个人经历", difficulty: "普通", questionTypeId: "experience_story" },
    { id: "i27", text: "什么才算真正的自律？", topic: "个人成长", difficulty: "普通", questionTypeId: "idea_deepening" },
    { id: "i28", text: "大城市和小城市哪个更适合年轻人？", topic: "职业选择", difficulty: "普通", questionTypeId: "comparison_choice" },
  ],
  concept: [
    { id: "ec01", text: "Inflation", topic: "Economics", difficulty: "简单" },
    { id: "ec02", text: "Supply and demand", topic: "Economics", difficulty: "简单" },
    { id: "ec03", text: "Conformity bias", topic: "Psychology", difficulty: "简单" },
    { id: "ec04", text: "Procrastination", topic: "Psychology", difficulty: "简单" },
    { id: "ec05", text: "Brand premium", topic: "Marketing", difficulty: "简单" },
    { id: "ec06", text: "Compound interest", topic: "Finance", difficulty: "简单" },
    { id: "ec07", text: "Public goods", topic: "Public policy", difficulty: "简单" },
    { id: "ec08", text: "Opportunity cost", topic: "Economics", difficulty: "普通" },
    { id: "ec09", text: "Sunk cost", topic: "Decision science", difficulty: "普通" },
    { id: "ec10", text: "Confirmation bias", topic: "Psychology", difficulty: "普通" },
    { id: "ec11", text: "Economies of scale", topic: "Economics", difficulty: "普通" },
    { id: "ec12", text: "Path dependence", topic: "Economics and society", difficulty: "普通" },
    { id: "ec13", text: "Information asymmetry", topic: "Economics", difficulty: "普通" },
    { id: "ec14", text: "Matthew effect", topic: "Sociology", difficulty: "普通" },
    { id: "ec15", text: "Adverse selection", topic: "Finance", difficulty: "困难" },
    { id: "ec16", text: "Network externality", topic: "Economics", difficulty: "困难" },
    { id: "ec17", text: "Principal-agent problem", topic: "Management", difficulty: "困难" },
    { id: "ec18", text: "Diminishing marginal utility", topic: "Economics", difficulty: "困难" },
    { id: "ec19", text: "Cognitive dissonance", topic: "Psychology", difficulty: "困难" },
    { id: "ec20", text: "Entropy", topic: "Physics", difficulty: "困难" },
  ],
  defense: [
    { id: "d01", context: "你正在参加一场校招或实习面试。", text: "请先做一个简短的自我介绍，并说明你为什么对这个岗位感兴趣。", topic: "自我介绍", difficulty: "简单" },
    { id: "d02", context: "面试官正在了解你的校园经历。", text: "请分享一次你在校园活动中承担责任并完成任务的经历。", topic: "校园经历", difficulty: "简单" },
    { id: "d03", context: "面试官希望你用具体例子说明自己的优势。", text: "你最大的优势是什么？请用一个具体经历说明。", topic: "优势表达", difficulty: "简单" },
    { id: "d04", context: "面试官正在了解你的团队合作方式。", text: "请介绍一次你和他人合作完成任务的经历。你在其中具体做了什么？", topic: "团队合作", difficulty: "简单" },
    { id: "d05", context: "面试官想了解你的学习方式。", text: "请讲一次你快速学习并应用一项新技能的经历。", topic: "学习能力", difficulty: "简单" },
    { id: "d06", context: "面试官正在了解你的职业方向。", text: "你目前如何规划自己的职业方向？为什么？", topic: "职业规划", difficulty: "简单" },
    { id: "d07", context: "面试官想了解你的自我认知。", text: "你希望提升哪一项能力？为什么它对你重要？", topic: "自我认知", difficulty: "简单" },
    { id: "d08", context: "你正在参加一场行为面试。", text: "请介绍一次你在团队中解决分歧的经历。你具体做了什么？结果如何？", topic: "分歧处理", difficulty: "普通" },
    { id: "d09", context: "面试官正在深挖一次未达预期的经历。", text: "请讲一次你没有达到预期结果的经历。原因是什么？你后来如何调整？", topic: "失败与复盘", difficulty: "普通" },
    { id: "d10", context: "面试官想了解你面对不确定性的处理方式。", text: "请描述一次你在信息不充分时仍然需要推进事情的经历。", topic: "问题解决", difficulty: "普通" },
    { id: "d11", context: "面试官正在了解你的工作方法。", text: "当多项任务同时进行时，你如何安排优先级？请结合例子说明。", topic: "时间管理", difficulty: "普通" },
    { id: "d12", context: "面试官正在了解你的主动性和影响力。", text: "请分享一次你主动推动事情发生、但没有正式权力的经历。", topic: "领导力", difficulty: "普通" },
    { id: "d13", context: "面试官正在考察你的沟通表达能力。", text: "请讲一次你把复杂信息解释给他人并促成理解的经历。", topic: "沟通能力", difficulty: "普通" },
    { id: "d14", context: "面试官正在判断你对岗位的理解。", text: "你如何判断自己适合这个岗位？请结合自身经历说明。", topic: "岗位理解", difficulty: "普通" },
    { id: "d15", context: "面试官在追问你的成果证据。", text: "如果要证明你在一段经历中的实际影响，你会提供哪些证据？", topic: "成果验证", difficulty: "困难" },
    { id: "d16", context: "面试官对你描述的个人贡献提出质疑。", text: "如果面试官认为你对自己贡献的描述被放大了，你会如何回应？", topic: "贡献质疑", difficulty: "困难" },
    { id: "d17", context: "这是一次压力面试。", text: "请讲一次你做出不理想判断的经历。如果重新选择，你会改变什么？", topic: "反思与判断", difficulty: "困难" },
    { id: "d18", context: "面试官在考察你处理分歧的方式。", text: "如果你和直属领导对工作优先级有不同判断，你会如何处理？", topic: "压力沟通", difficulty: "困难" },
    { id: "d19", context: "面试官在追问你面对持续受挫时的反应。", text: "当结果持续不理想时，你通常会如何处理？请说明判断和行动顺序。", topic: "持续受挫", difficulty: "困难" },
    { id: "d20", context: "面试官在了解你从失败中学习的能力。", text: "请讲一次你没有说服他人的经历。你认为原因是什么，现在会怎么做？", topic: "影响力复盘", difficulty: "困难" },
  ],
  speech: [
    { id: "s01", context: "你是一家跨境电商公司的海外市场负责人。12 人团队负责东南亚市场的内容、广告和达人合作，本周有三名应届毕业生加入，并将在两个月内轮岗体验三个方向。现在是他们第一次参加团队晨会，你需要代表团队欢迎他们。", audience: "三名没有跨境电商正式工作经验的应届毕业生；他们不了解团队分工和轮岗安排，对第一次进入正式工作团队有些紧张。", objective: "让新人理解团队主要业务和接下来两个月的大致经历，感到被接纳，并愿意在遇到问题时主动求助。", duration: "60—90 秒", speechDurationSeconds: 90, interactionMode: "none", maxFollowUps: 0, text: "请在晨会上欢迎三名新同事", topic: "新员工欢迎", difficulty: "简单" },
    { id: "s02", context: "你是学校学习中心的学生志愿者。期末前，中心举办一场学习方法分享会；不少低年级同学表示复习任务很多，却常在考前一周才集中背诵。你受邀分享自己如何用间隔复习安排不同科目。", audience: "正在准备期末考试的低年级学生；他们听说过间隔复习，但担心课程多、计划难坚持。", objective: "让听众理解间隔复习解决的具体问题，并愿意选择一门课程尝试一周，而不是要求他们照搬你的完整计划。", duration: "90—120 秒", speechDurationSeconds: 120, interactionMode: "optional", maxFollowUps: 1, text: "请分享如何尝试间隔复习", topic: "学习经验分享", difficulty: "简单" },
    { id: "s03", context: "你是一个 20 人学生公益团队的项目协调人。团队同时使用群聊、在线文档和口头通知分配任务，最近两次活动都出现负责人不清、截止时间遗漏的问题。你准备在周会上提议统一使用一张任务看板，但成员担心又多一个需要维护的工具。", audience: "需要共同执行活动的学生志愿者；他们认同协作混乱的问题，但不愿增加重复登记和维护负担。", objective: "让成员理解统一任务入口能解决什么问题，回应额外维护的顾虑，并同意先在下一次活动中试用。", duration: "2—3 分钟", speechDurationSeconds: 180, interactionMode: "qa", maxFollowUps: 2, text: "请提议团队试用统一任务看板", topic: "团队协作提案", difficulty: "普通" },
    { id: "s04", context: "你在一家连锁餐饮品牌负责门店运营。北京 20 家门店目前由店长凭经验手工排班，公司准备试运行根据历史客流、天气和节假日预测人手的 AI 排班工具；店长仍可人工调整结果。你需要在月会上介绍试运行。", audience: "北京各门店店长；他们熟悉实际客流但多数没有用过 AI 排班，担心系统不懂门店差异、临时调班反而更麻烦。", objective: "让店长理解试运行的原因和工作方式，降低对系统脱离实际及增加负担的担忧，并愿意提交真实反馈。", duration: "2—3 分钟", speechDurationSeconds: 180, interactionMode: "qa", maxFollowUps: 2, text: "请向店长说明 AI 排班试运行", topic: "工具试运行说明", difficulty: "普通" },
    { id: "s05", context: "你是社区服务中心的项目负责人。社区下月将把常规业务改为线上预约优先，同时每天保留两个小时现场窗口给不会使用智能手机或有紧急需求的居民。过去高峰期平均排队四十分钟，但不少居民担心线上名额难抢、临时求助无门。你需要在居民说明会上发言。", audience: "居住多年的中老年居民；不少人习惯直接到服务中心办事，对手机预约不熟悉，并担心新流程排斥不会操作的人。", objective: "让居民理解调整要解决的排队问题，知道线下窗口仍然保留，并清楚遇到操作困难时可以获得什么帮助。", duration: "2—3 分钟", speechDurationSeconds: 180, interactionMode: "qa", maxFollowUps: 2, text: "请向居民说明线上预约新流程", topic: "公共服务流程说明", difficulty: "困难" },
    { id: "s06", context: "你是校园活动小程序项目的负责人。原定本周上线的报名功能在压力测试中出现重复扣减名额的问题，团队决定延期两周修复并增加一次全量测试。合作社团已开始宣传，担心延期影响招新；开发成员则连续加班、士气低落。你需要在联合复盘会上说明决定。", audience: "参与开发的学生团队和依赖该功能招新的合作社团负责人；双方分别关心修复压力、宣传损失和新的交付是否可信。", objective: "让双方理解延期依据和接下来两周的关键安排，回应责任与交付风险，并重新建立对上线计划的基本信心。", duration: "3—4 分钟", speechDurationSeconds: 240, interactionMode: "qa", maxFollowUps: 3, text: "请说明报名功能为何延期上线", topic: "项目延期说明", difficulty: "困难" },
  ],
};

const IMPROMPTU_QUESTION_TYPE_BY_ID: Record<string, QuestionTypeId> = {
  i01: "opinion_argument",
  i02: "problem_solution",
  i03: "comparison_choice",
  i04: "comparison_choice",
  i05: "opinion_argument",
  i06: "opinion_argument",
  i07: "comparison_choice",
  i08: "opinion_argument",
  i09: "comparison_choice",
  i10: "opinion_argument",
  i11: "comparison_choice",
  i12: "opinion_argument",
  i13: "comparison_choice",
  i14: "opinion_argument",
  i15: "opinion_argument",
  i16: "opinion_argument",
  i17: "comparison_choice",
  i18: "problem_solution",
  i19: "comparison_choice",
  i20: "idea_deepening",
};

function questionTypeFor(question: PracticeQuestion, mode: PracticeMode): QuestionTypeId | undefined {
  if (question.questionTypeId) return question.questionTypeId;
  if (mode === "impromptu") return IMPROMPTU_QUESTION_TYPE_BY_ID[question.id];
  return undefined;
}
const ENGLISH_QUESTION_BANK: Record<PracticeMode, PracticeQuestion[]> = {
  impromptu: [
    { id: "ei01", text: "Should we still value physical books today?", topic: "Reading", difficulty: "简单" },
    { id: "ei02", text: "What makes a strong friendship?", topic: "Relationships", difficulty: "简单" },
    { id: "ei03", text: "Does remote work make teams more efficient or less connected?", topic: "Work", difficulty: "普通" },
    { id: "ei04", text: "Should schools teach knowledge or how to learn?", topic: "Education", difficulty: "普通" },
    { id: "ei05", text: "How far should public safety go in limiting personal privacy?", topic: "Society", difficulty: "困难" },
    { id: "ei06", text: "When a majority choice harms a minority, how should rules be made?", topic: "Society", difficulty: "困难" },
  ],
  concept: [
    { id: "ec01", text: "Opportunity cost", topic: "Economics", difficulty: "简单" },
    { id: "ec02", text: "Sunk cost", topic: "Decision making", difficulty: "简单" },
    { id: "ec03", text: "Network effect", topic: "Business", difficulty: "普通" },
    { id: "ec04", text: "Minimum viable product", topic: "Product", difficulty: "普通" },
    { id: "ec05", text: "Cognitive dissonance", topic: "Psychology", difficulty: "困难" },
    { id: "ec06", text: "Nash equilibrium", topic: "Game theory", difficulty: "困难" },
  ],
  defense: [
    { id: "ed01", context: "You are in a job interview.", text: "Tell me a little about yourself and why you are interested in this role.", topic: "Self introduction", difficulty: "简单" },
    { id: "ed02", context: "You are in a job interview.", text: "What is one of your strengths? Give an example from a real experience.", topic: "Strengths", difficulty: "简单" },
    { id: "ed03", context: "This is a behavioral interview.", text: "Tell me about a time you resolved a disagreement in a team. What did you do?", topic: "Teamwork", difficulty: "普通" },
    { id: "ed04", context: "The interviewer is asking about a setback.", text: "Tell me about a time you did not meet your own expectations. What happened and what did you change?", topic: "Growth", difficulty: "普通" },
    { id: "ed05", context: "The interviewer is probing your contribution.", text: "If I asked your teammates, how would they describe the part of the work that was clearly yours?", topic: "Ownership", difficulty: "困难" },
    { id: "ed06", context: "This is a pressure interview.", text: "Tell me about a choice you would now make differently. What would you change and why?", topic: "Reflection", difficulty: "困难" },
  ],
  speech: [
    { id: "es01", context: "You lead overseas marketing at a cross-border e-commerce company. Your 12-person team runs content, advertising, and creator partnerships in Southeast Asia. Three recent graduates joined this week and will rotate through all three areas over two months. This is their first team meeting.", audience: "Three recent graduates with no full-time e-commerce experience; they do not yet understand the team structure or rotations and feel nervous about entering their first workplace.", objective: "Help them understand what the team does and what the rotation will involve, feel welcomed, and know that asking for help is encouraged.", duration: "60–90 seconds", speechDurationSeconds: 90, interactionMode: "none", maxFollowUps: 0, text: "Welcome three new teammates", topic: "New employee welcome", difficulty: "简单" },
    { id: "es02", context: "You volunteer at your university learning center. Before final exams, many first-year students say they have too many subjects and end up cramming in the final week. You have been invited to explain how you use spaced review across different courses.", audience: "First-year students preparing for finals; they have heard of spaced practice but worry it is difficult to schedule and maintain across several subjects.", objective: "Help them understand the problem spaced review addresses and persuade them to try it with one course for a week, without asking them to copy your entire routine.", duration: "90–120 seconds", speechDurationSeconds: 120, interactionMode: "optional", maxFollowUps: 1, text: "Share how to try spaced review", topic: "Study method sharing", difficulty: "简单" },
    { id: "es03", context: "You coordinate projects for a 20-person student volunteer group. The group assigns work through chat, shared documents, and verbal messages, and the last two events had unclear owners and missed deadlines. At the weekly meeting, you want to propose one shared task board, but members worry about maintaining another tool.", audience: "Student volunteers who must carry out the events; they recognize the coordination problem but do not want duplicate updates or extra administration.", objective: "Show what a single task board would fix, address the maintenance concern, and gain agreement to test it during the next event.", duration: "2–3 minutes", speechDurationSeconds: 180, interactionMode: "qa", maxFollowUps: 2, text: "Propose a shared task board trial", topic: "Team process proposal", difficulty: "普通" },
    { id: "es04", context: "You oversee store operations for a restaurant chain with 20 Beijing locations. Managers currently build staff schedules from experience. The company plans to trial an AI tool that predicts staffing needs from traffic history, weather, and holidays, while managers retain final editing control. You are introducing the trial at the monthly meeting.", audience: "Store managers who know their locations well but have not used AI scheduling; they worry the system will miss local conditions and make last-minute changes harder.", objective: "Explain why the trial is happening and how it will work, reduce concerns about loss of control and extra work, and encourage honest operational feedback.", duration: "2–3 minutes", speechDurationSeconds: 180, interactionMode: "qa", maxFollowUps: 2, text: "Explain the AI scheduling trial", topic: "Operational tool trial", difficulty: "普通" },
    { id: "es05", context: "You manage a neighborhood service center. Next month, routine services will move to appointment-first booking, while two hours of walk-in service will remain each day for people without smartphones or with urgent needs. Peak waiting time currently averages forty minutes, but residents fear online slots will disappear quickly.", audience: "Long-term, mostly older residents who are used to walking into the center; many are unfamiliar with mobile booking and fear the new process will exclude them.", objective: "Help residents understand the waiting-time problem, reassure them that walk-in support remains, and make clear where they can get help using the booking process.", duration: "2–3 minutes", speechDurationSeconds: 180, interactionMode: "qa", maxFollowUps: 2, text: "Explain the new appointment process", topic: "Public service change", difficulty: "困难" },
    { id: "es06", context: "You lead a student team building a campus event app. A load test found that the registration feature can deduct the same place twice, so the team has delayed launch by two weeks for a fix and a full retest. Partner clubs have already started promotion, while developers are tired after overtime. You must explain the decision at a joint review.", audience: "Student developers and partner club leaders who depend on registration for recruitment; they care about workload, promotional disruption, and whether the revised date is credible.", objective: "Help both groups understand the basis for the delay and the two-week plan, address responsibility and delivery risk, and rebuild confidence in the revised launch.", duration: "3–4 minutes", speechDurationSeconds: 240, interactionMode: "qa", maxFollowUps: 3, text: "Explain the registration launch delay", topic: "Project delay briefing", difficulty: "困难" },
  ],
};

const RECENT_QUESTIONS_KEY = "speakup-recent-questions-v3";
type RecentQuestionHistory = Record<string, string[]>;

export function getModeConfig(mode: PracticeMode): ModeConfig {
  return MODES.find((item) => item.id === mode) ?? MODES[0];
}

export function getDifficultyMeta(difficulty: QuestionDifficulty) {
  return DIFFICULTIES.find((item) => item.id === difficulty) ?? DIFFICULTIES[1];
}

function recentQuestionKey(mode: PracticeMode, language: Language, difficulty: QuestionDifficulty) {
  return `${mode}:${language}:${difficulty}`;
}

function readRecentQuestions(): RecentQuestionHistory {
  if (typeof window === "undefined") return {};
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(RECENT_QUESTIONS_KEY) ?? "{}");
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed)
      .filter(([key, values]) => /^(impromptu|concept|defense|speech):(zh|en):(简单|普通|困难)$/.test(key) && Array.isArray(values))
      .map(([key, values]) => [key, (values as unknown[]).filter((value): value is string => typeof value === "string" && value.length <= 1000).slice(-20)]));
  } catch {
    return {};
  }
}

function recentConcepts(language: Language, difficulty?: QuestionDifficulty) {
  const history = readRecentQuestions();
  if (difficulty) return history[recentQuestionKey("concept", language, difficulty)] ?? [];
  const prefix = `concept:${language}:`;
  return Object.entries(history)
    .filter(([key]) => key.startsWith(prefix))
    .flatMap(([, values]) => values);
}

function recentModeQuestions(mode: PracticeMode, language: Language, difficulty?: QuestionDifficulty) {
  const history = readRecentQuestions();
  if (difficulty) return history[recentQuestionKey(mode, language, difficulty)] ?? [];
  const prefix = `${mode}:${language}:`;
  return Object.entries(history)
    .filter(([key]) => key.startsWith(prefix))
    .flatMap(([, values]) => values)
    .slice(-20);
}

function rememberRecentQuestion(mode: PracticeMode, language: Language, difficulty: QuestionDifficulty, value: string) {
  if (typeof window === "undefined") return;
  const history = readRecentQuestions();
  const key = recentQuestionKey(mode, language, difficulty);
  const normalized = value.trim().toLocaleLowerCase();
  const recent = (history[key] ?? []).filter((item) => item.trim().toLocaleLowerCase() !== normalized);
  history[key] = [...recent, value].slice(mode === "concept" ? -12 : -5);
  try { window.localStorage.setItem(RECENT_QUESTIONS_KEY, JSON.stringify(history)); }
  catch { /* Recent-question history is optional; it must not block practice. */ }
}

export function drawMainQuestion(
  mode: PracticeMode,
  difficulty: QuestionDifficulty,
  language: Language = "zh",
  questionTypeId?: QuestionTypeId,
): PracticeQuestion {
  const history = readRecentQuestions();
  const key = recentQuestionKey(mode, language, difficulty);
  const recent = mode === "concept" ? recentConcepts(language) : mode === "impromptu" ? recentModeQuestions(mode, language) : history[key] ?? [];
  const requestedType = questionTypeId && QUESTION_TYPES[questionTypeId]?.mode === mode ? questionTypeId : undefined;

  if (mode === "impromptu") {
    const selected = selectBasicImpromptuTopic(difficulty, recent, Math.random(), language);
    rememberRecentQuestion(mode, language, difficulty, selected.text);
    return {
      id: selected.id,
      text: selected.text,
      topic: selected.text,
      difficulty,
    };
  }

  if (mode === "concept") {
    const selected = requestedType
      ? selectConceptByType(language, difficulty, requestedType as ConceptQuestionTypeId, recent)
      : selectConcept(language, difficulty, recent);
    rememberRecentQuestion(mode, language, difficulty, selected.text);
    return selected;
  }

  const bank = language === "en" ? ENGLISH_QUESTION_BANK[mode] : QUESTION_BANK[mode];
  const pool = bank.filter((question) => question.difficulty === difficulty);
  const typedPool = requestedType
    ? pool.filter((question) => questionTypeFor(question, mode) === requestedType)
    : pool;
  const candidatePool = typedPool.length ? typedPool : pool;
  const available = candidatePool.filter((question) => !recent.includes(question.id));
  const candidates = available.length ? available : candidatePool;
  const selected = available.length
    ? candidates[Math.floor(Math.random() * candidates.length)]
    : candidates.reduce((oldest, question) => recent.indexOf(question.id) < recent.indexOf(oldest.id) ? question : oldest);
  rememberRecentQuestion(mode, language, difficulty, selected.id);
  return selected;
}

export function chooseRandomDifficulty(randomValue = Math.random()): QuestionDifficulty {
  if (randomValue < 1 / 3) return "简单";
  if (randomValue < 2 / 3) return "普通";
  return "困难";
}

export async function requestGeneratedQuestion(mode: PracticeMode, trainingLanguage: Language = "zh", difficulty?: QuestionDifficulty, signal?: AbortSignal): Promise<GeneratedQuestion> {
  const isBasicImpromptuRequest = mode === "impromptu";
  const recent = mode === "concept"
    ? recentConcepts(trainingLanguage)
    : recentModeQuestions(mode, trainingLanguage, mode === "impromptu" || mode === "speech" ? undefined : difficulty);
  const response = await fetch("/api/question", {
    signal: signal ?? AbortSignal.timeout(45_000),
    method: "POST",
    headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
    body: JSON.stringify({
      mode,
      trainingLanguage,
      language: trainingLanguage,
      difficulty,
      excludeConcepts: mode === "concept" ? recent : undefined,
      excludeTopics: isBasicImpromptuRequest || mode === "speech" ? recent : undefined,
    }),
  });
  const payload = await response.json().catch(() => ({})) as Partial<GeneratedQuestion> & { error?: string };
  signal?.throwIfAborted();
  if (!response.ok || payload.mode !== mode || !payload.question || !payload.difficulty || (payload.language && payload.language !== trainingLanguage)) {
    throw new Error(payload.error || "题目生成失败，请重试。");
  }
  const generated = payload as GeneratedQuestion;
  const normalized = withLearningMeta(mode, generated, trainingLanguage);

  if (mode === "concept" || isBasicImpromptuRequest || mode === "speech") rememberRecentQuestion(mode, trainingLanguage, normalized.difficulty, mode === "speech" ? normalized.topic ?? normalized.question : normalized.question);
  if (process.env.NODE_ENV === "development") {
    console.info("question_generation_result", {
      requestedLanguage: trainingLanguage,
      requestedDifficulty: difficulty ?? "random",
      generatedQuestion: normalized.question,
      questionTypeId: normalized.questionTypeId ?? null,
      recommendedFrameworkId: normalized.recommendedFrameworkId ?? null,
      generationSource: normalized.generationSource ?? "ai",
      fallbackReason: normalized.fallbackReason ?? null,
    });
  }
  return normalized;
}

function withLearningMeta(mode: PracticeMode, generated: GeneratedQuestion, language: Language): GeneratedQuestion {
  const resolvedType = generated.questionTypeId
    ?? (mode === "concept" ? getConceptQuestionTypeId(generated.question, language) : undefined);
  const recommendedFrameworkId = generated.recommendedFrameworkId
    ?? (resolvedType ? getFrameworkSelection(resolvedType).recommendedFrameworkId : undefined);
  const frameworkSnapshot = generated.frameworkSnapshot
    ?? (recommendedFrameworkId ? getBasicFrameworkSnapshot(recommendedFrameworkId, language) : undefined);
  return {
    ...generated,
    recommendedFrameworkId,
    frameworkSnapshot,
  };
}

function fallbackGeneratedQuestion(mode: PracticeMode, language: Language = "zh", difficulty: QuestionDifficulty = chooseRandomDifficulty()): GeneratedQuestion {
  const question = drawMainQuestion(mode, difficulty, language);
  const recommendedFrameworkId = mode === "impromptu"
    ? selectReferenceFrameworkForTopic(question.text, language)
    : mode === "concept" && question.questionTypeId
      ? getFrameworkSelection(question.questionTypeId).recommendedFrameworkId
      : undefined;
  const frameworkSnapshot = recommendedFrameworkId ? getBasicFrameworkSnapshot(recommendedFrameworkId, language) : undefined;
  const task = mode === "speech" && question.context && question.audience && question.objective
    ? { topic: question.topic, scenario: question.context, audience: question.audience, objective: question.objective, duration: question.duration, speechDurationSeconds: question.speechDurationSeconds, interactionMode: question.interactionMode, maxFollowUps: question.maxFollowUps }
    : undefined;
  return withLearningMeta(mode, {
    mode,
    difficulty,
    question: question.text,
    context: question.context,
    topic: mode === "defense" || mode === "speech" ? question.topic : question.text,
    task,
    language,
    recommendedFrameworkId,
    frameworkSnapshot,
    generationSource: "fallback",
  }, language);
}

function turnSource(generated: GeneratedQuestion | undefined): Turn["source"] {
  if (!generated) return "fallback";
  return generated.generationSource === "local-pool" ? "bank" : "ai";
}

function turnFromGenerated(selected: GeneratedQuestion, source: Turn["source"]): Turn {
  return {
    question: selected.question,
    topic: selected.topic,
    context: selected.context,
    difficulty: selected.difficulty,
    source,
    questionTypeId: selected.questionTypeId,
    recommendedFrameworkId: selected.recommendedFrameworkId,
    selectedFrameworkId: selected.selectedFrameworkId,
    alternativeFrameworkIds: selected.alternativeFrameworkIds,
    frameworkSnapshot: selected.frameworkSnapshot,
    guidance: selected.guidance,
    task: selected.task,
  };
}

export function createSession(mode: PracticeMode, generated?: GeneratedQuestion, trainingLanguage: Language = "zh"): PracticeSession {
  const modeInfo = getModeConfig(mode);
  const sessionLanguage = modeInfo.supportedLanguages.includes(trainingLanguage)
    ? trainingLanguage
    : modeInfo.defaultTrainingLanguage;
  const rawSelected = generated?.mode === mode
    ? { ...generated, language: sessionLanguage }
    : fallbackGeneratedQuestion(mode, sessionLanguage);
  const selected = withLearningMeta(mode, rawSelected, sessionLanguage);
  return {
    id: crypto.randomUUID(),
    mode,
    modeName: modeInfo.name,
    trainingLanguage: sessionLanguage,
    // 兼容旧代码；新代码请读取 trainingLanguage。
    language: sessionLanguage,
    difficulty: selected.difficulty,
    stage: "preparing",
    round: 0,
    followUpCount: mode === "speech" ? selected.task?.maxFollowUps ?? modeInfo.followUpCount : modeInfo.followUpCount,
    turns: [turnFromGenerated(selected, turnSource(generated))],
    startedAt: new Date().toISOString(),
  };
}

export function createRetrySession(session: PracticeSession): PracticeSession {
  const firstTurn = session.turns[0];
  if (!firstTurn?.question?.trim()) throw new Error("当前训练缺少主问题，无法重新练习。");
  return {
    ...createSession(session.mode, {
      mode: session.mode,
      difficulty: firstTurn.difficulty ?? session.difficulty,
      question: firstTurn.question,
      language: session.trainingLanguage,
      context: firstTurn.context,
      topic: firstTurn.topic,
      questionTypeId: firstTurn.questionTypeId,
      recommendedFrameworkId: firstTurn.recommendedFrameworkId,
      selectedFrameworkId: firstTurn.selectedFrameworkId,
      alternativeFrameworkIds: firstTurn.alternativeFrameworkIds,
      frameworkSnapshot: firstTurn.frameworkSnapshot,
      guidance: firstTurn.guidance,
      task: firstTurn.task,
      generationSource: firstTurn.source === "bank" ? "local-pool" : firstTurn.source,
    }, session.trainingLanguage),
    ...(session.careerIntent ? {careerIntent:session.careerIntent} : {}),
    ...(session.mode === "defense" && !session.personalized && session.followUpCount === 2 ? {followUpCount:2} : {}),
    retryOfSessionId: session.id,
  };
}

export function replaceMainQuestion(session: PracticeSession, generated?: GeneratedQuestion): PracticeSession {
  const rawSelected = generated?.mode === session.mode ? generated : fallbackGeneratedQuestion(session.mode, session.trainingLanguage);
  const selected = withLearningMeta(session.mode, rawSelected, rawSelected.language ?? session.trainingLanguage);
  return {
    ...session,
    trainingLanguage: session.trainingLanguage,
    language: session.trainingLanguage,
    difficulty: selected.difficulty,
    turns: [turnFromGenerated(selected, turnSource(generated))],
  };
}

function hydrateTurnMeta(turn: Turn, mode: PracticeMode, language: Language): Turn {
  if (turn.task || turn.questionTypeId || mode === "defense" || mode === "speech") return turn;
  const recommendedFrameworkId = mode === "impromptu"
    ? turn.recommendedFrameworkId ?? selectReferenceFrameworkForTopic(turn.question, language)
    : mode === "concept"
      ? turn.recommendedFrameworkId ?? getFrameworkSelection(getConceptQuestionTypeId(turn.question, language)).recommendedFrameworkId
      : undefined;
  const frameworkSnapshot = turn.frameworkSnapshot ?? (recommendedFrameworkId ? getBasicFrameworkSnapshot(recommendedFrameworkId, language) : undefined);
  return { ...turn, recommendedFrameworkId, frameworkSnapshot };
}

function answerExcerpt(session: PracticeSession) {
  const answer = session.turns[session.turns.length - 1]?.answer?.replace(/\s+/g, " ").trim().slice(0, 60);
  const fallback = session.trainingLanguage === "en" ? "your previous answer" : "刚才的回答";
  return answer ? `“${answer}${answer.length >= 60 ? "…" : ""}”` : fallback;
}

export function createFollowUp(session: PracticeSession): string {
  const excerpt = answerExcerpt(session);
  const index = Math.min(session.round, session.followUpCount - 1);
  const templates: Record<PracticeMode, Record<Language, Array<(value: string) => string>>> = {
    impromptu: {
      zh: [
        (value) => `你刚才提到${value}。能否用一个具体例子进一步支持这个判断？`,
        (value) => `如果有人不同意${value}，你认为对方最有力的理由是什么？你会怎样回应？`,
      ],
      en: [
        (value) => `You just mentioned ${value}. Can you support that with a specific example?`,
        (value) => `If someone disagreed with ${value}, what would be their strongest argument? How would you respond?`,
      ],
    },
    concept: {
      zh: [
        (value) => `基于你刚才的解释${value}，请举一个现实中的例子，让完全不了解这个概念的人也能看懂。`,
        (value) => `你刚才把概念解释为${value}。它在什么情况下可能不适用，或者最容易和什么概念混淆？`,
      ],
      en: [
        (value) => `Based on your explanation ${value}, give a real-world example someone unfamiliar with the concept could understand.`,
        (value) => `You explained it as ${value}. When might that not apply, or what could it easily be confused with?`,
      ],
    },
    defense: {
      zh: [
        () => "能用一个具体例子说明你刚才的回答吗？",
        () => "这里最能体现你个人作用的是哪一点？",
        () => "你做这个判断时，最看重哪个因素？",
        () => "如果最重要的条件改变，你会优先调整哪一步？",
        () => "回看刚才的思路，你最想改进哪一点？",
      ],
      en: [
        () => "Could you illustrate your answer with a specific example?",
        () => "Which part best shows your own contribution?",
        () => "What mattered most when you made that judgment?",
        () => "If the most important condition changed, what would you adjust first?",
        () => "Looking back at your approach, what would you most want to improve?",
      ],
    },
    speech: {
      zh: [
        (value) => `听完你的介绍，我还不清楚${value}和我们接下来要做的事情有什么直接关系，你能具体说明吗？`,
        (value) => `如果我们对${value}仍然有疑虑，你最希望我们记住哪一个理由或例子？`,
        () => "什么情况会让你调整刚才提出的做法？",
      ],
      en: [
        (value) => `After hearing your talk, I am still not clear how ${value} affects what we should do next. Could you explain?`,
        (value) => `If we still had doubts about ${value}, what one reason or example would you want us to remember?`,
        () => "What would make you reconsider the approach you described?",
      ],
    },
  };
  const pool = templates[session.mode][session.trainingLanguage === "en" ? "en" : "zh"];
  return pool[Math.max(0, Math.min(index, pool.length - 1))](excerpt);
}

export function saveSession(session: PracticeSession) {
  window.sessionStorage.setItem("speakup-session", JSON.stringify(session));
  archiveGuestSnapshot(session);
}

export function loadSession(): PracticeSession | null {
  try {
    const value = window.sessionStorage.getItem("speakup-session");
    if (!value) return null;
    const parsed = JSON.parse(value) as PracticeSession;
    const modeInfo = MODES.find((mode) => mode.id === parsed.mode);
    if (!modeInfo) return null;
    if (!Array.isArray(parsed.turns) || !parsed.turns.length || !Number.isInteger(parsed.round) || parsed.round < 0 || parsed.round !== parsed.turns.length - 1 || parsed.turns.some((turn) => !turn || typeof turn.question !== "string" || !turn.question.trim()) || parsed.turns.slice(0, -1).some((turn) => !turn.answer?.trim())) return null;

    // V0.2 basic modes are single-turn. Do not resume old in-progress sessions
    // that were already inside the removed follow-up flow.
    if (modeInfo.followUpCount === 0 && (parsed.round > 0 || parsed.turns.length > 1)) {
      return null;
    }

    const requestedLanguage = parsed.trainingLanguage ?? parsed.language ?? modeInfo.defaultTrainingLanguage;
    const sessionLanguage = modeInfo.supportedLanguages.includes(requestedLanguage)
      ? requestedLanguage
      : modeInfo.defaultTrainingLanguage;
    return {
      ...parsed,
      modeName: modeInfo.name,
      trainingLanguage: sessionLanguage,
      language: sessionLanguage,
      followUpCount: parsed.mode === "speech"
        ? parsed.stage === "complete" ? parsed.round : parsed.turns[0]?.task?.maxFollowUps ?? parsed.followUpCount ?? modeInfo.followUpCount
        : parsed.mode === "defense" && parsed.completionReason === "material_exhausted" ? parsed.followUpCount
        : parsed.mode === "defense" && !parsed.personalized && parsed.followUpCount === 2 ? 2 : modeInfo.followUpCount,
      turns: parsed.turns.map((turn) => hydrateTurnMeta(turn, parsed.mode, sessionLanguage)),
    };
  } catch {
    return null;
  }
}
