import type { PracticeQuestion, QuestionDifficulty } from "./practice-session";
import type { Language } from "./i18n";
import { getConceptQuestionTypeId } from "./frameworks/concept-types";
import { CONCEPT_QUESTION_TYPE_IDS } from "./frameworks/question-types";
import type { ConceptQuestionTypeId } from "./frameworks/types";

const zhEasy = [
  "拖延症", "从众效应", "刻板印象", "供需关系", "通货膨胀", "品牌效应", "情绪价值", "信息差", "注意力经济", "成长型思维",
  "社交压力", "习惯回路", "羊群效应", "第一印象", "数字鸿沟", "复利", "公共物品", "边际成本", "光环效应", "默认选项",
  "心流", "二八法则", "学习曲线", "用户画像", "口碑营销", "信息茧房", "数字原住民", "长尾效应", "飞轮效应", "损失厌恶",
  "效率", "效果", "事实", "观点",
];

const zhNormal = [
  "机会成本", "沉没成本", "确认偏误", "马太效应", "路径依赖", "边际效用", "规模经济", "网络效应", "社会流动", "文化相对主义",
  "信息不对称", "比较优势", "认知失调", "锚定效应", "零和博弈", "幸存者偏差", "供需弹性", "博弈论", "囚徒困境", "默认效应",
  "框架效应", "社会资本", "制度成本", "道德风险", "交易成本", "信号传递", "社会交换理论", "行为经济学", "价格弹性", "外部性",
  "社会角色", "组织文化", "职业倦怠", "学习迁移",
];

const zhHard = [
  "逆向选择", "委托代理问题", "网络外部性", "边际效用递减", "纳什均衡", "贝叶斯更新", "帕累托最优", "熵", "涌现", "路径依赖锁定",
  "反事实推理", "内生性", "选择偏差", "公地悲剧", "边际报酬递减", "非凸优化", "复杂系统", "自组织", "混沌理论", "激励相容",
  "机制设计", "风险溢价", "期权价值", "全要素生产率", "科斯定理", "公共选择", "不完全契约", "信息租金", "子博弈精炼均衡", "稳态均衡",
  "道德困境", "价值理性", "实践智慧", "社会建构", "元认知", "存在主义", "现象学", "相关关系", "统计显著性", "因果推断", "模型复杂度",
];

const enEasy = [
  "Procrastination", "Conformity Bias", "Stereotype", "Supply and Demand", "Inflation", "Brand Effect", "Emotional Value", "Information Gap", "Attention Economy", "Growth Mindset",
  "Peer Pressure", "Habit Loop", "Herd Mentality", "First Impression", "Digital Divide", "Compound Interest", "Public Goods", "Marginal Cost", "Halo Effect", "Default Option",
  "Flow State", "80/20 Rule", "Learning Curve", "User Persona", "Word-of-Mouth Marketing", "Information Cocoon", "Digital Native", "Long Tail Effect", "Flywheel Effect", "Loss Aversion",
];

const enNormal = [
  "Opportunity Cost", "Sunk Cost", "Confirmation Bias", "Matthew Effect", "Path Dependence", "Marginal Utility", "Economies of Scale", "Network Effect", "Social Mobility", "Cultural Relativism",
  "Information Asymmetry", "Comparative Advantage", "Cognitive Dissonance", "Anchoring Effect", "Zero-Sum Game", "Survivorship Bias", "Elasticity of Supply and Demand", "Game Theory", "Prisoner's Dilemma", "Default Effect",
  "Framing Effect", "Social Capital", "Institutional Cost", "Transaction Cost", "Signaling", "Social Exchange Theory", "Behavioral Economics", "Price Elasticity", "Externality", "Moral Hazard",
];

const enHard = [
  "Adverse Selection", "Principal-Agent Problem", "Network Externality", "Diminishing Marginal Utility", "Nash Equilibrium", "Bayesian Updating", "Pareto Efficiency", "Entropy", "Emergence", "Path Dependence Lock-In",
  "Counterfactual Reasoning", "Endogeneity", "Selection Bias", "Tragedy of the Commons", "Diminishing Returns", "Non-Convex Optimization", "Complex System", "Self-Organization", "Chaos Theory", "Incentive Compatibility",
  "Mechanism Design", "Risk Premium", "Option Value", "Total Factor Productivity", "Coase Theorem", "Public Choice", "Incomplete Contract", "Information Rent", "Subgame Perfect Equilibrium", "Steady-State Equilibrium",
];

function build(items: string[], difficulty: QuestionDifficulty, prefix: string, language: Language): PracticeQuestion[] {
  return items.map((text, index) => ({
    id: `${prefix}_${difficulty}_${index}`,
    text,
    topic: "通识概念",
    difficulty,
    questionTypeId: getConceptQuestionTypeId(text, language),
  }));
}

export const CONCEPT_BANK_ZH: PracticeQuestion[] = [
  ...build(zhEasy, "简单", "czh", "zh"),
  ...build(zhNormal, "普通", "czh", "zh"),
  ...build(zhHard, "困难", "czh", "zh"),
];

export const CONCEPT_BANK_EN: PracticeQuestion[] = [
  ...build(enEasy, "简单", "cen", "en"),
  ...build(enNormal, "普通", "cen", "en"),
  ...build(enHard, "困难", "cen", "en"),
];

function candidatesForType(
  language: Language,
  difficulty: QuestionDifficulty,
  questionTypeId: ConceptQuestionTypeId,
  excludedConcepts: string[],
) {
  const bank = language === "en" ? CONCEPT_BANK_EN : CONCEPT_BANK_ZH;
  const typedPool = bank.filter((question) => question.questionTypeId === questionTypeId);
  const difficultyPool = typedPool.filter((question) => question.difficulty === difficulty);
  const pool = difficultyPool.length ? difficultyPool : typedPool;
  const excluded = new Set(excludedConcepts.map((value) => value.trim().toLocaleLowerCase()));
  const available = pool.filter((question) => !excluded.has(question.text.trim().toLocaleLowerCase()));
  return available.length ? available : pool;
}

function pickFromPool<T>(pool: T[], randomValue: number): T {
  const index = Math.min(Math.floor(randomValue * pool.length), pool.length - 1);
  return pool[Math.max(index, 0)];
}

export function selectConcept(
  language: Language,
  difficulty: QuestionDifficulty,
  excludedConcepts: string[] = [],
  randomValue = Math.random(),
): PracticeQuestion {
  const bank = language === "en" ? CONCEPT_BANK_EN : CONCEPT_BANK_ZH;
  const pool = bank.filter((question) => question.difficulty === difficulty);
  const excluded = new Set(excludedConcepts.map((value) => value.trim().toLocaleLowerCase()));
  const available = pool.filter((question) => !excluded.has(question.text.trim().toLocaleLowerCase()));
  const candidates = available.length ? available : pool;
  return pickFromPool(candidates, randomValue);
}

export function pickConceptQuestionType(
  language: Language,
  difficulty: QuestionDifficulty,
  randomValue = Math.random(),
): ConceptQuestionTypeId {
  const bank = language === "en" ? CONCEPT_BANK_EN : CONCEPT_BANK_ZH;
  const available = CONCEPT_QUESTION_TYPE_IDS.filter((type) => (
    bank.some((question) => question.difficulty === difficulty && question.questionTypeId === type)
  ));
  return pickFromPool(available, randomValue);
}

export function selectConceptByType(
  language: Language,
  difficulty: QuestionDifficulty,
  questionTypeId: ConceptQuestionTypeId,
  excludedConcepts: string[] = [],
  randomValue = Math.random(),
): PracticeQuestion {
  return pickFromPool(candidatesForType(language, difficulty, questionTypeId, excludedConcepts), randomValue);
}