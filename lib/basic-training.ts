import type { Language } from "./i18n";
import type { FrameworkId, FrameworkSnapshot } from "./frameworks/types";
import { getFramework } from "./frameworks/library";
import { getBasicFrameworkCopy } from "./frameworks/basic-english";
import type { QuestionDifficulty } from "./practice-session";

export interface BasicImpromptuTopic {
  id: string;
  text: string;
  difficulty: QuestionDifficulty;
}

export const BASIC_IMPROMPTU_TOPICS: BasicImpromptuTopic[] = [
  { id: "bt01", text: "你更喜欢独自旅行，还是和朋友一起旅行？", difficulty: "简单" },
  { id: "bt02", text: "你通常怎样决定周末要做什么？", difficulty: "简单" },
  { id: "bt03", text: "什么样的地方最适合你专心学习？", difficulty: "简单" },
  { id: "bt04", text: "你更愿意提前计划，还是边做边调整？", difficulty: "简单" },
  { id: "bt05", text: "你最近一次改变习惯是因为什么？", difficulty: "简单" },
  { id: "bt06", text: "遇到难题时，你通常先自己尝试还是请教别人？", difficulty: "简单" },
  { id: "bt07", text: "你更喜欢在家做饭，还是出去吃饭？", difficulty: "简单" },
  { id: "bt08", text: "你会怎样向朋友推荐一本喜欢的书？", difficulty: "简单" },
  { id: "bt09", text: "学校作业更该强调独立完成，还是团队合作？", difficulty: "普通" },
  { id: "bt10", text: "工作中应优先追求效率，还是留出更多讨论时间？", difficulty: "普通" },
  { id: "bt11", text: "看新闻时，短视频比长文章更有帮助吗？", difficulty: "普通" },
  { id: "bt12", text: "买东西时，应更看重低价还是耐用性？", difficulty: "普通" },
  { id: "bt13", text: "公司应更多采用远程办公，还是面对面协作？", difficulty: "普通" },
  { id: "bt14", text: "课堂上使用 AI 工具，利大于弊吗？", difficulty: "普通" },
  { id: "bt15", text: "城市生活更方便，还是小城生活更舒适？", difficulty: "普通" },
  { id: "bt16", text: "招聘时，应更看重学历还是实际能力？", difficulty: "普通" },
  { id: "bt17", text: "资源有限时，应优先帮助最困难的人还是让更多人受益？", difficulty: "困难" },
  { id: "bt18", text: "团队赶进度时，应坚持质量标准还是按期交付？", difficulty: "困难" },
  { id: "bt19", text: "为减少诈骗，平台应加强实名核验到什么程度？", difficulty: "困难" },
  { id: "bt20", text: "公共场所限流时，应优先保障居民还是平等开放？", difficulty: "困难" },
  { id: "bt21", text: "员工表现不错但经常迟到，管理者该如何处理？", difficulty: "困难" },
  { id: "bt22", text: "学校公开成绩能激励学习，也会增加压力；该公开到什么程度？", difficulty: "困难" },
  { id: "bt23", text: "城市改造让多数人受益却影响小店经营，应如何取舍？", difficulty: "困难" },
  { id: "bt24", text: "公司能用 AI 替代部分岗位时，应如何兼顾成本与员工利益？", difficulty: "困难" },
];

export const BASIC_IMPROMPTU_TOPICS_EN: BasicImpromptuTopic[] = [
  { id: "ebt01", text: "Do you prefer traveling alone or with friends?", difficulty: "简单" },
  { id: "ebt02", text: "How do you decide what to do on a weekend?", difficulty: "简单" },
  { id: "ebt03", text: "Where can you concentrate best when studying?", difficulty: "简单" },
  { id: "ebt04", text: "Do you prefer planning ahead or adjusting as you go?", difficulty: "简单" },
  { id: "ebt05", text: "What made you change a recent habit?", difficulty: "简单" },
  { id: "ebt06", text: "When stuck, do you try alone first or ask someone?", difficulty: "简单" },
  { id: "ebt07", text: "Do you prefer cooking at home or eating out?", difficulty: "简单" },
  { id: "ebt08", text: "How would you recommend a favorite book to a friend?", difficulty: "简单" },
  { id: "ebt09", text: "Should schoolwork favor independent work or teamwork?", difficulty: "普通" },
  { id: "ebt10", text: "At work, is speed more valuable than time for discussion?", difficulty: "普通" },
  { id: "ebt11", text: "Are short videos or long articles better for learning the news?", difficulty: "普通" },
  { id: "ebt12", text: "When shopping, does low price matter more than durability?", difficulty: "普通" },
  { id: "ebt13", text: "Should companies favor remote work or face-to-face collaboration?", difficulty: "普通" },
  { id: "ebt14", text: "Do AI tools help students more than they distract them?", difficulty: "普通" },
  { id: "ebt15", text: "Is city convenience worth giving up the calm of a smaller town?", difficulty: "普通" },
  { id: "ebt16", text: "Should hiring prioritize qualifications or demonstrated ability?", difficulty: "普通" },
  { id: "ebt17", text: "With limited resources, should we help the neediest or benefit more people?", difficulty: "困难" },
  { id: "ebt18", text: "Under deadline pressure, should a team prioritize quality or delivery?", difficulty: "困难" },
  { id: "ebt19", text: "How much identity verification is justified to prevent online fraud?", difficulty: "困难" },
  { id: "ebt20", text: "When access is limited, should local residents receive priority?", difficulty: "困难" },
  { id: "ebt21", text: "How should a manager handle a strong employee who is often late?", difficulty: "困难" },
  { id: "ebt22", text: "How much should schools reveal grades if publicity motivates and pressures students?", difficulty: "困难" },
  { id: "ebt23", text: "How should a city weigh redevelopment benefits against losses to small shops?", difficulty: "困难" },
  { id: "ebt24", text: "How should a company balance AI cost savings with employees' livelihoods?", difficulty: "困难" },
];

export const BASIC_REFERENCE_FRAMEWORK_IDS: FrameworkId[] = [
  "prep",
  "what_so_what_now_what",
  "cause_tree",
  "criteria_comparison",
  "star",
  "definition_reason_example_boundary",
  "problem_cause_solution",
];

const FRAMEWORK_KEYWORDS: Array<{ keywords: string[]; frameworkId: FrameworkId }> = [
  { keywords: ["比较", "对比", "哪个", "还是", "区别", "权衡", "公平与效率"], frameworkId: "criteria_comparison" },
  { keywords: ["为什么", "原因", "沉迷", "焦虑", "成因", "背后"], frameworkId: "cause_tree" },
  { keywords: ["如何", "解决", "改善", "减少", "提高", "效率", "情绪管理"], frameworkId: "problem_cause_solution" },
  { keywords: ["趋势", "变化", "影响", "未来", "发展", "时代", "城市", "社交", "网络", "信息", "人工智能", "AI", "科技", "短视频"], frameworkId: "what_so_what_now_what" },
  { keywords: ["经历", "失败", "成功", "旅行", "朋友", "成长", "故事", "回忆", "团队合作"], frameworkId: "star" },
  { keywords: ["什么", "意义", "价值", "自由", "幸福", "靠谱", "责任", "伦理", "认同", "人性", "规则"], frameworkId: "definition_reason_example_boundary" },
];

const FRAMEWORK_KEYWORDS_EN: Array<{ keywords: string[]; frameworkId: FrameworkId }> = [
  { keywords: ["compare", "comparison", "versus", " vs", "trade-off", "tradeoff", "fairness and efficiency", "freedom and rules"], frameworkId: "criteria_comparison" },
  { keywords: ["why", "reason", "reasons", "anxiety", "addiction", "causes", "behind"], frameworkId: "cause_tree" },
  { keywords: ["solve", "solution", "improve", "reduce", "efficiency", "management", "how to"], frameworkId: "problem_cause_solution" },
  { keywords: ["trend", "change", "impact", "future", "development", "city", "social media", "online", "network", "information", "artificial intelligence", " ai", "technology", "short video"], frameworkId: "what_so_what_now_what" },
  { keywords: ["experience", "failure", "success", "travel", "friendship", "growth", "story", "memory", "teamwork"], frameworkId: "star" },
  { keywords: ["what", "meaning", "value", "freedom", "happiness", "responsibility", "ethics", "identity", "humanity", "rules"], frameworkId: "definition_reason_example_boundary" },
];

export const BASIC_IMPROMPTU_TOPIC_PROMPT = `生成一道现实中自然成立、用户看到后能立即形成观点的口头表达问题。
每题只允许一个核心问题，优先使用自然问句。三个难度的题干长度尽量接近，中文统一控制在 15—38 字；英文统一控制在一个简短句子。不要在题末追加“为什么”“你会怎么做”等第二问。
简单：个人经验、偏好或日常判断。普通：有两个合理立场，需要比较利弊。困难：有明确的价值、利益或目标冲突，没有明显最优答案，需要提出条件、边界或取舍。
难度来自思考和论证深度，禁止靠增加背景、字数、专业词或多个子问题制造难度。禁止“XX 的边界”“XX 的意义”“不合时宜的 XX”一类作文标题。
问题应能独立回答，不依赖冷门知识。主题方向保持多样，避免与最近题目近义重复；同批题不能反复使用团建、借钱等同一情境。为问题选择一个合适的参考框架。`;

export const BASIC_IMPROMPTU_TOPIC_PROMPT_EN = `Generate one natural question for spoken, impromptu expression. It must have one central question and be immediately answerable without specialist knowledge.
Keep question lengths similar across difficulties; aim for one concise sentence. Easy: personal experience, preference, or everyday judgment. Medium: two reasonable positions whose benefits and costs can be compared. Hard: a clear conflict of values, interests, or goals with no obvious best answer, inviting conditions, limits, or trade-offs.
Difficulty comes from reasoning depth, never from a long setup, jargon, multiple subquestions, or an essay-style title. Keep topics diverse and avoid near-duplicates of recent questions. Choose one suitable reference framework.`;

export function getBasicImpromptuTopicPrompt(language: Language) {
  return language === "en" ? BASIC_IMPROMPTU_TOPIC_PROMPT_EN : BASIC_IMPROMPTU_TOPIC_PROMPT;
}

export function selectBasicImpromptuTopic(
  difficulty: QuestionDifficulty,
  excludedIds: string[] = [],
  randomValue = Math.random(),
  language: Language = "zh",
): BasicImpromptuTopic {
  const topics = language === "en" ? BASIC_IMPROMPTU_TOPICS_EN : BASIC_IMPROMPTU_TOPICS;
  const pool = topics.filter((topic) => topic.difficulty === difficulty);
  const excluded = new Set(excludedIds);
  const available = pool.filter((topic) => !excluded.has(topic.id) && !excluded.has(topic.text));
  const candidates = available.length ? available : pool;
  const index = Math.min(Math.floor(randomValue * candidates.length), candidates.length - 1);
  return candidates[Math.max(index, 0)];
}

export function selectReferenceFrameworkForTopic(topic: string, language: Language = "zh"): FrameworkId {
  const normalized = topic.trim().toLocaleLowerCase();
  const keywordGroups = language === "en" ? FRAMEWORK_KEYWORDS_EN : FRAMEWORK_KEYWORDS;
  for (const item of keywordGroups) {
    if (item.keywords.some((keyword) => normalized.includes(keyword.toLocaleLowerCase()))) {
      return item.frameworkId;
    }
  }
  return "prep";
}

export function getBasicFrameworkSnapshot(frameworkId: FrameworkId, language: Language = "zh"): FrameworkSnapshot {
  const framework = getFramework(frameworkId);
  const copy = getBasicFrameworkCopy(framework, language) ?? framework.copy.zh;
  return {
    id: framework.id,
    name: copy.name,
    fullName: copy.fullName,
    steps: copy.steps,
  };
}
