"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, LoaderCircle, Mic, RotateCcw, Square } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAudioRecorder } from "@/hooks/use-audio-recorder";
import { convertAudioBlobToWav } from "@/lib/audio-to-wav";
import { getCueCard } from "@/lib/ielts/questions";
import { loadIeltsSession, saveIeltsSession, type IeltsPracticeSession, type IeltsTurn } from "@/lib/ielts/session";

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
  return part === 2 ? 60 : 10;
}

function answerSeconds(part: IeltsTurn["part"]) {
  return part === 1 ? 30 : part === 2 ? 120 : 60;
}

export default function IeltsPracticePage() {
  const router = useRouter();
  const [session, setSession] = useState<IeltsPracticeSession | null>(null);
  const [stage, setStage] = useState<Stage>("loading");
  const [prepSeconds, setPrepSeconds] = useState(0);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingDurationMs, setRecordingDurationMs] = useState(0);
  const [isStarting, setIsStarting] = useState(false);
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
  const { audioUrl, errorMessage: recorderError, recorderState, start, stop, reset } = useAudioRecorder("en");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const loaded = loadIeltsSession();
      if (!loaded?.turns.length) { router.replace("/ielts/setup"); return; }
      if (loaded.phase === "complete") { router.replace("/ielts/result"); return; }
      setSession(loaded);
      setPrepSeconds(preparationSeconds(loaded.turns[loaded.currentQuestionIndex].part));
      automaticStartAttemptedRef.current = false;
      setStage("preparing");
    }, 0);
    return () => window.clearTimeout(timer);
  }, [router]);

  const current = session?.turns[session.currentQuestionIndex];
  const maxRecordingSeconds = current ? answerSeconds(current.part) : 60;
  const cue = current?.part === 2 ? getCueCard(current.cueCardId ?? "") : undefined;

  const beginRecording = useCallback(async () => {
    if (recordingStartPendingRef.current || stoppingRef.current || processingRef.current) return;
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
  }, [start]);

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
    processingRef.current = true;
    setStage("processing"); setError(""); setSoe(null);
    try {
      const wav = await convertAudioBlobToWav(blob, maxRecordingSeconds);
      const asrForm = new FormData();
      asrForm.append("audio", wav, "ielts-answer.wav");
      asrForm.append("trainingLanguage", "en");
      asrForm.append("recordingDurationMs", String(Math.min(durationMs, maxRecordingSeconds * 1000)));
      const asrResponse = await fetch("/api/transcription", { method: "POST", body: asrForm });
      const asrData = await asrResponse.json().catch(() => ({})) as AsrResult;
      if (!asrResponse.ok || !asrData.transcript?.trim()) {
        console.error("ielts_transcription_failed", { status: asrResponse.status, error: asrData.error });
        throw new Error("没有识别出清晰的回答，请重新录制或重试分析。");
      }
      setAsr(asrData); setTranscript(asrData.transcript.trim());

      try {
        const soeForm = new FormData();
        soeForm.append("audio", wav, "ielts-answer.wav");
        const soeResponse = await fetch("/api/soe-poc", { method: "POST", body: soeForm });
        const soeData = await soeResponse.json().catch(() => ({})) as SoeResult;
        if (!soeResponse.ok) throw new Error(soeData.error || `HTTP ${soeResponse.status}`);
        const summary = summarizeSoe(soeData);
        if (!summary) throw new Error("No usable pronunciation result");
        setSoe(summary);
      } catch (caught) {
        console.error("ielts_pronunciation_unavailable", caught);
      }
    } catch (caught) {
      console.error("ielts_answer_analysis_failed", caught);
      setError("暂时无法分析这段录音，请重新录制或重试分析。");
    } finally {
      processingRef.current = false;
      setStage("review");
    }
  }

  async function finishRecording() {
    if (stoppingRef.current || processingRef.current) return;
    stoppingRef.current = true;
    setStage("processing");
    try {
      const recording = await stop();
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

  function confirmAnswer() {
    if (stage !== "review" || !session || !current || !transcript.trim() || !asr?.transcript) return;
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
      ...(soe ? { soe } : {}),
    } : turn);
    const nextIndex = index + 1;
    const nextPart = turns[nextIndex]?.part;
    const next: IeltsPracticeSession = {
      ...session, turns, currentQuestionIndex: nextIndex,
      currentPart: nextPart ?? current.part,
      phase: nextPart === undefined ? "complete" : nextPart === 2 ? "part2_preparation" : nextPart === 3 ? "part3_question" : "part1_question",
    };
    try { saveIeltsSession(next); } catch { setError("会话保存失败，请检查浏览器存储空间后重试。"); confirmedQuestionIndexRef.current = null; return; }
    setSession(next);
    if (next.phase === "complete") { router.push("/ielts/result"); return; }
    reset(); audioRef.current = null; setAsr(null); setSoe(null); setTranscript(""); setError("");
    setRecordingSeconds(0); setRecordingDurationMs(0);
    setPrepSeconds(preparationSeconds(nextPart));
    automaticStartAttemptedRef.current = false;
    setStage("preparing");
  }

  if (!session || !current) return <main className="ds-v1 grid min-h-screen place-items-center px-4 text-sm text-muted-foreground" aria-live="polite"><div className="text-center"><LoaderCircle className="mx-auto mb-3 size-6 animate-spin text-primary" />正在载入雅思口语练习…</div></main>;

  return <main className="ds-v1 min-h-screen px-4 pb-10 pt-4 sm:px-8 sm:pt-6">
    <div className="mx-auto max-w-3xl">
      <header className="flex items-center justify-between gap-3 border-b border-border pb-3">
        <Link href="/ielts/setup" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />返回设置</Link>
        <span className="text-xs font-medium text-muted-foreground">Part {current.part} · 第 {session.currentQuestionIndex + 1} / {session.turns.length} 题</span>
      </header>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-[var(--ds-primary-subtle)]" role="progressbar" aria-label="已完成题目" aria-valuemin={0} aria-valuemax={session.turns.length} aria-valuenow={session.currentQuestionIndex}><div className="h-full rounded-full bg-primary transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${session.currentQuestionIndex / session.turns.length * 100}%` }} /></div>
      <section className="mt-5 rounded-xl border border-border bg-card px-4 py-5 sm:mt-8 sm:px-8 sm:py-7" aria-labelledby="ielts-question">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-medium text-muted-foreground">
          <span>IELTS Speaking</span>
          <span>{current.part === 2 ? "个人陈述" : current.part === 3 ? "深入讨论" : "日常问答"}</span>
        </div>
        <h1 id="ielts-question" className="mt-4 break-words text-[clamp(1.65rem,4vw,2.25rem)] font-semibold leading-[1.35] tracking-[-0.025em] text-foreground">{current.question}</h1>
        {cue ? <ul className={`mt-4 list-disc space-y-2 border-l-2 border-[var(--ds-border-strong)] pl-6 text-sm leading-6 text-muted-foreground ${stage === "recording" ? "max-h-[30svh] overflow-y-auto overscroll-contain sm:max-h-none sm:overflow-visible" : ""}`} aria-label="回答提示">{cue.prompts.map((prompt) => <li key={prompt}>{prompt}</li>)}</ul> : null}
        <div className="mt-6 border-t border-border pt-6">
          {stage === "preparing" ? <div>
            <p className="text-sm font-medium text-muted-foreground">准备时间</p><p className="mt-2 text-4xl font-semibold tabular-nums tracking-tight text-foreground">{timeLabel(prepSeconds)}</p>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">准备结束后自动录音。{current.part === 2 ? "本题最多录制 2 分钟。" : current.part === 1 ? "本题最多录制 30 秒。" : "本题最多录制 1 分钟。"}</p>
            <Button onClick={() => void beginRecording()} disabled={isStarting} size="lg" className="ds-primary-button mt-5 w-full px-6 sm:w-auto"><Mic className="size-4" />{isStarting ? "正在开启麦克风…" : prepSeconds <= 0 ? "开始录音" : "提前开始录音"}</Button>
          </div> : null}
          {stage === "recording" ? <div>
            <p className="inline-flex items-center gap-2 text-sm font-semibold text-red-700" role="status"><span className="size-2 rounded-full bg-red-600" />正在录音</p>
            <p className="mt-3 text-sm text-muted-foreground">回答剩余时间</p>
            <p className="mt-1 text-4xl font-semibold tabular-nums tracking-tight text-foreground" role="timer" aria-label="回答剩余时间">{timeLabel(Math.max(0, maxRecordingSeconds - recordingSeconds))}</p>
            <p className="mt-2 text-xs leading-5 text-muted-foreground">最长 {timeLabel(maxRecordingSeconds)}，时间到后自动结束。</p>
            <Button onClick={() => void finishRecording()} size="lg" className="mt-5 w-full bg-foreground px-6 text-white hover:bg-foreground/90 sm:w-auto"><Square className="size-4" />结束录音</Button>
          </div> : null}
          {stage === "processing" ? <div aria-live="polite" aria-busy="true"><p className="flex items-center gap-2 text-base font-semibold text-foreground"><LoaderCircle className="size-5 animate-spin text-primary" />正在分析你的回答…</p><p className="mt-2 text-sm leading-6 text-muted-foreground">请保持页面打开，较长录音可能需要一点时间。</p></div> : null}
          {stage === "review" ? <div>
            <p className="flex items-center gap-2 text-base font-semibold text-foreground">{asr?.transcript ? <Check className="size-5 text-[var(--ds-success)]" /> : null}{asr?.transcript ? "请确认回答" : "请检查录音"}<span className="ml-auto shrink-0 text-xs font-normal tabular-nums text-muted-foreground">{timeLabel(Math.round(recordingDurationMs / 1000))}</span></p>
            <label htmlFor="ielts-transcript" className="mt-5 block text-sm font-semibold text-foreground">回答文字</label>
            <textarea id="ielts-transcript" value={transcript} onChange={(event) => setTranscript(event.target.value)} rows={6} className="mt-2 w-full min-w-0 resize-y rounded-lg border border-input bg-[var(--ds-surface-subtle)] px-4 py-3 text-base leading-7 text-foreground outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/15" placeholder="回答文字有误时，可在这里修改。" />
            {asr?.transcript ? <p className="mt-2 text-xs leading-5 text-[var(--ds-success)]">回答已分析，可以确认答案。</p> : null}
            {audioUrl ? <div className="mt-5"><p className="text-sm font-medium text-muted-foreground">回听录音</p><audio controls src={audioUrl} className="mt-2 w-full max-w-full" aria-label="试听本题录音" /></div> : null}
            {error ? <p role="alert" className="mt-3 rounded-lg bg-[var(--ds-error-subtle)] p-3 text-sm leading-6 text-[var(--ds-error)]">{error}</p> : null}
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <Button variant="outline" onClick={() => { reset(); audioRef.current = null; setRecordingSeconds(0); setRecordingDurationMs(0); setPrepSeconds(preparationSeconds(current.part)); automaticStartAttemptedRef.current = false; setTranscript(""); setAsr(null); setSoe(null); setError(""); setStage("preparing"); }} size="lg" className={`${!asr?.transcript && !audioRef.current ? "ds-primary-button order-first" : "ds-secondary-button"} w-full sm:w-auto`}><RotateCcw className="size-4" />重新作答</Button>
              {!asr?.transcript && audioRef.current ? <Button variant="outline" onClick={() => void processRecording(audioRef.current!, recordingDurationMs)} size="lg" className="ds-primary-button order-first w-full sm:w-auto">重新分析</Button> : null}
              <Button onClick={confirmAnswer} disabled={!transcript.trim() || !asr?.transcript} size="lg" className={`${asr?.transcript ? "ds-primary-button order-first" : "ds-secondary-button"} w-full sm:w-auto`}>{session.currentQuestionIndex + 1 === session.turns.length ? "完成并查看评分" : "确认并继续"}<ArrowRight className="size-4" /></Button>
            </div>
          </div> : null}
        </div>
        {recorderError && stage === "preparing" ? <p role="alert" className="mt-4 rounded-lg bg-[var(--ds-error-subtle)] p-3 text-sm leading-6 text-[var(--ds-error)]">{recorderError}</p> : null}
      </section>
    </div>
  </main>;
}
