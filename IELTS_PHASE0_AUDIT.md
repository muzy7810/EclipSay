# IELTS Speaking Phase 0 Audit and Phase 1 Plan

Updated: 2026-09-23
Repository: `C:\Users\老猫\Documents\Codex\2026-09-16\referenced-chatgpt-conversation-this-is-an\web`

## Current state

- The user authorized Phase 1 on 2026-09-23. The home entry, setup page, and session skeleton are now implemented; question selection and exam flow remain for later phases.

- IELTS remains in `PlannedPracticeMode` and `MODE_CATALOG`, English-only, default language `en`; its entry availability is now `available`.
- The home page enables the IELTS card and routes it to `/ielts/setup`; `isPracticeMode()` still excludes IELTS from ordinary practice.
- `PracticeMode`, `MODES`, `PracticeSession`, question generation, follow-up, scoring, and feedback currently support only `impromptu`, `concept`, `defense`, and `speech`.
- `app/page.tsx` branches IELTS to its own setup route before calling `requestGeneratedQuestion()` or `createSession()`.
- Current generic session data is stored in `sessionStorage` under `speakup-session`. Results use `speakup-score:{sessionId}`.
- The generic turn model has `question`, `answer`, `task`, and `deliveryObservation`, but no part/topic/cue-card metadata. Generic practice uses `round` and `followUpCount`, which cannot represent a full IELTS test.
- Audio recorder, WAV conversion, English Tencent ASR (`16k_en`), raw transcript, edited answer, timing, and delivery metrics are reusable in later phases.
- Ordinary scoring accepts only four modes, uses four dimensions totaling 100 points, and the Feedback page assumes that schema. IELTS scoring must remain a separate later pipeline.
- Follow-up API accepts only the four current modes and at most six turns. IELTS Part 3 examiner behavior is out of scope for Phase 1.
- Session persistence is browser `sessionStorage`; no database migration is required for a first IELTS session skeleton.

## Session direction

Use a discriminated IELTS-specific session alongside current sessions. Avoid adding a large set of optional IELTS fields to every ordinary `PracticeSession`.

Recommended initial shape:

```ts
type IeltsTrainingScope = "part1" | "part2" | "part3" | "full_mock";
type IeltsPart = 1 | 2 | 3;
type IeltsPhase = "setup" | "part1_question" | "part2_preparation" | "part2_answer" | "part3_question" | "complete";

interface IeltsPracticeSession {
  schemaVersion: 1;
  id: string;
  mode: "ielts";
  modeName: "IELTS Speaking";
  trainingLanguage: "en";
  language: "en"; // legacy language compatibility if required by shared code
  scope: IeltsTrainingScope;
  phase: IeltsPhase;
  currentPart: IeltsPart;
  currentQuestionIndex: number;
  turns: Array<{
    question: string;
    answer?: string;
    source: "question_bank" | "ai_follow_up";
    part: IeltsPart;
    topicId: string;
    questionId: string;
    questionIndex: number;
    cueCardId?: string;
    deliveryObservation?: DeliveryObservation;
  }>;
  questionSet: {
    part1TopicIds: string[];
    part2SetId?: string;
    part3QuestionIds: string[];
  };
  startedAt: string;
  retryOfSessionId?: string;
}
```

The existing ordinary session loader still recognizes only `MODES`. `lib/ielts/session.ts` has a dedicated validated loader for the same `speakup-session` key. A discriminated union remains an option once IELTS enters shared routing; Phase 1 keeps its helpers isolated and leaves unrelated API mode unions unchanged.

## Phase 1 implementation (entry and session skeleton)

Implemented after the user's instruction to begin Phase 1:

1. The IELTS home card is available and opens `/ielts/setup` directly. Training language is English-only.
2. The setup page offers Part 1, Part 2, Part 3, and Full Mock; it saves the selected scope and explicitly states that questions and answering are not yet available.
3. A versioned IELTS session is saved under `speakup-session` and loaded through a dedicated Zod-validated IELTS reader. Ordinary session loading remains unchanged.
4. IELTS does not call `/api/question`, generic follow-up, or ordinary scoring.
5. Existing uncommitted work was preserved. No reset, checkout, clean, commit, push, or deploy was performed.
6. TypeScript (`tsc --noEmit --incremental false`) passed. The local browser confirmed home entry, scope selection, saving, and persistence after refresh.

Changed files: `app/page.tsx`, `lib/practice-session.ts`, `lib/i18n.ts`, `app/ielts/setup/page.tsx`, and `lib/ielts/session.ts`.

## Later phases (do not implement in Phase 1)

1. Local structured IELTS question bank and selectors.
2. Part 1 multi-question, Part 2 Cue Card with 60-second preparation and up-to-2-minute answer, Part 3 questions linked to Part 2, single-Part and full mock progression.
3. Independent IELTS four-criterion Band scoring. Pronunciation must not be inferred from transcript alone; current ASR does not provide a validated IELTS pronunciation assessment.
4. Contextual Part 3 examiner follow-ups.
5. Retry and score comparison.
6. UI polish and full regression.

## Workspace safety

The workspace already contains uncommitted modifications and untracked project handoff files. They belong to the user. Inspect `git status` before editing, avoid overlapping unrelated changes, and do not use destructive Git commands.
