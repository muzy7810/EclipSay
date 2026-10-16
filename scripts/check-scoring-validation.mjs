import { createServer } from "vite";

const server = await createServer({ configFile: false, root: process.cwd(), server: { middlewareMode: true } });
try {
  const { parseScoringText, validateEvaluationResult, validateScoringResult } = await server.ssrLoadModule("/lib/scoring/schema.ts");
  const valid = {
    mode: "impromptu",
    totalScore: 60,
    dimensions: [
      { key: "topic_focus", name: "主题聚焦度", score: 15, maxScore: 25, diagnosis: "基本围绕主题，但中心信息有短暂摇摆。", evidence: "前半段能够回应主题，但中间转向了与主题关系较弱的内容。" },
      { key: "structure", name: "结构清晰度", score: 15, maxScore: 25, diagnosis: "基本顺序清楚，但衔接较弱。", evidence: "回答能按理由展开，但两个理由之间缺少过渡，听者需要自行连接。" },
      { key: "content", name: "内容充实度", score: 15, maxScore: 25, diagnosis: "有一个相关例子，但支撑仍偏薄。", evidence: "用户提供了一个具体例子，但没有继续解释这个例子为什么能支持核心信息。" },
      { key: "coherence", name: "表达连贯度", score: 15, maxScore: 25, diagnosis: "整体能理解，但局部衔接和重复较多。", evidence: "观点与理由之间缺少过渡，部分内容重复了前文说法。" },
    ],
    summaryTitle: "观点出现较晚，论证信息增量不足。",
    summary: "回答能够完成基本表达，但核心立场和论据展开仍不够稳定。",
    strength: "主回答能够围绕问题给出立场，没有明显偏离主题。",
    mainProblem: "论据展开不足，几轮回答重复了相近结论。",
    mainIssueEvidence: "回答中多次用相近说法重复结论，但没有继续补充理由或例子。",
    nextStep: "下一次每提出一个理由，都补充一个具体例子和一句因果解释。",
    frameworkDiagnosis: {
      frameworkId: "prep",
      frameworkName: "PREP",
      summary: "用户体现了观点和例子，但理由展开较弱。",
      steps: [
        { label: "P", name: "明确观点", status: "used", evidence: "开头直接说明了自己的立场。", suggestion: "" },
        { label: "R", name: "解释理由", status: "partial", evidence: "只给出了一个较笼统的原因。", suggestion: "补充原因与结论之间的因果联系。" },
        { label: "E", name: "具体例子", status: "used", evidence: "用一个具体场景支持了观点。", suggestion: "" },
        { label: "P", name: "收束观点", status: "missing", evidence: "结尾没有重新回到核心观点。", suggestion: "最后用一句话重申核心判断。" },
      ],
      nextUse: "下一次先用一句话明确观点，再展开一个关键理由和一个具体例子，最后完成总结。",
    },
  };

  validateScoringResult(valid, "impromptu");
  const wrappedLegacy = validateEvaluationResult(valid, "impromptu");
  if (wrappedLegacy.schemaVersion !== 2 || wrappedLegacy.deliveryPerformance.status !== "unavailable") throw new Error("旧评分没有正确包装。");
  validateEvaluationResult({
    schemaVersion: 2,
    contentPerformance: valid,
    deliveryPerformance: { status: "unavailable" },
  }, "impromptu");
  const { getScoringPrompt } = await server.ssrLoadModule("/lib/scoring/prompts/index.ts");
  for (const mode of ["impromptu", "concept", "defense", "speech"]) {
    const prompt = getScoringPrompt(mode, "zh");
    if (!prompt.includes("推荐框架仅作为作答前的思考辅助")) throw new Error(`${mode} 缺少框架解耦原则。`);
    if (prompt.includes("frameworkDiagnosis 独立") || prompt.includes("按输入提供的参考框架步骤逐项判断")) throw new Error(`${mode} 仍在要求框架诊断。`);
  }
  validateScoringResult({ ...valid, strength: "" }, "impromptu");
  const normalizedEvidence = validateScoringResult({ ...valid, mainIssueEvidence: undefined, main_issue_evidence: "回答中缺少具体支撑。" }, "impromptu");
  if (normalizedEvidence.mainIssueEvidence !== "回答中缺少具体支撑。") throw new Error("主要问题证据没有正确归一化。");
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
    () => validateScoringResult({ ...valid, frameworkDiagnosis: { ...valid.frameworkDiagnosis, steps: [{ ...valid.frameworkDiagnosis.steps[0], status: "unknown" }] } }, "impromptu"),
  ];
  for (const check of mustFail) {
    let failed = false;
    try { check(); } catch { failed = true; }
    if (!failed) throw new Error("非法评分结果没有被拒绝。");
  }
  const englishNames = ["Topic focus", "Structure", "Content", "Coherence"];
  const normalizedEnglish = validateScoringResult({
    ...valid,
    dimensions: valid.dimensions.map((item, index) => ({ ...item, name: englishNames[index] })),
  }, "impromptu");
  if (normalizedEnglish.dimensions.some((item, index) => item.name !== valid.dimensions[index].name)) {
    throw new Error("英文维度名称没有被安全归一化。");
  }

  const { frameworkDiagnosis: _frameworkDiagnosis, ...baseWithoutFramework } = valid;
  const speech = {
    ...baseWithoutFramework,
    mode: "speech",
    dimensions: [
      { key: "task_completion", name: "任务完成度", score: 15, maxScore: 25, diagnosis: "基本完成演讲任务。", evidence: "回答围绕任务给出了明确核心信息，但目标推进仍可加强。" },
      { key: "structure_progression", name: "结构与推进", score: 15, maxScore: 25, diagnosis: "结构基本可辨认。", evidence: "开头提出主题，主体有所展开，但结尾收束较弱。" },
      { key: "audience_purpose", name: "听众与目标意识", score: 15, maxScore: 25, diagnosis: "能够关注听众。", evidence: "内容提到了听众关心的问题，但与行动目标的连接仍不充分。" },
      { key: "content_response", name: "内容与回应质量", score: 15, maxScore: 25, diagnosis: "内容基本有效。", evidence: "给出了相关理由并回应追问，但缺少更具体的例子。" },
    ],
  };
  validateScoringResult(speech, "speech");

  validateScoringResult({ result: valid }, "impromptu");
  validateScoringResult({ data: { result: valid } }, "impromptu");
  validateScoringResult({ data: [valid] }, "impromptu");
  // Real release smoke exposed repeated extra dimension keys. The retry must
  // carry its validation error, while invalid scores/fields remain rejected.
  const { scoreConversation } = await server.ssrLoadModule("/lib/scoring/scoring-service.ts");
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.DEEPSEEK_API_KEY;
  process.env.DEEPSEEK_API_KEY = "test-only-not-a-real-key";
  const requests = [];
  const modelResult = {
    contentPerformance: baseWithoutFramework,
    deliveryAnalysis: { fillerCount: 0, fillerWords: [], repetitionCount: 0, selfCorrectionCount: 0, feedback: "本轮没有明显的填充或无意义重复。" },
  };
  const extraKey = { ...modelResult, contentPerformance: { ...baseWithoutFramework, dimensions: valid.dimensions.map((d, i) => i === 2 ? { ...d, dependencies: [] } : d) } };
  try {
    globalThis.fetch = async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json({ choices: [{ message: { content: JSON.stringify(requests.length === 1 ? extraKey : modelResult) } }] });
    };
    const input = { mode: "impromptu", difficulty: "普通", trainingLanguage: "en", feedbackLanguage: "zh", turns: [{ question: "Where do you study?", answer: "I prefer studying at a library because it is quiet." }] };
    const repairedResult = await scoreConversation(input);
    if (requests.length !== 2 || repairedResult.contentPerformance.totalScore !== 60) throw new Error("结构纠错重试改变了分数或次数。");
    const repair = requests[1].messages.at(-1);
    if (repair.role !== "user" || !repair.content.includes("unrecognized_keys") || !repair.content.includes("dependencies")) throw new Error("结构重试未提供真实校验错误。");
    if (requests[1].messages.at(-2).role !== "assistant") throw new Error("结构重试缺少待修正的原始 JSON。");
    requests.length = 0;
    globalThis.fetch = async (_url, init) => {
      requests.push(JSON.parse(init.body));
      return Response.json({ choices: [{ message: { content: JSON.stringify(extraKey) } }] });
    };
    let rejected = false;
    try { await scoreConversation(input); } catch (error) { rejected = error.status === 502; }
    if (!rejected || requests.length !== 2) throw new Error("连续非法结果必须仍然失败，且不能无限重试。");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalKey === undefined) delete process.env.DEEPSEEK_API_KEY;
    else process.env.DEEPSEEK_API_KEY = originalKey;
  }
  console.log("[scoring validation] PASS");
} finally {
  await server.close();
}
