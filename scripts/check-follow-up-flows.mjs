const baseUrl = process.env.FOLLOW_UP_TEST_URL || "http://localhost:5173";

const scenarios = [
  {
    mode: "impromptu",
    difficulty: "普通",
    followUpCount: 2,
    question: "你认为大学生应该把更多时间用于实习，还是用于课堂学习？",
    answer: "我认为两者需要平衡，但低年级应该以课堂基础为主，高年级再通过实习验证自己真正感兴趣的方向。",
  },
  {
    mode: "concept",
    difficulty: "普通",
    followUpCount: 2,
    question: "请用自己的话解释什么是机会成本。",
    answer: "机会成本是做出一个选择时，放弃的其他选项中价值最高的那个。例如周末选择兼职，机会成本可能是原本可以用于备考的时间。",
  },
  {
    mode: "defense",
    difficulty: "困难",
    followUpCount: 5,
    question: "请介绍一次你在团队中解决分歧的经历。",
    answer: "在一次课程小组作业中，我和另一位成员对任务分配有不同意见。我先分别了解双方顾虑，提出先做小范围验证，最后大家同意按这个方案推进。",
  },
  {
    mode: "speech",
    difficulty: "普通",
    followUpCount: 2,
    question: "请向新员工介绍入职后的工作流程，让他们知道第一周应该完成什么。",
    context: "你正在新员工入职会上发言，听众是刚加入公司的新员工。",
    topic: "入职流程介绍",
    audience: "刚加入公司的新员工",
    objective: "让新员工理解第一周的工作流程和求助方式",
    interactionMode: "qa",
    maxFollowUps: 2,
    answer: "欢迎大家加入。第一周请先完成账号开通和安全培训，然后与直属负责人确认本月目标；遇到问题可以先查看知识库，再联系导师。",
  },
  {
    mode: "speech",
    difficulty: "普通",
    followUpCount: 1,
    question: "请向一线员工介绍公司即将推广的 AI 办公工具。",
    context: "公司全员大会，正在说明 AI 工具推广计划。",
    topic: "AI 办公工具推广",
    audience: "需要实际使用工具并承担日常任务的一线员工",
    objective: "让员工愿意开始使用 AI 工具提高效率",
    interactionMode: "qa",
    maxFollowUps: 2,
    answer: "这套工具可以自动整理会议纪要、生成周报初稿，让大家减少重复工作。部门下个月会把使用率纳入效率评估。",
  },
  {
    mode: "speech",
    difficulty: "困难",
    followUpCount: 1,
    question: "请向社区工作人员介绍新的居民诉求智能分类系统。",
    context: "街道组织的系统上线说明会。",
    topic: "居民诉求智能分类系统",
    audience: "负责受理、转派并承担投诉处理责任的社区工作人员",
    objective: "推动社区工作人员采用新系统",
    interactionMode: "qa",
    maxFollowUps: 2,
    answer: "系统会自动识别居民诉求类型并分派给对应人员，紧急事项也会自动标记，可以缩短处理时间。",
  },
];

function nextAnswer(mode, question, round) {
  if (mode === "concept") {
    return `针对“${question}”，我会补充它的适用边界和一个生活例子。第 ${round} 轮里，我认为关键是比较真实可选方案，而不是比较不存在的选择。`;
  }
  if (mode === "defense") {
    return `针对“${question}”，我会补充当时的背景、我采取的具体行动、对方反应和最终结果；第 ${round} 轮会重点说明我个人的判断和调整。`;
  }
  if (mode === "speech") {
    return `关于“${question}”，我会直接补充新员工最需要知道的具体步骤、负责人和获取帮助的方式。`;
  }
  return `针对“${question}”，我认为需要结合具体阶段判断。第 ${round} 轮我补充一个例子：基础不足时优先学习，目标明确后再用实践检验。`;
}

for (const scenario of scenarios) {
  const turns = [{ question: scenario.question, answer: scenario.answer, context: scenario.context, topic: scenario.topic, audience: scenario.audience, objective: scenario.objective, interactionMode: scenario.interactionMode, maxFollowUps: scenario.maxFollowUps }];
  const seen = new Set();

  for (let round = 1; round <= scenario.followUpCount; round += 1) {
    const response = await fetch(`${baseUrl}/api/follow-up`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: scenario.mode,
        difficulty: scenario.difficulty,
        turns,
      }),
    });
    const result = await response.json();
    if (!response.ok) {
      throw new Error(`${scenario.mode} 第 ${round} 次追问失败：${result.error || response.status}`);
    }
    if (scenario.mode === "speech" && result.shouldAsk === false) {
      console.log(`[speech ${round}/${scenario.followUpCount}] Gate ended interaction`);
      break;
    }
    if (typeof result.question !== "string" || !result.question.trim()) throw new Error(`${scenario.mode} 没有返回有效追问。`);

    const question = result.question.trim();
    if (seen.has(question)) throw new Error(`${scenario.mode} 出现重复追问：${question}`);
    if (scenario.mode === "speech" && /(教练|训练模式|评分|作为听众|问题类型)/i.test(question)) throw new Error(`speech 出现元话语：${question}`);
    if (scenario.mode === "speech" && !/[？?]$/.test(question)) throw new Error(`speech 输出不像现场问题：${question}`);
    seen.add(question);
    console.log(`[${scenario.mode} ${round}/${scenario.followUpCount}] ${question}`);
    turns.push({ question, answer: nextAnswer(scenario.mode, question, round) });
  }

  console.log(`[${scenario.mode}] PASS`);
}
