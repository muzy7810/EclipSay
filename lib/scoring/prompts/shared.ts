import type { PracticeMode } from "../../practice-session";
import type { Language } from "../../i18n";
import { getJsonTextInstruction } from "../../prompt-language";
import { SCORING_DIMENSIONS } from "../schema";

export const SCORING_SCALE = `
统一评分尺度（每个维度 25 分）：
- 0–12：明显未达到该维度要求，存在严重缺失、错误、混乱或多次未回应。
- 13–15：基本完成要求，但存在明显不足。
- 16–18：正常、合格，已经有清晰证据支持该维度表现。
- 19–21：表现明显较好，完成度、清晰度或深度较高。
- 22–23：表现非常成熟，只有少量可改进空间。
- 24–25：极为优秀，仅用于非常完整、准确且稳定的表现。

总分解释：0–39 明显未完成任务；40–59 有一定回答但问题较明显；60–69 基本完成；70–79 正常、合格且较完整；80–89 明显较好；90–95 非常成熟；96–100 极少数非常优秀表现。

评分时先判断用户是否完成当前任务，再判断完成质量。不要机械压低分数，也不要默认给高分。用户已经清晰完成任务时，应得到与实际表现相符的正常分数。90 分以上必须有明确证据，96–100 应非常少见。`;

export const DIFFICULTY_CALIBRATION = `
难度校准：用户输入中的 easy/简单、normal/普通、hard/困难都使用同一套评分标准，不创建不同量表。
- 题目难度不直接加分或减分。difficulty 只用于校准对深度、完整性和分析复杂度的合理预期；如果存在追问，再纳入追问应对。
- easy/简单：认知负担较低。高分回答仍应较完整，并有足以支撑任务的理由或解释；不能因为内容简单但没有明显错误就自动给高分。
- normal/普通：按照正常成年人或大学生表达水平评分，重点看是否完整完成任务、逻辑清楚并有一定深度。
- hard/困难：允许回答存在一定不完整，重点看是否抓住核心、合理拆解复杂问题、保持逻辑一致并应对高认知负荷下的追问；不能因为题目困难自动加分。
- 同等完成质量在不同难度下应获得合理、可解释的分数，而不是机械套用难度奖励或惩罚。`;

export const STABILITY_RULES = `
统一评分纪律：
1. 只依据本轮真实回答和提供的完整材料评分，不因回答长度、词汇高级或语言华丽而加分；如果存在追问，再把追问过程纳入判断。
2. 不要求用户采用固定模板；总分主要反映任务完成质量，而不是语言风格是否“高级”。
3. 重复同一观点、换句话重复原答案、答非所问、事实错误、逻辑矛盾和明显回避追问时应合理扣分。
4. 合理承认不确定、信息不足或修正先前观点不应自动扣分；关键是是否诚实、直接且保持逻辑。
5. 分数必须与文字反馈一致，同等级表现尽量稳定，不能出现反馈明显负面但分数很高的情况。
6. 反馈必须引用或明确指向用户真正说过的内容，优先指出 1–2 个最影响分数的问题，不罗列大量细枝末节。
7. 回答短不等于低分，回答长不等于高分；理由或例子的数量不是评分目标，是否足以完成当前任务才是关键。`;

export function buildJsonInstructions(mode: PracticeMode, language: Language) {
  const copy = getJsonTextInstruction(language);
  const dimensions = SCORING_DIMENSIONS[mode].map((item) => ({
    key: item.key,
    name: item.name,
    score: 18,
    maxScore: 25,
    diagnosis: copy.diagnosis,
    evidence: copy.evidence,
  }));
  return `
${copy.jsonOnly} 必须使用以下完全相同的数据结构：
${JSON.stringify({
    mode,
    totalScore: 72,
    dimensions,
    summaryTitle: copy.summaryTitle,
    summary: copy.summary,
    strength: copy.strength,
    mainProblem: copy.mainProblem,
    nextStep: copy.nextStep,
  }, null, 2)}

以上 72 分只用于展示 JSON 结构，不是默认分数或建议分数。硬性要求：
1. JSON 顶层字段必须且只能是 mode、totalScore、dimensions、summaryTitle、summary、strength、mainProblem、nextStep；不得添加 type、result、score 等包装字段。
2. dimensions 中每一项必须且只能包含 key、name、score、maxScore、diagnosis、evidence。
3. 四项 score 都必须是 0–25 的整数；maxScore 必须为 25；totalScore 必须严格等于四项 score 之和。
4. diagnosis 只能是一句话；evidence 只保留1—2句最关键的用户表现，不要复述整段回答。
5. summaryTitle 和 summary 必须简短清晰：先给结论，再给简短解释；不要堆叠多个问题。
6. strength 只有在用户确实表现出稳定优势时才填写，否则必须返回空字符串 ""。mainProblem 只保留一个最重要问题；nextStep 必须是具体、可执行的训练动作。
7. 所有字段都必须存在，不得省略 strength、summary 或任何其他字段。`;
}