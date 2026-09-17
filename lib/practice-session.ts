export type PracticeMode = "random" | "opinion" | "scenario";
export type PracticeStage = "preparing" | "recording" | "thinking" | "complete";
export type QuestionDifficulty = "入门" | "进阶" | "挑战";

export interface Turn {
  question: string;
  answer?: string;
  questionId?: string;
  topic?: string;
  difficulty?: QuestionDifficulty;
}
export interface PracticeSession {
  id: string; mode: PracticeMode; modeName: string; stage: PracticeStage;
  round: number; turns: Turn[]; startedAt: string;
}

export const MODES: Array<{ id: PracticeMode; name: string; description: string; recommended?: boolean }> = [
  { id: "random", name: "随机话题", description: "从生活、科技与社会议题中随机抽取", recommended: true },
  { id: "opinion", name: "观点表达", description: "围绕一个有讨论空间的问题形成观点" },
  { id: "scenario", name: "真实场景", description: "模拟面试、汇报或临时会议发言" },
];

export interface PracticeQuestion {
  id: string;
  text: string;
  topic: string;
  difficulty: QuestionDifficulty;
}

export const QUESTION_BANK: Record<PracticeMode, PracticeQuestion[]> = {
  random: [
    { id: "r01", text: "短视频让我们的生活变好了吗？", topic: "数字生活", difficulty: "入门" },
    { id: "r02", text: "如果一周只能工作四天，会发生什么？", topic: "工作方式", difficulty: "入门" },
    { id: "r03", text: "AI 会让人变得更聪明还是更懒？", topic: "人工智能", difficulty: "入门" },
    { id: "r04", text: "推荐算法是在帮助我们选择，还是在替我们做决定？", topic: "数字生活", difficulty: "进阶" },
    { id: "r05", text: "完全无现金的生活会更方便吗？", topic: "生活方式", difficulty: "入门" },
    { id: "r06", text: "如果城市变成全天 24 小时运转，会带来哪些变化？", topic: "城市生活", difficulty: "挑战" },
    { id: "r07", text: "一个爱好一定要有实际用处吗？", topic: "个人成长", difficulty: "入门" },
    { id: "r08", text: "只在网上认识的朋友，算真正的朋友吗？", topic: "人际关系", difficulty: "入门" },
    { id: "r09", text: "旅行中拍很多照片，会增加还是减少旅行的体验？", topic: "生活方式", difficulty: "入门" },
    { id: "r10", text: "智能设备让家人更亲近，还是更疏远？", topic: "家庭关系", difficulty: "进阶" },
    { id: "r11", text: "我们今天面临的是信息不足，还是信息过多？", topic: "信息社会", difficulty: "进阶" },
    { id: "r12", text: "如果社交平台隐藏点赞数，人们会表达得更真实吗？", topic: "社交媒体", difficulty: "进阶" },
    { id: "r13", text: "公共场所是否应该限制大声接打电话？", topic: "公共规则", difficulty: "入门" },
    { id: "r14", text: "个性化广告带来的便利，值得用隐私来交换吗？", topic: "科技伦理", difficulty: "挑战" },
    { id: "r15", text: "年轻人应该尽早确定长期职业方向吗？", topic: "职业成长", difficulty: "进阶" },
    { id: "r16", text: "外卖越来越方便，会让人失去做饭的能力吗？", topic: "生活方式", difficulty: "入门" },
    { id: "r17", text: "智能家居让生活更简单，还是增加了新的麻烦？", topic: "科技生活", difficulty: "进阶" },
    { id: "r18", text: "购买二手物品会成为更主流的生活方式吗？", topic: "消费观念", difficulty: "进阶" },
    { id: "r19", text: "AI 生成的文章、图片和视频是否都应该明确标注？", topic: "人工智能", difficulty: "挑战" },
    { id: "r20", text: "如果必须关闭手机一天，你的生活会发生什么变化？", topic: "数字生活", difficulty: "入门" },
  ],
  opinion: [
    { id: "o01", text: "大学生应该把更多时间用于实习还是课堂学习？", topic: "教育成长", difficulty: "入门" },
    { id: "o02", text: "远程办公会成为未来工作的主流吗？", topic: "工作方式", difficulty: "进阶" },
    { id: "o03", text: "一个好观点更需要严密的逻辑，还是生动的故事？", topic: "表达沟通", difficulty: "入门" },
    { id: "o04", text: "选择第一份工作时，薪资和成长空间哪个更重要？", topic: "职业选择", difficulty: "入门" },
    { id: "o05", text: "失败经历是成长的必要条件吗？", topic: "个人成长", difficulty: "进阶" },
    { id: "o06", text: "团队做决定时，应该服从多数意见还是专业意见？", topic: "团队协作", difficulty: "挑战" },
    { id: "o07", text: "大学是否应该把公开表达设为必修课？", topic: "教育成长", difficulty: "进阶" },
    { id: "o08", text: "社交平台实行实名制，会让讨论环境变得更好吗？", topic: "社会治理", difficulty: "挑战" },
    { id: "o09", text: "公司是否应该要求员工固定时间到办公室工作？", topic: "工作方式", difficulty: "进阶" },
    { id: "o10", text: "学校是否应该限制学生使用 AI 工具完成作业？", topic: "人工智能", difficulty: "挑战" },
    { id: "o11", text: "直播带货让消费者的选择变多了，还是更容易冲动消费？", topic: "消费观念", difficulty: "进阶" },
    { id: "o12", text: "公众人物应该让渡更多个人隐私吗？", topic: "公共议题", difficulty: "挑战" },
    { id: "o13", text: "年轻人在升学或工作前安排一年间隔年，值得鼓励吗？", topic: "人生选择", difficulty: "进阶" },
    { id: "o14", text: "线上会议是否应该默认要求所有人打开摄像头？", topic: "工作沟通", difficulty: "入门" },
    { id: "o15", text: "标准化考试仍然是相对公平的选拔方式吗？", topic: "教育评价", difficulty: "挑战" },
    { id: "o16", text: "大城市的公共交通是否应该完全免费？", topic: "城市治理", difficulty: "挑战" },
    { id: "o17", text: "长期计划和随机应变，哪个对个人发展更重要？", topic: "个人成长", difficulty: "进阶" },
    { id: "o18", text: "管理者是否应该向团队公开所有重要决策信息？", topic: "团队管理", difficulty: "挑战" },
    { id: "o19", text: "创造力主要来自天赋，还是可以通过训练获得？", topic: "能力成长", difficulty: "入门" },
    { id: "o20", text: "与人意见不合时，直接表达比维护关系更重要吗？", topic: "人际沟通", difficulty: "进阶" },
  ],
  scenario: [
    { id: "s01", text: "面试官问：为什么我们应该选择你？", topic: "求职面试", difficulty: "入门" },
    { id: "s02", text: "会议临时请你说明项目延期的原因和下一步计划。", topic: "工作汇报", difficulty: "进阶" },
    { id: "s03", text: "请用一分钟向同学介绍一个你最近学到的新知识。", topic: "课堂表达", difficulty: "入门" },
    { id: "s04", text: "汇报中有人突然质疑你的数据不可靠，你会怎样回应？", topic: "现场应变", difficulty: "挑战" },
    { id: "s05", text: "一名队友没有按时完成任务，请你和他沟通并推动项目继续。", topic: "团队协作", difficulty: "进阶" },
    { id: "s06", text: "加入一个新团队，请用一分钟完成自我介绍。", topic: "职场沟通", difficulty: "入门" },
    { id: "s07", text: "你需要向负责人申请更多预算或人力，请说明理由。", topic: "资源争取", difficulty: "挑战" },
    { id: "s08", text: "客户对结果非常不满意，请你先回应情绪，再提出解决办法。", topic: "客户沟通", difficulty: "挑战" },
    { id: "s09", text: "课堂讨论中你的观点与大多数人不同，请清楚表达并支持自己的立场。", topic: "课堂表达", difficulty: "进阶" },
    { id: "s10", text: "别人突然问到一个你不了解的问题，你会怎样现场回应？", topic: "现场应变", difficulty: "入门" },
    { id: "s11", text: "在电梯里偶遇一位潜在合作伙伴，请用一分钟介绍你的想法。", topic: "商务表达", difficulty: "进阶" },
    { id: "s12", text: "临时请你主持一场活动的开场，请让现场快速进入状态。", topic: "公众表达", difficulty: "进阶" },
    { id: "s13", text: "请向完全不了解这个领域的人解释一个复杂概念。", topic: "解释能力", difficulty: "进阶" },
    { id: "s14", text: "同事临时把额外任务交给你，但你目前无法承担，请礼貌拒绝。", topic: "职场沟通", difficulty: "进阶" },
    { id: "s15", text: "绩效沟通中，负责人问你最需要改进的地方是什么。", topic: "职场沟通", difficulty: "入门" },
    { id: "s16", text: "演示过程中设备突然故障，请你不依赖幻灯片继续完成说明。", topic: "现场应变", difficulty: "挑战" },
    { id: "s17", text: "团队不愿意使用一个新工具，请你说服大家尝试。", topic: "说服沟通", difficulty: "挑战" },
    { id: "s18", text: "你发现自己刚才提供了错误信息，请立即向大家更正并说明。", topic: "危机沟通", difficulty: "进阶" },
    { id: "s19", text: "你不同意负责人的方案，请在尊重对方的前提下提出不同意见。", topic: "向上沟通", difficulty: "挑战" },
    { id: "s20", text: "会议即将结束，请用一分钟总结共识、分歧和下一步行动。", topic: "会议表达", difficulty: "进阶" },
  ],
};

const MOCK_ANSWERS = [
  "我认为这件事有两面性。它确实提高了效率，也让信息更容易获得，但如果缺少主动选择，人很容易被内容牵着走。关键不只是工具本身，而是我们怎么使用它。",
  "我觉得限制可以解决一部分问题，但很难从根本上改变习惯。更重要的是让用户意识到自己的使用目的，并且给他们更清楚的时间提醒和选择权。",
  "我会先说明自己的核心判断，再解释原因。如果平台和用户都承担一部分责任，既优化推荐机制，也建立个人使用边界，效果会比单一限制更持久。",
];

export function createSession(mode: PracticeMode): PracticeSession {
  const modeInfo = MODES.find((item) => item.id === mode) ?? MODES[0];
  const question = drawMainQuestion(mode);
  return {
    id: crypto.randomUUID(), mode, modeName: modeInfo.name, stage: "preparing", round: 0,
    turns: [{ question: question.text, questionId: question.id, topic: question.topic, difficulty: question.difficulty }], startedAt: new Date().toISOString(),
  };
}

const RECENT_QUESTIONS_KEY = "speakup-recent-questions";

function readRecentQuestions(): Partial<Record<PracticeMode, string[]>> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(RECENT_QUESTIONS_KEY) ?? "{}") as Partial<Record<PracticeMode, string[]>>;
  } catch {
    return {};
  }
}

export function drawMainQuestion(mode: PracticeMode): PracticeQuestion {
  const pool = QUESTION_BANK[mode];
  const history = readRecentQuestions();
  const recent = history[mode] ?? [];
  const available = pool.filter((question) => !recent.includes(question.id));
  const candidates = available.length ? available : pool;
  const selected = candidates[Math.floor(Math.random() * candidates.length)];

  if (typeof window !== "undefined") {
    history[mode] = [...recent, selected.id].slice(-6);
    window.localStorage.setItem(RECENT_QUESTIONS_KEY, JSON.stringify(history));
  }
  return selected;
}

export function replaceMainQuestion(session: PracticeSession): PracticeSession {
  const question = drawMainQuestion(session.mode);
  return {
    ...session,
    turns: [{ question: question.text, questionId: question.id, topic: question.topic, difficulty: question.difficulty }],
  };
}

export function mockAnswer(round: number) { return MOCK_ANSWERS[Math.min(round, MOCK_ANSWERS.length - 1)]; }

export function createFollowUp(session: PracticeSession): string {
  if (session.round === 0) return "你提到了“关键在于如何使用”。如果只允许提出一条具体改进措施，你会选择什么？";
  return "如果有人认为个人自律并不可靠，你会怎样回应，并进一步支持自己的观点？";
}

export function saveSession(session: PracticeSession) { window.sessionStorage.setItem("speakup-session", JSON.stringify(session)); }
export function loadSession(): PracticeSession | null {
  const value = window.sessionStorage.getItem("speakup-session");
  if (!value) return null;
  try { return JSON.parse(value) as PracticeSession; } catch { return null; }
}
