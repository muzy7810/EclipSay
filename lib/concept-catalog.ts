import type { QuestionDifficulty } from "./practice-session";

export interface AuditedConcept {
  name: string;
  category: string;
  internalDifficulty?: QuestionDifficulty;
}

// Curated terms only. The internal difficulty keeps legacy session fields working;
// concept selection and the user-facing practice page do not use it as a level.
const CATALOG: Array<[string, string]> = [
  ["经济学", "机会成本；沉没成本；边际效用；外部性；公共物品；比较优势；价格弹性；信息不对称"],
  ["商业", "规模经济；网络效应；双边市场；长尾效应；品牌定位；客户终身价值；转换成本；价值主张"],
  ["管理", "委托代理问题；目标管理；RACI 矩阵；心理安全感；决策矩阵；关键路径法；PDCA 循环；组织惯性"],
  ["心理学", "确认偏误；损失厌恶；锚定效应；认知失调；自我效能感；旁观者效应；从众效应；光环效应"],
  ["传播学", "议程设置；传播框架；沉默的螺旋；两级传播；使用与满足理论；选择性接触；第三人效果；拟态环境"],
  ["社会学", "社会资本；社会角色；参照群体；社会分层；标签理论；社会规范；集体行动困境；破窗理论"],
  ["计算机科学", "缓存机制；负载均衡；端到端加密；容错机制；版本控制；事件驱动架构；技术债；零信任架构"],
  ["人工智能", "监督学习；过拟合；迁移学习；强化学习；检索增强生成；模型幻觉；注意力机制；模型蒸馏"],
  ["认知科学", "工作记忆；元认知；认知负荷；间隔效应；遗忘曲线；双重编码；提取练习；图式理论"],
  ["互联网与产品", "最小可行产品；A/B 测试；用户画像；产品市场契合；漏斗分析；北极星指标；用户留存；冷启动"],
  ["统计学", "抽样偏差；置信区间；假设检验；回归分析；相关系数；中心极限定理；贝叶斯推断；辛普森悖论"],
  ["生命科学", "自然选择；基因表达；细胞分化；免疫记忆；生态位；食物网；抗生素耐药性；共生关系"],
  ["能源", "能量密度；储能系统；需求响应；峰谷电价；电网调峰；碳捕集与封存；能源效率；分布式发电"],
  ["物理学", "熵增定律；惯性定律；能量守恒；电磁感应；多普勒效应；波粒二象性；共振现象；热传导"],
  ["公共政策", "政策试点；成本效益分析；监管沙盒；碳排放交易；累进税制；普惠服务；公地悲剧；政策评估"],
];

export const AUDITED_CONCEPTS_ZH: AuditedConcept[] = CATALOG.flatMap(([category, names]) =>
  names.split("；").map((name) => ({
    name,
    category,
  })),
);
