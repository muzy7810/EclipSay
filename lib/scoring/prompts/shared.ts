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

export const BASIC_SCORING_SCALE = `
基础表达模式统一评分锚点（即兴表达、概念解释，每个维度 25 分）：

先确定档位，再在档内选择具体整数分。

- 0–5：未形成。默认参考 3 分。只有完全没有有效内容、严重偏题或关键要求完全缺失时使用。
- 6–10：明显薄弱。默认参考 8 分。存在可辨认内容，但关键部分明显不足。
- 11–15：基本完成。默认参考 13 分。达到了基本要求，但清楚存在多处不足。
- 16–20：清晰、稳定。默认参考 18 分。完成度较好，只有少量问题。
- 21–25：成熟、有力。默认参考 23 分。表现完整、具体、稳定且有明显质量。

档内评分稳定规则：
1. 原则上优先使用档位中部附近的分数。
2. 只有存在明确、可观察、可引用的证据时，才向该档上沿或下沿移动。
3. 不要因为没有明显错误就自动给高档，也不要因为回答短就自动给低档。
4. 每个维度先定档，再定分，最后检查四项之间是否自洽。

总分规则：
- totalScore 必须始终严格等于四个维度 score 的直接相加。
- 评分一致性检查可以促使你重新审视四维分数，但不得在相加之后用外部规则修改总分。`;

export const DIFFICULTY_CALIBRATION = `
难度校准：用户输入中的 easy/简单、normal/普通、hard/困难都使用同一套评分标准，不创建不同量表。
- 题目难度不直接加分或减分。difficulty 只用于校准对深度、完整性、分析复杂度和追问应对的合理预期。
- easy/简单：认知负担较低。高分回答仍应较完整，并有足以支撑任务的理由或解释；不能因为内容简单但没有明显错误就自动给高分。
- normal/普通：按照正常成年人或大学生表达水平评分，重点看是否完整完成任务、逻辑清楚并有一定深度。
- hard/困难：允许回答存在一定不完整，重点看是否抓住核心、合理拆解复杂问题、保持逻辑一致并应对高认知负荷下的追问；不能因为题目困难自动加分。
- 同等完成质量在不同难度下应获得合理、可解释的分数，而不是机械套用难度奖励或惩罚。`;

export const BASIC_DIFFICULTY_CALIBRATION = `
基础模式难度校准：
- easy/简单、normal/普通、hard/困难使用同一套评分标准，不创建不同量表。
- 难度只用于校准对内容深度、完整性和分析复杂度的合理预期，不直接加减分。
- 简单题不自动得高分；困难题不自动获得加分。
- 即兴表达和概念解释当前都是单轮训练，不评价“追问应对能力”；不要因为缺少追问而扣分。
- 同等表达质量在不同难度下应获得可解释、稳定的分数。`;

export const STABILITY_RULES = `
统一评分纪律：
1. 只依据本轮真实回答和完整追问过程，不因回答长度、词汇高级或语言华丽而加分。
2. 不要求用户采用固定模板；总分主要反映任务完成质量，而不是语言风格是否“高级”。
3. 重复同一观点、换句话重复原答案、答非所问、事实错误、逻辑矛盾和明显回避追问时应合理扣分。
4. 合理承认不确定、信息不足或修正先前观点不应自动扣分；关键是是否诚实、直接且保持逻辑。
5. 分数必须与文字反馈一致，同等级表现尽量稳定，不能出现反馈明显负面但分数很高的情况。
6. 反馈必须引用或明确指向用户真正说过的内容，优先指出 1–2 个最影响分数的问题，不罗列大量细枝末节。
7. 回答短不等于低分，回答长不等于高分；理由或例子的数量不是评分目标，是否足以完成当前任务才是关键。`;

export const BASIC_STABILITY_RULES = `
基础模式评分纪律：

1. 只依据用户本轮真实回答评分。回答短不等于低分，回答长不等于高分。
2. 不因语言华丽、词汇高级或使用了某个表达框架而加分。
3. 参考框架不是正式评分维度。即使没有使用系统推荐的参考框架，只要用户实际表达清晰、内容充分、逻辑连贯，就不得因此降低任何四维分数。
4. 先按每个维度的档位锚点评分，再做一致性检查。总分永远等于四项直接相加，不得在相加后人为封顶或改分。
5. 评分一致性检查（用于重新审视四维，而不是修改总分）：
   - 如果主题聚焦度极低，但其他三个维度都异常高，重新检查内容是否真正服务于给定主题；
   - 如果完全偏题，即使偏题内容本身组织良好，也要判断“内容充实度”是否真正服务于给定主题；
   - 如果内容充实度极低，但总分异常高，重新检查结构清晰度和表达连贯度是否被过度评分；
   - 如果结构清晰度和表达连贯度都极低，但总分仍明显偏高，重新检查四维是否自洽；
   - 一致性检查只能促使你重新审视各维度本身，绝不能最后用一个外部规则硬改总分。
6. 维度归因，避免重复扣分：
   - 跑题主要影响主题聚焦度；
   - 没有例子主要影响内容充实度（概念模式影响例子恰当度）；
   - 结构跳跃主要影响结构清晰度；
   - 前后矛盾主要影响表达连贯度；
   - “结构漂亮但内容空”：结构可以较高，内容必须较低；
   - “内容丰富但结构混乱”：内容可以较高，结构和连贯必须较低；
   - 同一个问题不要在所有维度重复重罚。
7. 反馈必须引用或明确指向用户真正说过的内容，优先指出 1–2 个最关键问题。`;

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
  const contentPerformance = {
    mode,
    totalScore: 72,
    dimensions,
    summaryTitle: copy.summaryTitle,
    summary: copy.summary,
    strength: copy.strength,
    mainProblem: copy.mainProblem,
    mainIssueEvidence: copy.mainIssueEvidence,
    nextStep: copy.nextStep,
  };
  const sample = {
    contentPerformance,
    deliveryAnalysis: {
      fillerCount: 2,
      fillerWords: [{ word: "然后", count: 2 }],
      repetitionCount: 1,
      selfCorrectionCount: 0,
      feedback: "整体语速由系统客观计算；表达中有少量占位性连接词，下一轮可先确定下一句结构再开口。",
    },
  };
  return `
${copy.jsonOnly} 必须使用以下完全相同的数据结构：
${JSON.stringify(sample, null, 2)}

以上 72 分只用于展示 JSON 结构，不是默认分数或建议分数。硬性要求：
1. JSON 顶层字段必须且只能包含 contentPerformance、deliveryAnalysis。contentPerformance 必须且只能包含 mode、totalScore、dimensions、summaryTitle、summary、strength、mainProblem、mainIssueEvidence、nextStep。所有模式都不得包含 frameworkDiagnosis 或任何框架完成度字段。
2. dimensions 中每一项必须且只能包含 key、name、score、maxScore、diagnosis、evidence。
3. 四项 score 都必须是 0–25 的整数；maxScore 必须为 25；totalScore 必须严格等于四项 score 之和。
4. diagnosis 只能是一句话；evidence 只保留1—2句最关键的用户表现，不要复述整段回答。引用用户原话时必须保持原语言原样，不得翻译、改写或概括。
5. summaryTitle 和 summary 必须简短清晰：先给结论，再给简短解释；不要堆叠多个问题。
6. strength 只有在用户确实表现出稳定优势时才填写，否则必须返回空字符串 ""。mainProblem 只保留一个最重要问题；mainIssueEvidence 必须只引用或明确指向与该问题直接对应的用户真实表达，引用用户原话时必须保持原语言原样，不得翻译或改写；不得使用最低分维度或其他无关内容代替；没有有效证据时返回空字符串 ""，不得虚构。nextStep 必须是具体、可执行的训练动作。
7. 推荐框架仅作为作答前的思考辅助，不属于评分标准。评分只评价最终表达本身是否清晰、完整、有逻辑、有说服力，不得检查用户是否严格遵循推荐框架，也不得输出框架诊断。
8. 所有字段都必须存在，不得省略 strength、summary、mainIssueEvidence 或 deliveryAnalysis 中的字段；当文字字段无有效内容时，按对应说明返回空字符串 ""。
9. deliveryAnalysis 只做语义判断：根据输入提供的候选及上下文，区分功能性连接词与真实填充词，判断无意义重复和自我修正，并生成一段简短建议。不得重新计算或猜测录音时长、语速、停顿次数或任何客观指标。
10. fillerCount 只能统计被判断为真实 filler/hesitation 的候选；fillerWords 按表达及确认次数汇总。repetitionCount 只统计无意义重复，不把正常强调、排比或必要复述算作重复。`;
}
