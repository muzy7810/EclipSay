"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, BrainCircuit, Check, Mic, RotateCcw, ShieldCheck, Square, TimerReset, WandSparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAudioRecorder } from "@/hooks/use-audio-recorder";
import { createFollowUp, loadSession, mockAnswer, saveSession, type PracticeSession } from "@/lib/practice-session";

type ViewStage = "loading" | "preparing" | "recording" | "recorded" | "thinking";

export default function PracticePage() {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [stage, setStage] = useState<ViewStage>("loading");
  const [seconds, setSeconds] = useState(30);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const { errorMessage, microphoneState, start, stop, reset } = useAudioRecorder();

  useEffect(() => {
    const current = loadSession();
    if (!current) { window.location.href = "/"; return; }
    setSession(current); setStage("preparing");
  }, []);

  const beginRecording = useCallback(async () => {
    setRecordingSeconds(0);
    const started = await start();
    if (started) setStage("recording");
  }, [start]);

  useEffect(() => {
    if (stage !== "preparing") return;
    if (seconds <= 0) { beginRecording(); return; }
    const timer = window.setTimeout(() => setSeconds((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [stage, seconds, beginRecording]);

  useEffect(() => {
    if (stage !== "recording") return;
    const timer = window.setInterval(() => setRecordingSeconds((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [stage]);

  const currentQuestion = session?.turns[session.turns.length - 1]?.question ?? "";
  const roundLabel = session?.round === 0 ? "主问题" : `追问 ${session?.round}`;
  const progress = (((session?.round ?? 0) + (stage === "thinking" ? .6 : .2)) / 3) * 100;

  async function stopRecording() {
    const recording = await stop();
    if (recording?.size) setStage("recorded");
  }

  async function recordAgain() {
    reset();
    await beginRecording();
  }

  function confirmAnswer() {
    if (!session) return;
    reset();
    setStage("thinking");
    const currentRound = session.round;
    const answered: PracticeSession = {
      ...session,
      turns: session.turns.map((turn, index) => index === session.turns.length - 1 ? { ...turn, answer: mockAnswer(currentRound) } : turn),
    };
    saveSession(answered);
    window.setTimeout(() => {
      if (currentRound >= 2) {
        saveSession({ ...answered, stage: "complete" });
        window.location.href = "/feedback";
        return;
      }
      const next: PracticeSession = {
        ...answered, round: currentRound + 1, stage: "preparing",
        turns: [...answered.turns, { question: createFollowUp(answered) }],
      };
      saveSession(next); setSession(next); setSeconds(12); setStage("preparing");
    }, 950);
  }

  const displayTime = useMemo(() => `${String(Math.floor(recordingSeconds / 60)).padStart(2, "0")}:${String(recordingSeconds % 60).padStart(2, "0")}`, [recordingSeconds]);
  if (!session || stage === "loading") return <main className="grid min-h-screen place-items-center text-sm text-slate-500">正在准备练习…</main>;

  return (
    <main className="min-h-screen px-5 py-5 sm:px-8 sm:py-7">
      <div className="mx-auto flex min-h-[calc(100vh-2.5rem)] max-w-5xl flex-col">
        <header className="flex items-center justify-between gap-4">
          <Button variant="ghost" className="-ml-3 rounded-xl text-slate-500 hover:text-slate-950" onClick={() => window.location.href = "/"}><ArrowLeft />退出练习</Button>
          <div className="flex items-center gap-3"><span className="hidden text-sm font-medium text-slate-500 sm:block">{session.modeName}</span><span className="rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-sm">第 {session.round + 1} / 3 轮</span></div>
        </header>
        <div className="mt-5 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full rounded-full bg-[#1428e6] transition-all duration-500" style={{ width: `${Math.max(8, progress)}%` }} /></div>

        <section className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-3xl text-center">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-white/80 px-3.5 py-2 text-sm font-semibold text-blue-700 shadow-sm">
              {session.round === 0 ? <BrainCircuit className="size-4" /> : <WandSparkles className="size-4" />}{roundLabel}
            </div>
            <h1 className="mx-auto max-w-3xl text-balance text-[clamp(2rem,5vw,4rem)] font-semibold leading-[1.12] tracking-[-0.05em] text-slate-950">{currentQuestion}</h1>

            {stage === "preparing" && <div className="mt-12">
              <div className="mx-auto grid size-36 place-items-center rounded-full border-[10px] border-blue-100 bg-white shadow-[0_22px_60px_rgba(20,40,230,.12)]">
                <div><div className="text-4xl font-semibold tabular-nums tracking-[-0.04em] text-[#1428e6]">00:{String(seconds).padStart(2, "0")}</div><div className="mt-1 text-xs font-medium text-slate-400">准备时间</div></div>
              </div>
              <p className="mt-7 text-sm text-slate-500">可以从「观点 · 原因 · 例子」开始组织</p>
              <Button onClick={beginRecording} disabled={microphoneState === "requesting"} size="lg" className="mt-6 h-12 rounded-xl bg-[#1428e6] px-7 hover:bg-[#1021bf]"><Mic />{microphoneState === "requesting" ? "正在请求权限…" : "开始回答"}</Button>
              {errorMessage && <div className="mx-auto mt-4 max-w-md rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-left text-sm leading-6 text-amber-900">{errorMessage}</div>}
            </div>}

            {stage === "recording" && <div className="mt-12">
              <div className="relative mx-auto grid size-36 place-items-center rounded-full bg-[#1428e6] text-white shadow-[0_22px_65px_rgba(20,40,230,.30)]"><span className="absolute inset-0 animate-ping rounded-full bg-blue-400/25" /><Mic className="relative size-10" /></div>
              <div className="mt-7 text-3xl font-semibold tabular-nums tracking-[-0.04em] text-slate-950">{displayTime}</div>
              <p className="mt-2 text-sm text-slate-500">正在聆听 · 声音仅保存在当前页面</p>
              <Button onClick={stopRecording} size="lg" className="mt-6 h-12 rounded-xl bg-slate-950 px-7 text-white hover:bg-slate-800"><Square className="fill-current" />结束回答</Button>
            </div>}

            {stage === "recorded" && <div className="mt-12">
              <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-emerald-50 shadow-[0_22px_60px_rgba(16,185,129,.14)]"><ShieldCheck className="size-10 text-emerald-600" /></div>
              <p className="mt-6 text-lg font-semibold text-slate-950">录音完成 · {displayTime}</p>
              <p className="mt-2 text-sm text-slate-500">音频已保存在当前页面，尚未上传或转写</p>
              <div className="mt-7 flex flex-col justify-center gap-3 sm:flex-row">
                <Button onClick={recordAgain} variant="outline" size="lg" className="h-12 rounded-xl border-slate-200 px-6"><RotateCcw />重新录制</Button>
                <Button onClick={confirmAnswer} size="lg" className="h-12 rounded-xl bg-[#1428e6] px-7 hover:bg-[#1021bf]"><Check />确认并继续</Button>
              </div>
              <p className="mt-4 text-xs text-slate-400">下一步仍会使用模拟文字生成追问</p>
            </div>}

            {stage === "thinking" && <div className="mt-12">
              <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-white shadow-[0_22px_60px_rgba(31,42,84,.14)]">{session.round >= 2 ? <Check className="size-10 text-blue-600" /> : <TimerReset className="size-10 animate-pulse text-blue-600" />}</div>
              <p className="mt-6 text-base font-semibold text-slate-950">{session.round >= 2 ? "正在整理本次反馈" : "正在根据你的回答生成追问"}</p>
              <p className="mt-2 text-sm text-slate-500">模拟 AI 正在阅读本轮表达…</p>
            </div>}
          </div>
        </section>
      </div>
    </main>
  );
}
