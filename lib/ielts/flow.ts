import type { IeltsPart, IeltsPracticeSession, IeltsTurn } from "./session";

// Existing product limits, shared by rendering, timers and flow tests.
const TIMING = {
  1: { preparationSeconds: 10, answerSeconds: 30 },
  2: { preparationSeconds: 60, answerSeconds: 120 },
  3: { preparationSeconds: 10, answerSeconds: 60 },
} as const;

export function getIeltsTiming(part: IeltsPart) { return TIMING[part]; }

export function advanceIeltsSession(session: IeltsPracticeSession, turns: IeltsTurn[]): IeltsPracticeSession {
  const index = session.currentQuestionIndex;
  if (session.phase === "complete" || !turns[index]?.answer?.trim()) throw new Error("Cannot advance an unanswered turn");
  const nextIndex = index + 1;
  const nextPart = turns[nextIndex]?.part;
  return {
    ...session, turns, currentQuestionIndex: nextIndex,
    currentPart: nextPart ?? turns[index].part,
    phase: nextPart === undefined ? "complete" : nextPart === 2 ? "part2_preparation" : nextPart === 3 ? "part3_question" : "part1_question",
  };
}
