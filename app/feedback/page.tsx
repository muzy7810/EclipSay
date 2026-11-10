"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, ChevronDown, LoaderCircle, MessageSquareQuote, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { usePracticeOperation } from "@/hooks/use-practice-operation";
import { getModeCopy, getScoringNames, getUi } from "@/lib/i18n";
import { createRetrySession, createSession, loadSession, requestGeneratedQuestion, saveSession, type PracticeSession } from "@/lib/practice-session";
import { validateEvaluationResult, type EvaluationResult } from "@/lib/scoring/schema";
import { calculateDeliveryMetrics } from "@/lib/delivery/metrics";
import { verifiedDeliveryFeedback } from "@/lib/delivery/feedback";
import { paidOperationKey } from "@/lib/paid-operation";

import { openTraining, savedTrainingScore, SavedScoreBlockedError, trainingOwner, trainingRequest, isAccountTrainingId, type TrainingDetail, type TrainingEvaluation } from "@/lib/training-client";

import { archiveGuestSnapshot } from "@/lib/guest-history";
import { canScoreCompletedInterview, interviewCompletionNotice, presentInterviewQuestion } from "@/lib/background-contract";
import type { Turn } from "@/lib/practice-session";

type ScoreState = "loading" | "ready" | "error";

function readScoreCache(key: string) {
  try { return window.sessionStorage.getItem(key); } catch { return null; }
}

function scoreStorageKey(sessionId: string) {
  return `speakup-score:${sessionId}`;
}

function refreshCachedDelivery(result: EvaluationResult, session: PracticeSession): EvaluationResult {
  const observations = session.turns.flatMap((turn) => turn.deliveryObservation ? [turn.deliveryObservation] : []);
  const fluency = result.deliveryPerformance.fluency;
  if (!observations.length || result.deliveryPerformance.status !== "available" || !fluency) return result;
  const metrics = calculateDeliveryMetrics(observations, session.trainingLanguage ?? session.language ?? "zh");
  return { ...result, deliveryPerformance: {
    ...result.deliveryPerformance,
    fluency: { ...fluency, ...verifiedDeliveryFeedback(metrics, fluency, "zh"),
      fillerCandidateCount: metrics.fluency.fillerCandidateCount,
      repetitionCandidateCount: metrics.fluency.repetitionCandidateCount,
    },
  } };
}

function FeedbackQuestion({turn,personalized}:{turn:Turn;personalized:boolean}) {
  if(!personalized)return <p className="mt-4 text-base font-medium leading-7 text-foreground">{turn.question}</p>;
  const presented=presentInterviewQuestion(turn.question);
  return <>
    <p className="mt-4 text-base font-medium leading-7 text-foreground">{presented.question}</p>
    {presented.context ? <details className="mt-2 text-sm leading-6 text-muted-foreground"><summary className="cursor-pointer">查看本题引用的已确认资料</summary><p className="mt-2 whitespace-pre-wrap">{presented.context}</p></details>:null}
  </>;
}

export default function FeedbackPage() {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [previousResult, setPreviousResult] = useState<EvaluationResult | null>(null);
  const [currentEvaluation, setCurrentEvaluation] = useState<TrainingEvaluation | null>(null);
  const [previousEvaluation, setPreviousEvaluation] = useState<TrainingEvaluation | null>(null);
  const [scoreState, setScoreState] = useState<ScoreState>("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [scoreRetryBlocked, setScoreRetryBlocked] = useState(false);
  const [isRestarting, setIsRestarting] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const requestInFlight = useRef(false);
  const restartPendingRef = useRef(false);
  const retryPendingRef = useRef(false);
  const operations = usePracticeOperation();

  const trainingLanguage = session?.trainingLanguage ?? session?.language ?? "zh";
  const brandTitle = getUi("zh").brandTitle;
  const t = getUi("zh");
  const dimensionNames = session ? getScoringNames(session.mode, "zh") : [];

  const generateScore = useCallback(async (current: PracticeSession, newAssessment = false) => {
    if (requestInFlight.current) return;
    const operation = operations.begin(90_000);
    if (!operation) return;
    requestInFlight.current = true;
    setScoreState("loading");
    setErrorMessage("");
    setScoreRetryBlocked(false);

    try {
      const saved = await savedTrainingScore(current, newAssessment);
      if (saved.stored) {
        const parsed = validateEvaluationResult(saved.result, current.mode);
        setCurrentEvaluation(saved.evaluation ?? null); setResult(parsed); setScoreState("ready"); return;
      }
      const response = await fetch("/api/scoring", {
        signal: operation.signal,
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": paidOperationKey(`scoring:${current.id}`) },
        body: JSON.stringify({
          mode: current.mode,
          difficulty: current.difficulty,
          trainingLanguage: current.trainingLanguage,
          feedbackLanguage: "zh",
          turns: current.turns.map((turn) => ({ question: turn.question, answer: turn.answer, deliveryObservation: turn.deliveryObservation })),
          task: current.turns[0]?.task,
          questionTypeId: current.turns[0]?.questionTypeId,
          recommendedFrameworkId: current.turns[0]?.recommendedFrameworkId,
          selectedFrameworkId: current.turns[0]?.selectedFrameworkId,
          frameworkSnapshot: current.turns[0]?.frameworkSnapshot,
        }),
      });
      const payload = await response.json().catch(() => ({})) as { result?: unknown; error?: string };
      if (!operation.isCurrent()) return;
      if (!response.ok || !payload.result) throw new Error(payload.error || t.feedback.errorTitle);

      const parsed = validateEvaluationResult(payload.result, current.mode);
      try { window.sessionStorage.setItem(scoreStorageKey(current.id), JSON.stringify(parsed)); }
      catch (storageError) { console.warn("practice_score_cache_failed", storageError); }
      archiveGuestSnapshot(current, parsed);
      setResult(parsed);
      setScoreState("ready");
    } catch (error) {
      if (!operation.isCurrent()) return;
      setResult(null);
      setScoreRetryBlocked(error instanceof SavedScoreBlockedError);
      setErrorMessage(error instanceof Error ? error.message : t.feedback.errorTitle);
      setScoreState("error");
    } finally {
      operation.finish();
      requestInFlight.current = false;
    }
  }, [t, operations]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void (async () => {
    const local = loadSession();
    const current = local ? await openTraining(local) as PracticeSession : null;
    if (current) saveSession(current);
    if (!current || !canScoreCompletedInterview(current)) {
      window.location.href = "/";
      return;
    }
    setSession(current);

    const owner = await trainingOwner();
    setPreviousResult(null); setPreviousEvaluation(null); setCurrentEvaluation(null);
    if (current.retryOfSessionId) {
      if (owner) {
        // Comparison uses the same authenticated owner boundary as this result.
        // A local cache is never accepted as an account evaluation.
        try {
          const previous = await trainingRequest<TrainingDetail>(`/${encodeURIComponent(current.retryOfSessionId)}`);
          const evaluation = previous.evaluations.at(-1);
          if (evaluation?.status === "succeeded" && previous.snapshot.mode === current.mode) {
            setPreviousEvaluation(evaluation);
            setPreviousResult(validateEvaluationResult(evaluation.result, current.mode));
          }
        } catch { setPreviousResult(null); }
      } else if (!isAccountTrainingId(current.retryOfSessionId)) {
        const previousCached = readScoreCache(scoreStorageKey(current.retryOfSessionId));
        if (previousCached) {
          try { setPreviousResult(validateEvaluationResult(JSON.parse(previousCached), current.mode)); }
          catch { setPreviousResult(null); }
        }
      }
    }

    const key = scoreStorageKey(current.id);
    const cached = readScoreCache(key);
    if (cached && !owner && !isAccountTrainingId(current.id)) {
      try {
        // Repair delivery-only legacy cache data without rescoring the answer.
        const parsed = refreshCachedDelivery(validateEvaluationResult(JSON.parse(cached), current.mode), current);
        setResult(parsed);
        setScoreState("ready");
        return;
      } catch {
        try { window.sessionStorage.removeItem(key); } catch { /* Recompute without a cache. */ }
      }
    }
    void generateScore(current);
    })().catch((error) => { setScoreState("error"); setErrorMessage(error instanceof Error ? error.message : "记录读取失败。"); }); }, 0);
    return () => window.clearTimeout(timer);
  }, [generateScore]);

  async function restart() {
    if(session?.personalized){window.location.assign('/interview');return;}
    if (!session || restartPendingRef.current) return;
    const operation = operations.begin(45_000);
    if (!operation) return;
    restartPendingRef.current = true;
    setIsRestarting(true);
    try {
      const generated = await requestGeneratedQuestion(session.mode, trainingLanguage, undefined, operation.signal).catch(() => undefined);
      if (!operation.isCurrent()) return;
      const next=createSession(session.mode, generated, trainingLanguage);
      if(session.mode==="defense"&&session.followUpCount===2)next.followUpCount=2;
      saveSession(next);
      window.location.href = "/practice";
    } catch {
      if (operation.isCurrent()) setErrorMessage(t.feedback.retryError);
    } finally {
      operation.finish();
      restartPendingRef.current = false;
      setIsRestarting(false);
    }
  }

  function retry() {
    if (!session || retryPendingRef.current) return;
    retryPendingRef.current = true;
    setIsRetrying(true);
    setErrorMessage("");
    try {
      saveSession(createRetrySession(session));
      window.location.href = "/practice";
    } catch {
      setErrorMessage(t.feedback.retryError);
      retryPendingRef.current = false;
      setIsRetrying(false);
    }
  }

  if (!session && errorMessage) return <main className="ds-v1 p-8"><p role="alert">{errorMessage}</p><Link href="/history">查看训练历史</Link></main>;
  if (!session) return <main className="ds-v1 grid min-h-screen place-items-center px-5 text-sm text-muted-foreground" aria-live="polite">{t.feedback.loading}</main>;
  const modeName = getModeCopy(session.mode, "zh").name;

  if (scoreState === "loading") {
    return <main className="ds-v1 grid min-h-screen place-items-center px-5">
      <div className="max-w-sm text-center" role="status" aria-live="polite">
        <LoaderCircle className="mx-auto size-7 animate-spin text-primary" />
        <h1 className="mt-5 text-xl font-semibold text-foreground">{t.feedback.generating}</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{t.feedback.analyzing}</p>
      </div>
    </main>;
  }

  if (scoreState === "error" || !result) {
    return <main className="ds-v1 grid min-h-screen place-items-center px-5">
      <div className="ds-card w-full max-w-lg p-6 text-center sm:p-8" role="alert">
        <div className="mx-auto grid size-12 place-items-center rounded-lg bg-[var(--ds-warning-subtle)]"><AlertCircle className="size-6 text-[var(--ds-warning)]" /></div>
        <h1 className="mt-6 text-xl font-semibold text-foreground">{scoreRetryBlocked ? "暂时没有 AI 评分" : t.feedback.errorTitle}</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{errorMessage || t.feedback.errorTitle}</p>
        {!scoreRetryBlocked && <Button onClick={() => void generateScore(session, true)} size="lg" className="ds-primary-button mt-6 w-full sm:w-auto"><RotateCcw />{t.feedback.regenerate}</Button>}
        <p className="mt-4 text-xs text-[var(--ds-text-muted)]">{t.feedback.keepAnswer}</p><Link href="/history" className="mt-4 block text-sm text-primary">查看训练历史与保存状态</Link>
        {session.mode === "defense" && <details className="mt-6 border-t border-border pt-4 text-left">
          <summary className="cursor-pointer font-semibold text-foreground">复盘本次面试</summary>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{interviewCompletionNotice(session, "zh") ?? "逐题查看已保存的回答。"}复盘时可以检查：是否先回答了问题、是否说清了自己的行动、是否给出了可以核对的结果或依据。</p>
          {session.turns.filter(turn => turn.answer?.trim()).map((turn, index) => <section key={index} className="mt-4 rounded-lg bg-muted/50 p-4">
            <h2 className="text-sm font-semibold">第 {index + 1} 轮</h2>
            <FeedbackQuestion turn={turn} personalized={Boolean(session.personalized)} />
            <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-muted-foreground">{turn.answer}</p>
          </section>)}
        </details>}
        {session.mode === "defense" && <Link href={`/interview?language=${trainingLanguage}`} className="mt-4 block text-sm text-primary">开始新一场面试</Link>}
      </div>
    </main>;
  }

  const content = result.contentPerformance;
  const delivery = result.deliveryPerformance;
  const previousContent = previousResult?.contentPerformance;
  const previousDelivery = previousResult?.deliveryPerformance;
  const mainIssueEvidence = content.mainIssueEvidence?.trim() ?? "";
  const isBasicMode = session.mode === "impromptu" || session.mode === "concept";
  const previousDimensionByKey = new Map(previousContent?.dimensions.map((item) => [item.key, item]) ?? []);
  const comparisonDelta = previousContent ? content.totalScore - previousContent.totalScore : 0;
  const comparisonCompatible = Boolean(previousResult && currentEvaluation?.rubric_version && previousEvaluation?.rubric_version && currentEvaluation.rubric_version === previousEvaluation.rubric_version);
  const comparisonImprovedCount = previousResult
    ? content.dimensions.filter((item) => item.score > (previousDimensionByKey.get(item.key)?.score ?? item.score)).length
    : 0;
  const comparisonDeclinedCount = previousResult
    ? content.dimensions.filter((item) => item.score < (previousDimensionByKey.get(item.key)?.score ?? item.score)).length
    : 0;
  const completionNotice = interviewCompletionNotice(session, "zh");

  return (
    <main className="ds-v1 product-page">
      <div className="product-container product-container--standard">

        {completionNotice ? <p role="status" className="ds-card mt-5 border-primary/20 bg-[var(--ds-primary-subtle)] p-4 text-sm leading-7 text-foreground">{completionNotice}</p> : null}

        <div className="mt-5 flex flex-col gap-5 sm:mt-6 sm:gap-6">
          <section className="ds-card order-1 overflow-hidden">
            <div className="grid md:grid-cols-[180px_minmax(0,1fr)]">
              <div className="border-b border-border bg-[var(--ds-surface-subtle)] p-5 sm:p-7 md:border-b-0 md:border-r">
                <p className="text-sm font-medium text-muted-foreground">{t.feedback.score}</p>
                <div className="mt-3 flex items-end gap-2">
                  <span className="text-5xl font-semibold tabular-nums leading-none tracking-tight text-primary">{content.totalScore}</span>
                  <span className="mb-2 text-base text-[var(--ds-text-muted)]">/ 100</span>
                </div>
                <span className="mt-5 inline-flex rounded-md bg-[var(--ds-primary-subtle)] px-2.5 py-1 text-xs font-semibold text-primary">{modeName}</span>
              </div>

              <div className="min-w-0 p-5 sm:p-7">
                <p className="text-sm font-medium text-muted-foreground">{t.feedback.summary}</p>
                <h1 className="mt-3 break-words text-xl font-semibold leading-relaxed tracking-tight text-foreground sm:text-2xl">{content.summaryTitle}</h1>
                <p className="mt-3 max-w-3xl break-words text-sm leading-7 text-muted-foreground">{content.summary}</p>
              </div>
            </div>
          </section>

          <section className="ds-card order-2 p-5 sm:p-7">
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground">本轮表现</h2>
            <div className="mt-6">
              <h3 className="text-sm font-semibold text-foreground">内容表现</h3>
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                {content.dimensions.map((item, index) => (
                  <article key={item.key} className="rounded-lg bg-[var(--ds-surface-subtle)] p-4">
                    <div className="flex items-start justify-between gap-3">
                      <h4 className="text-sm font-semibold leading-5 text-foreground">{dimensionNames[index] ?? item.name}</h4>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">{item.score}<span className="text-xs font-normal text-[var(--ds-text-muted)]">/{item.maxScore}</span></span>
                    </div>
                    <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-[var(--ds-border)]">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${item.score * 4}%` }} />
                    </div>
                    <p className="mt-3 text-sm leading-6 text-muted-foreground">{item.diagnosis}</p>
                  </article>
                ))}
              </div>
            </div>
            <div className="mt-7 border-t border-border pt-6">
            <h3 className="text-sm font-semibold text-foreground">表达表现</h3>
            {delivery.status === "available" && delivery.speakingRate && delivery.fluency ? (
              <>
                <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-xl bg-[var(--ds-surface-subtle)] px-4 py-3"><p className="text-xs text-muted-foreground">语速</p><p className="mt-1 text-base font-semibold text-foreground">{delivery.speakingRate.value} {delivery.speakingRate.unit === "chars_per_minute" ? "字/分钟" : "词/分钟"}</p><p className="text-xs text-[var(--ds-text-muted)]">{delivery.speakingRate.level === "slow" ? "偏慢" : delivery.speakingRate.level === "fast" ? "偏快" : "正常"}</p></div>
                  <div className="rounded-xl bg-[var(--ds-surface-subtle)] px-4 py-3"><p className="text-xs text-muted-foreground">填充表达</p><p className="mt-1 text-base font-semibold text-foreground">{delivery.fluency.fillerCount} 次</p></div>
                  <div className="rounded-xl bg-[var(--ds-surface-subtle)] px-4 py-3"><p className="text-xs text-muted-foreground">重复表达</p><p className="mt-1 text-base font-semibold text-foreground">{delivery.fluency.repetitionCount} 次</p></div>
                  <div className="rounded-xl bg-[var(--ds-surface-subtle)] px-4 py-3"><p className="text-xs text-muted-foreground">明显停顿</p><p className="mt-1 text-base font-semibold text-foreground">{delivery.pauseAnalysis?.status === "available" ? `${delivery.pauseAnalysis.significantPauseCount ?? 0} 次` : "暂不可用"}</p></div>
                </div>
                {delivery.pauseAnalysis?.status === "available" && delivery.pauseAnalysis.source === "sentence" ? <p className="mt-3 text-xs text-[var(--ds-text-muted)]">停顿数据来自句级时间戳，属于粗粒度分析。</p> : null}
                {delivery.fluency.fillerWords.length ? <p className="mt-3 text-xs text-muted-foreground">高频填充词：{delivery.fluency.fillerWords.map((item) => `“${item.word}” ×${item.count}`).join("、")}</p> : null}
                <p className="mt-3 text-sm leading-6 text-muted-foreground">{delivery.fluency.feedback}</p>
              </>
            ) : <p className="mt-4 text-sm leading-6 text-muted-foreground">本次记录没有可用的录音时长或原始语音转写，只评价回答内容，不推断语速、停顿或发音。</p>}
            </div>
          </section>

          <section className="ds-card order-3 p-5 sm:p-7">
            <div className="flex items-center gap-2 text-primary"><MessageSquareQuote className="size-5" /><h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground">本轮最该改的一件事</h2></div>
            <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_1fr]">
              <div><p className="text-xs font-semibold text-[var(--ds-text-muted)]">问题</p><p className="mt-2 text-lg font-semibold leading-7 text-foreground">{content.mainProblem}</p></div>
              {mainIssueEvidence ? <div><p className="text-xs font-semibold text-[var(--ds-text-muted)]">为什么</p><p className="mt-2 text-sm leading-6 text-muted-foreground">{mainIssueEvidence}</p></div> : null}
            </div>
            <div className="mt-5 rounded-lg bg-primary/5 p-5"><p className="text-xs font-semibold text-primary">下一轮怎么做</p><p className="mt-2 text-base leading-7 text-foreground">{content.nextStep}</p></div>
          </section>

          {comparisonCompatible ? (
            <section className="ds-card order-4 p-5 sm:p-7">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground">{t.feedback.comparisonTitle}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{t.feedback.comparisonSubtitle}</p>
                </div>
                <span className={`inline-flex self-start rounded-full border px-3 py-1.5 text-xs font-semibold ${comparisonDelta > 0 ? "border-emerald-100 bg-emerald-50 text-emerald-700" : comparisonDelta < 0 ? "border-amber-100 bg-amber-50 text-amber-700" : "border-border bg-[var(--ds-surface-subtle)] text-muted-foreground"}`}>
                  {comparisonDelta > 0 ? `+${comparisonDelta}` : comparisonDelta}
                </span>
              </div>

              <div className="mt-7 grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-5">
                <div className="rounded-lg bg-[var(--ds-surface-subtle)] p-4 text-center">
                  <p className="text-xs font-semibold text-[var(--ds-text-muted)]">{t.feedback.comparisonPrevious}</p>
                  <p className="mt-2 text-3xl font-semibold tabular-nums text-foreground">{previousContent?.totalScore}</p>
                </div>
                <span className="text-xl text-[var(--ds-text-muted)]">→</span>
                <div className="rounded-lg bg-primary/5 p-4 text-center">
                  <p className="text-xs font-semibold text-primary">{t.feedback.comparisonCurrent}</p>
                  <p className="mt-2 text-3xl font-semibold tabular-nums text-primary">{content.totalScore}</p>
                </div>
              </div>

              <div className="mt-6 grid gap-4 sm:grid-cols-2">
                {content.dimensions.map((item, index) => {
                  const previousScore = previousDimensionByKey.get(item.key)?.score ?? item.score;
                  const delta = item.score - previousScore;
                  return (
                    <div key={`${item.key}-comparison`} className="rounded-lg bg-[var(--ds-surface-subtle)] p-4">
                      <p className="text-xs font-semibold text-muted-foreground">{dimensionNames[index] ?? item.name}</p>
                      <p className="mt-2 text-sm font-semibold tabular-nums text-foreground">{previousScore} → {item.score}</p>
                      <p className={`mt-1 text-xs font-semibold ${delta > 0 ? "text-emerald-700" : delta < 0 ? "text-amber-700" : "text-[var(--ds-text-muted)]"}`}>
                        {delta > 0 ? `+${delta}` : delta}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 grid gap-4 lg:grid-cols-3">
                <div className="rounded-lg border border-border p-4">
                  <p className="text-xs font-semibold text-[var(--ds-text-muted)]">{t.feedback.comparisonFirstProblem}</p>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">{previousContent?.mainProblem ?? ""}</p>
                </div>
                <div className="rounded-lg border border-primary/15 bg-primary/5 p-4">
                  <p className="text-xs font-semibold text-primary">{t.feedback.comparisonImprovement}</p>
                  <p className="mt-2 text-sm font-semibold leading-6 text-foreground">
                    {comparisonDelta > 0 ? t.feedback.comparisonScoreUp(comparisonDelta) : comparisonDelta < 0 ? t.feedback.comparisonScoreDown(comparisonDelta) : t.feedback.comparisonScoreSame}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">{t.feedback.comparisonDimensionsImproved(comparisonImprovedCount)}</p>
                  {comparisonDeclinedCount > 0 ? <p className="mt-1 text-sm leading-6 text-amber-700">{t.feedback.comparisonDimensionsDeclined(comparisonDeclinedCount)}</p> : null}
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4">
                  <p className="text-xs font-semibold text-amber-700">{t.feedback.comparisonRemaining}</p>
                  <p className="mt-2 text-sm leading-6 text-foreground">{content.mainProblem}</p>
                </div>
              </div>

              {delivery.status === "available" && previousDelivery?.status === "available" ? (
                <div className="mt-6 border-t border-border pt-6">
                  <p className="text-sm font-semibold text-foreground">表达表现变化</p>
                  <div className="mt-3 grid gap-4 sm:grid-cols-2">
                    {delivery.speakingRate && previousDelivery.speakingRate ? <div className="rounded-lg bg-[var(--ds-surface-subtle)] p-4"><p className="text-xs text-muted-foreground">语速</p><p className="mt-2 font-semibold text-foreground">{previousDelivery.speakingRate.value} → {delivery.speakingRate.value} {delivery.speakingRate.unit === "chars_per_minute" ? "字/分钟" : "词/分钟"}</p></div> : null}
                    {delivery.fluency && previousDelivery.fluency ? <><div className="rounded-lg bg-[var(--ds-surface-subtle)] p-4"><p className="text-xs text-muted-foreground">填充表达</p><p className="mt-2 font-semibold text-foreground">{previousDelivery.fluency.fillerCount} → {delivery.fluency.fillerCount}</p></div><div className="rounded-lg bg-[var(--ds-surface-subtle)] p-4"><p className="text-xs text-muted-foreground">重复表达</p><p className="mt-2 font-semibold text-foreground">{previousDelivery.fluency.repetitionCount} → {delivery.fluency.repetitionCount}</p></div></> : null}
                    {delivery.pauseAnalysis?.status === "available" && previousDelivery.pauseAnalysis?.status === "available" ? <div className="rounded-lg bg-[var(--ds-surface-subtle)] p-4"><p className="text-xs text-muted-foreground">明显停顿</p><p className="mt-2 font-semibold text-foreground">{previousDelivery.pauseAnalysis.significantPauseCount ?? 0} → {delivery.pauseAnalysis.significantPauseCount ?? 0}</p><p className="mt-1 text-xs text-muted-foreground">最长 {((previousDelivery.pauseAnalysis.longestPauseMs ?? 0) / 1000).toFixed(1)}s → {((delivery.pauseAnalysis.longestPauseMs ?? 0) / 1000).toFixed(1)}s</p></div> : null}
                  </div>
                </div>
              ) : null}
            </section>
          ) : previousResult ? (
            <section className="ds-card order-4 p-5 sm:p-7">
              <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground">本次未做分数前后对比</h2>
              <p className="mt-2 text-sm leading-6 text-muted-foreground">两次评分无法确认使用同一评分规则版本，因此不展示总分或维度差值，避免把不同尺度误读为进步。</p>
            </section>
          ) : null}

          {result.backgroundConsistency?.ruleVersion===2?<details className="ds-card order-4 p-5" open={result.backgroundConsistency.observations.some(item=>item.status==='needs_clarification')}><summary className="cursor-pointer text-lg font-semibold">回答与确认背景的对照观察 · {result.backgroundConsistency.observations.filter(item=>item.status==='needs_clarification').length ? '有待澄清内容' : '展开查看依据'}</summary><p className="mt-2 text-xs leading-6 text-muted-foreground">{result.backgroundConsistency.boundary}</p><Link href={`/history?id=${session.id}`} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm underline">打开完整来源与回答</Link><ol className="mt-4 space-y-4">{result.backgroundConsistency.observations.map(item=><li key={item.turnIndex} className="border-t pt-3"><h3 className="text-sm font-medium">第 {item.turnIndex+1} 轮 · {item.status==='needs_clarification'?'待澄清':'证据有限'}</h3><p className="mt-2 text-sm leading-7">{item.observation}</p><details className="mt-2 text-xs leading-6"><summary>来源与回答片段</summary><p className="mt-2 whitespace-pre-wrap">来源 {item.sourceRefs.map(ref=>ref.startsWith('answer:')?`已确认回答${Number(ref.slice(7))+1}`:'已确认背景').join('、')}：{item.backgroundQuote||'无可对照片段'}</p><p className="mt-2 whitespace-pre-wrap">回答：{item.answerQuote}</p></details></li>)}</ol></details>:result.backgroundConsistency?<section className="ds-card order-1 p-5"><h2 className="text-lg font-semibold">历史背景观察</h2><p className="mt-2 text-sm leading-7">这份反馈使用旧版文本观察规则，可能无法正确识别否定、引用或后置更正，因此不再展示旧的冲突提示。原有四维评分保持不变，请结合完整来源与回答理解。</p><Link href={`/history?id=${session.id}`} target="_blank" rel="noreferrer" className="mt-3 inline-block text-sm underline">打开完整来源与回答</Link></section>:null}
          <section className="ds-card order-5">
            <details className="group">
              <summary className="flex min-h-14 cursor-pointer list-none items-center justify-between gap-4 rounded-xl p-5 outline-offset-4 focus-visible:outline-2 focus-visible:outline-primary [&::-webkit-details-marker]:hidden sm:p-7">
                <span>
                  <span className="block text-lg font-semibold text-foreground">{isBasicMode ? t.feedback.viewCurrentAnswer : t.feedback.conversation}</span>
                  <span className="mt-1 block text-sm text-muted-foreground">{isBasicMode ? t.feedback.viewCurrentAnswerSubtitle : t.feedback.conversationSubtitle(session.turns.length)}</span>
                </span>
                <ChevronDown className="size-5 shrink-0 text-[var(--ds-text-muted)] transition-transform group-open:rotate-180" />
              </summary>
              <div className="break-words border-t border-border px-5 pb-5 sm:px-7 sm:pb-7">
                {isBasicMode ? (
                  <div className="py-7">
                    <span className="inline-flex rounded-full bg-primary/8 px-3 py-1 text-xs font-semibold text-primary">{session.mode === "concept" ? t.feedback.currentConcept : t.feedback.currentTopic}</span>
                    <p className="mt-4 text-base font-medium leading-7 text-foreground">{session.turns[0]?.question}</p>
                    <div className="mt-5 rounded-lg bg-[var(--ds-surface-subtle)] p-4 sm:p-5">
                      <p className="text-xs font-semibold text-[var(--ds-text-muted)]">{t.feedback.yourAnswer}</p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-muted-foreground">{session.turns[0]?.answer?.trim() || t.feedback.emptyAnswer}</p>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-border">
                    {session.turns.map((turn, index) => (
                      <div key={`${index}-${turn.question}`} className="py-7 first:pt-6 last:pb-0">
                        <span className="inline-flex rounded-full bg-primary/8 px-3 py-1 text-xs font-semibold text-primary">{index === 0 ? t.feedback.mainQuestion : t.feedback.followUp(index)}</span>
                        <FeedbackQuestion turn={turn} personalized={Boolean(session.personalized)} />
                        <div className="mt-5 rounded-lg bg-[var(--ds-surface-subtle)] p-4 sm:p-5">
                          <p className="text-xs font-semibold text-[var(--ds-text-muted)]">{t.feedback.yourAnswer}</p>
                          <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-muted-foreground">{turn.answer?.trim() || t.feedback.emptyAnswer}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>
          </section>

          <div className="order-6 flex flex-col gap-3 pt-2 sm:items-end">
            {errorMessage ? <p className="text-xs leading-5 text-amber-700">{errorMessage}</p> : null}
            {session.mode === "defense" && session.followUpCount === 2 && !isAccountTrainingId(session.id) ? <p className="mb-3 text-sm text-muted-foreground">游客体验已完成，回答和反馈已保存在本机。每日体验额度有限，登录后可继续完整练习。</p> : null}
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <Button onClick={() => window.location.href = "/"} variant="ghost" size="lg" className="w-full px-6 text-muted-foreground hover:text-foreground sm:w-auto">{t.feedback.endPractice}</Button>
              {session.mode === "defense" && session.followUpCount === 2 && !isAccountTrainingId(session.id) ? <Button asChild size="lg" className="ds-primary-button w-full sm:w-auto"><Link href="/account?next=%2Finterview%3Fpath%3Dgeneral">登录，继续完整面试</Link></Button> : <>
              <Button onClick={() => void restart()} disabled={isRestarting || isRetrying} variant="outline" size="lg" className="ds-secondary-button w-full px-6 sm:w-auto">{t.feedback.tryAgain}</Button>
              <Button onClick={retry} disabled={isRetrying || isRestarting} size="lg" className="ds-primary-button w-full px-6 sm:w-auto"><RotateCcw />{t.feedback.retryWithAdvice}</Button>
              </>}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
