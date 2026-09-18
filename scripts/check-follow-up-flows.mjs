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
];

function nextAnswer(mode, question, round) {
  if (mode === "concept") {
    return `针对“${question}”，我会补充它的适用边界和一个生活例子。第 ${round} 轮里，我认为关键是比较真实可选方案，而不是比较不存在的选择。`;
  }
  if (mode === "defense") {
    return `针对“${question}”，我会补充当时的背景、我采取的具体行动、对方反应和最终结果；第 ${round} 轮会重点说明我个人的判断和调整。`;
  }
  return `针对“${question}”，我认为需要结合具体阶段判断。第 ${round} 轮我补充一个例子：基础不足时优先学习，目标明确后再用实践检验。`;
}

for (const scenario of scenarios) {
  const turns = [{ question: scenario.question, answer: scenario.answer }];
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
    if (!response.ok || typeof result.question !== "string" || !result.question.trim()) {
      throw new Error(`${scenario.mode} 第 ${round} 次追问失败：${result.error || response.status}`);
    }

    const question = result.question.trim();
    if (seen.has(question)) throw new Error(`${scenario.mode} 出现重复追问：${question}`);
    seen.add(question);
    console.log(`[${scenario.mode} ${round}/${scenario.followUpCount}] ${question}`);
    turns.push({ question, answer: nextAnswer(scenario.mode, question, round) });
  }

  console.log(`[${scenario.mode}] PASS`);
}
