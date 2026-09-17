import type { PracticeMode } from "../../practice-session";
import { SCORING_DIMENSIONS } from "../schema";

export const STABILITY_RULES = `
统一评分纪律：
1. 只依据本轮真实回答和完整追问过程，不因回答长、词汇高级或语言华丽而加分。
2. 15/25 代表基本达到要求；20 分以上必须有明显证据；23–25 只给非常成熟的表现。
3. 重复同一观点、换句话重复原答案、答非所问、事实错误、逻辑矛盾和回避追问都必须扣分。
4. 不默认用户表现良好，不机械给 80 分以上；同等级表现尽量保持稳定。
5. 分数必须与文字反馈一致，反馈必须引用或明确指向用户真正说过的内容。
6. 回答短不等于低分，回答长不等于高分。`;

export function buildJsonInstructions(mode: PracticeMode) {
  const dimensions = SCORING_DIMENSIONS[mode].map((item) => ({
    key: item.key,
    name: item.name,
    score: 15,
    maxScore: 25,
    feedback: "结合用户真实回答给出具体反馈。",
  }));
  return `
只输出一个合法 JSON 对象，不要输出 Markdown、代码围栏或解释性文字。必须使用以下完全相同的数据结构：
${JSON.stringify({
    mode,
    totalScore: 60,
    dimensions,
    strength: "结合用户真实回答指出本次最明确的优势。",
    mainProblem: "结合用户真实回答指出最需要改进的问题。",
    nextStep: "给出下一次可以直接执行的一个训练动作。",
    summary: "综合本轮主回答和全部追问，给出具体总结。",
  }, null, 2)}

硬性要求：四项 score 都必须是 0–25 的整数；maxScore 必须为 25；totalScore 必须严格等于四项 score 之和；所有字段都必须存在；不要增加字段。`;
}
