import { archiveGuestSnapshot } from "@/lib/guest-history";
import { z } from "zod";
import { createQuestionSelection } from "./questions";

export const IELTS_SCORING_ANSWER_LIMIT = 5000;
export const IELTS_SESSION_STORAGE_KEY = "speakup-session";

const partSchema = z.union([z.literal(1), z.literal(2), z.literal(3)]);
const trainingScopeSchema = z.enum(["part1", "part2", "part3", "full_mock"]);
const phaseSchema = z.enum(["setup", "part1_question", "part2_preparation", "part2_answer", "part3_question", "complete"]);

const deliveryObservationSchema = z.object({
  rawTranscript: z.string(),
  recordingDurationMs: z.number().finite().nonnegative(),
  asrAudioDurationMs: z.number().finite().nonnegative().optional(),
  timing: z.object({
    source: z.enum(["none", "sentence", "word"]),
    segments: z.array(z.object({
      text: z.string(),
      startMs: z.number().finite().nonnegative(),
      endMs: z.number().finite().nonnegative(),
    })).optional(),
  }).optional(),
});

const ieltsTurnSchema = z.object({
  question: z.string(),
  answer: z.string().optional(),
  source: z.enum(["question_bank", "ai_follow_up"]),
  part: partSchema,
  topicId: z.string(),
  questionId: z.string(),
  questionIndex: z.number().int().nonnegative(),
  cueCardId: z.string().optional(),
  deliveryObservation: deliveryObservationSchema.optional(),
  soe: z.object({
    durationSeconds: z.number().positive(),
    segments: z.array(z.object({
      durationSeconds: z.number().positive(),
      pronAccuracy: z.number().nullable(),
      pronFluency: z.number().nullable(),
      suggestedScore: z.number().nullable(),
      words: z.array(z.object({ word: z.string(), pronAccuracy: z.number().nullable(), pronFluency: z.number().nullable() })),
    })).min(1),
  }).optional(),
});

const ieltsSessionSchema = z.object({
  schemaVersion: z.literal(1),
  id: z.string().min(1),
  mode: z.literal("ielts"),
  modeName: z.literal("IELTS Speaking"),
  trainingLanguage: z.literal("en"),
  language: z.literal("en"),
  scope: trainingScopeSchema,
  phase: phaseSchema,
  currentPart: partSchema,
  currentQuestionIndex: z.number().int().nonnegative(),
  turns: z.array(ieltsTurnSchema),
  questionSet: z.object({
    part1TopicIds: z.array(z.string()),
    part2SetId: z.string().optional(),
    part3QuestionIds: z.array(z.string()),
  }),
  startedAt: z.string().datetime(),
  retryOfSessionId: z.string().optional(),
});

export type IeltsPart = z.infer<typeof partSchema>;
export type IeltsTrainingScope = z.infer<typeof trainingScopeSchema>;
export type IeltsPhase = z.infer<typeof phaseSchema>;
export type IeltsTurn = z.infer<typeof ieltsTurnSchema>;
export type IeltsPracticeSession = z.infer<typeof ieltsSessionSchema>;

export function createIeltsSession(scope: IeltsTrainingScope): IeltsPracticeSession {
  const selection = createQuestionSelection(scope);
  const currentPart = selection.turns[0].part;
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    mode: "ielts",
    modeName: "IELTS Speaking",
    trainingLanguage: "en",
    language: "en",
    scope,
    phase: currentPart === 2 ? "part2_preparation" : currentPart === 3 ? "part3_question" : "part1_question",
    currentPart,
    currentQuestionIndex: 0,
    turns: selection.turns,
    questionSet: selection.questionSet,
    startedAt: new Date().toISOString(),
  };
}

export function saveIeltsSession(session: IeltsPracticeSession): void {
  const validated = ieltsSessionSchema.parse(session);
  window.sessionStorage.setItem(IELTS_SESSION_STORAGE_KEY, JSON.stringify(validated));
  archiveGuestSnapshot(validated);
}

export function loadIeltsSession(): IeltsPracticeSession | null {
  try {
    const stored = window.sessionStorage.getItem(IELTS_SESSION_STORAGE_KEY);
    if (!stored) return null;
    const result = ieltsSessionSchema.safeParse(JSON.parse(stored));
    if (!result.success) return null;
    const session = result.data;
    if (!session.turns.length || session.currentQuestionIndex > session.turns.length) return null;
    if (session.phase === "complete") {
      if (session.currentQuestionIndex !== session.turns.length || session.turns.some((turn) => !turn.answer?.trim())) return null;
    } else if (!session.turns[session.currentQuestionIndex] || session.turns.slice(0, session.currentQuestionIndex).some((turn) => !turn.answer?.trim())) return null;
    return session;
  } catch {
    return null;
  }
}
