"use client";
import { useRouter } from "next/navigation";

import { useTrainingLeave } from '@/hooks/use-training-leave';
import { readAnswerDraft, writeAnswerDraft, clearAnswerDraft } from '@/lib/answer-draft';
import Link from 'next/link';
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
import { interviewAnswerLimitIssue, materialExhaustedInterview, presentInterviewQuestion } from "@/lib/background-contract";

import { openTraining, saveTrainingAnswer, completeTraining, nextSavedInterviewQuestion } from "@/lib/training-client";

type ViewStage = "loading" | "preparing" | "recording" | "transcribing" | "recorded" | "thinking" | "ai-error";

export default function PracticePage() {
  const router = useRouter();
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [stage, setStage] = useState<ViewStage>("loading");
  const [seconds, setSeconds] = useState(30);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  const [recordingWarning, setRecordingWarning] = useState("");
  const [textAnswer, setTextAnswer] = useState(false);
  const transcriptInput = useRef<HTMLTextAreaElement | null>(null);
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
  const canLeave = useTrainingLeave(stage === "recording" || stage === "transcribing" || stage === "thinking" || savePending || stage === "recorded");
  const [draftWarning, setDraftWarning] = useState("");
  useEffect(() => {
    if (!session || stage !== "recorded" || savePending) return;
    const saved = writeAnswerDraft(session.id, session.round, {transcript});
    const timer = window.setTimeout(() => setDraftWarning(saved ? "" : "回答文字暂存失败，刷新或离开前请先确认保存。"), 0);
    return () => window.clearTimeout(timer);
  }, [session, transcript, stage, savePending]);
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
    if (savePending || recordingStartPendingRef.current || operations.pending || (stage !== "preparing" && stage !== "recorded")) return;
    recordingStartPendingRef.current = true;
    try {
      const started = await start();
      if (started) {
        setRecordingSeconds(0); setRecordingDurationMs(0); setRecordingWarning("");
        resetTranscription();
        if(session) clearAnswerDraft(session.id,session.round);
        setTextAnswer(false);
        setStage("recording");
      }
    } finally {
      recordingStartPendingRef.current = false;
    }
  }, [start, stage, operations, resetTranscription, savePending, session]);

  const beginTextAnswer = useCallback(() => {
    if (stage !== "preparing" || operations.pending || isChangingQuestion || recordingStartPendingRef.current) return;
    reset(); resetTranscription();
    setRecordingSeconds(0); setRecordingDurationMs(0); setRecordingWarning(errorMessage);
    setTextAnswer(true); setStage("recorded");
  }, [stage, operations, isChangingQuestion, reset, resetTranscription, errorMessage]);

  useEffect(() => {
    if (stage !== "preparing" || isChangingQuestion) return;
    const isFollowUp = (session?.round ?? 0) > 0;
    if (!isFollowUp && modeConfig.preparationType !== "timed") return;
    if (seconds <= 0) {
      if (recordingStartPendingRef.current || operations.pending || savePending) return;
      if (session?.mode === "defense") {
        // Interview preparation ends without requesting microphone access.
        beginTextAnswer();
      } else if (!automaticStartAttemptedRef.current) {
        automaticStartAttemptedRef.current = true;
        void beginRecording();
      }
      return;
    }
    const timer = window.setTimeout(() => setSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [stage, seconds, beginRecording, beginTextAnswer, modeConfig.preparationType, session?.round, session?.mode, isChangingQuestion, operations, savePending, microphoneState]);

  useEffect(() => {
    if (stage === "recorded" && textAnswer) transcriptInput.current?.focus();
  }, [stage, textAnswer]);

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
  const interviewPresentation = session?.personalized ? presentInterviewQuestion(currentQuestion) : null;
  const answerLimitIssue = session ? interviewAnswerLimitIssue(session.turns, transcript, trainingLanguage) : null;
  const totalRounds = (session?.followUpCount ?? modeConfig.followUpCount) + 1;
  const openingLabel = session?.mode === "concept" ? t.practice.openingConcept : session?.mode === "defense" ? t.practice.openingInterview : session?.mode === "speech" ? t.practice.openingSpeech : t.practice.openingMain;
  const roundLabel = session?.round === 0 ? openingLabel : t.practice.followUpLabel(session?.round ?? 1);
  const completedAnswers = session?.turns.filter(turn => !!turn.answer?.trim()).length ?? 0;
  const progress = Math.min(100, completedAnswers / totalRounds * 100);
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
    if (savePending || stage !== "recorded" || !audioBlob?.size) return;
    const operation = operations.begin(190_000);
    if (!operation) return;
    try {
    setStage("transcribing");
    await transcribe(audioBlob, recordingDurationMs || recordingSeconds * 1000);
    if (operation.isCurrent()) setStage("recorded");
    } finally { operation.finish(); }
  }

  async function recordAgain() {
    if (stage !== "recorded" || savePending || operations.pending || recordingStartPendingRef.current) return;
    confirmedTurnRef.current = null;
    if (textAnswer) { await beginRecording(); return; }
    await beginRecording();
  }

  async function changeMainQuestion() {
    if (!session || session.round !== 0 || stage !== "preparing" || changeQuestionPendingRef.current || recordingStartPendingRef.current) return;
    if(session.personalized){router.push(`/interview?language=${trainingLanguage}`);return;}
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
    const trainingLanguage = answered.trainingLanguage ?? answered.language ?? "zh";
    const t = getUi(trainingLanguage);
    const operation = operations.begin();
    if (!operation) return;
    setStage("thinking");
    setAiError("");
    try {
    if (currentRound >= answered.followUpCount) {
      await completeTraining({ ...answered, stage: "complete" });
      saveSession({ ...answered, stage: "complete" });
      router.push("/feedback");
      return;
    }

    let nextQuestion = createFollowUp(answered);
    let source: "ai" | "fallback" = "fallback";
    let interviewMeta: {questionId?:string;evidenceRefs?:string[];interviewFocus?:string}={};
    if(answered.personalized){
     try{const q=await nextSavedInterviewQuestion(answered);nextQuestion=q.question;source='ai';interviewMeta={questionId:q.id,evidenceRefs:q.sourceRefs,interviewFocus:q.focus};}
     catch(error){
      if(!operation.isCurrent())return;
      if((error as {code?:string}).code==='BACKGROUND_MATERIAL_EXHAUSTED'){
       const completed=materialExhaustedInterview(answered);
       try{
        await completeTraining(completed);
        saveSession(completed);
        router.push('/feedback');
       }catch(completionError){
        setAiError(trainingLanguage==='en'
         ? `The saved answers are intact, but the early finish could not be stored yet: ${completionError instanceof Error?completionError.message:'please retry'}`
         : `材料已问完，已保存回答完整保留，但提前结束状态尚未保存：${completionError instanceof Error?completionError.message:'请重试'}`);
        setSession(answered);
        setStage('ai-error');
       }
       return;
      }
      setAiError(error instanceof Error?error.message:'个性化追问失败，已确认回答仍已保存。');
      setSession(answered);
      setStage('ai-error');
      return;
     }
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
          router.push("/feedback");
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
    if (answerLimitIssue) {
      setRecordingWarning(answerLimitIssue);
      return;
    }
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
        ? { ...turn, answer: recognizedAnswer, deliveryObservation: textAnswer ? undefined : observation }
        : turn),
    };
    setSavePending(true);
    try { await saveTrainingAnswer(answered, currentRound); saveSession(answered); clearAnswerDraft(answered.id, currentRound); } catch (error) {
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
    if (!local) { router.replace("/"); return; }
    const current = await openTraining(local) as PracticeSession;
    saveSession(current);
    if (!current) { router.replace("/"); return; }
    if (current.stage === "complete") { router.push("/feedback"); return; }
    setSession(current);
    setSeconds(current.round > 0 ? getModeConfig(current.mode).followUpPreparationSeconds : getModeConfig(current.mode).preparationSeconds);
    automaticStartAttemptedRef.current = false;
    const draft = readAnswerDraft(current.id, current.round);
    if (draft && !current.turns[current.round]?.answer?.trim()) {
      setTranscript(draft.transcript); setTextAnswer(true); setStage("recorded");
      setRecordingWarning("已恢复未确认的回答文字；录音不暂存，本次按文字作答继续。请核对后确认。");
    } else setStage("preparing");
    if (current.turns[current.round]?.answer?.trim()) await continueAfterAnswer(current, current.round);
    })().catch((error) => setStartupError(error instanceof Error ? error.message : "训练载入失败，请重试。")); }, 0);
    return () => window.clearTimeout(timer);
  // Startup restores once; subsequent answers advance through continueAfterAnswer.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [router]);

  const displayTime = useMemo(() => `${String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:${String(recordingSeconds % 60).padStart(2, "0")}`, [recordingSeconds]);
  const reviewNeedsNewRecording = !!recordingWarning && !audioBlob?.size && !transcript.trim();
  const reviewNeedsTranscriptionRetry = !!transcriptionError && !!audioBlob?.size && !transcript.trim();
  if (startupError) return <main className="ds-v1 product-page training-page"><div className="product-container product-container--narrow"><h1 className="section-title">暂时无法进入训练</h1><p role="alert" className="mt-4">{startupError}</p><div className="mt-5 flex flex-wrap gap-3"><Button asChild variant="outline"><a href="/history">查看训练历史</a></Button><Button onClick={() => window.location.reload()}>重新载入</Button></div></div></main>;
  if (!session || stage === "loading") return <main className="ds-v1 product-page training-page"><div className="product-container product-container--narrow flex flex-col"><p role="status" className="flex min-h-11 items-center gap-3 text-sm text-muted-foreground"><LoaderCircle aria-hidden="true" className="size-5 animate-spin text-primary" />{t.practice.loading}</p></div></main>;

  return (
    <main className="ds-v1 product-page training-page">
      <div className="product-container product-container--narrow flex flex-col">
        <header className="flex items-center justify-between gap-3 border-b border-border pb-3">
          <Button variant="ghost" className="-ml-3 text-muted-foreground hover:text-foreground" onClick={() => { if(canLeave()) router.push("/"); }}><ArrowLeft />{t.practice.exit}</Button>
          <div className="flex min-w-0 items-center gap-2 text-right"><span className="truncate text-sm font-medium text-muted-foreground">{modeCopy.name}</span><span className="shrink-0 text-xs font-semibold text-foreground">{t.practice.round(session.round + 1, totalRounds)}</span></div>
        </header>
        {totalRounds > 1 ? <div className="mt-3 h-1 overflow-hidden rounded-full bg-[var(--ds-primary-subtle)]" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-label="已确认回答进度" aria-valuenow={Math.round(progress)}><div className="h-full rounded-full bg-primary" style={{ width: `${progress}%` }} /></div> : <p role="status" className="mt-3 text-sm text-muted-foreground">{stage === "preparing" ? "准备回答" : stage === "recording" ? "录音中" : stage === "transcribing" ? "识别回答" : stage === "recorded" ? "确认回答" : completedAnswers ? "回答已保存，准备反馈" : "处理中"}</p>}
      <details className="mt-2 text-xs text-muted-foreground"><summary>保存与退出说明</summary><p className="max-w-prose leading-6">未确认的回答文字仅在当前标签页暂存20分钟；录音不暂存。返回或刷新会中断录音及处理中的操作。</p></details>
        {draftWarning ? <p role="alert">{draftWarning}</p> : null}

        <section className="flex flex-1 items-start justify-center py-5 sm:py-8">
          <div className="w-full rounded-xl border border-border bg-card px-4 py-5 sm:px-8 sm:py-7">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium">
                {session.round === 0 ? <BrainCircuit className="size-3.5" /> : <WandSparkles className="size-3.5" />}{session.round === 0 && session.mode === "concept" ? trainingLanguage === "en" ? "Concept explanation · This round’s concept" : "关键词" : session.round > 0 && currentTurn?.source === "ai" ? session.mode === "speech" ? t.practice.audienceInteraction : t.practice.aiFollowUp : roundLabel}
              </span>
              {session.round === 0 && session.mode !== "concept" ? <DifficultyBadge difficulty={session.difficulty} label={t.practice.difficultyBadge(difficultyCopy.label)} /> : null}
            </div>
            <TrainingPromptTitle>{speechTask?.title ?? interviewPresentation?.question ?? currentQuestion}</TrainingPromptTitle>
            {interviewPresentation?.context ? <details className="mt-3 max-w-3xl text-sm text-muted-foreground"><summary className="cursor-pointer">查看本题引用的已确认资料</summary><p className="mt-2 whitespace-pre-wrap break-words leading-7">{interviewPresentation.context}</p></details> : null}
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


            {session.personalized?<p className="mt-4 text-xs leading-6 text-muted-foreground">题目依据本次确认的背景；岗位信息只用于提问方向，不代表你已有这项经历。<Link href={`/history?id=${session.id}`} target="_blank" rel="noreferrer" className="ml-2 underline">打开完整来源与已保存回答</Link></p>:null}
            {stage === "preparing" && <div className={speechTask ? "mt-5 border-t border-border pt-4" : "mt-6 border-t border-border pt-6"} aria-live="polite">
              <TrainingPreparation
                kind={session.round === 0 ? modeConfig.preparationType : "timed"}
                seconds={seconds}
                language={trainingLanguage}
                automatic={session.mode !== "defense" && (session.round > 0 || modeConfig.preparationType === "timed")}
                hint={session.mode === "defense" ? trainingLanguage === "en" ? "When time is up, you can type your answer. You can choose to record at any time." : "准备时间结束后进入文字作答，也可以随时选择录音。" : session.round === 0 && modeConfig.preparationType === "research" ? t.practice.conceptPrepBody : session.round === 0 && modeConfig.preparationType === "untimed" ? t.practice.speechPrepBody : undefined}
              />
              {session.round > 0 && <p className="mt-3 text-sm leading-6 text-muted-foreground">{session.mode === "concept" ? t.practice.prepareFollowUp : session.mode === "defense" ? t.practice.interviewFollowUpHint : session.mode === "speech" ? t.practice.speechFollowUpHint : t.practice.genericFollowUpHint}</p>}
              <div className="mt-5 flex flex-col items-start gap-2 sm:flex-row sm:items-center">
                <Button onClick={beginRecording} disabled={microphoneState === "requesting" || isChangingQuestion} size="lg" className="ds-primary-button w-full px-6 sm:w-auto"><Mic />{microphoneState === "requesting" ? t.practice.requestingPermission : session.round === 0 ? modeCopy.answerLabel : t.practice.answerFollowUp}</Button>
                {session.mode === "defense" ? <Button onClick={beginTextAnswer} disabled={microphoneState === "requesting" || isChangingQuestion} variant="outline" size="lg" className="w-full sm:w-auto">{trainingLanguage === "en" ? "Type an answer" : "文字作答"}</Button> : null}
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
              {errorMessage && <p role="alert" className="text-sm">{errorMessage}</p>}
              <p className="flex items-center gap-2 text-base font-semibold text-foreground"><ShieldCheck className="size-5 text-[var(--ds-success)]" />{textAnswer ? trainingLanguage === "en" ? "Type your answer" : "填写你的回答" : <>{audioUrl ? t.practice.recordedWithAudio : t.practice.recordedWithoutAudio} · {displayTime}</>}</p>
              <p className="mt-2 text-sm text-muted-foreground">{textAnswer ? trainingLanguage === "en" ? "Use real examples. Feedback covers the content, not your voice or pace." : "用真实经历回答。文字作答只评价内容，不评价语音和语速。" : audioUrl ? trainingLanguage === "en" ? "Check the transcript and listen back if needed." : "先检查回答文字，需要时可回听录音。" : t.practice.recordedHintWithoutAudio}</p>
              <div className="mt-5 max-w-2xl text-left">
                <label htmlFor="transcript" className="block text-sm font-semibold text-foreground">{textAnswer ? trainingLanguage === "en" ? "Your answer" : "你的回答" : t.practice.transcriptLabel}</label>
                <textarea ref={transcriptInput} id="transcript" disabled={savePending} value={transcript} onChange={(event) => setTranscript(event.target.value)} placeholder={textAnswer ? trainingLanguage === "en" ? "Answer the question with a real example." : "围绕本题填写真实经历、你的行动与依据。" : transcriptionSupported ? t.practice.transcriptPlaceholder : t.practice.transcriptManualPlaceholder} className="mt-2 min-h-32 w-full resize-y rounded-lg border border-input bg-[var(--ds-surface-subtle)] px-4 py-3 text-base leading-7 text-foreground outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15" />
                {answerLimitIssue ? <p role="alert" className="mt-3 rounded-lg bg-[var(--ds-warning-subtle)] p-3 text-sm leading-6 text-[var(--ds-warning)]">{answerLimitIssue}</p> : null}
                {transcriptionError && <p role="alert" className="mt-3 text-sm leading-6 text-[var(--ds-warning)]">{transcriptionError}</p>}
                {audioUrl && <div className="mt-5"><p className="flex items-center gap-2 text-sm font-medium text-muted-foreground"><FileAudio className="size-4" />{t.practice.audioReview}</p><audio className="mt-2 w-full max-w-full" controls preload="metadata" src={audioUrl}>{t.practice.audioUnsupported}</audio></div>}
                {recordingWarning && <p role="alert" className="mt-4 rounded-lg bg-[var(--ds-warning-subtle)] p-3 text-sm leading-6 text-[var(--ds-warning)]">{recordingWarning}</p>}
                {!textAnswer ? <p className="mt-4 text-xs leading-5 text-muted-foreground">{t.practice.recordingNotice}</p> : null}
              </div>
              <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
                {!reviewNeedsNewRecording && !reviewNeedsTranscriptionRetry ? <Button onClick={confirmAnswer} disabled={savePending || !transcript.trim() || Boolean(answerLimitIssue)} size="lg" className="ds-primary-button w-full px-6 sm:w-auto"><Check />{savePending ? "正在保存…" : t.practice.confirmContinue}</Button> : null}
                <Button onClick={recordAgain} disabled={savePending || microphoneState === "requesting"} variant={reviewNeedsNewRecording ? "default" : "outline"} size="lg" className={`${reviewNeedsNewRecording ? "ds-primary-button" : "ds-secondary-button"} w-full px-6 sm:w-auto`}><RotateCcw />{textAnswer ? trainingLanguage === "en" ? "Use recording instead" : "改用录音" : t.practice.recordAgain}</Button>
                {transcriptionError && audioBlob?.size ? <Button onClick={retryTranscription} disabled={savePending} variant={reviewNeedsTranscriptionRetry ? "default" : "ghost"} size="lg" className={`${reviewNeedsTranscriptionRetry ? "ds-primary-button" : "text-muted-foreground"} w-full sm:w-auto`}><WandSparkles />{t.practice.retryRecognition}</Button> : null}
              </div>
              <p className="mt-3 text-xs leading-5 text-muted-foreground">{textAnswer && !transcript.trim() ? trainingLanguage === "en" ? "Write your answer, then confirm to continue." : "填写回答后，确认并继续。" : transcript.trim() ? session.round < session.followUpCount ? t.practice.confirmHint : t.practice.saveAnswerHint : t.practice.recordOrEditHint}</p>
            </div>}

            {stage === "thinking" && <div className="mt-6 border-t border-border pt-6" aria-live="polite">
              <p className="flex items-center gap-2 text-base font-semibold text-foreground">{session.round >= session.followUpCount ? <Check className="size-5 text-primary" /> : <TimerReset className="size-5 animate-pulse text-primary" />}{session.round >= session.followUpCount ? t.practice.feedbackNow : session.mode === "defense" ? t.practice.interviewNext : session.mode === "speech" ? t.practice.speechNext : t.practice.generatingFollowUp}</p>
              <p className="mt-2 text-sm text-muted-foreground">{session.round < session.followUpCount ? t.practice.readingConversation : t.practice.pleaseWait}</p>
            </div>}

            {stage === "ai-error" && <div className="mt-6 border-t border-border pt-6">
              <p className="flex items-center gap-2 text-base font-semibold text-foreground"><TimerReset className="size-5 text-[var(--ds-warning)]" />{t.practice.aiErrorTitle}</p>
              <p role="alert" className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">{aiError}</p>{session.personalized ? <p className="mt-3 text-sm leading-6">{trainingLanguage === 'en' ? 'Your confirmed answer is saved. Retry without recording again; if no suitable new question remains, the interview will finish with the rounds actually completed.' : '已确认回答已保存。重试时无需重新录制；若材料中没有适合的新问题，系统会按实际完成轮数结束并生成反馈。'}</p> : null}
              <div className="mt-5 flex flex-col gap-2 sm:flex-row">
                <Button onClick={() => { setAiError(""); setStage("thinking"); void continueAfterAnswer(session, session.round); }} size="lg" className="ds-primary-button w-full px-6 sm:w-auto">{session.personalized ? trainingLanguage === 'en' ? 'Retry follow-up' : '重试获取追问' : t.practice.regenerate}</Button>
                {session.personalized ? <Button onClick={() => router.push(`/interview?language=${trainingLanguage}&path=resume`)} variant="outline" className="h-auto min-h-11 whitespace-normal">返回面试准备</Button> : <Button onClick={() => { setAiError(""); setStage("thinking"); void continueAfterAnswer(session, session.round, true); }} variant="outline" size="lg" className="ds-secondary-button w-full px-6 sm:w-auto">{t.practice.useFallback}</Button>}
              </div>
            </div>}
          </div>
        </section>
      </div>
    </main>
  );
}
