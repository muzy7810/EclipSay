"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ArrowRight, CheckCircle2, LoaderCircle, MessageSquareQuote, RotateCcw, Sparkles, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createSession, getModeConfig, loadSession, requestGeneratedQuestion, saveSession, type PracticeSession } from "@/lib/practice-session";
import { validateScoringResult, type ScoringResult } from "@/lib/scoring/schema";

type ScoreState = "loading" | "ready" | "error";

function scoreStorageKey(sessionId: string) {
  return `speakup-score:${sessionId}`;
}

export default function FeedbackPage() {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [result, setResult] = useState<ScoringResult | null>(null);
  const [scoreState, setScoreState] = useState<ScoreState>("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const requestInFlight = useRef(false);

  const generateScore = useCallback(async (current: PracticeSession) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setScoreState("loading");
    setErrorMessage("");

    try {
      const response = await fetch("/api/scoring", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: current.mode,
          difficulty: current.difficulty,
          turns: current.turns.map((turn) => ({ question: turn.question, answer: turn.answer })),
        }),
      });
      const payload = await response.json().catch(() => ({})) as { result?: unknown; error?: string };
      if (!response.ok || !payload.result) throw new Error(payload.error || "评分生成失败，请重新生成。");

      const parsed = validateScoringResult(payload.result, current.mode);
      window.sessionStorage.setItem(scoreStorageKey(current.id), JSON.stringify(parsed));
      setResult(parsed);
      setScoreState("ready");
    } catch (error) {
      setResult(null);
      setErrorMessage(error instanceof Error ? error.message : "评分生成失败，请重新生成。");
      setScoreState("error");
    } finally {
      requestInFlight.current = false;
    }
  }, []);

  useEffect(() => {
    const current = loadSession();
    if (!current || current.turns.length < current.followUpCount + 1 || current.turns.some((turn) => !turn.answer?.trim())) {
      window.location.href = "/";
      return;
    }
    setSession(current);

    const key = scoreStorageKey(current.id);
    const cached = window.sessionStorage.getItem(key);
    if (cached) {
      try {
        setResult(validateScoringResult(JSON.parse(cached), current.mode));
        setScoreState("ready");
        return;
      } catch {
        window.sessionStorage.removeItem(key);
      }
    }
    void generateScore(current);
  }, [generateScore]);

  async function restart() {
    if (!session) return;
    const generated = await requestGeneratedQuestion(session.mode).catch(() => undefined);
    saveSession(createSession(session.mode, generated));
    window.location.href = "/practice";
  }

  if (!session) return <main className="grid min-h-screen place-items-center text-sm text-slate-500">正在读取本次练习…</main>;
  const modeConfig = getModeConfig(session.mode);

  if (scoreState === "loading") {
    return <main className="grid min-h-screen place-items-center px-5">
      <div className="text-center">
        <div className="mx-auto grid size-24 place-items-center rounded-[2rem] bg-white shadow-[0_22px_60px_rgba(31,42,84,.14)]"><LoaderCircle className="size-10 animate-spin text-blue-600" /></div>
        <h1 className="mt-6 text-xl font-semibold text-slate-950">正在生成本次评分</h1>
        <p className="mt-2 text-sm text-slate-500">AI 正在分析主回答和全部追问，请稍候…</p>
      </div>
    </main>;
  }

  if (scoreState === "error" || !result) {
    return <main className="grid min-h-screen place-items-center px-5">
      <div className="w-full max-w-lg rounded-[2rem] border border-amber-100 bg-white p-8 text-center shadow-[0_24px_70px_rgba(31,42,84,.10)]">
        <div className="mx-auto grid size-20 place-items-center rounded-3xl bg-amber-50"><AlertCircle className="size-9 text-amber-600" /></div>
        <h1 className="mt-6 text-xl font-semibold text-slate-950">评分生成失败</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">{errorMessage || "评分生成失败，请重新生成。"}</p>
        <Button onClick={() => void generateScore(session)} size="lg" className="mt-7 h-12 rounded-xl bg-[#1428e6] px-7 hover:bg-[#1021bf]"><RotateCcw />重新生成评分</Button>
        <p className="mt-4 text-xs text-slate-400">不需要重新完成训练，本次完整问答仍然保留。</p>
      </div>
    </main>;
  }

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <header className="flex items-center justify-between">
          <a href="/" className="flex items-center gap-3" aria-label="EclipSay 即言首页">
            <span className="grid size-10 place-items-center rounded-2xl bg-[#1428e6] text-white"><Sparkles className="size-5" /></span>
            <span className="text-lg font-semibold tracking-[-0.03em] text-slate-950">EclipSay · 即言</span>
          </a>
          <span className="rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">AI 评分完成</span>
        </header>

        <section className="mt-10 grid gap-6 lg:grid-cols-[.78fr_1.22fr]">
          <aside className="rounded-[2rem] bg-[#1428e6] p-7 text-white shadow-[0_28px_70px_rgba(20,40,230,.25)] sm:p-9">
            <p className="text-sm font-semibold text-blue-100">本次综合得分</p>
            <div className="mt-5 flex items-end gap-2"><span className="text-8xl font-semibold leading-none tracking-[-0.08em]">{result.totalScore}</span><span className="mb-2 text-lg text-blue-200">/ 100</span></div>
            <div className="mt-7"><p className="text-xs font-semibold uppercase tracking-[.12em] text-blue-200">AI 综合点评</p><p className="mt-2 text-sm leading-7 text-blue-50">{result.summary}</p></div>
            <div className="mt-8 border-t border-white/20 pt-6"><p className="text-xs font-semibold uppercase tracking-[.12em] text-blue-200">本次题目 · {modeConfig.name}</p><p className="mt-3 text-base leading-7 text-white">{session.turns[0].question}</p></div>
          </aside>

          <div className="space-y-6">
            <section className="rounded-[2rem] border border-white bg-white/90 p-6 shadow-[0_24px_70px_rgba(31,42,84,.10)] sm:p-8">
              <div className="flex items-center justify-between"><div><p className="text-lg font-semibold text-slate-950">四项能力评分</p><p className="mt-1 text-sm text-slate-500">基于本轮完整问答生成</p></div><Target className="size-6 text-blue-600" /></div>
              <div className="mt-7 grid gap-6 sm:grid-cols-2">
                {result.dimensions.map((item) => <div key={item.key}>
                  <div className="flex items-center justify-between gap-4"><span className="text-sm font-semibold text-slate-800">{item.name}</span><span className="text-sm font-semibold tabular-nums text-blue-700">{item.score} / {item.maxScore}</span></div>
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#1428e6]" style={{ width: `${item.score * 4}%` }} /></div>
                  <p className="mt-2 text-sm leading-6 text-slate-500">{item.feedback}</p>
                </div>)}
              </div>
            </section>

            <div className="grid gap-6 sm:grid-cols-2">
              <section className="rounded-[2rem] border border-white bg-white/90 p-6 shadow-[0_18px_55px_rgba(31,42,84,.08)]">
                <div className="flex items-center gap-2 text-emerald-700"><CheckCircle2 className="size-5" /><h2 className="font-semibold">本次优势</h2></div>
                <p className="mt-5 text-sm leading-7 text-slate-600">{result.strength}</p>
              </section>
              <section className="rounded-[2rem] border border-white bg-white/90 p-6 shadow-[0_18px_55px_rgba(31,42,84,.08)]">
                <div className="flex items-center gap-2 text-amber-700"><MessageSquareQuote className="size-5" /><h2 className="font-semibold">最需要改进</h2></div>
                <p className="mt-5 text-sm leading-7 text-slate-600">{result.mainProblem}</p>
              </section>
            </div>

            <section className="flex flex-col gap-5 rounded-[2rem] border border-blue-100 bg-blue-50/80 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
              <div><p className="text-xs font-semibold uppercase tracking-[.12em] text-blue-600">下一步训练</p><p className="mt-2 text-base font-semibold leading-7 text-slate-950">{result.nextStep}</p></div>
              <Button onClick={() => void restart()} size="lg" className="h-12 shrink-0 rounded-xl bg-[#1428e6] px-6 hover:bg-[#1021bf]"><RotateCcw />再来一题</Button>
            </section>
          </div>
        </section>
        <div className="mt-8 flex justify-end"><Button variant="ghost" onClick={() => window.location.href = "/"} className="rounded-xl text-slate-500">返回首页<ArrowRight /></Button></div>
      </div>
    </main>
  );
}
