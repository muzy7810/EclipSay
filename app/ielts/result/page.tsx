"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, LoaderCircle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createIeltsSession, loadIeltsSession, saveIeltsSession, type IeltsPracticeSession } from "@/lib/ielts/session";

type Criterion = { band: number; reason: string };
type PronunciationCriterion = { band: number | null; reason: string };
type Score = {
  fluencyCoherence: Criterion;
  lexicalResource: Criterion;
  grammaticalRangeAccuracy: Criterion;
  pronunciation: PronunciationCriterion;
  overallBand: number | null;
  summary: string;
  nextStep: string;
  beta: true;
};

const CRITERIA: Array<{ key: keyof Pick<Score, "fluencyCoherence" | "lexicalResource" | "grammaticalRangeAccuracy" | "pronunciation">; label: string }> = [
  { key: "fluencyCoherence", label: "流利度与连贯性" },
  { key: "lexicalResource", label: "词汇运用" },
  { key: "grammaticalRangeAccuracy", label: "语法多样性与准确性" },
  { key: "pronunciation", label: "发音" },
];

export default function IeltsResultPage() {
  const router = useRouter();
  const [session, setSession] = useState<IeltsPracticeSession | null>(null);
  const [score, setScore] = useState<Score | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const attemptedRef = useRef(false);

  const requestScore = useCallback(async (current: IeltsPracticeSession) => {
    setLoading(true); setError("");
    try {
      const turns = current.turns.map((turn) => ({
        part: turn.part,
        question: turn.question,
        answer: turn.answer,
        rawTranscript: turn.deliveryObservation?.rawTranscript,
        soe: turn.soe,
      }));
      if (turns.some((turn) => !turn.answer || !turn.rawTranscript)) throw new Error("部分回答内容不完整，请返回练习页检查。");
      const response = await fetch("/api/ielts/score", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ turns }),
      });
      const result = await response.json().catch(() => ({})) as Score & { error?: string };
      if (!response.ok || !result.beta) {
        console.error("ielts_score_failed", { status: response.status, error: result.error });
        throw new Error("暂时无法完成评分，请稍后重试。");
      }
      setScore(result);
      window.sessionStorage.setItem(`eclipsay:ielts:score:v5:${current.id}`, JSON.stringify(result));
    } catch (caught) {
      console.error("ielts_score_request_failed", caught);
      setError("暂时无法完成评分，请稍后重试。");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (attemptedRef.current) return;
      attemptedRef.current = true;
      const current = loadIeltsSession();
      if (!current) { router.replace("/ielts/setup"); return; }
      if (current.phase !== "complete") { router.replace("/ielts/practice"); return; }
      setSession(current);
      try {
        const cached = window.sessionStorage.getItem(`eclipsay:ielts:score:v5:${current.id}`);
        if (cached) {
          const result = JSON.parse(cached) as Score;
          if (result.beta && (typeof result.overallBand === "number" || result.overallBand === null)) { setScore(result); setLoading(false); return; }
        }
      } catch { /* Request a fresh score when the cache is invalid. */ }
      void requestScore(current);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [requestScore, router]);

  function restart() {
    if (!session) return;
    const next = { ...createIeltsSession(session.scope), retryOfSessionId: session.id };
    saveIeltsSession(next);
    router.push("/ielts/practice");
  }

  if (!session) return <main className="grid min-h-screen place-items-center text-sm text-slate-500">正在载入结果…</main>;

  return <main className="min-h-screen px-4 pb-14 pt-5 sm:px-8 sm:pt-8">
    <div className="mx-auto max-w-3xl">
      <div className="border-b border-border pb-4"><Link href="/ielts/setup" className="inline-flex items-center gap-2 text-sm font-medium text-slate-600 hover:text-slate-950"><ArrowLeft className="size-4" />返回设置</Link></div>
      <header className="mt-9">
        <p className="section-kicker">雅思口语</p>
        <h1 className="page-title mt-2">本次口语练习结果</h1>
        <p className="mt-3 text-sm text-slate-600">已完成 {session.turns.length} 道题。</p>
      </header>
      {loading ? <section className="quiet-panel mt-9 px-6 py-14 text-center" aria-live="polite"><LoaderCircle className="mx-auto size-10 animate-spin text-primary" /><p className="mt-4 font-medium text-slate-800">正在整理本次练习结果…</p><p className="mt-2 text-sm text-slate-500">请保持页面打开。</p></section> : null}
      {error ? <section className="quiet-panel mt-9 p-6"><p role="alert" className="text-sm text-red-700">{error}</p><Button onClick={() => void requestScore(session)} className="primary-action mt-5">重试评分</Button></section> : null}
      {score ? <>
        <section className="mt-9 rounded-[1.25rem] bg-[#17373d] p-7 text-white sm:p-9">
          <p className="text-sm text-white/65">综合分数</p>
          <p className={`mt-2 font-semibold tracking-tight tabular-nums ${score.overallBand === null ? "text-3xl sm:text-4xl" : "text-6xl sm:text-7xl"}`}>{score.overallBand === null ? "综合评分暂不可用" : score.overallBand.toFixed(1)}</p>
        </section>
        <section className="mt-6 grid gap-4 sm:grid-cols-2" aria-label="四项评分">
          {CRITERIA.map(({ key, label }) => <article key={key} className="quiet-panel p-5">
          <div className="flex items-start justify-between gap-3"><h2 className="text-sm font-semibold leading-6 text-slate-900">{label}</h2><span className="text-2xl font-semibold tabular-nums text-primary">{score[key].band === null ? "暂无法可靠评估" : score[key].band.toFixed(1)}</span></div>
            <p className="mt-3 text-xs font-medium text-slate-500">本轮评分依据</p>
            <p className="mt-1 text-sm leading-6 text-slate-600">{score[key].reason}</p>
          </article>)}
        </section>
        <section className="quiet-panel mt-5 border-l-[3px] border-l-primary p-5 sm:p-6"><h2 className="text-sm font-semibold text-foreground">下一步练习建议</h2><p className="mt-2 text-sm leading-7 text-slate-600">{score.nextStep}</p></section>
      </> : null}
      <div className="mt-7 flex flex-wrap gap-3 pb-8"><Button variant="outline" onClick={restart} className="min-h-11 rounded-xl"><RotateCcw className="size-4" />再练一次</Button><Button variant="outline" onClick={() => router.push("/")} className="min-h-11 rounded-xl">返回首页</Button></div>
      <p className="pb-2 text-xs leading-5 text-slate-400">以上评分与反馈仅供练习参考。</p>
    </div>
  </main>;
}
