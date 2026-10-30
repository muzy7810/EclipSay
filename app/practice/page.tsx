"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BrainCircuit, Check, Clock3, FileAudio, LoaderCircle, Mic, RotateCcw, ShieldCheck, Shuffle, Square, Target, TimerReset, UserRound, UsersRound, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DifficultyBadge, TrainingInfoCard, TrainingPreparation, TrainingPromptTitle } from "@/components/training/presentation";
import { useAudioRecorder } from "@/hooks/use-audio-recorder";
import { useSpeechTranscription } from "@/hooks/use-speech-transcription";
import { usePracticeOperation } from "@/hooks/use-practice-operation";
import { getDifficultyCopy, getModeCopy, getUi } from "@/lib/i18n";
import { getFramework } from "@/lib/frameworks";
import { getBasicFrameworkCopy } from "@/lib/frameworks/basic-english";
import { createFollowUp, getModeConfig, loadSession, replaceMainQuestion, requestGeneratedQuestion, saveSession, type PracticeSession } from "@/lib/practice-session";
import { paidOperationKey } from "@/lib/paid-operation";

import { openTraining, saveTrainingAnswer, completeTraining, nextSavedInterviewQuestion } from "@/lib/training-client";

type ViewStage = "loading" | "preparing" | "recording" | "transcribing" | "recorded" | "thinking" | "ai-error";

export default function PracticePage() {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [stage, setStage] = useState<ViewStage>("loading");
  const [seconds, setSeconds] = useState(30);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  const [recordingWarning, setRecordingWarning] = useState("");
  const [aiError, setAiError] = useState("");
  const [savePending, setSavePending] = useState(false);
  const [startupError, setStartupError] = useState("");
  const [isChangingQuestion, setIsChangingQuestion] = useState(false);
  const [isStoppingRecording, setIsStoppingRecording] = useState(false);
  const trainingLanguage = session?.trainingLanguage ?? session?.language ?? "zh";
  const t = getUi(trainingLanguage);
  const recordingStartPendingRef = useRef(false);
  const automaticStartAttemptedRef = useRef(false);
  const changeQuestionPendingRef = useRef(false);
  const stopRecordingPendingRef = useRef(false);
  const operations = usePracticeOperation();
  const confirmedTurnRef = useRef<object | null>(null);
  const { audioBlob, audioUrl, errorMessage, microphoneState, recorderState, start, stop, reset } = useAudioRecorder(trainingLanguage);
  const {
    errorMessage: transcriptionError,
    isSupported: transcriptionSupported,
    reset: resetTranscription,
    setTranscript,
    statusMessage: transcriptionStatus,
    transcribe,
    transcript,
    transcriptionResult,
  } = useSpeechTranscription(trainingLanguage);
  const modeConfig = getModeConfig(session?.mode ?? "impromptu");
  const modeCopy = session ? getModeCopy(session.mode, trainingLanguage) : getModeCopy("impromptu", trainingLanguage);
  const framework = modeCopy.framework;
  const currentLearningTurn = session?.turns[session.turns.length - 1];
  const referenceFrameworkId = currentLearningTurn?.selectedFrameworkId ?? currentLearningTurn?.recommendedFrameworkId;
  const referenceFramework = referenceFrameworkId ? getFramework(referenceFrameworkId) : undefined;
  const referenceFrameworkCopy = referenceFramework ? getBasicFrameworkCopy(referenceFramework, trainingLanguage) : undefined;
  const difficultyCopy = getDifficultyCopy(session?.difficulty ?? "普通", trainingLanguage);

  const referenceFrameworkPanel = session?.round === 0 && referenceFrameworkCopy ? <div className="mx-auto max-w-2xl border-t border-border pt-4 text-left">
    <p className="text-xs font-semibold uppercase tracking-[.12em] text-primary">{t.practice.referenceFramework}</p>
    <p className="mt-1 text-lg font-semibold text-foreground">{referenceFrameworkCopy.name}</p>
    <p className="mt-0.5 text-xs text-[var(--ds-text-muted)]">{referenceFrameworkCopy.fullName}</p>
    <p className="mt-2 text-xs leading-5 text-[var(--ds-text-muted)]">{t.practice.referenceFrameworkHint}</p>
    <p className="mt-4 text-sm leading-6 text-muted-foreground">{referenceFrameworkCopy.description}</p>
    <ol className="mt-5 space-y-3">
      {referenceFrameworkCopy.steps.map((step) => (
        <li key={`${step.label}-${step.name}`} className="flex gap-3">
          <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-lg bg-primary/8 text-xs font-semibold text-primary">{step.label}</span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-foreground">{step.name}</span>
            <span className="mt-1 block text-sm leading-6 text-muted-foreground">{step.instruction}</span>
          </span>
        </li>
      ))}
    </ol>
  </div> : session?.round === 0 && framework ? <div className="mx-auto max-w-xl border-t border-border pt-4 text-left">
    <p className="text-sm font-semibold text-foreground">{framework.title}</p>
    <p className="mt-2 text-xs leading-5 text-[var(--ds-text-muted)]">{t.practice.referenceFrameworkHint}</p>
    <div className="mt-4 flex flex-wrap items-center gap-2">
      {framework.steps.map((step, index) => (
        <span key={step} className="inline-flex items-center gap-2">
          <span className="rounded-md bg-[var(--ds-primary-subtle)] px-2 py-1 text-sm font-medium text-primary">{step}</span>
          {index < framework.steps.length - 1 ? <span aria-hidden className="text-sm text-[var(--ds-text-muted)]">→</span> : null}
        </span>
      ))}
    </div>
  </div> : null;



  const beginRecording = useCallback(async () => {
    if (recordingStartPendingRef.current || operations.pending || (stage !== "preparing" && stage !== "recorded")) return;
    recordingStartPendingRef.current = true;
    setRecordingSeconds(0);
    setRecordingDurationMs(0);
    setRecordingWarning("");
    try {
      const started = await start();
      if (started) {
        setStage("recording");
      }
    } finally {
      recordingStartPendingRef.current = false;
    }
  }, [start, stage, operations]);

  useEffect(() => {
    if (stage !== "preparing" || isChangingQuestion) return;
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
  }, [stage, seconds, beginRecording, modeConfig.preparationType, session?.round, isChangingQuestion]);

  useEffect(() => {
    if (stage !== "recording" || recorderState !== "idle" || !errorMessage) return;
    const timer = window.setTimeout(() => {
      reset();
      setRecordingWarning(errorMessage);
      setStage("recorded");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [stage, recorderState, errorMessage, reset]);

  useEffect(() => {
    if (stage !== "recording") return;
    const timer = window.setInterval(() => setRecordingSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  const currentTurn = session?.turns[session.turns.length - 1];
  const currentQuestion = currentTurn?.question ?? "";
  const totalRounds = (session?.followUpCount ?? modeConfig.followUpCount) + 1;
  const openingLabel = session?.mode === "concept" ? t.practice.openingConcept : session?.mode === "defense" ? t.practice.openingInterview : session?.mode === "speech" ? t.practice.openingSpeech : t.practice.openingMain;
  const roundLabel = session?.round === 0 ? openingLabel : t.practice.followUpLabel(session?.round ?? 1);
  const progress = (((session?.round ?? 0) + (stage === "thinking" ? .7 : .25)) / totalRounds) * 100;
  const speechTask = session?.mode === "speech" && session.round === 0 ? currentTurn?.task : undefined;

  async function stopRecording() {
    if (stage !== "recording" || stopRecordingPendingRef.current) return;
    const operation = operations.begin(190_000);
    if (!operation) return;
    stopRecordingPendingRef.current = true;
    setIsStoppingRecording(true);
    try {
      setStage("transcribing");
      const recording = await stop().catch(() => null);
      if (!operation.isCurrent()) return;
      if (!recording?.blob.size) {
        setRecordingWarning(t.practice.noRecording);
        setStage("recorded");
        return;
      }
      setRecordingDurationMs(recording.durationMs);
      await transcribe(recording.blob, recording.durationMs);
      if (!operation.isCurrent()) return;
      setStage("recorded");
    } finally {
      operation.finish();
      stopRecordingPendingRef.current = false;
      setIsStoppingRecording(false);
    }
  }

  async function retryTranscription() {
    if (stage !== "recorded" || !audioBlob?.size) return;
    const operation = operations.begin(190_000);
    if (!operation) return;
    try {
    setStage("transcribing");
    await transcribe(audioBlob, recordingDurationMs || recordingSeconds * 1000);
    if (operation.isCurrent()) setStage("recorded");
    } finally { operation.finish(); }
  }

  async function recordAgain() {
    if (stage !== "recorded" || operations.pending || recordingStartPendingRef.current) return;
    confirmedTurnRef.current = null;
    reset();
    resetTranscription();
    await beginRecording();
  }

  async function changeMainQuestion() {
    if (!session || session.round !== 0 || stage !== "preparing" || changeQuestionPendingRef.current || recordingStartPendingRef.current) return;
    if(session.personalized){window.location.assign(`/interview?language=${trainingLanguage}`);return;}
    const operation = operations.begin();
    if (!operation) return;
    changeQuestionPendingRef.current = true;
    setIsChangingQuestion(true);
    try {
      const generated = await requestGeneratedQuestion(session.mode, trainingLanguage, undefined, operation.signal).catch((error) => {
        if (process.env.NODE_ENV === "development") console.error("question_regeneration_fallback", error);
        return undefined;
      });
      if (!operation.isCurrent()) return;
      const next = replaceMainQuestion(session, generated);
      saveSession(next);
      setSession(next);
      setSeconds(modeConfig.preparationSeconds);
      automaticStartAttemptedRef.current = false;
      setRecordingWarning("");
    } catch {
      if (operation.isCurrent()) setRecordingWarning(trainingLanguage === "en"
        ? "The new question could not be saved. Check your browser storage and try again."
        : "新题目保存失败，请检查浏览器存储空间后重试。");
    } finally {
      operation.finish();
      changeQuestionPendingRef.current = false;
      setIsChangingQuestion(false);
    }
  }

  async function continueAfterAnswer(answered: PracticeSession, currentRound: number, useFallback = false) {
    const operation = operations.begin();
    if (!operation) return;
    setStage("thinking");
    setAiError("");
    try {
    if (currentRound >= answered.followUpCount) {
      await completeTraining({ ...answered, stage: "complete" });
      saveSession({ ...answered, stage: "complete" });
      window.location.assign("/feedback");
      return;
    }

    let nextQuestion = createFollowUp(answered);
    let source: "ai" | "fallback" = "fallback";
    let interviewMeta: {questionId?:string;evidenceRefs?:string[];interviewFocus?:string}={};
    if(answered.personalized){
     try{const q=await nextSavedInterviewQuestion(answered);nextQuestion=q.question;source='ai';interviewMeta={questionId:q.id,evidenceRefs:q.sourceRefs,interviewFocus:q.focus};}
     catch(error){if(operation.isCurrent()){setAiError(error instanceof Error?error.message:'个性化追问失败，已确认回答仍已保存。');setSession(answered);setStage('ai-error');}return;}
    }
    const shouldUseAi = !useFallback && !answered.personalized;
    if (shouldUseAi) {
      try {
        const response = await fetch("/api/follow-up", {
          signal: operation.signal,
          method: "POST",
          headers: { "Content-Type": "application/json", "Idempotency-Key": paidOperationKey(`follow-up:${answered.id}:${answered.turns.length}`) },
          body: JSON.stringify({
            mode: answered.mode,
            difficulty: answered.difficulty,
            trainingLanguage,
            language: trainingLanguage,
            turns: answered.turns.map((turn) => ({
              question: turn.question,
              answer: turn.answer,
              context: turn.context,
              topic: turn.topic,
              audience: turn.task?.audience,
              objective: turn.task?.objective,
              interactionMode: turn.task?.interactionMode,
              maxFollowUps: turn.task?.maxFollowUps,
            })),
          }),
        });
        const result = await response.json() as { shouldAsk?: boolean; question?: string; error?: string };
        if (!operation.isCurrent()) return;
        if (response.ok && answered.mode === "speech" && result.shouldAsk === false) {
          const completed = { ...answered, followUpCount: currentRound, stage: "complete" as const };
          await completeTraining(completed);
          saveSession(completed);
          window.location.assign("/feedback");
          return;
        }
        if (!response.ok || !result.question) throw new Error(trainingLanguage === "en" ? t.practice.followUpError : result.error || t.practice.followUpError);
        nextQuestion = result.question;
        source = "ai";
      } catch (error) {
        if (!operation.isCurrent()) return;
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
      turns: [...answered.turns, { question: nextQuestion, source, ...interviewMeta }],
    };
    saveSession(next);
    reset(); resetTranscription();
    setRecordingSeconds(0); setRecordingDurationMs(0); setRecordingWarning("");
    confirmedTurnRef.current = null;
    setSession(next);
    setSeconds(modeConfig.followUpPreparationSeconds);
    automaticStartAttemptedRef.current = false;
    setStage("preparing");
    } catch (error) {
      if (operation.isCurrent()) {
        console.error("practice_progress_failed", error);
        setAiError(t.practice.followUpError);
        setStage("ai-error");
      }
    } finally { operation.finish(); }
  }


  async function confirmAnswer() {
    if (!session || savePending || stage !== "recorded" || operations.pending || confirmedTurnRef.current === currentTurn) return;
    const recognizedAnswer = transcript.trim();
    if (!recognizedAnswer) return;
    confirmedTurnRef.current = currentTurn ?? null;
    const observation = {
      rawTranscript: transcriptionResult?.rawTranscript ?? recognizedAnswer,
      recordingDurationMs: recordingDurationMs || recordingSeconds * 1000,
      ...(transcriptionResult?.asrAudioDurationMs !== undefined ? { asrAudioDurationMs: transcriptionResult.asrAudioDurationMs } : {}),
      timing: transcriptionResult?.timing ?? { source: "none" as const },
    };
    const currentRound = session.round;
    const answered: PracticeSession = {
      ...session,
      turns: session.turns.map((turn, index) => index === session.turns.length - 1
        ? { ...turn, answer: recognizedAnswer, deliveryObservation: observation }
        : turn),
    };
    setSavePending(true);
    try { await saveTrainingAnswer(answered, currentRound); saveSession(answered); } catch (error) {
      confirmedTurnRef.current = null;
      setRecordingWarning(`尚未保存：${error instanceof Error ? error.message : "回答保存失败，请重试。"}`);
      setSavePending(false);
      return;
    }
    setSavePending(false);
    reset(); resetTranscription();
    setStage("thinking");
    setSession(answered);
    await continueAfterAnswer(answered, currentRound);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => { void (async () => {
    const local = loadSession();
    if (!local) { window.location.href = "/"; return; }
    const current = await openTraining(local) as PracticeSession;
    saveSession(current);
    if (!current) { window.location.href = "/"; return; }
    if (current.stage === "complete") { window.location.assign("/feedback"); return; }
    setSession(current);
    setSeconds(getModeConfig(current.mode).preparationSeconds);
    automaticStartAttemptedRef.current = false;
    setStage("preparing");
    if (current.turns[current.round]?.answer?.trim()) await continueAfterAnswer(current, current.round);
    })().catch((error) => setStartupError(error instanceof Error ? error.message : "训练载入失败，请重试。")); }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const displayTime = useMemo(() => `${String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:${String(recordingSeconds % 60).padStart(2, "0")}`, [recordingSeconds]);
  const reviewNeedsNewRecording = !!recordingWarning && !audioBlob?.size && !transcript.trim();
  const reviewNeedsTranscriptionRetry = !!transcriptionError && !!audioBlob?.size && !transcript.trim();
  if (startupError) return <main className="ds-v1 p-8"><p role="alert">{startupError}</p><a href="/history">查看训练历史</a><button onClick={() => window.location.reload()}>重新载入</button></main>;
  if (!session || stage === "loading") return <main className="ds-v1 grid min-h-screen place-items-center px-4 text-sm text-muted-foreground" aria-live="polite"><div className="text-center"><LoaderCircle className="mx-auto mb-3 size-6 animate-spin text-primary" />{t.practice.loading}</div></main>;

  return (
    <main className="ds-v1 training-page min-h-screen px-4 pb-10 pt-4 sm:px-8 sm:pt-6">
      <div className="mx-auto flex min-h-[calc(100vh-2rem)] max-w-3xl flex-col">
        <a href="/history" className="mb-3 text-sm text-primary">训练历史</a>
        <header className="flex items-center justify-between gap-3 border-b border-border pb-3">
          <Button variant="ghost" className="-ml-3 text-muted-foreground hover:text-foreground" onClick={() => window.location.href = "/"}><ArrowLeft />{t.practice.exit}</Button>
          <div className="flex min-w-0 items-center gap-2 text-right"><span className="truncate text-sm font-medium text-muted-foreground">{modeCopy.name}</span><span className="shrink-0 text-xs font-semibold text-foreground">{t.practice.round(session.round + 1, totalRounds)}</span></div>
        </header>
        <div className="mt-3 h-1 overflow-hidden rounded-full bg-[var(--ds-primary-subtle)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(Math.max(8, progress))}><div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${Math.max(8, progress)}%` }} /></div>

        <section className="flex flex-1 items-start justify-center py-5 sm:py-8">
          <div className="w-full rounded-xl border border-border bg-card px-4 py-5 sm:px-8 sm:py-7">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium">
                {session.round === 0 ? <BrainCircuit className="size-3.5" /> : <WandSparkles className="size-3.5" />}{session.round === 0 && session.mode === "concept" ? trainingLanguage === "en" ? "Concept explanation · This round’s concept" : "关键词" : session.round > 0 && currentTurn?.source === "ai" ? session.mode === "speech" ? t.practice.audienceInteraction : t.practice.aiFollowUp : roundLabel}
              </span>
              {session.round === 0 && session.mode !== "concept" ? <DifficultyBadge difficulty={session.difficulty} label={t.practice.difficultyBadge(difficultyCopy.label)} /> : null}
            </div>
            <TrainingPromptTitle>{speechTask?.title ?? currentQuestion}</TrainingPromptTitle>
            {session.round === 0 && session.mode === "defense" && currentTurn?.context && <p className="mt-4 border-l-2 border-[var(--ds-border-strong)] pl-3 text-base leading-7 text-muted-foreground">{currentTurn.context}</p>}
            {speechTask ? <div className={`mt-5 text-left ${stage === "recording" ? "max-h-[34vh] overflow-y-auto overscroll-contain sm:max-h-none sm:overflow-visible" : ""}`}>
              <dl className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">
                <TrainingInfoCard icon={UserRound} label={trainingLanguage === "en" ? "Your role" : "身份"}>{speechTask.role || (trainingLanguage === "en" ? "Not specified" : "未指定")}</TrainingInfoCard>
                <TrainingInfoCard icon={UsersRound} label={trainingLanguage === "en" ? "Audience" : "听众"}>{speechTask.audience}</TrainingInfoCard>
                <TrainingInfoCard icon={Clock3} label={trainingLanguage === "en" ? "Suggested duration" : "建议时长"}>{speechTask.duration || (trainingLanguage === "en" ? "2–4 minutes" : "2—4 分钟")}</TrainingInfoCard>
              </dl>
              <div className="mt-5">
                <h2 className="text-base font-semibold leading-6 text-foreground">{t.practice.speechBackground}</h2>
                <p className="mt-2 text-sm leading-7 text-muted-foreground sm:text-base">{speechTask.scenario}</p>
              </div>
              <div className="mt-5 rounded-lg bg-[var(--ds-primary-subtle)] p-4">
                <h2 className="flex items-center gap-2 text-base font-semibold leading-6 text-foreground"><Target aria-hidden="true" className="size-4 shrink-0 text-primary" />{t.practice.speechObjective}</h2>
                <p className="mt-2 break-words text-base font-semibold leading-7 text-foreground">{speechTask.goal ?? speechTask.objective}</p>
              </div>
              {speechTask.mustAddress?.length ? <div className="mt-5">
                <h2 className="text-base font-semibold leading-6 text-foreground">{trainingLanguage === "en" ? "Points to address" : "你需要回应"}</h2>
                <ol role="list" className="mt-3 list-none space-y-3">{speechTask.mustAddress.map((point, index) => <li role="listitem" key={point} className="flex items-start gap-3"><span aria-hidden="true" className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md bg-[var(--ds-surface-subtle)] text-xs font-medium tabular-nums text-muted-foreground">{index + 1}</span><span className="min-w-0 break-words text-base font-normal leading-7 text-foreground">{point}</span></li>)}</ol>
              </div> : null}
            </div> : null}


            {session.personalized?<p className="mt-4 text-xs leading-6 text-muted-foreground">基于当次确认的背景 · 来源片段：{currentLearningTurn?.evidenceRefs?.map(ref=>ref.startsWith('answer:')?`已确认回答 ${Number(ref.slice(7))+1}`:ref.slice(0,8)).join('、')||'已保存档案'}。岗位要求不代表已有经历。</p>:null}
            {stage === "preparing" && <div className={speechTask ? "mt-5 border-t border-border pt-4" : "mt-6 border-t border-border pt-6"} aria-live="polite">
              <TrainingPreparation
                kind={session.round === 0 ? modeConfig.preparationType : "timed"}
                seconds={seconds}
                language={trainingLanguage}
                automatic={session.round > 0 || modeConfig.preparationType === "timed"}
                hint={session.round === 0 && modeConfig.preparationType === "research" ? t.practice.conceptPrepBody : session.round === 0 && modeConfig.preparationType === "untimed" ? t.practice.speechPrepBody : undefined}
              />
              {session.round > 0 && <p className="mt-3 text-sm leading-6 text-muted-foreground">{session.mode === "concept" ? t.practice.prepareFollowUp : session.mode === "defense" ? t.practice.interviewFollowUpHint : session.mode === "speech" ? t.practice.speechFollowUpHint : t.practice.genericFollowUpHint}</p>}
              <div className="mt-5 flex flex-col items-start gap-2 sm:flex-row sm:items-center">
                <Button onClick={beginRecording} disabled={microphoneState === "requesting" || isChangingQuestion} size="lg" className="ds-primary-button w-full px-6 sm:w-auto"><Mic />{microphoneState === "requesting" ? t.practice.requestingPermission : session.round === 0 ? modeCopy.answerLabel : t.practice.answerFollowUp}</Button>
                {session.round === 0 && <Button onClick={() => void changeMainQuestion()} disabled={isChangingQuestion || microphoneState === "requesting"} variant={speechTask ? "outline" : "ghost"} size="lg" className={`${speechTask ? "ds-secondary-button" : "text-muted-foreground"} w-full sm:w-auto`}><Shuffle />{session.personalized ? (trainingLanguage === "en" ? "Return to preparation and start again" : "返回准备页重新开始") : session.mode === "concept" ? t.practice.changeConcept : session.mode === "defense" ? t.practice.changeInterview : session.mode === "speech" ? t.practice.changeSpeech : t.practice.changeQuestion}</Button>}
              </div>
              {errorMessage && <p role="alert" className="mt-4 rounded-lg bg-[var(--ds-warning-subtle)] p-3 text-sm leading-6 text-[var(--ds-warning)]">{errorMessage}</p>}
              {recordingWarning && <p role="alert" className="mt-4 rounded-lg bg-[var(--ds-warning-subtle)] p-3 text-sm leading-6 text-[var(--ds-warning)]">{recordingWarning}</p>}
              {referenceFrameworkPanel ? <details className="mt-6 text-left"><summary className="w-fit cursor-pointer text-sm font-medium text-muted-foreground hover:text-primary">{session.mode === "defense" ? trainingLanguage === "en" ? "View answer structure" : "查看回答结构" : trainingLanguage === "en" ? "View speaking framework" : "查看表达参考框架"}</summary><div className="mt-3">{referenceFrameworkPanel}</div></details> : null}
            </div>}

            {stage === "recording" && <div className="mt-6 border-t border-border pt-6" aria-live="polite">
              <p className="inline-flex items-center gap-2 text-sm font-semibold text-red-700"><span className="size-2 rounded-full bg-red-600" />{t.practice.recording}</p>
              <p className="mt-2 text-4xl font-semibold tabular-nums tracking-tight text-foreground">{displayTime}</p>
              <Button onClick={stopRecording} disabled={isStoppingRecording} size="lg" className="mt-5 w-full bg-foreground px-6 text-background hover:bg-foreground/90 sm:w-auto"><Square className="fill-current" />{t.practice.endAnswer}</Button>
              {referenceFrameworkPanel ? <details className="mt-6 text-left"><summary className="w-fit cursor-pointer text-sm font-medium text-muted-foreground hover:text-primary">{session.mode === "defense" ? trainingLanguage === "en" ? "View answer structure" : "查看回答结构" : trainingLanguage === "en" ? "View speaking framework" : "查看表达参考框架"}</summary><div className="mt-3">{referenceFrameworkPanel}</div></details> : null}
            </div>}

            {stage === "transcribing" && <div className="mt-6 border-t border-border pt-6" aria-live="polite">
              <p className="flex items-center gap-2 text-base font-semibold text-foreground"><LoaderCircle className="size-5 animate-spin text-primary" />{trainingLanguage === "en" ? "Recognizing your answer…" : "正在识别你的回答…"}</p>
              <p className="mt-2 text-sm text-muted-foreground">{transcriptionStatus || t.practice.transcribingFallback}</p>
            </div>}

            {stage === "recorded" && <div className="mt-6 border-t border-border pt-6">
              <p className="flex items-center gap-2 text-base font-semibold text-foreground"><ShieldCheck className="size-5 text-[var(--ds-success)]" />{audioUrl ? t.practice.recordedWithAudio : t.practice.recordedWithoutAudio} · {displayTime}</p>
              <p className="mt-2 text-sm text-muted-foreground">{audioUrl ? trainingLanguage === "en" ? "Check the transcript and listen back if needed." : "先检查回答文字，需要时可回听录音。" : t.practice.recordedHintWithoutAudio}</p>
              <div className="mt-5 max-w-2xl text-left">
                <label htmlFor="transcript" className="block text-sm font-semibold text-foreground">{t.practice.transcriptLabel}</label>
                <textarea id="transcript" value={transcript} onChange={(event) => setTranscript(event.target.value)} placeholder={transcriptionSupported ? t.practice.transcriptPlaceholder : t.practice.transcriptManualPlaceholder} className="mt-2 min-h-32 w-full resize-y rounded-lg border border-input bg-[var(--ds-surface-subtle)] px-4 py-3 text-base leading-7 text-foreground outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15" />
                {transcriptionError && <p role="alert" className="mt-3 text-sm leading-6 text-[var(--ds-warning)]">{transcriptionError}</p>}
                {audioUrl && <div className="mt-5"><p className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><FileAudio className="size-4" />{t.practice.audioReview}</p><audio className="mt-2 w-full max-w-full" controls preload="metadata" src={audioUrl}>{t.practice.audioUnsupported}</audio></div>}
                {recordingWarning && <p role="alert" className="mt-4 rounded-lg bg-[var(--ds-warning-subtle)] p-3 text-sm leading-6 text-[var(--ds-warning)]">{recordingWarning}</p>}
                <p className="mt-4 text-xs leading-5 text-muted-foreground">{t.practice.recordingNotice}</p>
              </div>
              <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                {!reviewNeedsNewRecording && !reviewNeedsTranscriptionRetry ? <Button onClick={confirmAnswer} disabled={savePending || !transcript.trim()} size="lg" className="ds-primary-button w-full px-6 sm:w-auto"><Check />{savePending ? "正在保存…" : t.practice.confirmContinue}</Button> : null}
                <Button onClick={recordAgain} variant={reviewNeedsNewRecording ? "default" : "outline"} size="lg" className={`${reviewNeedsNewRecording ? "ds-primary-button" : "ds-secondary-button"} w-full px-6 sm:w-auto`}><RotateCcw />{t.practice.recordAgain}</Button>
                {transcriptionError && audioBlob?.size ? <Button onClick={retryTranscription} variant={reviewNeedsTranscriptionRetry ? "default" : "ghost"} size="lg" className={`${reviewNeedsTranscriptionRetry ? "ds-primary-button" : "text-muted-foreground"} w-full sm:w-auto`}><WandSparkles />{t.practice.retryRecognition}</Button> : null}
              </div>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">{transcript.trim() ? session.round < session.followUpCount ? t.practice.confirmHint : t.practice.saveAnswerHint : t.practice.recordOrEditHint}</p>
            </div>}

            {stage === "thinking" && <div className="mt-6 border-t border-border pt-6" aria-live="polite">
              <p className="flex items-center gap-2 text-base font-semibold text-foreground">{session.round >= session.followUpCount ? <Check className="size-5 text-primary" /> : <TimerReset className="size-5 animate-pulse text-primary" />}{session.round >= session.followUpCount ? t.practice.feedbackNow : session.mode === "defense" ? t.practice.interviewNext : session.mode === "speech" ? t.practice.speechNext : t.practice.generatingFollowUp}</p>
              <p className="mt-2 text-sm text-muted-foreground">{session.round < session.followUpCount ? t.practice.readingConversation : t.practice.pleaseWait}</p>
            </div>}

            {stage === "ai-error" && <div className="mt-6 border-t border-border pt-6">
              <p className="flex items-center gap-2 text-base font-semibold text-foreground"><TimerReset className="size-5 text-[var(--ds-warning)]" />{t.practice.aiErrorTitle}</p>
              <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">{aiError}</p>
              <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                <Button onClick={() => { setAiError(""); setStage("thinking"); void continueAfterAnswer(session, session.round); }} size="lg" className="ds-primary-button w-full px-6 sm:w-auto">{t.practice.regenerate}</Button>
                {session.personalized ? <Button onClick={() => window.location.assign("/interview")} variant="outline">返回准备页，主动选择通用面试</Button> : <Button onClick={() => { setAiError(""); setStage("thinking"); void continueAfterAnswer(session, session.round, true); }} variant="outline" size="lg" className="ds-secondary-button w-full px-6 sm:w-auto">{t.practice.useFallback}</Button>}
              </div>
            </div>}
          </div>
        </section>
      </div>
    </main>
  );
}
