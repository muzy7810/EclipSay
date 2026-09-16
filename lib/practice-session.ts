export type PracticeMode = "random" | "opinion" | "scenario";
export type PracticeStage = "preparing" | "recording" | "thinking" | "complete";

export interface Turn { question: string; answer?: string; }
export interface PracticeSession {
  id: string; mode: PracticeMode; modeName: string; stage: PracticeStage;
  round: number; turns: Turn[]; startedAt: string;
}

export const MODES: Array<{ id: PracticeMode; name: string; description: string; recommended?: boolean }> = [
  { id: "random", name: "随机话题", description: "从生活、科技与社会议题中随机抽取", recommended: true },
  { id: "opinion", name: "观点表达", description: "围绕一个有讨论空间的问题形成观点" },
  { id: "scenario", name: "真实场景", description: "模拟面试、汇报或临时会议发言" },
];

const QUESTIONS: Record<PracticeMode, string[]> = {
  random: ["短视频让我们的生活变好了吗？", "如果一周只能工作四天，会发生什么？", "AI 会让人变得更聪明还是更懒？"],
  opinion: ["大学生应该把更多时间用于实习还是课堂学习？", "远程办公会成为未来工作的主流吗？", "一个好观点更需要逻辑还是故事？"],
  scenario: ["面试官问：为什么我们应该选择你？", "会议临时请你说明项目延期的原因和下一步计划。", "请用一分钟向同学介绍一个你最近学到的新知识。"],
};

const MOCK_ANSWERS = [
  "我认为这件事有两面性。它确实提高了效率，也让信息更容易获得，但如果缺少主动选择，人很容易被内容牵着走。关键不只是工具本身，而是我们怎么使用它。",
  "我觉得限制可以解决一部分问题，但很难从根本上改变习惯。更重要的是让用户意识到自己的使用目的，并且给他们更清楚的时间提醒和选择权。",
  "我会先说明自己的核心判断，再解释原因。如果平台和用户都承担一部分责任，既优化推荐机制，也建立个人使用边界，效果会比单一限制更持久。",
];

export function createSession(mode: PracticeMode): PracticeSession {
  const modeInfo = MODES.find((item) => item.id === mode) ?? MODES[0];
  const pool = QUESTIONS[mode];
  return {
    id: crypto.randomUUID(), mode, modeName: modeInfo.name, stage: "preparing", round: 0,
    turns: [{ question: pool[Math.floor(Math.random() * pool.length)] }], startedAt: new Date().toISOString(),
  };
}

export function mockAnswer(round: number) { return MOCK_ANSWERS[Math.min(round, MOCK_ANSWERS.length - 1)]; }

export function createFollowUp(session: PracticeSession): string {
  if (session.round === 0) return "你提到了“关键在于如何使用”。如果只允许提出一条具体改进措施，你会选择什么？";
  return "如果有人认为个人自律并不可靠，你会怎样回应，并进一步支持自己的观点？";
}

export function saveSession(session: PracticeSession) { window.sessionStorage.setItem("speakup-session", JSON.stringify(session)); }
export function loadSession(): PracticeSession | null {
  const value = window.sessionStorage.getItem("speakup-session");
  if (!value) return null;
  try { return JSON.parse(value) as PracticeSession; } catch { return null; }
}
