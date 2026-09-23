import type { Language } from "./i18n";

export function getQuestionLanguageInstruction(language: Language) {
  if (language === "en") {
    return "Training language: English. Generate the question directly in natural, idiomatic English that is suitable for spoken English practice. Do not generate in Chinese first and then translate.";
  }
  return "训练语言：中文。请直接生成自然、地道、适合中文口语表达的中文问题，不要先写英文再翻译。";
}

export function getFollowUpLanguageInstruction(language: Language) {
  if (language === "en") {
    return "Always ask the follow-up question in English, using natural spoken English. Do not switch to Chinese.";
  }
  return "始终使用中文生成追问，使用自然的中文口语表达，不要切换成英文。";
}

export function getScoringLanguageInstruction(language: Language) {
  if (language === "en") {
    return "Write all feedback text in natural, idiomatic English. Do not translate or rewrite the user's original answers, the main question, or the follow-up questions. Only the AI feedback strings should be in English.";
  }
  return "请用自然、地道的中文撰写所有点评文本。不要翻译或改写用户的原始回答、主问题和追问内容，只把 AI 点评文字写成中文。";
}

export function getJsonTextInstruction(language: Language) {
  if (language === "en") {
    return {
      summaryTitle: "One concise sentence summarizing the overall performance.",
      summary: "One to two short sentences explaining the summary. Do not write a long paragraph.",
      strength: "Summarize a clear strength in one to two sentences, or return an empty string when there is no stable strength.",
      mainProblem: "State only the single most important area to improve, with one to two sentences.",
      mainIssueEvidence: "Quote or point to the actual evidence in the user's answer that directly supports the main problem. Use an empty string only when no valid evidence exists; never invent evidence.",
      nextStep: "Give one concrete, actionable step for the next practice.",
      diagnosis: "Give a one-sentence conclusion for this dimension.",
      evidence: "Reference the user's actual answer in one to two short sentences.",
      jsonOnly: "Return only one valid JSON object. Do not include Markdown, code fences, or explanations.",
      hardRule: "Scores and dimension keys must not change when localizing feedback.",
    };
  }
  return {
    summaryTitle: "用一句简洁的话总结本次整体表现。",
    summary: "用1—2句话简短解释结论，不要写成长段落。",
    strength: "用1—2句话概括一个明确优势；没有稳定优势时返回空字符串。",
    mainProblem: "只指出最需要改进的一个问题，并用1—2句话解释。",
    mainIssueEvidence: "引用或明确指向用户回答中最能支持该主要问题的真实证据；没有有效证据时返回空字符串，不得虚构。",
    nextStep: "给出下一题可以马上执行的一个具体训练动作。",
    diagnosis: "用一句话给出该维度最核心的结论。",
    evidence: "用1—2句话引用用户实际回答中的证据。",
    jsonOnly: "只输出一个合法 JSON 对象，不要输出 Markdown、代码围栏或解释性文字。",
    hardRule: "本地化点评时不得改变分数和维度 key。",
  };
}