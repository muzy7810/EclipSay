import type { ImpromptuQuestionTypeId } from "./frameworks/types";

export interface ImpromptuTask {
  topic: string;
  title?: string;
  role?: string;
  scenario: string;
  audience: string;
  goal?: string;
  objective: string;
  mustAddress?: string[];
  duration?: string;
  speechDurationSeconds?: number;
  preparationDurationSeconds?: number;
  interactionMode?: "none" | "optional" | "qa";
  maxFollowUps?: number;
}

const TASK_TEMPLATES_ZH: Record<ImpromptuQuestionTypeId, {
  scenario: (topic: string) => string;
  audience: string;
  objective: string;
}> = {
  opinion_argument: {
    scenario: (topic) => `你正在参加一场主题分享会，需要在讨论环节围绕「${topic}」做一段约 2 分钟的即兴发言。`,
    audience: "对这个问题持不同看法的大学生和年轻职场人。",
    objective: "清晰表达你的立场，并用理由和具体例子让听众理解你的观点。",
  },
  cause_analysis: {
    scenario: (topic) => `你正在参加一场社会观察主题的分享活动，需要围绕「${topic}」分析背后的原因。`,
    audience: "关注社会现象、但了解程度不同的年轻人。",
    objective: "分析现象背后的主要原因，并帮助听众理解这些原因之间的关系。",
  },
  problem_solution: {
    scenario: (topic) => `你正在参加一场校园或职场改进讨论，需要针对「${topic}」提出你的解决思路。`,
    audience: "正在面对这个问题、希望听到具体方案的同学或同事。",
    objective: "说明问题、分析原因，并提出一个具体可执行的解决方案。",
  },
  trend_analysis: {
    scenario: (topic) => `你正在参加一场趋势观察分享会，需要围绕「${topic}」谈谈你观察到的变化。`,
    audience: "对这个趋势感兴趣、但还没有形成完整判断的听众。",
    objective: "说明趋势是什么、为什么发生，以及它可能带来什么影响。",
  },
  comparison_choice: {
    scenario: (topic) => `你正在参加一场观点交流会，需要围绕「${topic}」比较不同选择并给出你的判断。`,
    audience: "正在面临类似选择、希望听到比较思路的人。",
    objective: "建立清晰的比较标准，并在权衡之后给出你的选择或判断。",
  },
  experience_story: {
    scenario: (topic) => `你正在参加一场个人成长分享活动，需要围绕「${topic}」讲一段真实经历。`,
    audience: "希望从真实经历中获得启发的同学或朋友。",
    objective: "用真实经历说明你的行动、结果和反思，让听众获得启发。",
  },
  idea_deepening: {
    scenario: (topic) => `你正在参加一场主题沙龙，需要围绕「${topic}」解释你的理解并展开讨论。`,
    audience: "对这个问题有初步想法、但希望听到更深入解释的人。",
    objective: "解释你的理解，说明理由和边界，并引发听众进一步思考。",
  },
};

const TASK_GENERATION_HINTS_ZH: Record<ImpromptuQuestionTypeId, string> = {
  opinion_argument: "生成一个围绕主题表达明确立场的即兴演讲任务。",
  cause_analysis: "生成一个分析现象主要原因的即兴演讲任务。",
  problem_solution: "生成一个提出解决方案的即兴演讲任务。",
  trend_analysis: "生成一个分析趋势变化和影响的即兴演讲任务。",
  comparison_choice: "生成一个比较不同选择并形成主张的即兴演讲任务。",
  experience_story: "生成一个通过个人经历完成主题表达的即兴演讲任务。",
  idea_deepening: "生成一个解释和深化抽象观点的即兴演讲任务。",
};

const IMPROMPTU_TASK_TOPIC_BY_ID: Record<string, string> = {
  i01: "爱好是否必须有用：价值与意义的边界",
  i02: "离开手机一天：如何重新安排时间与注意力",
  i03: "旅行中的计划与随机性：如何取得平衡",
  i04: "友谊的基础：共同兴趣与价值观",
  i05: "纸质阅读在数字时代的独特价值",
  i06: "大学生是否需要刻意经营个人品牌",
  i07: "一顿好饭的关键：食物与人际体验",
  i08: "AI 时代普通人的表达能力：更重要还是更不重要",
  i09: "高薪与生活质量冲突时的选择标准",
  i10: "短视频对信息获取与思考能力的影响",
  i11: "学校教育的目标：知识传授与学习方法",
  i12: "远程办公对团队效率与信任的影响",
  i13: "新品牌的成长顺序：产品质量与市场曝光",
  i14: "是否应该主动维持已经疏远的关系",
  i15: "推荐算法：便利选择与视野收窄的双重影响",
  i16: "公共安全与个人隐私的边界",
  i17: "城市发展中的效率与生活方式保护",
  i18: "多数决策与少数权益：规则应如何制定",
  i19: "企业增长与社会责任的优先级",
  i20: "AI 创作时代人类创作者的价值",
  i21: "年轻人晚婚趋势背后的原因",
  i22: "短视频沉迷的成因分析",
  i23: "减少大学生拖延的可行方案",
  i24: "AI Agent 快速发展的变化与影响",
  i25: "一次解决困难的真实经历",
  i26: "一次失败带来的启发",
  i27: "真正的自律：标准与边界",
  i28: "大城市与小城市：年轻人的选择标准",
};

export function getImpromptuTaskTopic(questionId: string, fallback: string) {
  return IMPROMPTU_TASK_TOPIC_BY_ID[questionId] ?? fallback.trim();
}
export function buildFallbackImpromptuTask(topic: string, questionTypeId: ImpromptuQuestionTypeId): ImpromptuTask {
  const normalizedTopic = topic.trim();
  const template = TASK_TEMPLATES_ZH[questionTypeId];
  return {
    topic: normalizedTopic,
    scenario: template.scenario(normalizedTopic),
    audience: template.audience,
    objective: template.objective,
  };
}

export function getImpromptuTaskGenerationHint(questionTypeId: ImpromptuQuestionTypeId) {
  return TASK_GENERATION_HINTS_ZH[questionTypeId];
}
