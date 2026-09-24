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
  { id: "bt01", text: "独处", difficulty: "简单" },
  { id: "bt02", text: "选择", difficulty: "简单" },
  { id: "bt03", text: "失败", difficulty: "简单" },
  { id: "bt04", text: "自由", difficulty: "简单" },
  { id: "bt05", text: "竞争", difficulty: "简单" },
  { id: "bt06", text: "朋友", difficulty: "简单" },
  { id: "bt07", text: "家庭", difficulty: "简单" },
  { id: "bt08", text: "旅行", difficulty: "简单" },
  { id: "bt09", text: "阅读", difficulty: "简单" },
  { id: "bt10", text: "运动", difficulty: "简单" },
  { id: "bt11", text: "习惯", difficulty: "简单" },
  { id: "bt12", text: "拖延", difficulty: "简单" },
  { id: "bt13", text: "专注", difficulty: "简单" },
  { id: "bt14", text: "幸福", difficulty: "简单" },
  { id: "bt15", text: "孤独", difficulty: "简单" },
  { id: "bt16", text: "社交媒体", difficulty: "普通" },
  { id: "bt17", text: "人工智能", difficulty: "普通" },
  { id: "bt18", text: "大学生活", difficulty: "普通" },
  { id: "bt19", text: "信息茧房", difficulty: "普通" },
  { id: "bt20", text: "短视频", difficulty: "普通" },
  { id: "bt21", text: "效率", difficulty: "普通" },
  { id: "bt22", text: "AI 与学习", difficulty: "普通" },
  { id: "bt23", text: "城市生活", difficulty: "普通" },
  { id: "bt24", text: "网络社交", difficulty: "普通" },
  { id: "bt25", text: "年轻人的焦虑", difficulty: "普通" },
  { id: "bt26", text: "工作意义", difficulty: "普通" },
  { id: "bt27", text: "团队合作", difficulty: "普通" },
  { id: "bt28", text: "情绪管理", difficulty: "普通" },
  { id: "bt29", text: "消费主义", difficulty: "普通" },
  { id: "bt30", text: "教育公平", difficulty: "普通" },
  { id: "bt31", text: "技术伦理", difficulty: "困难" },
  { id: "bt32", text: "算法偏见", difficulty: "困难" },
  { id: "bt33", text: "公共信任", difficulty: "困难" },
  { id: "bt34", text: "社会流动", difficulty: "困难" },
  { id: "bt35", text: "自由与规则", difficulty: "困难" },
  { id: "bt36", text: "个人隐私", difficulty: "困难" },
  { id: "bt37", text: "信息过载", difficulty: "困难" },
  { id: "bt38", text: "公平与效率", difficulty: "困难" },
  { id: "bt39", text: "文化认同", difficulty: "困难" },
  { id: "bt40", text: "气候变化", difficulty: "困难" },
  { id: "bt41", text: "科技与人性", difficulty: "困难" },
];

export const BASIC_IMPROMPTU_TOPICS_EN: BasicImpromptuTopic[] = [
  { id: "ebt01", text: "Solitude", difficulty: "简单" },
  { id: "ebt02", text: "Choice", difficulty: "简单" },
  { id: "ebt03", text: "Failure", difficulty: "简单" },
  { id: "ebt04", text: "Freedom", difficulty: "简单" },
  { id: "ebt05", text: "Competition", difficulty: "简单" },
  { id: "ebt06", text: "Friendship", difficulty: "简单" },
  { id: "ebt07", text: "Family", difficulty: "简单" },
  { id: "ebt08", text: "Travel", difficulty: "简单" },
  { id: "ebt09", text: "Reading", difficulty: "简单" },
  { id: "ebt10", text: "Exercise", difficulty: "简单" },
  { id: "ebt11", text: "Habits", difficulty: "简单" },
  { id: "ebt12", text: "Procrastination", difficulty: "简单" },
  { id: "ebt13", text: "Focus", difficulty: "简单" },
  { id: "ebt14", text: "Happiness", difficulty: "简单" },
  { id: "ebt15", text: "Loneliness", difficulty: "简单" },
  { id: "ebt16", text: "Social Media", difficulty: "普通" },
  { id: "ebt17", text: "Artificial Intelligence", difficulty: "普通" },
  { id: "ebt18", text: "University Life", difficulty: "普通" },
  { id: "ebt19", text: "Filter Bubbles", difficulty: "普通" },
  { id: "ebt20", text: "Short Videos", difficulty: "普通" },
  { id: "ebt21", text: "Efficiency", difficulty: "普通" },
  { id: "ebt22", text: "AI and Learning", difficulty: "普通" },
  { id: "ebt23", text: "City Life", difficulty: "普通" },
  { id: "ebt24", text: "Online Socializing", difficulty: "普通" },
  { id: "ebt25", text: "Youth Anxiety", difficulty: "普通" },
  { id: "ebt26", text: "Meaning of Work", difficulty: "普通" },
  { id: "ebt27", text: "Teamwork", difficulty: "普通" },
  { id: "ebt28", text: "Emotional Management", difficulty: "普通" },
  { id: "ebt29", text: "Consumerism", difficulty: "普通" },
  { id: "ebt30", text: "Education Equality", difficulty: "普通" },
  { id: "ebt31", text: "Technology Ethics", difficulty: "困难" },
  { id: "ebt32", text: "Algorithmic Bias", difficulty: "困难" },
  { id: "ebt33", text: "Public Trust", difficulty: "困难" },
  { id: "ebt34", text: "Social Mobility", difficulty: "困难" },
  { id: "ebt35", text: "Freedom and Rules", difficulty: "困难" },
  { id: "ebt36", text: "Personal Privacy", difficulty: "困难" },
  { id: "ebt37", text: "Information Overload", difficulty: "困难" },
  { id: "ebt38", text: "Fairness and Efficiency", difficulty: "困难" },
  { id: "ebt39", text: "Cultural Identity", difficulty: "困难" },
  { id: "ebt40", text: "Climate Change", difficulty: "困难" },
  { id: "ebt41", text: "Technology and Humanity", difficulty: "困难" },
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

export const BASIC_IMPROMPTU_TOPIC_PROMPT = `你不是在生成问题，也不是在生成完整演讲任务。你正在生成一个简短、开放、可自由发挥的表达主题。
要求：
- 主题优先为一个词或短短语，中文一般 2–10 个汉字；
- 不要写成问句；
- 不要包含场景、目标听众或表达目标；
- 不要出现“请分析”“你是否认为”“假设你正在”“请说服”等指令；
- 主题要给用户留下自由发挥空间，用户可以选择表达观点、分享经历、分析现象、描述感受或讨论影响；
- 主题方向应适当多样，覆盖生活、个人成长、社会、科技、文化、工作、人际等不同方向；
- 为这个主题从给定参考框架中选择一个最合适的参考框架，只选择一个；
- 参考框架要服务于主题，不要总是选择同一个框架；分析类主题优先考虑原因或趋势框架，比较类主题优先考虑比较框架，经历类主题优先考虑 STAR，问题类主题优先考虑问题解决框架。';`;

export const BASIC_IMPROMPTU_TOPIC_PROMPT_EN = `You are not generating a question or a full speech task. Generate one short, open-ended speaking topic.
Requirements:
- Prefer a noun phrase of roughly 1–5 English words;
- Do not write a question or use a question mark;
- Do not include a scenario, audience, objective, or instructions;
- Leave room for the user to give an opinion, share an experience, analyze a phenomenon, describe a feeling, or discuss causes and effects;
- Keep topics diverse across everyday life, personal growth, society, technology, culture, work, and relationships;
- Choose exactly one reference framework from the provided options;
- Match the framework to the topic rather than always choosing the same one; analysis topics should favor cause or trend frameworks, comparison topics should favor comparison frameworks, experience topics should favor STAR, and problem topics should favor problem-solution frameworks.`;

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