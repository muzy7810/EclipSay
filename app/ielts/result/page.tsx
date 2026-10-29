"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, LoaderCircle, MessageSquareQuote, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePracticeOperation } from "@/hooks/use-practice-operation";
import { createIeltsSession, loadIeltsSession, saveIeltsSession, type IeltsPracticeSession } from "@/lib/ielts/session";

import { ieltsScoreSchema, type IeltsScore as Score } from "@/lib/ielts/score-result";
import { paidOperationKey } from "@/lib/paid-operation";

import { openTraining, savedTrainingScore, trainingOwner, isAccountTrainingId } from "@/lib/training-client";

const CRITERIA: Array<{ key: keyof Pick<Score, "fluencyCoherence" | "lexicalResource" | "grammaticalRangeAccuracy" | "pronunciation">; label: string; english: string }> = [
  { key: "fluencyCoherence", label: "流利度与连贯性", english: "Fluency and Coherence" },
  { key: "lexicalResource", label: "词汇运用", english: "Lexical Resource" },
  { key: "grammaticalRangeAccuracy", label: "语法多样性与准确性", english: "Grammatical Range and Accuracy" },
  { key: "pronunciation", label: "发音", english: "Pronunciation" },
];

export default function IeltsResultPage() {
  const router = useRouter();
  const [session, setSession] = useState<IeltsPracticeSession | null>(null);
  const [score, setScore] = useState<Score | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const attemptedRef = useRef(false);
  const operations = usePracticeOperation();

  const requestScore = useCallback(async (current: IeltsPracticeSession, newAssessment = false) => {
    const operation = operations.begin(180_000);
    if (!operation) return;
    setLoading(true); setError("");
    try {
      const saved = await savedTrainingScore(current, newAssessment);
      if (saved.stored) { setScore(ieltsScoreSchema.parse(saved.result)); return; }
      const turns = current.turns.map((turn) => ({
        part: turn.part,
        question: turn.question,
        answer: turn.answer,
        rawTranscript: turn.deliveryObservation?.rawTranscript,
        soe: turn.soe,
      }));
      if (turns.some((turn) => !turn.answer || !turn.rawTranscript)) throw new Error("部分回答内容不完整，请返回练习页检查。");
      const response = await fetch("/api/ielts/score", {
        signal: operation.signal,
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": paidOperationKey(`ielts-score:${current.id}`) }, body: JSON.stringify({ turns }),
      });
      const result = await response.json().catch(() => ({})) as Score & { error?: string };
      if (!operation.isCurrent()) return;
      if (!response.ok || !result.beta) {
        console.error("ielts_score_failed", { status: response.status, error: result.error });
        throw new Error("暂时无法完成评分，请稍后重试。");
      }
      const validated = ieltsScoreSchema.safeParse(result);
      if (!validated.success) throw new Error("评分内容不完整，请重新生成。");
      setScore(validated.data);
      try { window.sessionStorage.setItem(`eclipsay:ielts:score:v5:${current.id}`, JSON.stringify(result)); }
      catch (storageError) { console.warn("ielts_score_cache_failed", storageError); }
    } catch (caught) {
      if (!operation.isCurrent()) return;
      console.error("ielts_score_request_failed", caught);
      setError(caught instanceof Error ? caught.message : "暂时无法完成评分，请稍后重试。");
    } finally {
      if (operation.isCurrent()) setLoading(false);
      operation.finish();
    }
  }, [operations]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void (async () => {
      if (attemptedRef.current) return;
      attemptedRef.current = true;
      const local = loadIeltsSession();
      const current = local ? await openTraining(local) as IeltsPracticeSession : null;
      if (current) saveIeltsSession(current);
      if (!current) { router.replace("/ielts/setup"); return; }
      if (current.phase !== "complete") { router.replace("/ielts/practice"); return; }
      setSession(current);
      try {
        const cached = window.sessionStorage.getItem(`eclipsay:ielts:score:v5:${current.id}`);
        if (cached && !(await trainingOwner()) && !isAccountTrainingId(current.id)) {
          const result = ieltsScoreSchema.safeParse(JSON.parse(cached));
          if (result.success) { setScore(result.data); setLoading(false); return; }
        }
      } catch { /* Request a fresh score when the cache is invalid. */ }
      void requestScore(current);
    })().catch((caught) => { setError(caught instanceof Error ? caught.message : "记录载入失败。"); setLoading(false); }); }, 0);
    return () => window.clearTimeout(timer);
  }, [requestScore, router]);

  function restart() {
    if (!session) return;
    const fresh = createIeltsSession(session.scope);
    const next = { ...fresh, turns: session.turns.map((turn) => ({ ...turn, answer: undefined, deliveryObservation: undefined, soe: undefined })), questionSet: session.questionSet, currentPart: session.turns[0].part, phase: session.turns[0].part === 2 ? "part2_preparation" as const : session.turns[0].part === 3 ? "part3_question" as const : "part1_question" as const, retryOfSessionId: session.id };
    try { saveIeltsSession(next); router.push("/ielts/practice"); }
    catch { setError("无法保存新的练习，请检查浏览器存储空间后重试。"); }
  }

  if (!session && error) return <main className="ds-v1 p-8"><p role="alert">{error}</p><Link href="/history">查看训练历史</Link></main>;
  if (!session) return <main className="ds-v1 grid min-h-screen place-items-center px-5 text-sm text-muted-foreground" aria-live="polite">正在载入结果…</main>;

  return <main className="ds-v1 min-h-screen px-5 pb-12 pt-4 sm:px-8 sm:pb-16 sm:pt-6">
    <div className="mx-auto max-w-4xl min-w-0">
      <div className="border-b border-border pb-3"><Link href="/ielts/setup" className="inline-flex min-h-11 items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />返回设置</Link></div>
      <Link href="/history" className="mt-4 block text-sm text-primary">训练历史</Link>
      <header className="mt-6 sm:mt-8">
        <p className="text-xs font-medium text-muted-foreground">雅思口语</p>
        <h1 className="mt-2 text-2xl font-semibold leading-snug tracking-tight text-foreground sm:text-3xl">本次口语练习结果</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">已完成 {session.turns.length} 道题。</p>
      </header>
      {loading ? <section className="ds-card mt-6 px-5 py-10 text-center sm:mt-8 sm:py-12" role="status" aria-live="polite" aria-busy="true"><LoaderCircle className="mx-auto size-7 animate-spin text-primary" /><p className="mt-4 font-medium text-foreground">正在整理本次练习结果…</p><p className="mt-2 text-sm leading-6 text-muted-foreground">请保持页面打开。</p></section> : null}
      {error ? <section className="ds-card mt-6 p-5 sm:mt-8 sm:p-7"><p role="alert" className="text-sm leading-6 text-[var(--ds-error)]">{error}</p><Button onClick={() => void requestScore(session, true)} size="lg" className="ds-primary-button mt-5 w-full sm:w-auto">重试评分</Button></section> : null}
      {score ? <>
        <section className="ds-card mt-6 overflow-hidden sm:mt-8" aria-label="综合分数">
          <div className="grid md:grid-cols-[180px_minmax(0,1fr)]">
            <div className="border-b border-border bg-[var(--ds-surface-subtle)] p-5 sm:p-7 md:border-b-0 md:border-r">
              <p className="text-sm font-medium text-muted-foreground">综合分数</p>
              <div className="mt-3 flex items-end gap-2">
                <p className={`font-semibold tracking-tight tabular-nums ${score.overallBand === null ? "text-lg leading-7 text-foreground" : "text-5xl leading-none text-primary"}`}>{score.overallBand === null ? "综合评分暂不可用" : score.overallBand.toFixed(1)}</p>
                {score.overallBand !== null ? <span className="mb-1 text-sm text-[var(--ds-text-muted)]">/ 9</span> : null}
              </div>
              <span className="mt-5 inline-flex rounded-md bg-[var(--ds-primary-subtle)] px-2.5 py-1 text-xs font-semibold text-primary">IELTS Speaking</span>
            </div>
            {score.summary?.trim() ? <div className="min-w-0 p-5 sm:p-7">
              <h2 className="text-lg font-semibold tracking-tight text-foreground">本轮语言表现</h2>
              <p className="mt-3 whitespace-pre-line break-words text-sm leading-7 text-muted-foreground">{score.summary}</p>
            </div> : null}
          </div>
        </section>
        <section className="ds-card mt-5 p-5 sm:mt-6 sm:p-7" aria-labelledby="ielts-dimensions">
          <div className="flex items-baseline justify-between gap-4">
            <h2 id="ielts-dimensions" className="text-xl font-semibold tracking-tight text-foreground">四维能力概览</h2>
            <span className="shrink-0 text-xs text-[var(--ds-text-muted)]">0–9 分</span>
          </div>
          <div className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
            {CRITERIA.map(({ key, label, english }) => {
              const band = score[key].band;
              return <div key={key} className="min-w-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><h3 className="text-sm font-semibold leading-6 text-foreground">{label}</h3><p lang="en" className="mt-0.5 break-words text-xs leading-5 text-[var(--ds-text-muted)]">{english}</p></div>
                  <span className={band === null ? "shrink-0 text-xs leading-6 text-muted-foreground" : "shrink-0 text-xl font-semibold leading-6 tabular-nums text-primary"}>{band === null ? "暂不可评估" : band.toFixed(1)}</span>
                </div>
                {band === null ? <div className="mt-3 h-1.5 rounded-full bg-[var(--ds-border)]" aria-hidden="true" /> : <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--ds-border)]" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={9} aria-valuenow={band}>
                  <div className="h-full rounded-full bg-primary" style={{ width: `${Math.max(0, Math.min(9, band)) / 9 * 100}%` }} />
                </div>}
              </div>;
            })}
          </div>
        </section>
        <section className="ds-card mt-5 px-5 sm:mt-6 sm:px-7" aria-labelledby="ielts-feedback">
          <div className="border-b border-border py-5 sm:py-6"><h2 id="ielts-feedback" className="text-xl font-semibold tracking-tight text-foreground">本轮评分依据</h2></div>
          <div className="divide-y divide-border">
            {CRITERIA.map(({ key, label }) => <article key={key} className="grid min-w-0 gap-3 py-5 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-6 sm:py-6">
              <div className="flex items-start justify-between gap-3 sm:block">
                <h3 className="text-base font-semibold leading-7 text-foreground">{label}</h3>
                <p className={score[key].band === null ? "text-sm leading-7 text-muted-foreground sm:mt-2" : "text-xl font-semibold leading-7 tabular-nums text-primary sm:mt-2"}>{score[key].band === null ? "暂无法可靠评估" : score[key].band.toFixed(1)}</p>
              </div>
              <p className="min-w-0 whitespace-pre-line break-words text-sm leading-7 text-muted-foreground">{score[key].reason}</p>
            </article>)}
          </div>
        </section>
        {score.nextStep?.trim() ? <section className="ds-card mt-5 p-5 sm:mt-6 sm:p-7" aria-labelledby="ielts-next-step">
          <div className="flex items-center gap-2"><MessageSquareQuote className="size-5 shrink-0 text-primary" aria-hidden="true" /><h2 id="ielts-next-step" className="text-xl font-semibold leading-7 tracking-tight text-foreground">下一步练习建议</h2></div>
          <p className="mt-4 whitespace-pre-line break-words rounded-lg bg-[var(--ds-primary-subtle)] p-4 text-sm leading-7 text-foreground sm:p-5">{score.nextStep}</p>
        </section> : null}
      </> : null}
      <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row-reverse"><Button onClick={restart} size="lg" className="ds-primary-button w-full sm:w-auto"><RotateCcw className="size-4" />再练一次</Button><Button variant="outline" onClick={() => router.push("/ielts/setup")} size="lg" className="ds-secondary-button w-full sm:w-auto">返回训练</Button><Button variant="ghost" onClick={() => router.push("/")} size="lg" className="w-full text-muted-foreground sm:w-auto">返回首页</Button></div>
      <p className="mt-8 text-xs leading-5 text-[var(--ds-text-muted)]">以上评分与反馈仅供练习参考。</p>
    </div>
  </main>;
}
