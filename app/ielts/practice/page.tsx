"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTrainingLeave } from '@/hooks/use-training-leave';
import { readAnswerDraft, writeAnswerDraft, clearAnswerDraft } from '@/lib/answer-draft';
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, LoaderCircle, Mic, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IeltsCueCard, TrainingPreparation, TrainingPromptTitle } from "@/components/training/presentation";
import { useAudioRecorder } from "@/hooks/use-audio-recorder";
import { useSpeechTranscription } from "@/hooks/use-speech-transcription";
import { usePracticeOperation } from "@/hooks/use-practice-operation";
import { advanceIeltsSession, getIeltsTiming } from "@/lib/ielts/flow";
import { convertAudioBlobToWav } from "@/lib/audio-to-wav";
import { getCueCard } from "@/lib/ielts/questions";
import { IELTS_SCORING_ANSWER_LIMIT, loadIeltsSession, saveIeltsSession, type IeltsPracticeSession, type IeltsTurn } from "@/lib/ielts/session";

import { openTraining, saveTrainingAnswer, completeTraining } from "@/lib/training-client";

type Stage = "loading" | "preparing" | "recording" | "processing" | "review";
type AsrResult = { transcript?: string; error?: string; audioDurationMs?: number; timing?: NonNullable<NonNullable<IeltsTurn["deliveryObservation"]>["timing"]> };
type SoeResult = {
  error?: string;
  durationSeconds?: number;
  result?: unknown;
  segments?: Array<{ durationSeconds: number; result: unknown }>;
};
type SoeWords = { Word?: string; PronAccuracy?: number; PronFluency?: number };
type SoeValues = { PronAccuracy?: number; PronFluency?: number; SuggestedScore?: number; Words?: SoeWords[] };

function summarizeSoe(value: SoeResult): NonNullable<IeltsTurn["soe"]> | null {
  const sources = value.segments?.length ? value.segments : value.result ? [{ durationSeconds: value.durationSeconds ?? 0, result: value.result }] : [];
  if (!sources.length || !value.durationSeconds) return null;
  return {
    durationSeconds: value.durationSeconds,
    segments: sources.map((segment) => {
      const result = segment.result as SoeValues;
      return {
        durationSeconds: segment.durationSeconds,
        pronAccuracy: typeof result.PronAccuracy === "number" ? result.PronAccuracy : null,
        pronFluency: typeof result.PronFluency === "number" ? result.PronFluency : null,
        suggestedScore: typeof result.SuggestedScore === "number" ? result.SuggestedScore : null,
        words: (result.Words ?? []).map((word) => ({
          word: word.Word ?? "",
          pronAccuracy: typeof word.PronAccuracy === "number" ? word.PronAccuracy : null,
          pronFluency: typeof word.PronFluency === "number" ? word.PronFluency : null,
        })),
      };
    }),
  };
}

function timeLabel(seconds: number) {
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

function preparationSeconds(part: IeltsTurn["part"]) {
  return getIeltsTiming(part).preparationSeconds;
}

function answerSeconds(part: IeltsTurn["part"]) {
  return getIeltsTiming(part).answerSeconds;
}

export default function IeltsPracticePage() {
  const pronunciationKeys = useRef(new WeakMap<Blob, string>());
  const router = useRouter();
  const [session, setSession] = useState<IeltsPracticeSession | null>(null);
  const [savePending, setSavePending] = useState(false);
  const [startupError, setStartupError] = useState("");
  const [stage, setStage] = useState<Stage>("loading");
  const [prepSeconds, setPrepSeconds] = useState(0);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  const [isStarting, setIsStarting] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [asr, setAsr] = useState<AsrResult | null>(null);
  const [soe, setSoe] = useState<NonNullable<IeltsTurn["soe"]> | null>(null);
  const [error, setError] = useState("");
  const audioRef = useRef<Blob | null>(null);
  const startedAtRef = useRef(0);
  const recordingStartPendingRef = useRef(false);
  const automaticStartAttemptedRef = useRef(false);
  const stoppingRef = useRef(false);
  const processingRef = useRef(false);
  const confirmedQuestionIndexRef = useRef<number | null>(null);
  const operations = usePracticeOperation();
  const { transcribe, reset: resetTranscription } = useSpeechTranscription("en");
  const { audioUrl, errorMessage: recorderError, recorderState, start, stop, reset } = useAudioRecorder("zh");

  useEffect(() => {
    const timer = window.setTimeout(() => { void (async () => {
      const local = loadIeltsSession();
      if (!local) { router.replace("/ielts/setup"); return; }
      const loaded = await openTraining(local) as IeltsPracticeSession;
      saveIeltsSession(loaded);
      if (!loaded?.turns.length) { router.replace("/ielts/setup"); return; }
      if (loaded.phase === "complete") { router.replace("/ielts/result"); return; }
      setSession(loaded);
      setPrepSeconds(preparationSeconds(loaded.turns[loaded.currentQuestionIndex].part));
      automaticStartAttemptedRef.current = false;
      const draft = readAnswerDraft(loaded.id, loaded.currentQuestionIndex);
      if (draft && !loaded.turns[loaded.currentQuestionIndex]?.answer?.trim()) {
        setTranscript(draft.transcript); setAsr(draft.rawTranscript ? {transcript:draft.rawTranscript} : null); setRecordingDurationMs(draft.durationMs ?? 0);
        setError("已恢复未确认的回答文字；录音和额外语音分析不暂存，请核对或重新作答。");setStage("review");
      } else setStage("preparing");
    })().catch((caught) => setStartupError(caught instanceof Error ? caught.message : "训练载入失败。")); }, 0);
    return () => window.clearTimeout(timer);
  }, [router]);

  useTrainingLeave(stage === "recording" || stage === "processing" || stage === "review" || savePending);
  const [draftWarning, setDraftWarning] = useState("");
  useEffect(() => {
    if (!session || stage !== "review" || savePending) return;
    const saved = writeAnswerDraft(session.id, session.currentQuestionIndex, {transcript, rawTranscript:asr?.transcript, durationMs:recordingDurationMs});
    const timer = window.setTimeout(() => setDraftWarning(saved ? "" : "回答暂存失败，请先确认保存再离开。"),0);
    return () => window.clearTimeout(timer);
  }, [session, stage, savePending, transcript, asr, recordingDurationMs]);
  const current = session?.turns[session.currentQuestionIndex];
  const answerLimitIssue = (asr?.transcript?.trim().length ?? 0) > IELTS_SCORING_ANSWER_LIMIT
    ? "原始转写过长，无法用于评分。请缩短回答并重新录音。"
    : transcript.trim().length > IELTS_SCORING_ANSWER_LIMIT
      ? "回答文字过长，无法用于评分。请精简后再确认。"
      : "";
  const maxRecordingSeconds = current ? answerSeconds(current.part) : 60;
  const cue = current?.part === 2 ? getCueCard(current.cueCardId ?? "") : undefined;

  const beginRecording = useCallback(async () => {
    if (stage !== "preparing" || recordingStartPendingRef.current || stoppingRef.current || processingRef.current || operations.pending) return;
    recordingStartPendingRef.current = true;
    setIsStarting(true);
    setError(""); setTranscript(""); setAsr(null); setSoe(null); setRecordingSeconds(0); setRecordingDurationMs(0);
    audioRef.current = null;
    try {
      const started = await start();
      if (started) { startedAtRef.current = Date.now(); setStage("recording"); }
    } finally {
      recordingStartPendingRef.current = false;
      setIsStarting(false);
    }
  }, [start, stage, operations]);

  useEffect(() => {
    if (stage !== "preparing") return;
    if (prepSeconds <= 0) {
      if (!automaticStartAttemptedRef.current) {
        automaticStartAttemptedRef.current = true;
        void beginRecording();
      }
      return;
    }
    const timer = window.setTimeout(() => setPrepSeconds((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [stage, prepSeconds, beginRecording]);

  useEffect(() => {
    if (stage !== "recording") return;
    const timer = window.setInterval(() => setRecordingSeconds(Math.min(maxRecordingSeconds, Math.floor((Date.now() - startedAtRef.current) / 1000))), 250);
    return () => window.clearInterval(timer);
  }, [stage, maxRecordingSeconds]);

  useEffect(() => {
    if (stage !== "recording") return;
    const remainingMs = Math.max(0, maxRecordingSeconds * 1000 - (Date.now() - startedAtRef.current));
    const timer = window.setTimeout(() => void finishRecording(), remainingMs);
    return () => window.clearTimeout(timer);
  // finishRecording is protected against duplicate stops by stoppingRef.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, maxRecordingSeconds]);

  useEffect(() => {
    if (stage !== "recording" || recorderState !== "idle" || !recorderError) return;
    const timer = window.setTimeout(() => {
      reset();
      setError(recorderError);
      setStage("review");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [stage, recorderState, recorderError, reset]);

  async function processRecording(blob: Blob, durationMs: number) {
    if (processingRef.current) return;
    const operation = operations.begin(450_000);
    if (!operation) return;
    processingRef.current = true;
    setIsAnalyzing(true);
    setStage("processing"); setError(""); setSoe(null); setAsr(null); setTranscript("");
    const analysisStartedAt = performance.now();
    try {
      const wav = await convertAudioBlobToWav(blob, maxRecordingSeconds);
      if (!operation.isCurrent() || operation.signal.aborted) return;
      const convertedAt = performance.now();
      const pronunciationController = new AbortController();
      let pronunciationKey = pronunciationKeys.current.get(blob);
      if (!pronunciationKey) { pronunciationKey = crypto.randomUUID();pronunciationKeys.current.set(blob, pronunciationKey); }
      // Free-speaking evaluation does not depend on the recognized text.
      // Start both requests together, and expose the transcript as soon as it is ready.
      const pronunciationTask = (async () => {
        try {
          const soeForm = new FormData();
          soeForm.append("audio", wav, "ielts-answer.wav");
          const response = await fetch("/api/soe-poc", { method: "POST", headers: { "Idempotency-Key": pronunciationKey }, body: soeForm, signal: AbortSignal.any([operation.signal, pronunciationController.signal]) });
          const data = await response.json().catch(() => ({})) as SoeResult;
          if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
          const summary = summarizeSoe(data);
          if (!summary) throw new Error("No usable pronunciation result");
          return summary;
        } catch (caught) {
          console.error("ielts_pronunciation_unavailable", caught);
          return null;
        }
      })();
      const recognized = await transcribe(wav, Math.min(durationMs, maxRecordingSeconds * 1000), { preparedWav: true, enablePoc: false });
      if (!operation.isCurrent()) return;
      if (!recognized) {
        // The parallel request is no longer useful when the answer cannot be recognized.
        pronunciationController.abort();
        await pronunciationTask;
        throw new Error("没有识别出清晰的回答，请重新录制或重试分析。");
      }
      const asrData: AsrResult = { transcript: recognized.rawTranscript, audioDurationMs: recognized.asrAudioDurationMs, timing: recognized.timing };
      setAsr(asrData); setTranscript(recognized.rawTranscript);
      setStage("review");
      const transcriptReadyAt = performance.now();
      const summary = await pronunciationTask;
      if (!operation.isCurrent()) return;
      setSoe(summary);
      console.info("ielts_analysis_timing", {
        conversionMs: Math.round(convertedAt - analysisStartedAt),
        transcriptReadyMs: Math.round(transcriptReadyAt - analysisStartedAt),
        totalMs: Math.round(performance.now() - analysisStartedAt),
      });
    } catch (caught) {
      if (!operation.isCurrent()) return;
      console.error("ielts_answer_analysis_failed", caught);
      setError("暂时无法分析这段录音，请重新录制或重试分析。");
    } finally {
      processingRef.current = false;
      if (operation.isCurrent()) { setStage("review"); setIsAnalyzing(false); }
      operation.finish();
    }
  }

  async function finishRecording() {
    if (stage !== "recording" || stoppingRef.current || processingRef.current) return;
    stoppingRef.current = true;
    setStage("processing");
    try {
      const recording = await stop();
      if (!operations.available) return;
      if (!recording?.blob.size) throw new Error("没有录到声音，请重新录制。");
      audioRef.current = recording.blob;
      setRecordingDurationMs(Math.min(recording.durationMs, maxRecordingSeconds * 1000));
      await processRecording(recording.blob, recording.durationMs);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "录音失败，请重试。");
      setStage("review");
    } finally {
      stoppingRef.current = false;
    }
  }

  async function confirmAnswer() {
    if (savePending || stage !== "review" || processingRef.current || operations.pending || !session || !current || !transcript.trim() || !asr?.transcript || answerLimitIssue) return;
    const index = session.currentQuestionIndex;
    if (confirmedQuestionIndexRef.current === index) return;
    confirmedQuestionIndexRef.current = index;
    const turns = session.turns.map((turn, turnIndex) => turnIndex === index ? {
      ...turn,
      answer: transcript.trim(),
      deliveryObservation: {
        rawTranscript: asr.transcript!.trim(),
        recordingDurationMs: Math.min(recordingDurationMs, maxRecordingSeconds * 1000),
        ...(typeof asr.audioDurationMs === "number" ? { asrAudioDurationMs: asr.audioDurationMs } : {}),
        timing: asr.timing ?? { source: "none" as const },
      },
      soe: soe ?? undefined,
    } : turn);
    const next = advanceIeltsSession(session, turns);
    const nextPart = next.currentPart;
    setSavePending(true);
    try {
      await saveTrainingAnswer(next, index);
      if (next.phase === "complete") await completeTraining(next);
      saveIeltsSession(next); clearAnswerDraft(session.id,index);
    } catch (caught) { setError(`尚未保存：${caught instanceof Error ? caught.message : "会话保存失败，请重试。"}`); confirmedQuestionIndexRef.current = null; setSavePending(false); return; }
    setSavePending(false);
    setSession(next);
    if (next.phase === "complete") { router.push("/ielts/result"); return; }
    reset(); resetTranscription(); audioRef.current = null; setAsr(null); setSoe(null); setTranscript(""); setError("");
    setRecordingSeconds(0); setRecordingDurationMs(0);
    setPrepSeconds(preparationSeconds(nextPart));
    automaticStartAttemptedRef.current = false;
    setStage("preparing");
  }

  if (startupError) return <main className="ds-v1 p-8"><p role="alert">{startupError}</p><Link href="/history">查看训练历史</Link><button onClick={() => window.location.reload()}>重新载入</button></main>;
  if (!session || !current) return <main className="ds-v1 grid min-h-screen place-items-center px-4 text-sm text-muted-foreground" aria-live="polite"><div className="text-center"><LoaderCircle className="mx-auto mb-3 size-6 animate-spin text-primary" />正在载入雅思口语练习…</div></main>;

  return <main className="ds-v1 product-page training-page">
    <div className="product-container product-container--narrow">

      <header className="flex items-center justify-between gap-3 border-b border-border pb-3">
        <Link href="/ielts/setup" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />返回设置</Link>
        <span className="text-xs font-medium text-muted-foreground">Part {current.part} · 第 {session.currentQuestionIndex + 1} / {session.turns.length} 题</span>
      </header>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-[var(--ds-primary-subtle)]" role="progressbar" aria-label="已完成题目" aria-valuemin={0} aria-valuemax={session.turns.length} aria-valuenow={session.currentQuestionIndex}><div className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${session.currentQuestionIndex / session.turns.length * 100}%` }} /></div>
      <details className="mt-2 text-xs text-muted-foreground"><summary>保存与退出说明</summary><p className="max-w-prose leading-6">未确认的回答文字仅在当前标签页暂存20分钟；录音不暂存。返回或刷新会中断录音及处理中的操作。</p></details>
      {draftWarning ? <p role="alert">{draftWarning}</p> : null}
      <section className="mt-5 rounded-xl border border-border bg-card px-4 py-5 sm:mt-8 sm:px-8 sm:py-7" aria-labelledby="ielts-question">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-medium text-muted-foreground">
          <span>IELTS Speaking · Part {current.part}</span>
          <span>{current.part === 2 ? "个人陈述" : current.part === 3 ? "深入讨论" : "日常问答"}</span>
        </div>
        <TrainingPromptTitle id="ielts-question">{current.question}</TrainingPromptTitle>
        {cue ? <IeltsCueCard prompts={cue.prompts} recording={stage === "recording"} /> : null}
        <div className="mt-6 border-t border-border pt-6">
          {stage === "preparing" ? <div>
            <TrainingPreparation kind="timed" seconds={prepSeconds} automatic recordingLimitSeconds={maxRecordingSeconds} />
            <Button onClick={() => void beginRecording()} disabled={isStarting} size="lg" className="ds-primary-button mt-5 w-full px-6 sm:w-auto"><Mic className="size-4" />{isStarting ? "正在开启麦克风…" : prepSeconds <= 0 ? "开始录音" : "提前开始录音"}</Button>
          </div> : null}
          {stage === "recording" ? <div>
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-red-700" role="status"><span className="size-2 rounded-full bg-red-600" />正在录音</p>
            <p className="mt-3 text-sm text-muted-foreground">回答剩余时间</p>
            <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight text-foreground" role="timer" aria-label="回答剩余时间">{timeLabel(Math.max(0, maxRecordingSeconds - recordingSeconds))}</p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">最长 {timeLabel(maxRecordingSeconds)}，时间到后自动结束。</p>
            <Button onClick={() => void finishRecording()} size="lg" className="mt-5 w-full bg-foreground px-6 text-background hover:bg-foreground/90 sm:w-auto"><Square className="size-4" />结束录音</Button>
          </div> : null}
          {stage === "processing" ? <div aria-live="polite" aria-busy="true"><p className="flex items-center gap-2 text-base font-semibold text-foreground"><LoaderCircle className="size-5 animate-spin text-primary" />正在分析你的回答…</p><p className="mt-2 text-sm leading-6 text-muted-foreground">请保持页面打开，较长录音可能需要一点时间。</p></div> : null}
          {stage === "review" ? <div>
            <p className="flex items-center gap-2 text-base font-semibold text-foreground">{asr?.transcript ? <Check className="size-5 text-[var(--ds-success)]" /> : null}{asr?.transcript ? "请确认回答" : "请检查录音"}<span className="ml-auto shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{timeLabel(Math.round(recordingDurationMs / 1000))}</span></p>
            <label htmlFor="ielts-transcript" className="mt-5 block text-sm font-semibold text-foreground">回答文字</label>
            <textarea id="ielts-transcript" disabled={savePending || isAnalyzing} value={transcript} onChange={(event) => setTranscript(event.target.value)} rows={6} className="mt-2 w-full min-w-0 resize-y rounded-lg border border-input bg-[var(--ds-surface-subtle)] px-4 py-3 text-base leading-7 text-foreground outline-none focus:border-primary focus:bg-card focus:ring-2 focus:ring-primary/15" placeholder="回答文字有误时，可在这里修改。" />
            {answerLimitIssue ? <p role="alert" className="mt-2 text-sm text-[var(--ds-error)]">{answerLimitIssue}</p> : null}
            {asr?.transcript && !answerLimitIssue ? <p className="mt-2 text-xs leading-5 text-[var(--ds-success)]" role="status">{isAnalyzing ? "文字已就绪，可以先核对回答。正在完成分析…" : "回答已分析，可以确认答案。"}</p> : null}
            {audioUrl ? <div className="mt-5"><p className="text-sm font-medium text-muted-foreground">回听录音</p><audio controls src={audioUrl} className="mt-2 w-full max-w-full" aria-label="试听本题录音" /></div> : null}
            {error ? <p role="alert" className="mt-3 rounded-lg bg-[var(--ds-error-subtle)] p-3 text-sm leading-6 text-[var(--ds-error)]">{error}</p> : null}
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button variant="outline" disabled={isAnalyzing || savePending} onClick={() => { clearAnswerDraft(session.id,session.currentQuestionIndex); reset(); resetTranscription(); audioRef.current = null; setRecordingSeconds(0); setRecordingDurationMs(0); setPrepSeconds(preparationSeconds(current.part)); automaticStartAttemptedRef.current = false; setTranscript(""); setAsr(null); setSoe(null); setError(""); setStage("preparing"); }} size="lg" className={`${!asr?.transcript && !audioRef.current ? "ds-primary-button order-first" : "ds-secondary-button"} w-full sm:w-auto`}><RotateCcw className="size-4" />重新作答</Button>
              {!asr?.transcript && audioRef.current ? <Button variant="outline" onClick={() => void processRecording(audioRef.current!, recordingDurationMs)} size="lg" className="ds-primary-button order-first w-full sm:w-auto">重新分析</Button> : null}
              <Button onClick={confirmAnswer} disabled={savePending || isAnalyzing || !transcript.trim() || !asr?.transcript || Boolean(answerLimitIssue)} size="lg" className={`${asr?.transcript ? "ds-primary-button order-first" : "ds-secondary-button"} w-full sm:w-auto`}>{savePending ? "正在保存…" : isAnalyzing ? <><LoaderCircle className="size-4 animate-spin" />正在分析…</> : <>{session.currentQuestionIndex + 1 === session.turns.length ? "完成并查看评分" : "确认并继续"}<ArrowRight className="size-4" /></>}</Button>
            </div>
          </div> : null}
        </div>
        {recorderError && stage === "preparing" ? <p role="alert" className="mt-4 rounded-lg bg-[var(--ds-error-subtle)] p-3 text-sm leading-6 text-[var(--ds-error)]">{recorderError}</p> : null}
      </section>
    </div>
  </main>;
}
