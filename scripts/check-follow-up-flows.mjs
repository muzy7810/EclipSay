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
    question: "请说明你的表达训练产品解决了什么真实问题，以及用户为什么需要它。",
    answer: "它解决的是用户缺少低压力、高频率临场表达练习的问题。产品用随机问题和连续追问，让用户在几分钟内完成一轮接近真实场景的训练。",
  },
];

function nextAnswer(mode, question, round) {
  if (mode === "concept") {
    return `针对“${question}”，我会补充它的适用边界和一个生活例子。第 ${round} 轮里，我认为关键是比较真实可选方案，而不是比较不存在的选择。`;
  }
  if (mode === "defense") {
    return `针对“${question}”，我的依据是先用小规模用户测试验证需求，并记录完成率和复练率。第 ${round} 轮会把假设、证据和我负责的部分分别说明。`;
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
