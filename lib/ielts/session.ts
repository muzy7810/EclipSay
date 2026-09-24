import { z } from "zod";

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
  const currentPart = scope === "part2" ? 2 : scope === "part3" ? 3 : 1;
  return {
    schemaVersion: 1,
    id: crypto.randomUUID(),
    mode: "ielts",
    modeName: "IELTS Speaking",
    trainingLanguage: "en",
    language: "en",
    scope,
    phase: "setup",
    currentPart,
    currentQuestionIndex: 0,
    turns: [],
    questionSet: { part1TopicIds: [], part3QuestionIds: [] },
    startedAt: new Date().toISOString(),
  };
}

export function saveIeltsSession(session: IeltsPracticeSession): void {
  const validated = ieltsSessionSchema.parse(session);
  window.sessionStorage.setItem(IELTS_SESSION_STORAGE_KEY, JSON.stringify(validated));
}

export function loadIeltsSession(): IeltsPracticeSession | null {
  try {
    const stored = window.sessionStorage.getItem(IELTS_SESSION_STORAGE_KEY);
    if (!stored) return null;
    const result = ieltsSessionSchema.safeParse(JSON.parse(stored));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
