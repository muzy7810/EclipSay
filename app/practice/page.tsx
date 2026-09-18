"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, BookOpenText, BrainCircuit, Check, FileAudio, LoaderCircle, Mic, RotateCcw, ShieldCheck, Shuffle, Square, Star, TimerReset, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAudioRecorder } from "@/hooks/use-audio-recorder";
import { useSpeechTranscription } from "@/hooks/use-speech-transcription";
import { createFollowUp, getDifficultyMeta, getModeConfig, loadSession, replaceMainQuestion, requestGeneratedQuestion, saveSession, type PracticeSession } from "@/lib/practice-session";

type ViewStage = "loading" | "preparing" | "recording" | "transcribing" | "recorded" | "thinking" | "ai-error";

export default function PracticePage() {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [stage, setStage] = useState<ViewStage>("loading");
  const [seconds, setSeconds] = useState(30);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingWarning, setRecordingWarning] = useState("");
  const [aiError, setAiError] = useState("");
  const recordingStartPendingRef = useRef(false);
  const automaticStartAttemptedRef = useRef(false);
  const { audioBlob, audioUrl, errorMessage, microphoneState, start, stop, reset } = useAudioRecorder();
  const {
    errorMessage: transcriptionError,
    isSupported: transcriptionSupported,
    reset: resetTranscription,
    setTranscript,
    statusMessage: transcriptionStatus,
    transcribe,
    transcript,
  } = useSpeechTranscription();
  const modeConfig = getModeConfig(session?.mode ?? "impromptu");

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
    if (modeConfig.preparationType !== "timed") return;
    if (seconds <= 0) {
      if (!automaticStartAttemptedRef.current) {
        automaticStartAttemptedRef.current = true;
        void beginRecording();
      }
      return;
    }
    const timer = window.setTimeout(() => setSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [stage, seconds, beginRecording, modeConfig.preparationType]);

  useEffect(() => {
    if (stage !== "recording") return;
    const timer = window.setInterval(() => setRecordingSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  const currentTurn = session?.turns[session.turns.length - 1];
  const currentQuestion = currentTurn?.question ?? "";
  const totalRounds = (session?.followUpCount ?? modeConfig.followUpCount) + 1;
  const openingLabel = session?.mode === "concept" ? "本轮关键词" : session?.mode === "defense" ? "面试问题" : "主问题";
  const roundLabel = session?.round === 0 ? openingLabel : `追问 ${session?.round}`;
  const progress = (((session?.round ?? 0) + (stage === "thinking" ? .7 : .25)) / totalRounds) * 100;
  const difficultyMeta = getDifficultyMeta(session?.difficulty ?? "普通");

  async function stopRecording() {
    setStage("transcribing");
    const recording = await stop().catch(() => null);
    if (!recording?.size) {
      setRecordingWarning("这次没有生成可播放的录音，请重新录制。");
      setStage("recorded");
      return;
    }
    await transcribe(recording, recordingSeconds * 1000);
    setStage("recorded");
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
    if (!session || session.round !== 0) return;
    const generated = await requestGeneratedQuestion(session.mode).catch(() => undefined);
    const next = replaceMainQuestion(session, generated);
    saveSession(next);
    setSession(next);
    setSeconds(modeConfig.preparationSeconds);
    automaticStartAttemptedRef.current = false;
  }

  async function continueAfterAnswer(answered: PracticeSession, currentRound: number, useFallback = false) {
    if (currentRound >= answered.followUpCount) {
      saveSession({ ...answered, stage: "complete" });
      window.location.href = "/feedback";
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
            turns: answered.turns.map((turn) => ({ question: turn.question, answer: turn.answer })),
          }),
        });
        const result = await response.json() as { question?: string; error?: string };
        if (!response.ok || !result.question) throw new Error(result.error || "AI 暂时没有成功生成追问。");
        nextQuestion = result.question;
        source = "ai";
      } catch (error) {
        setAiError(error instanceof Error ? error.message : "AI 暂时没有成功生成追问。");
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
  if (!session || stage === "loading") return <main className="grid min-h-screen place-items-center text-sm text-slate-500">正在准备练习…</main>;

  return (
    <main className="min-h-screen px-5 py-5 sm:px-8 sm:py-7">
      <div className="mx-auto flex min-h-[calc(100vh-2.5rem)] max-w-5xl flex-col">
        <header className="flex items-center justify-between gap-4">
          <Button variant="ghost" className="-ml-3 rounded-xl text-slate-400 hover:text-slate-700" onClick={() => window.location.href = "/"}><ArrowLeft />退出练习</Button>
          <div className="flex items-center gap-3"><span className="hidden text-sm font-medium text-slate-400 sm:block">{session.modeName}</span><span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-500">第 {session.round + 1} / {totalRounds} 轮</span></div>
        </header>
        <div className="mt-5 h-1 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-primary transition-all duration-500" style={{ width: `${Math.max(8, progress)}%` }} /></div>

        <section className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-[920px] text-center">
            <div className="mb-6 inline-flex items-center gap-2.5 text-sm">
              <span className="inline-flex items-center gap-2 font-semibold text-slate-700">
                {session.round === 0 ? <BrainCircuit className="size-4 text-slate-400" /> : <WandSparkles className="size-4 text-slate-400" />}{session.round > 0 && currentTurn?.source === "ai" ? "AI 动态追问" : roundLabel}
              </span>
              {session.round === 0 && <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/8 px-2.5 py-1 text-xs font-semibold text-primary">
                {session.difficulty}难度
                <span className="flex gap-0.5" aria-label={`${difficultyMeta.stars} 星难度`}>
                  {Array.from({ length: difficultyMeta.stars }, (_, index) => <Star key={index} className="size-3 fill-current" />)}
                </span>
              </span>}
            </div>
            {session.round === 0 && currentTurn?.context && <div className="mx-auto mb-5 max-w-2xl rounded-2xl border border-primary/10 bg-primary/5 px-5 py-3 text-sm leading-6 text-primary">{currentTurn.context}</div>}
            <h1 className="mx-auto max-w-[900px] text-balance text-[clamp(2.25rem,4.2vw,3rem)] font-bold leading-[1.22] tracking-[-0.035em] text-slate-950">{currentQuestion}</h1>

            {stage === "preparing" && <div className="mt-12">
              {modeConfig.preparationType === "research" ? <div className="mx-auto max-w-xl rounded-3xl border border-primary/10 bg-white p-6 sm:p-7">
                <BookOpenText className="mx-auto size-9 text-primary" />
                <p className="mt-4 font-semibold text-slate-950">可以查阅资料，不限准备时间</p>
                <p className="mt-2 text-sm leading-6 text-slate-500">当你认为已经理解这个概念后，再开始解释。请尽量使用自己的语言。</p>
              </div> : <div className="mx-auto grid size-32 place-items-center rounded-full border-[5px] border-primary/10 bg-white">
                <div><div className="text-[2rem] font-semibold tabular-nums tracking-[-0.035em] text-primary">00:{String(seconds).padStart(2, "0")}</div><div className="mt-1 text-xs font-medium text-slate-400">准备时间</div></div>
              </div>}
              <p className="mt-7 text-sm text-slate-400">{session.round === 0 ? modeConfig.preparationHint : session.mode === "defense" ? "直接回应面试官的追问，补充具体细节" : "围绕刚才的回答继续展开"}</p>
              <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button onClick={beginRecording} disabled={microphoneState === "requesting"} size="lg" className="h-12 rounded-xl bg-primary px-7 text-base font-semibold text-primary-foreground shadow-[var(--shadow-primary-button)] hover:bg-primary/90"><Mic />{microphoneState === "requesting" ? "正在请求权限…" : session.round === 0 ? modeConfig.answerLabel : "回答追问"}</Button>
                {session.round === 0 && <Button onClick={() => void changeMainQuestion()} variant="ghost" size="lg" className="h-12 rounded-xl px-5 text-slate-400 hover:bg-transparent hover:text-slate-700"><Shuffle />{session.mode === "concept" ? "换一个概念" : session.mode === "defense" ? "换一道面试题" : "换一道题"}</Button>}
              </div>
              {errorMessage && <div className="mx-auto mt-4 max-w-md rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm leading-6 text-amber-900">{errorMessage}</div>}
            </div>}

            {stage === "recording" && <div className="mt-12">
              <div className="relative mx-auto grid size-36 place-items-center rounded-full bg-primary text-primary-foreground shadow-[var(--shadow-primary-button)]"><span className="absolute inset-0 animate-ping rounded-full bg-primary/20" /><Mic className="relative size-10" /></div>
              <div className="mt-7 text-3xl font-semibold tabular-nums tracking-[-0.04em] text-slate-950">{displayTime}</div>
              <p className="mt-2 text-sm text-slate-500">正在录音 · 结束回答后显示转写结果</p>
              <Button onClick={stopRecording} size="lg" className="mt-6 h-12 rounded-xl bg-slate-950 px-7 text-white hover:bg-slate-800"><Square className="fill-current" />结束回答</Button>
            </div>}

            {stage === "transcribing" && <div className="mt-12">
              <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-white shadow-[0_22px_60px_rgba(31,42,84,.14)]"><LoaderCircle className="size-10 animate-spin text-primary" /></div>
              <p className="mt-6 text-base font-semibold text-slate-950">正在生成转写结果</p>
              <p className="mt-2 text-sm text-slate-500">{transcriptionStatus || "录音已经结束，请稍候…"}</p>
            </div>}

            {stage === "recorded" && <div className="mt-12">
              <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-emerald-50 shadow-[0_22px_60px_rgba(16,185,129,.14)]"><ShieldCheck className="size-10 text-emerald-600" /></div>
              <p className="mt-6 text-lg font-semibold text-slate-950">{audioUrl ? "录音完成" : "回答已结束"} · {displayTime}</p>
              <p className="mt-2 text-sm text-slate-500">{audioUrl ? "先试听录音，再检查自动识别的文字" : "请检查自动识别的文字，或重新录制"}</p>
              <div className="mx-auto mt-6 max-w-2xl rounded-3xl border border-slate-200 bg-white p-5 text-left shadow-[0_18px_55px_rgba(31,42,84,.08)] sm:p-6">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><FileAudio className="size-4 text-primary" />录音试听</div>
                {audioUrl && <audio className="mt-4 w-full" controls preload="metadata" src={audioUrl}>当前浏览器无法播放这段录音。</audio>}
                {!audioUrl && recordingWarning && <p className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-900">{recordingWarning}</p>}
                <label htmlFor="transcript" className="mt-6 block text-sm font-semibold text-slate-900">语音转文字</label>
                <textarea id="transcript" value={transcript} onChange={(event) => setTranscript(event.target.value)} placeholder={transcriptionSupported ? "没有识别到文字时，可以在这里手动补充。" : "当前浏览器无法处理录音，可以在这里手动输入。"} className="mt-3 min-h-32 w-full resize-y rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-base leading-7 text-slate-800 outline-none transition focus:border-primary/50 focus:bg-white focus:ring-4 focus:ring-primary/10" />
                {transcriptionError && <p className="mt-3 text-sm leading-6 text-amber-700">{transcriptionError}</p>}
                <p className="mt-3 text-xs leading-5 text-slate-400">录音保留在当前页面供试听；自动识别时会将录音发送给腾讯云语音识别服务。</p>
              </div>
              <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
                <Button onClick={recordAgain} variant="outline" size="lg" className="h-12 rounded-xl border-slate-200 px-6"><RotateCcw />重新录制</Button>
                {transcriptionError && audioBlob?.size ? <Button onClick={retryTranscription} variant="outline" size="lg" className="h-12 rounded-xl border-slate-200 px-6"><WandSparkles />重新识别</Button> : null}
                <Button onClick={confirmAnswer} disabled={!transcript.trim()} size="lg" className="h-12 rounded-xl bg-primary px-7 text-primary-foreground hover:bg-primary/90"><Check />确认文字并继续</Button>
              </div>
              <p className="mt-4 text-xs text-slate-400">{transcript.trim() ? session.round < session.followUpCount ? "确认后，AI 会结合完整对话生成下一次追问" : "本轮文字会保存为你的真实回答" : "请重新录制，或在转写框中补充文字后继续"}</p>
            </div>}

            {stage === "thinking" && <div className="mt-12">
              <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-white shadow-[0_22px_60px_rgba(31,42,84,.14)]">{session.round >= session.followUpCount ? <Check className="size-10 text-primary" /> : <TimerReset className="size-10 animate-pulse text-primary" />}</div>
              <p className="mt-6 text-base font-semibold text-slate-950">{session.round >= session.followUpCount ? "正在整理本次反馈" : session.mode === "defense" ? "正在准备下一轮面试追问" : "正在根据你的回答生成追问"}</p>
              <p className="mt-2 text-sm text-slate-500">{session.round < session.followUpCount ? "AI 正在阅读完整对话，生成一个紧扣内容的问题" : "请稍候…"}</p>
            </div>}

            {stage === "ai-error" && <div className="mt-12">
              <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-amber-50 shadow-[0_22px_60px_rgba(245,158,11,.14)]"><TimerReset className="size-10 text-amber-600" /></div>
              <p className="mt-6 text-base font-semibold text-slate-950">这次没有生成成功</p>
              <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-slate-500">{aiError}</p>
              <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
                <Button onClick={() => { setAiError(""); setStage("thinking"); void continueAfterAnswer(session, session.round); }} size="lg" className="h-12 rounded-xl bg-primary px-7 text-primary-foreground hover:bg-primary/90">重新生成</Button>
                <Button onClick={() => { setAiError(""); setStage("thinking"); void continueAfterAnswer(session, session.round, true); }} variant="outline" size="lg" className="h-12 rounded-xl border-slate-200 px-6">使用备用追问继续</Button>
              </div>
            </div>}
          </div>
        </section>
      </div>
    </main>
  );
}
