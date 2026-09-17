import { createServer } from "vite";

const server = await createServer({ configFile: false, root: process.cwd(), server: { middlewareMode: true } });
try {
  const { parseScoringText, validateScoringResult } = await server.ssrLoadModule("/lib/scoring/schema.ts");
  const valid = {
    mode: "impromptu",
    totalScore: 60,
    dimensions: [
      { key: "clarity", name: "观点明确度", score: 15, maxScore: 25, feedback: "能够回应主问题，但核心立场出现得比较晚。" },
      { key: "structure", name: "结构清晰度", score: 15, maxScore: 25, feedback: "回答存在基本顺序，但两个理由之间衔接较弱。" },
      { key: "evidence", name: "论据充分度", score: 15, maxScore: 25, feedback: "提供了一个例子，但没有继续解释因果关系。" },
      { key: "followup", name: "追问应对能力", score: 15, maxScore: 25, feedback: "能够回答追问，但新增信息仍然比较有限。" },
    ],
    strength: "主回答能够围绕问题给出立场，没有明显偏离主题。",
    mainProblem: "论据展开不足，几轮回答重复了相近结论。",
    nextStep: "下一次每提出一个理由，都补充一个具体例子和一句因果解释。",
    summary: "本轮表达基本完成任务，但结构和论据仍停留在合格水平，需要提高信息增量。",
  };

  validateScoringResult(valid, "impromptu");
  parseScoringText(`说明文字\n\`\`\`json\n${JSON.stringify(valid)}\n\`\`\``, "impromptu");

  const repaired = validateScoringResult({ ...valid, totalScore: 99 }, "impromptu");
  if (repaired.totalScore !== 60) throw new Error("总分没有安全修复。");

  const mustFail = [
    () => parseScoringText("not json", "impromptu"),
    () => validateScoringResult({ ...valid, summary: undefined }, "impromptu"),
    () => validateScoringResult({ ...valid, dimensions: valid.dimensions.map((item, index) => index === 0 ? { ...item, score: 26 } : item) }, "impromptu"),
    () => validateScoringResult(valid, "concept"),
  ];
  for (const check of mustFail) {
    let failed = false;
    try { check(); } catch { failed = true; }
    if (!failed) throw new Error("非法评分结果没有被拒绝。");
  }
  console.log("[scoring validation] PASS");
} finally {
  await server.close();
}
