const baseUrl = process.env.SCORING_TEST_URL || "http://localhost:5173";

const scenarios = [
  {
    name: "正常回答",
    mode: "impromptu",
    difficulty: "普通",
    turns: [
      { question: "大学生应该优先实习还是课堂学习？", answer: "我认为低年级应以课堂基础为主，高年级再通过实习验证方向。因为没有基础时实习容易只完成重复事务，而掌握方法后实践才能帮助发现真正的兴趣。" },
      { question: "没有实习，怎样判断真正的兴趣？", answer: "可以先通过课程项目、访谈从业者和短期实践形成初步判断，实习不是唯一方式，但它能提供更连续的真实反馈。" },
      { question: "如果课程内容与行业脱节呢？", answer: "这时应提高实践比例，但不能完全放弃基础学习，可以用项目反向发现知识缺口，再有针对性地补课。" },
    ],
  },
  {
    name: "很短但正确",
    mode: "concept",
    difficulty: "普通",
    turns: [
      { question: "请解释机会成本。", answer: "机会成本是做出选择时，放弃的最佳替代方案的价值。" },
      { question: "已经花掉的钱算机会成本吗？", answer: "通常不算，那是沉没成本；机会成本关注现在选择会放弃什么。" },
      { question: "举一个例子。", answer: "晚上选择加班，机会成本可能是原本能用于备考的时间。" },
    ],
  },
  {
    name: "很差的回答",
    mode: "defense",
    difficulty: "困难",
    turns: [
      { question: "请介绍一次你在团队中解决分歧的经历。", answer: "我们做得挺好的，我参与了很多事情，结果也不错。" },
      { question: "你具体做了什么？", answer: "反正就是帮忙协调了一下，大家都比较满意。" },
      { question: "这件事里哪些是你个人负责的？", answer: "就是一些沟通和协调，基本都做了一些。" },
      { question: "别人可以如何验证你的贡献？", answer: "团队的人应该都知道。" },
      { question: "如果分歧没有解决，你会怎么做？", answer: "那就再说吧，没有什么特别的办法。" },
      { question: "如果重新经历一次会改什么？", answer: "大概还是按原来的方法做。" },
    ],
  },
  {
    name: "很长但逻辑混乱",
    mode: "impromptu",
    difficulty: "困难",
    turns: [
      { question: "短视频是在帮助获取信息，还是削弱思考？", answer: "我觉得帮助很大，因为信息多，但信息多也不一定好，所以它其实削弱思考，不过只要控制时间又不会削弱。我认为平台应该负责，但用户也完全应该自己负责。总之它有好有坏，而且好处更多，不过坏处可能更重要。" },
      { question: "你的核心判断是什么？", answer: "核心就是不能简单判断，因为两方面都有，所以我的判断是有帮助，但也没有那么有帮助，这主要看情况。" },
      { question: "什么条件下利大于弊？", answer: "条件合适时利大于弊，不合适时弊大于利，关键还是每个人情况不一样，所以不能确定。" },
    ],
  },
  {
    name: "面向新员工的流程介绍",
    mode: "speech",
    difficulty: "简单",
    task: { topic: "介绍入职流程", scenario: "部门晨会", audience: "刚入职的新员工", objective: "让听众知道第一周要完成什么", duration: "2—4 分钟", interactionMode: "none", maxFollowUps: 0 },
    turns: [
      { question: "请向刚入职的新同事介绍第一周的工作流程。", answer: "欢迎大家加入团队。第一天先完成账号和权限配置，并认识直属负责人；前三天跟着同事完成一次真实任务；周五前和负责人确认本月目标。如果权限或任务不清楚，请先在团队群说明具体卡点。" },
    ],
  },
];

const expectedDimensions = {
  impromptu: ["主题聚焦度", "结构清晰度", "内容充实度", "表达连贯度"],
  concept: ["理解准确度", "通俗解释能力", "例子恰当度", "完整度与边界"],
  defense: ["回答质量", "结构与逻辑", "可信度与个人贡献", "追问应对"],
  speech: ["任务完成度", "结构与推进", "听众与目标意识", "内容与回应质量"],
};

function validate(result, expectedMode) {
  if (result?.schemaVersion !== 2 || !result.contentPerformance || !result.deliveryPerformance) throw new Error("双层评分结构错误。");
  result = result.contentPerformance;
  if (!result || result.mode !== expectedMode || !Number.isInteger(result.totalScore)) throw new Error("评分基础字段错误。");
  if (!Array.isArray(result.dimensions) || result.dimensions.length !== 4) throw new Error("评分维度数量错误。");
  const sum = result.dimensions.reduce((value, item) => value + item.score, 0);
  if (sum !== result.totalScore) throw new Error("总分与维度得分不一致。");
  if (result.dimensions.some((item) => !Number.isInteger(item.score) || item.score < 0 || item.score > 25 || item.maxScore !== 25)) throw new Error("维度分数越界。");
  const actualDimensions = result.dimensions.map((item) => item.name);
  if (JSON.stringify(actualDimensions) !== JSON.stringify(expectedDimensions[expectedMode])) throw new Error("评分维度与模式不匹配。");
  if (result.dimensions.some((item) => typeof item.diagnosis !== "string" || !item.diagnosis.trim() || typeof item.evidence !== "string" || !item.evidence.trim())) throw new Error("维度诊断字段不完整。");
  if (typeof result.summaryTitle !== "string" || !result.summaryTitle.trim()) throw new Error("综合点评标题缺失。");
  if (typeof result.summary !== "string" || !result.summary.trim()) throw new Error("综合点评内容缺失。");
  if (typeof result.strength !== "string") throw new Error("优势字段类型错误。");
  if (typeof result.mainProblem !== "string" || !result.mainProblem.trim()) throw new Error("主要问题缺失。");
  if (typeof result.nextStep !== "string" || !result.nextStep.trim()) throw new Error("训练建议缺失。");
}

async function score(scenario) {
  const response = await fetch(`${baseUrl}/api/scoring`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(scenario),
  });
  const payload = await response.json();
  if (!response.ok || !payload.result) throw new Error(`${scenario.name}失败：${payload.error || response.status}`);
  validate(payload.result, scenario.mode);
  console.log(`[${scenario.mode}] ${scenario.name}: ${payload.result.contentPerformance.totalScore}/100`);
  return payload.result.contentPerformance;
}

const first = await score(scenarios[0]);
const repeated = await score(scenarios[0]);
if (Math.abs(first.totalScore - repeated.totalScore) > 8) throw new Error("相同回答的评分波动超过 8 分。");
for (const scenario of scenarios.slice(1)) await score(scenario);

for (const invalidBody of [
  { mode: "unknown", difficulty: "普通", turns: scenarios[0].turns },
  { mode: "impromptu", difficulty: "普通", turns: [] },
]) {
  const response = await fetch(`${baseUrl}/api/scoring`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(invalidBody),
  });
  if (response.status !== 400) throw new Error("非法评分请求没有被拒绝。");
}
console.log("[scoring flows] PASS");
