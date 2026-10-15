import type { Language } from "../i18n";
import type { ConceptQuestionTypeId } from "./types";

const CONCEPT_TYPE_BY_TERM_ZH: Record<string, ConceptQuestionTypeId> = {
  // 简单
  "拖延症": "abstract_concept",
  "从众效应": "abstract_concept",
  "刻板印象": "abstract_concept",
  "供需关系": "mechanism_concept",
  "通货膨胀": "mechanism_concept",
  "品牌效应": "general_concept",
  "情绪价值": "abstract_concept",
  "信息差": "general_concept",
  "注意力经济": "mechanism_concept",
  "成长型思维": "abstract_concept",
  "社交压力": "abstract_concept",
  "习惯回路": "mechanism_concept",
  "羊群效应": "abstract_concept",
  "第一印象": "abstract_concept",
  "数字鸿沟": "general_concept",
  "复利": "mechanism_concept",
  "公共物品": "general_concept",
  "光环效应": "abstract_concept",
  "默认选项": "general_concept",
  "心流": "abstract_concept",
  "二八法则": "general_concept",
  "学习曲线": "general_concept",
  "用户画像": "general_concept",
  "口碑营销": "general_concept",
  "数字原住民": "general_concept",
  "损失厌恶": "abstract_concept",

  // 普通
  "机会成本": "confusable_concept",
  "沉没成本": "confusable_concept",
  "确认偏误": "abstract_concept",
  "马太效应": "mechanism_concept",
  "路径依赖": "mechanism_concept",
  "边际效用": "abstract_concept",
  "规模经济": "mechanism_concept",
  "网络效应": "mechanism_concept",
  "社会流动": "general_concept",
  "文化相对主义": "abstract_concept",
  "信息不对称": "mechanism_concept",
  "比较优势": "mechanism_concept",
  "认知失调": "abstract_concept",
  "锚定效应": "abstract_concept",
  "零和博弈": "confusable_concept",
  "幸存者偏差": "confusable_concept",
  "供需弹性": "mechanism_concept",
  "博弈论": "mechanism_concept",
  "囚徒困境": "mechanism_concept",
  "默认效应": "abstract_concept",
  "框架效应": "confusable_concept",
  "社会资本": "abstract_concept",
  "制度成本": "mechanism_concept",
  "道德风险": "confusable_concept",
  "交易成本": "mechanism_concept",
  "信号传递": "mechanism_concept",
  "社会交换理论": "abstract_concept",
  "行为经济学": "general_concept",
  "价格弹性": "mechanism_concept",
  "外部性": "mechanism_concept",
  "边际成本": "confusable_concept",
  "信息茧房": "mechanism_concept",
  "长尾效应": "mechanism_concept",
  "飞轮效应": "mechanism_concept",

  // 困难
  "逆向选择": "confusable_concept",
  "委托代理问题": "mechanism_concept",
  "网络外部性": "mechanism_concept",
  "边际效用递减": "mechanism_concept",
  "纳什均衡": "mechanism_concept",
  "贝叶斯更新": "mechanism_concept",
  "帕累托最优": "mechanism_concept",
  "熵": "abstract_concept",
  "涌现": "mechanism_concept",
  "路径依赖锁定": "mechanism_concept",
  "反事实推理": "abstract_concept",
  "内生性": "mechanism_concept",
  "选择偏差": "confusable_concept",
  "公地悲剧": "mechanism_concept",
  "边际报酬递减": "mechanism_concept",
  "非凸优化": "mechanism_concept",
  "复杂系统": "mechanism_concept",
  "自组织": "mechanism_concept",
  "混沌理论": "mechanism_concept",
  "激励相容": "mechanism_concept",
  "机制设计": "mechanism_concept",
  "风险溢价": "mechanism_concept",
  "期权价值": "mechanism_concept",
  "全要素生产率": "mechanism_concept",
  "科斯定理": "mechanism_concept",
  "公共选择": "mechanism_concept",
  "不完全契约": "mechanism_concept",
  "信息租金": "mechanism_concept",
  "子博弈精炼均衡": "mechanism_concept",
  "稳态均衡": "mechanism_concept",
  "效率": "confusable_concept",
  "效果": "confusable_concept",
  "事实": "confusable_concept",
  "观点": "confusable_concept",
  "社会角色": "general_concept",
  "组织文化": "general_concept",
  "职业倦怠": "general_concept",
  "学习迁移": "general_concept",
  "道德困境": "general_concept",
  "价值理性": "general_concept",
  "实践智慧": "general_concept",
  "社会建构": "general_concept",
  "元认知": "abstract_concept",
  "存在主义": "abstract_concept",
  "现象学": "abstract_concept",
  "相关关系": "confusable_concept",
  "统计显著性": "confusable_concept",
  "因果推断": "confusable_concept",
  "模型复杂度": "mechanism_concept",
};

// English classification is intentionally deferred to the English refactor.
// Until then, English concepts fall back to the general concept framework.
const CONCEPT_TYPE_BY_TERM_EN: Record<string, ConceptQuestionTypeId> = {};

function normalizeTerm(value: string) {
  return value.trim().toLocaleLowerCase();
}

export function getConceptQuestionTypeId(term: string, language: Language): ConceptQuestionTypeId {
  const map = language === "en" ? CONCEPT_TYPE_BY_TERM_EN : CONCEPT_TYPE_BY_TERM_ZH;
  return map[normalizeTerm(term)] ?? "general_concept";
}

export function getConceptTypeMap(language: Language) {
  return language === "en" ? CONCEPT_TYPE_BY_TERM_EN : CONCEPT_TYPE_BY_TERM_ZH;
}
