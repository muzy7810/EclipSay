"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BookOpenText, BrainCircuit, Check, FileAudio, LoaderCircle, Mic, RotateCcw, ShieldCheck, Shuffle, Square, Star, TimerReset, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAudioRecorder } from "@/hooks/use-audio-recorder";
import { useSpeechTranscription } from "@/hooks/use-speech-transcription";
import { useLanguage } from "@/components/language-provider";
import { getDifficultyCopy, getModeCopy, getUi } from "@/lib/i18n";
import { getFramework, getFrameworkCopy, getQuestionType, type FrameworkId } from "@/lib/frameworks";
import { createFollowUp, getModeConfig, loadSession, replaceMainQuestion, requestGeneratedQuestion, saveSession, type PracticeSession } from "@/lib/practice-session";

type ViewStage = "loading" | "preparing" | "recording" | "transcribing" | "recorded" | "thinking" | "ai-error";

export default function PracticePage() {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [stage, setStage] = useState<ViewStage>("loading");
  const [seconds, setSeconds] = useState(30);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingWarning, setRecordingWarning] = useState("");
  const [aiError, setAiError] = useState("");
  const [isChangingQuestion, setIsChangingQuestion] = useState(false);
  const [isStoppingRecording, setIsStoppingRecording] = useState(false);
  const [selectedFrameworkChoice, setSelectedFrameworkChoice] = useState<{ key: string; frameworkId: FrameworkId } | null>(null);
  const { language } = useLanguage();
  const trainingLanguage = session?.language === "en" ? "en" : language;
  const t = getUi(trainingLanguage);
  const recordingStartPendingRef = useRef(false);
  const automaticStartAttemptedRef = useRef(false);
  const changeQuestionPendingRef = useRef(false);
  const stopRecordingPendingRef = useRef(false);
  const { audioBlob, audioUrl, errorMessage, microphoneState, start, stop, reset } = useAudioRecorder(trainingLanguage);
  const {
    errorMessage: transcriptionError,
    isSupported: transcriptionSupported,
    reset: resetTranscription,
    setTranscript,
    statusMessage: transcriptionStatus,
    transcribe,
    transcript,
  } = useSpeechTranscription(trainingLanguage);
  const modeConfig = getModeConfig(session?.mode ?? "impromptu");
  const modeCopy = session ? getModeCopy(session.mode, trainingLanguage) : getModeCopy("impromptu", trainingLanguage);
  const framework = modeCopy.framework;
  const currentLearningTurn = session?.turns[session.turns.length - 1];
  const currentTask = currentLearningTurn?.task;
  const learningKey = `${session?.id ?? ""}:${currentLearningTurn?.question ?? ""}`;
  const questionType = currentLearningTurn?.questionTypeId ? getQuestionType(currentLearningTurn.questionTypeId) : undefined;
  const questionTypeName = trainingLanguage === "zh" ? questionType?.copy.zh.name : undefined;
  const recommendedFrameworkId = currentLearningTurn?.recommendedFrameworkId;
  const persistedFrameworkId = currentLearningTurn?.selectedFrameworkId;
  const activeFrameworkId = selectedFrameworkChoice?.key === learningKey
    ? selectedFrameworkChoice.frameworkId
    : persistedFrameworkId ?? recommendedFrameworkId;
  const recommendedFramework = recommendedFrameworkId ? getFramework(recommendedFrameworkId) : undefined;
  const recommendedFrameworkCopy = recommendedFramework ? getFrameworkCopy(recommendedFramework, trainingLanguage) : undefined;
  const activeFramework = activeFrameworkId ? getFramework(activeFrameworkId) : undefined;
  const activeFrameworkCopy = activeFramework ? getFrameworkCopy(activeFramework, trainingLanguage) : undefined;
  const alternativeFrameworks = (currentLearningTurn?.alternativeFrameworkIds ?? []).flatMap((id) => {
    const item = getFramework(id);
    const copy = getFrameworkCopy(item, trainingLanguage);
    return copy ? [{ framework: item, copy }] : [];
  }).slice(0, 2);
  const difficultyCopy = getDifficultyCopy(session?.difficulty ?? "普通", trainingLanguage);

  useEffect(() => {
    const current = loadSession();
    if (!current) { window.location.href = "/"; return; }
    setSession(current);
    setSeconds(getModeConfig(current.mode).preparationSeconds);
    automaticStartAttemptedRef.current = false;
    setStage("preparing");
  }, []);

  const beginRecording = useCallback(async () => {
    if (recordingStartPendingRef.current) return;
    recordingStartPendingRef.current = true;
    setRecordingSeconds(0);
    setRecordingWarning("");
    try {
      const started = await start();
      if (started) {
        setStage("recording");
      }
    } finally {
      recordingStartPendingRef.current = false;
    }
  }, [start]);

  useEffect(() => {
    if (stage !== "preparing") return;
    const isFollowUp = (session?.round ?? 0) > 0;
    if (!isFollowUp && modeConfig.preparationType !== "timed") return;
    if (seconds <= 0) {
      if (!automaticStartAttemptedRef.current) {
        automaticStartAttemptedRef.current = true;
        void beginRecording();
      }
      return;
    }
    const timer = window.setTimeout(() => setSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [stage, seconds, beginRecording, modeConfig.preparationType, session?.round]);

  useEffect(() => {
    if (stage !== "recording") return;
    const timer = window.setInterval(() => setRecordingSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  const currentTurn = session?.turns[session.turns.length - 1];
  const currentQuestion = currentTurn?.question ?? "";
  const totalRounds = (session?.followUpCount ?? modeConfig.followUpCount) + 1;
  const openingLabel = session?.mode === "concept" ? t.practice.openingConcept : session?.mode === "defense" ? t.practice.openingInterview : t.practice.openingMain;
  const roundLabel = session?.round === 0 ? openingLabel : t.practice.followUpLabel(session?.round ?? 1);
  const progress = (((session?.round ?? 0) + (stage === "thinking" ? .7 : .25)) / totalRounds) * 100;

  async function stopRecording() {
    if (stopRecordingPendingRef.current) return;
    stopRecordingPendingRef.current = true;
    setIsStoppingRecording(true);
    try {
      setStage("transcribing");
      const recording = await stop().catch(() => null);
      if (!recording?.size) {
        setRecordingWarning(t.practice.noRecording);
        setStage("recorded");
        return;
      }
      await transcribe(recording, recordingSeconds * 1000);
      setStage("recorded");
    } finally {
      stopRecordingPendingRef.current = false;
      setIsStoppingRecording(false);
    }
  }

  async function retryTranscription() {
    if (!audioBlob?.size) return;
    setStage("transcribing");
    await transcribe(audioBlob, recordingSeconds * 1000);
    setStage("recorded");
  }

  async function recordAgain() {
    reset();
    resetTranscription();
    await beginRecording();
  }

  async function changeMainQuestion() {
    if (!session || session.round !== 0 || changeQuestionPendingRef.current) return;
    changeQuestionPendingRef.current = true;
    setIsChangingQuestion(true);
    try {
      const generated = await requestGeneratedQuestion(session.mode, trainingLanguage, session.difficulty).catch((error) => {
        if (process.env.NODE_ENV === "development") console.error("question_regeneration_fallback", error);
        return undefined;
      });
      const next = replaceMainQuestion(session, generated);
      saveSession(next);
      setSession(next);
      setSeconds(modeConfig.preparationSeconds);
      automaticStartAttemptedRef.current = false;
    } finally {
      changeQuestionPendingRef.current = false;
      setIsChangingQuestion(false);
    }
  }

  async function continueAfterAnswer(answered: PracticeSession, currentRound: number, useFallback = false) {
    if (currentRound >= answered.followUpCount) {
      saveSession({ ...answered, stage: "complete" });
      window.location.assign("/feedback");
      return;
    }

    let nextQuestion = createFollowUp(answered);
    let source: "ai" | "fallback" = "fallback";
    const shouldUseAi = !useFallback;
    if (shouldUseAi) {
      try {
        const response = await fetch("/api/follow-up", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: answered.mode,
            difficulty: answered.difficulty,
            language: trainingLanguage,
            turns: answered.turns.map((turn) => ({ question: turn.question, answer: turn.answer })),
          }),
        });
        const result = await response.json() as { question?: string; error?: string };
        if (!response.ok || !result.question) throw new Error(result.error || t.practice.followUpError);
        nextQuestion = result.question;
        source = "ai";
      } catch (error) {
        setAiError(error instanceof Error ? error.message : t.practice.followUpError);
        setSession(answered);
        setStage("ai-error");
        return;
      }
    }

    const next: PracticeSession = {
      ...answered,
      round: currentRound + 1,
      stage: "preparing",
      turns: [...answered.turns, { question: nextQuestion, source }],
    };
    saveSession(next);
    setSession(next);
    setSeconds(modeConfig.followUpPreparationSeconds);
    automaticStartAttemptedRef.current = false;
    setStage("preparing");
  }

  function selectFramework(frameworkId: FrameworkId) {
    if (!session) return;
    setSelectedFrameworkChoice({ key: learningKey, frameworkId });
    const next: PracticeSession = {
      ...session,
      turns: session.turns.map((turn, index) => index === session.turns.length - 1
        ? { ...turn, selectedFrameworkId: frameworkId }
        : turn),
    };
    saveSession(next);
    setSession(next);
  }

  async function confirmAnswer() {
    if (!session) return;
    const recognizedAnswer = transcript.trim();
    if (!recognizedAnswer) return;
    reset();
    resetTranscription();
    setStage("thinking");
    const currentRound = session.round;
    const answered: PracticeSession = {
      ...session,
      turns: session.turns.map((turn, index) => index === session.turns.length - 1 ? { ...turn, answer: recognizedAnswer } : turn),
    };
    saveSession(answered);
    setSession(answered);
    await continueAfterAnswer(answered, currentRound);
  }

  const displayTime = useMemo(() => `${String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:${String(recordingSeconds % 60).padStart(2, "0")}`, [recordingSeconds]);
  if (!session || stage === "loading") return <main className="grid min-h-screen place-items-center text-sm text-slate-500">{t.practice.loading}</main>;

  return (
    <main className="min-h-screen px-5 py-5 sm:px-8 sm:py-7">
      <div className="mx-auto flex min-h-[calc(100vh-2.5rem)] max-w-5xl flex-col">
        <header className="flex items-center justify-between gap-4">
          <Button variant="ghost" className="-ml-3 rounded-xl text-slate-400 hover:text-slate-700" onClick={() => window.location.href = "/"}><ArrowLeft />{t.practice.exit}</Button>
          <div className="flex items-center gap-3"><span className="hidden text-sm font-medium text-slate-400 sm:block">{modeCopy.name}</span><span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-500">{t.practice.round(session.round + 1, totalRounds)}</span></div>
        </header>
        <div className="mt-5 h-1 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${Math.max(8, progress)}%` }} /></div>

        <section className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[920px] text-center">
            <div className="mb-6 inline-flex items-center gap-2.5 text-sm">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
                {session.round === 0 ? <BrainCircuit className="size-4 text-slate-400" /> : <WandSparkles className="size-4 text-slate-400" />}{session.round > 0 && currentTurn?.source === "ai" ? t.practice.aiFollowUp : roundLabel}
              </span>
              {session.round === 0 && <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/8 px-2.5 py-1 text-xs font-semibold text-primary">
                {t.practice.difficultyBadge(difficultyCopy.label)}
                <span className="flex gap-0.5" aria-label={t.practice.starLabel(difficultyCopy.stars)}>
                  {Array.from({ length: difficultyCopy.stars }, (_, index) => <Star key={index} className="size-3 fill-current" />)}
                </span>
              </span>}
              {session.round === 0 && questionTypeName && <span className="rounded-full border border-primary/15 bg-white px-2.5 py-1 text-xs font-semibold text-primary">{questionTypeName}</span>}
            </div>
            {session.round === 0 && !currentTask && currentTurn?.context && <div className="mx-auto mb-5 max-w-2xl rounded-2xl border border-primary/10 bg-primary/5 px-5 py-3 text-sm leading-6 text-primary">{currentTurn.context}</div>}
            <h1 className="mx-auto max-w-[900px] text-balance text-[clamp(2.25rem,4.2vw,3rem)] font-bold leading-[1.22] tracking-[-0.035em] text-slate-950">{currentQuestion}</h1>
            {stage === "preparing" && session.round === 0 && currentTask && <div className="mx-auto mt-5 max-w-2xl rounded-2xl border border-primary/10 bg-primary/5 px-5 py-4 text-left">
              <div className="grid gap-3">
                <div>
                  <p className="text-xs font-semibold text-primary">表达场景</p>
                  <p className="mt-1 text-sm leading-6 text-slate-700">{currentTask.scenario}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-primary">目标听众</p>
                  <p className="mt-1 text-sm leading-6 text-slate-700">{currentTask.audience}</p>
                </div>
                <div>
                  <p className="text-xs font-semibold text-primary">表达目标</p>
                  <p className="mt-1 text-sm leading-6 text-slate-700">{currentTask.objective}</p>
                </div>
              </div>
            </div>}

            {stage === "preparing" && <div className="mt-12 flex flex-col">
              <div className="order-1">
              {session.round === 0 && modeConfig.preparationType === "research" ? <div className="mx-auto max-w-xl rounded-3xl border border-primary/10 bg-white p-6 sm:p-7">
                <BookOpenText className="mx-auto size-9 text-primary" />
                <p className="mt-4 font-semibold text-slate-950">{t.practice.conceptPrepTitle}</p>
                <p className="mt-2 text-sm leading-6 text-slate-500">{t.practice.conceptPrepBody}</p>
              </div> : <div className="mx-auto grid size-32 place-items-center rounded-full border-[5px] border-primary/10 bg-white">
                <div><div className="text-[2rem] font-semibold tabular-nums tracking-[-0.035em] text-primary">00:{String(seconds).padStart(2, "0")}</div><div className="mt-1 text-xs font-medium text-slate-400">{t.practice.preparationTime}</div></div>
              </div>}
              </div>
              <div className="order-2 mt-6">
              {session.round === 0 && trainingLanguage === "zh" && questionTypeName && activeFrameworkCopy ? <div className="mx-auto max-w-2xl rounded-3xl border border-slate-200 bg-white p-5 text-left sm:p-6">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[.12em] text-primary">{activeFrameworkId === recommendedFrameworkId ? "推荐表达框架" : "当前使用框架"}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    <p className="text-lg font-semibold text-slate-950">{activeFrameworkCopy.name}</p>
                    {activeFrameworkId === recommendedFrameworkId ? <span className="rounded-full bg-primary/8 px-2.5 py-1 text-[11px] font-semibold text-primary">推荐</span> : <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">已选择</span>}
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">{activeFrameworkCopy.fullName}</p>
                </div>
                <p className="mt-4 text-sm leading-6 text-slate-500">{activeFrameworkCopy.description}</p>
                <ol className="mt-5 space-y-3">
                  {activeFrameworkCopy.steps.map((step) => (
                    <li key={`${step.label}-${step.name}`} className="flex gap-3">
                      <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary/8 text-xs font-semibold text-primary">{step.label}</span>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold text-slate-900">{step.name}</span>
                        <span className="mt-1 block text-sm leading-6 text-slate-500">{step.instruction}</span>
                      </span>
                    </li>
                  ))}
                </ol>

                {recommendedFrameworkCopy || alternativeFrameworks.length > 0 ? <div className="mt-5 border-t border-slate-100 pt-4">
                  <p className="text-xs font-semibold text-slate-700">选择表达框架</p>
                  <div className="mt-3 grid gap-2 sm:grid-cols-3">
                    {recommendedFrameworkId && recommendedFrameworkCopy ? <button type="button" onClick={() => selectFramework(recommendedFrameworkId)} aria-pressed={activeFrameworkId === recommendedFrameworkId} className={`rounded-2xl border p-3 text-left transition ${activeFrameworkId === recommendedFrameworkId ? "border-primary/40 bg-primary/5" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"}`}>
                      <span className="block text-xs font-semibold text-primary">推荐</span>
                      <span className="mt-1 block text-sm font-semibold text-slate-900">{recommendedFrameworkCopy.name}</span>
                      <span className="mt-1 block text-xs leading-5 text-slate-500">{recommendedFrameworkCopy.description}</span>
                      <span className="mt-2 block text-[11px] font-medium text-primary">点击查看并使用</span>
                    </button> : null}
                    {alternativeFrameworks.map(({ framework: item, copy }) => (
                      <button key={item.id} type="button" onClick={() => selectFramework(item.id)} aria-pressed={activeFrameworkId === item.id} className={`rounded-2xl border p-3 text-left transition ${activeFrameworkId === item.id ? "border-primary/40 bg-primary/5" : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"}`}>
                        <span className="block text-xs font-semibold text-slate-400">备选</span>
                        <span className="mt-1 block text-sm font-semibold text-slate-900">{copy.name}</span>
                        <span className="mt-1 block text-xs leading-5 text-slate-500">{copy.description}</span>
                        <span className="mt-2 block text-[11px] font-medium text-primary">点击查看并使用</span>
                      </button>
                    ))}
                  </div>
                </div> : null}
              </div> : session.round === 0 && framework ? <div className="mx-auto max-w-xl rounded-3xl border border-slate-200 bg-white p-5 text-left sm:p-6">
                <p className="text-sm font-semibold text-slate-900">{framework.title}</p>
                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {framework.steps.map((step, index) => (
                    <span key={step} className="inline-flex items-center gap-2">
                      <span className="rounded-full bg-primary/8 px-3 py-1.5 text-sm font-medium text-primary">{step}</span>
                      {index < framework.steps.length - 1 ? <span aria-hidden className="text-sm text-slate-300">→</span> : null}
                    </span>
                  ))}
                </div>
              </div> : null}
              </div>
              {session.round > 0 && <p className="order-3 mt-7 text-sm text-slate-400">{session.mode === "concept" ? t.practice.prepareFollowUp : session.mode === "defense" ? t.practice.interviewFollowUpHint : t.practice.genericFollowUpHint}</p>}
              <div className="order-4 mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button onClick={beginRecording} disabled={microphoneState === "requesting"} size="lg" className="h-12 rounded-xl bg-primary px-7 text-base font-semibold text-primary-foreground shadow-[var(--shadow-primary-button)] hover:bg-primary/90"><Mic />{microphoneState === "requesting" ? t.practice.requestingPermission : session.round === 0 ? modeCopy.answerLabel : t.practice.answerFollowUp}</Button>
                {session.round === 0 && <Button onClick={() => void changeMainQuestion()} disabled={isChangingQuestion} variant="ghost" size="lg" className="h-12 rounded-xl px-5 text-slate-400 hover:bg-transparent hover:text-slate-700"><Shuffle />{session.mode === "concept" ? t.practice.changeConcept : session.mode === "defense" ? t.practice.changeInterview : t.practice.changeQuestion}</Button>}
              </div>
              {errorMessage && <div className="order-5 mx-auto mt-4 max-w-md rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm leading-6 text-amber-900">{errorMessage}</div>}
            </div>}

            {stage === "recording" && <div className="mt-12">
              <div className="relative mx-auto grid size-36 place-items-center rounded-full bg-primary text-primary-foreground shadow-[var(--shadow-primary-button)]"><span className="absolute inset-0 animate-ping rounded-full bg-primary/20" /><Mic className="relative size-10" /></div>
              <div className="mt-7 text-3xl font-semibold tabular-nums tracking-[-0.04em] text-slate-950">{displayTime}</div>
              <p className="mt-2 text-sm text-slate-500">{t.practice.recording}</p>
              <Button onClick={stopRecording} disabled={isStoppingRecording} size="lg" className="mt-6 h-12 rounded-xl bg-slate-950 px-7 text-white hover:bg-slate-800"><Square className="fill-current" />{t.practice.endAnswer}</Button>
            </div>}

            {stage === "transcribing" && <div className="mt-12">
              <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-white shadow-[0_22px_60px_rgba(31,42,84,.14)]"><LoaderCircle className="size-10 animate-spin text-primary" /></div>
              <p className="mt-6 text-base font-semibold text-slate-950">{t.practice.transcribing}</p>
              <p className="mt-2 text-sm text-slate-500">{transcriptionStatus || t.practice.transcribingFallback}</p>
            </div>}

            {stage === "recorded" && <div className="mt-12">
              <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-emerald-50 shadow-[0_22px_60px_rgba(16,185,129,.14)]"><ShieldCheck className="size-10 text-emerald-600" /></div>
              <p className="mt-6 text-lg font-semibold text-slate-950">{audioUrl ? t.practice.recordedWithAudio : t.practice.recordedWithoutAudio} · {displayTime}</p>
              <p className="mt-2 text-sm text-slate-500">{audioUrl ? t.practice.recordedHintWithAudio : t.practice.recordedHintWithoutAudio}</p>
              <div className="mx-auto mt-6 max-w-2xl rounded-3xl border border-slate-200 bg-white p-5 text-left shadow-[0_18px_55px_rgba(31,42,84,.08)] sm:p-6">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><FileAudio className="size-4 text-primary" />{t.practice.audioReview}</div>
                {audioUrl && <audio className="mt-4 w-full" controls preload="metadata" src={audioUrl}>{t.practice.audioUnsupported}</audio>}
                {!audioUrl && recordingWarning && <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">{recordingWarning}</p>}
                <label htmlFor="transcript" className="mt-6 block text-sm font-semibold text-slate-900">{t.practice.transcriptLabel}</label>
                <textarea id="transcript" value={transcript} onChange={(event) => setTranscript(event.target.value)} placeholder={transcriptionSupported ? t.practice.transcriptPlaceholder : t.practice.transcriptManualPlaceholder} className="mt-3 min-h-32 w-full resize-y rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base leading-7 text-slate-800 outline-none transition focus:border-primary/50 focus:bg-white focus:ring-4 focus:ring-primary/10" />
                {transcriptionError && <p className="mt-3 text-sm leading-6 text-amber-700">{transcriptionError}</p>}
                <p className="mt-3 text-xs leading-5 text-slate-400">{t.practice.recordingNotice}</p>
              </div>
              <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
                <Button onClick={recordAgain} variant="outline" size="lg" className="h-12 rounded-xl border-slate-200 px-6"><RotateCcw />{t.practice.recordAgain}</Button>
                {transcriptionError && audioBlob?.size ? <Button onClick={retryTranscription} variant="outline" size="lg" className="h-12 rounded-xl border-slate-200 px-6"><WandSparkles />{t.practice.retryRecognition}</Button> : null}
                <Button onClick={confirmAnswer} disabled={!transcript.trim()} size="lg" className="h-12 rounded-xl bg-primary px-7 text-primary-foreground hover:bg-primary/90"><Check />{t.practice.confirmContinue}</Button>
              </div>
              <p className="mt-4 text-xs text-slate-400">{transcript.trim() ? session.round < session.followUpCount ? t.practice.confirmHint : t.practice.saveAnswerHint : t.practice.recordOrEditHint}</p>
            </div>}

            {stage === "thinking" && <div className="mt-12">
              <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-white shadow-[0_22px_60px_rgba(31,42,84,.14)]">{session.round >= session.followUpCount ? <Check className="size-10 text-primary" /> : <TimerReset className="size-10 animate-pulse text-primary" />}</div>
              <p className="mt-6 text-base font-semibold text-slate-950">{session.round >= session.followUpCount ? t.practice.feedbackNow : session.mode === "defense" ? t.practice.interviewNext : t.practice.generatingFollowUp}</p>
              <p className="mt-2 text-sm text-slate-500">{session.round < session.followUpCount ? t.practice.readingConversation : t.practice.pleaseWait}</p>
            </div>}

            {stage === "ai-error" && <div className="mt-12">
              <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-amber-50 shadow-[0_22px_60px_rgba(245,158,11,.14)]"><TimerReset className="size-10 text-amber-600" /></div>
              <p className="mt-6 text-base font-semibold text-slate-950">{t.practice.aiErrorTitle}</p>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">{aiError}</p>
              <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
                <Button onClick={() => { setAiError(""); setStage("thinking"); void continueAfterAnswer(session, session.round); }} size="lg" className="h-12 rounded-xl bg-primary px-7 text-primary-foreground hover:bg-primary/90">{t.practice.regenerate}</Button>
                <Button onClick={() => { setAiError(""); setStage("thinking"); void continueAfterAnswer(session, session.round, true); }} variant="outline" size="lg" className="h-12 rounded-xl border-slate-200 px-6">{t.practice.useFallback}</Button>
              </div>
            </div>}
          </div>
        </section>
      </div>
    </main>
  );
}
