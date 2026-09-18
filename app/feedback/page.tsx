"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, LoaderCircle, MessageSquareQuote, RotateCcw } from "lucide-react";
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
  const hasStrength = Boolean(result?.strength.trim());

  if (scoreState === "loading") {
    return <main className="grid min-h-screen place-items-center px-5">
      <div className="text-center">
        <div className="mx-auto grid size-24 place-items-center rounded-[2rem] border border-slate-200 bg-white shadow-[0_18px_50px_rgba(15,23,42,.056)]"><LoaderCircle className="size-10 animate-spin text-primary" /></div>
        <h1 className="mt-6 text-xl font-semibold text-slate-950">正在生成本次评分</h1>
        <p className="mt-2 text-sm text-slate-500">AI 正在分析主回答和全部追问，请稍候…</p>
      </div>
    </main>;
  }

  if (scoreState === "error" || !result) {
    return <main className="grid min-h-screen place-items-center px-5">
      <div className="w-full max-w-lg rounded-[2rem] border border-slate-200 bg-white p-8 text-center shadow-[0_18px_50px_rgba(15,23,42,.056)]">
        <div className="mx-auto grid size-20 place-items-center rounded-3xl bg-amber-50"><AlertCircle className="size-9 text-amber-600" /></div>
        <h1 className="mt-6 text-xl font-semibold text-slate-950">评分生成失败</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">{errorMessage || "评分生成失败，请重新生成。"}</p>
        <Button onClick={() => void generateScore(session)} size="lg" className="mt-7 h-12 rounded-xl bg-primary px-7 text-primary-foreground hover:bg-primary/90"><RotateCcw />重新生成评分</Button>
        <p className="mt-4 text-xs text-slate-400">不需要重新完成训练，本次完整问答仍然保留。</p>
      </div>
    </main>;
  }

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between gap-4">
          <a href="/" className="inline-flex items-center gap-3" aria-label="EclipSay 即言首页">
            <span className="grid size-10 place-items-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">E</span>
            <span className="text-lg font-semibold tracking-[-0.03em] text-slate-950">EclipSay · 即言</span>
          </a>
          <span className="rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">AI 评分完成</span>
        </header>

        <div className="mt-10 space-y-6">
          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_18px_50px_rgba(15,23,42,.056)]">
            <div className="grid lg:grid-cols-[240px_1fr]">
              <div className="border-b border-slate-200 bg-primary/5 p-7 sm:p-8 lg:border-b-0 lg:border-r">
                <p className="text-sm font-medium text-slate-500">本次得分</p>
                <div className="mt-5 flex items-end gap-2">
                  <span className="text-7xl font-semibold leading-none tracking-[-0.06em] text-primary sm:text-8xl">{result.totalScore}</span>
                  <span className="mb-2 text-base text-slate-400">/ 100</span>
                </div>
                <span className="mt-7 inline-flex rounded-full border border-primary/15 bg-white px-3 py-1.5 text-xs font-semibold text-primary">{modeConfig.name}</span>
              </div>

              <div className="p-7 sm:p-9">
                <p className="text-xs font-semibold uppercase tracking-[.12em] text-primary">AI 综合点评</p>
                <h1 className="mt-4 text-balance text-2xl font-semibold leading-[1.35] tracking-[-0.025em] text-slate-950 sm:text-[2rem]">{result.summaryTitle}</h1>
                <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">{result.summary}</p>
              </div>
            </div>
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-slate-950">四项能力评分</h2>
                <p className="mt-1 text-sm text-slate-500">每项 25 分，共 100 分</p>
              </div>
            </div>

            <div className="mt-7 grid gap-4 sm:grid-cols-2">
              {result.dimensions.map((item) => (
                <article key={item.key} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-5">
                  <div className="flex items-start justify-between gap-4">
                    <h3 className="text-base font-semibold text-slate-900">{item.name}</h3>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">{item.score} / {item.maxScore}</span>
                  </div>
                  <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200">
                    <div className="h-full rounded-full bg-primary" style={{ width: `${item.score * 4}%` }} />
                  </div>
                  <p className="mt-4 text-sm font-semibold leading-6 text-slate-900">{item.diagnosis}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-500">{item.evidence}</p>
                </article>
              ))}
            </div>
          </section>

          <div className="grid gap-6 md:grid-cols-2">
            <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-7">
              <div className={`flex items-center gap-2 ${hasStrength ? "text-emerald-700" : "text-slate-500"}`}>
                {hasStrength ? <CheckCircle2 className="size-5" /> : null}
                <h2 className="font-semibold">{hasStrength ? "做得不错" : "本轮表现"}</h2>
              </div>
              <p className="mt-5 text-sm leading-7 text-slate-600">
                {hasStrength ? result.strength : "暂未形成足够完整的回答，因此本轮没有识别出稳定的表达优势。"}
              </p>
            </section>

            <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-7">
              <div className="flex items-center gap-2 text-amber-700">
                <MessageSquareQuote className="size-5" />
                <h2 className="font-semibold">最需改进</h2>
              </div>
              <p className="mt-5 text-sm leading-7 text-slate-600">{result.mainProblem}</p>
            </section>
          </div>

          <section className="rounded-3xl border border-primary/15 bg-primary/5 p-6 sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[.12em] text-primary">下一步这样练</p>
            <p className="mt-3 max-w-4xl text-base leading-7 text-slate-800">{result.nextStep}</p>
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-6 [&::-webkit-details-marker]:hidden sm:p-8">
                <span>
                  <span className="block text-lg font-semibold text-slate-950">本轮完整对话</span>
                  <span className="mt-1 block text-sm text-slate-500">共 {session.turns.length} 轮，包含主问题和全部追问</span>
                </span>
                <ChevronDown className="size-5 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
              </summary>
              <div className="border-t border-slate-200 px-6 pb-6 sm:px-8 sm:pb-8">
                <div className="divide-y divide-slate-200">
                  {session.turns.map((turn, index) => (
                    <div key={`${index}-${turn.question}`} className="py-7 first:pt-6 last:pb-0">
                      <span className="inline-flex rounded-full bg-primary/8 px-3 py-1 text-xs font-semibold text-primary">{index === 0 ? "主问题" : `追问 ${index}`}</span>
                      <p className="mt-4 text-base font-medium leading-7 text-slate-900">{turn.question}</p>
                      <div className="mt-5 rounded-2xl bg-slate-50 p-4 sm:p-5">
                        <p className="text-xs font-semibold text-slate-400">你的回答</p>
                        <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-600">{turn.answer?.trim() || "未形成有效回答"}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </details>
          </section>

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
            <Button onClick={() => window.location.href = "/"} variant="outline" size="lg" className="h-12 w-full rounded-xl border-slate-200 px-6 sm:w-auto">结束练习</Button>
            <Button onClick={() => void restart()} size="lg" className="h-12 w-full rounded-xl bg-primary px-6 text-primary-foreground hover:bg-primary/90 sm:w-auto"><RotateCcw />再来一题</Button>
          </div>
        </div>
      </div>
    </main>
  );
}