import { createServer } from "vite";

const server = await createServer({ configFile: false, root: process.cwd(), server: { middlewareMode: true } });
try {
  const { parseScoringText, validateScoringResult } = await server.ssrLoadModule("/lib/scoring/schema.ts");
  const valid = {
    mode: "impromptu",
    totalScore: 60,
    dimensions: [
      { key: "clarity", name: "观点明确度", score: 15, maxScore: 25, diagnosis: "核心立场出现较晚。", evidence: "主回答后半段才说明自己的判断，前两轮追问后立场才逐渐清楚。" },
      { key: "structure", name: "结构清晰度", score: 15, maxScore: 25, diagnosis: "基本顺序清楚，但衔接较弱。", evidence: "回答能按理由展开，但两个理由之间缺少过渡，听者需要自行连接。" },
      { key: "evidence", name: "论据充分度", score: 15, maxScore: 25, diagnosis: "例子有了，但因果关系没说透。", evidence: "用户提供了一个具体例子，但没有继续解释这个例子为什么能支持当前观点。" },
      { key: "task_completion", name: "任务完成度", score: 15, maxScore: 25, diagnosis: "完成了主题表达，但对场景和目标听众的适配有限。", evidence: "表达围绕主题展开，但没有明显调整信息密度和例子来回应目标听众。" },
    ],
    summaryTitle: "观点出现较晚，论证信息增量不足。",
    summary: "回答能够完成基本表达，但核心立场和论据展开仍不够稳定。",
    strength: "主回答能够围绕问题给出立场，没有明显偏离主题。",
    mainProblem: "论据展开不足，几轮回答重复了相近结论。",
    nextStep: "下一次每提出一个理由，都补充一个具体例子和一句因果解释。",
  };

  validateScoringResult(valid, "impromptu");
  validateScoringResult({ ...valid, strength: "" }, "impromptu");
  parseScoringText(`说明文字\n\`\`\`json\n${JSON.stringify(valid)}\n\`\`\``, "impromptu");

  const repaired = validateScoringResult({ ...valid, totalScore: 99 }, "impromptu");
  if (repaired.totalScore !== 60) throw new Error("总分没有安全修复。");

  validateScoringResult({ ...valid, type: "scoring_result" }, "impromptu");
  const { mode: _mode, ...withoutMode } = valid;
  validateScoringResult(withoutMode, "impromptu");

  const mustFail = [
    () => parseScoringText("not json", "impromptu"),
    () => validateScoringResult({ ...valid, summaryTitle: undefined }, "impromptu"),
    () => validateScoringResult({ ...valid, unexpected: true }, "impromptu"),
    () => validateScoringResult({ ...valid, dimensions: valid.dimensions.map((item, index) => index === 0 ? { ...item, score: 26 } : item) }, "impromptu"),
    () => validateScoringResult(valid, "concept"),
  ];
  for (const check of mustFail) {
    let failed = false;
    try { check(); } catch { failed = true; }
    if (!failed) throw new Error("非法评分结果没有被拒绝。");
  }
  const englishNames = ["Clarity", "Structure", "Evidence", "Task completion"];
  const normalizedEnglish = validateScoringResult({
    ...valid,
    dimensions: valid.dimensions.map((item, index) => ({ ...item, name: englishNames[index] })),
  }, "impromptu");
  if (normalizedEnglish.dimensions.some((item, index) => item.name !== valid.dimensions[index].name)) {
    throw new Error("英文维度名称没有被安全归一化。");
  }

  validateScoringResult({ result: valid }, "impromptu");
  validateScoringResult({ data: { result: valid } }, "impromptu");
  validateScoringResult({ data: [valid] }, "impromptu");
  console.log("[scoring validation] PASS");
} finally {
  await server.close();
}
