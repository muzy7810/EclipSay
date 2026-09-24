"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ChevronDown, LoaderCircle, MessageSquareQuote, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getModeCopy, getScoringNames, getUi } from "@/lib/i18n";
import { createRetrySession, createSession, loadSession, requestGeneratedQuestion, saveSession, type PracticeSession } from "@/lib/practice-session";
import { validateEvaluationResult, type EvaluationResult } from "@/lib/scoring/schema";

type ScoreState = "loading" | "ready" | "error";

function scoreStorageKey(sessionId: string) {
  return `speakup-score:${sessionId}`;
}

export default function FeedbackPage() {
  const [session, setSession] = useState<PracticeSession | null>(null);
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [previousResult, setPreviousResult] = useState<EvaluationResult | null>(null);
  const [scoreState, setScoreState] = useState<ScoreState>("loading");
  const [errorMessage, setErrorMessage] = useState("");
  const [isRestarting, setIsRestarting] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const requestInFlight = useRef(false);
  const restartPendingRef = useRef(false);
  const retryPendingRef = useRef(false);

  const trainingLanguage = session?.trainingLanguage ?? session?.language ?? "zh";
  const brandTitle = getUi("zh").brandTitle;
  const t = getUi("zh");
  const dimensionNames = session ? getScoringNames(session.mode, "zh") : [];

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
      if (!response.ok || !payload.result) throw new Error(payload.error || t.feedback.errorTitle);

      const parsed = validateEvaluationResult(payload.result, current.mode);
      window.sessionStorage.setItem(scoreStorageKey(current.id), JSON.stringify(parsed));
      setResult(parsed);
      setScoreState("ready");
    } catch (error) {
      setResult(null);
      setErrorMessage(error instanceof Error ? error.message : t.feedback.errorTitle);
      setScoreState("error");
    } finally {
      requestInFlight.current = false;
    }
  }, [t]);

  useEffect(() => {
    const current = loadSession();
    if (!current || current.turns.length < current.followUpCount + 1 || current.turns.some((turn) => !turn.answer?.trim())) {
      window.location.href = "/";
      return;
    }
    setSession(current);

    if (current.retryOfSessionId) {
      const previousKey = scoreStorageKey(current.retryOfSessionId);
      const previousCached = window.sessionStorage.getItem(previousKey);
      if (previousCached) {
        try {
          setPreviousResult(validateEvaluationResult(JSON.parse(previousCached), current.mode));
        } catch {
          setPreviousResult(null);
        }
      } else {
        setPreviousResult(null);
      }
    } else {
      setPreviousResult(null);
    }

    const key = scoreStorageKey(current.id);
    const cached = window.sessionStorage.getItem(key);
    if (cached) {
      try {
        const parsed = validateEvaluationResult(JSON.parse(cached), current.mode);
        setResult(parsed);
        setScoreState("ready");
        return;
      } catch {
        window.sessionStorage.removeItem(key);
      }
    }
    void generateScore(current);
  }, [generateScore]);

  async function restart() {
    if (!session || restartPendingRef.current) return;
    restartPendingRef.current = true;
    setIsRestarting(true);
    try {
      const generated = await requestGeneratedQuestion(session.mode, trainingLanguage).catch(() => undefined);
      saveSession(createSession(session.mode, generated, trainingLanguage));
      window.location.href = "/practice";
    } finally {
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

  if (!session) return <main className="grid min-h-screen place-items-center text-sm text-slate-500">{t.feedback.loading}</main>;
  const modeName = getModeCopy(session.mode, "zh").name;

  if (scoreState === "loading") {
    return <main className="grid min-h-screen place-items-center px-5">
      <div className="text-center">
        <div className="mx-auto grid size-24 place-items-center rounded-[2rem] border border-slate-200 bg-white shadow-[0_18px_50px_rgba(15,23,42,.056)]"><LoaderCircle className="size-10 animate-spin text-primary" /></div>
        <h1 className="mt-6 text-xl font-semibold text-slate-950">{t.feedback.generating}</h1>
        <p className="mt-2 text-sm text-slate-500">{t.feedback.analyzing}</p>
      </div>
    </main>;
  }

  if (scoreState === "error" || !result) {
    return <main className="grid min-h-screen place-items-center px-5">
      <div className="w-full max-w-lg rounded-[2rem] border border-slate-200 bg-white p-8 text-center shadow-[0_18px_50px_rgba(15,23,42,.056)]">
        <div className="mx-auto grid size-20 place-items-center rounded-3xl bg-amber-50"><AlertCircle className="size-9 text-amber-600" /></div>
        <h1 className="mt-6 text-xl font-semibold text-slate-950">{t.feedback.errorTitle}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-500">{errorMessage || t.feedback.errorTitle}</p>
        <Button onClick={() => void generateScore(session)} size="lg" className="mt-7 h-12 rounded-xl bg-primary px-7 text-primary-foreground hover:bg-primary/90"><RotateCcw />{t.feedback.regenerate}</Button>
        <p className="mt-4 text-xs text-slate-400">{t.feedback.keepAnswer}</p>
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
  const comparisonImprovedCount = previousResult
    ? content.dimensions.filter((item) => item.score > (previousDimensionByKey.get(item.key)?.score ?? item.score)).length
    : 0;
  const comparisonDeclinedCount = previousResult
    ? content.dimensions.filter((item) => item.score < (previousDimensionByKey.get(item.key)?.score ?? item.score)).length
    : 0;

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between gap-4">
          <a href="/" className="inline-flex items-center gap-3" aria-label="EclipSay">
            <span className="grid size-10 place-items-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">E</span>
            <span className="text-lg font-semibold tracking-[-0.03em] text-slate-950">{brandTitle}</span>
          </a>
          <span className="rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">{t.feedback.completed}</span>
        </header>

        <div className="mt-10 space-y-6">
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-slate-950">综合表现</h2>
          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_18px_50px_rgba(15,23,42,.056)]">
            <div className="grid lg:grid-cols-[210px_1fr]">
              <div className="border-b border-slate-200 bg-primary/5 p-6 lg:border-b-0 lg:border-r">
                <p className="text-sm font-medium text-slate-500">{t.feedback.score}</p>
                <div className="mt-3 flex items-end gap-2">
                  <span className="text-6xl font-semibold leading-none tracking-[-0.06em] text-primary">{content.totalScore}</span>
                  <span className="mb-2 text-base text-slate-400">/ 100</span>
                </div>
                <span className="mt-5 inline-flex rounded-full border border-primary/15 bg-white px-3 py-1.5 text-xs font-semibold text-primary">{modeName}</span>
              </div>

              <div className="p-6 sm:p-7">
                <p className="text-xs font-semibold uppercase tracking-[.12em] text-primary">{t.feedback.summary}</p>
                <h1 className="mt-3 text-balance text-2xl font-semibold leading-[1.35] tracking-[-0.025em] text-slate-950">{content.summaryTitle}</h1>
                <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600">{content.summary}</p>
              </div>
            </div>
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-slate-950">本轮表现</h2>
            <div className="mt-6">
              <h3 className="text-sm font-semibold text-slate-900">内容表现</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {content.dimensions.map((item, index) => (
                  <article key={item.key} className="rounded-2xl bg-slate-50 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <h4 className="text-sm font-semibold leading-5 text-slate-900">{dimensionNames[index] ?? item.name}</h4>
                      <span className="shrink-0 text-sm font-semibold tabular-nums text-primary">{item.score}<span className="text-xs font-normal text-slate-400">/{item.maxScore}</span></span>
                    </div>
                    <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-slate-200">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${item.score * 4}%` }} />
                    </div>
                    <p className="mt-3 text-sm leading-5 text-slate-600">{item.diagnosis}</p>
                  </article>
                ))}
              </div>
            </div>
            <div className="mt-7 border-t border-slate-200 pt-6">
            <h3 className="text-sm font-semibold text-slate-900">表达表现</h3>
            {delivery.status === "available" && delivery.speakingRate && delivery.fluency ? (
              <>
                <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-xl bg-slate-50 px-4 py-3"><p className="text-xs text-slate-500">语速</p><p className="mt-1 text-base font-semibold text-slate-900">{delivery.speakingRate.value} {delivery.speakingRate.unit === "chars_per_minute" ? "字/分钟" : "词/分钟"}</p><p className="text-xs text-slate-400">{delivery.speakingRate.level === "slow" ? "偏慢" : delivery.speakingRate.level === "fast" ? "偏快" : "正常"}</p></div>
                  <div className="rounded-xl bg-slate-50 px-4 py-3"><p className="text-xs text-slate-500">填充表达</p><p className="mt-1 text-base font-semibold text-slate-900">{delivery.fluency.fillerCount} 次</p></div>
                  <div className="rounded-xl bg-slate-50 px-4 py-3"><p className="text-xs text-slate-500">重复表达</p><p className="mt-1 text-base font-semibold text-slate-900">{delivery.fluency.repetitionCount} 次</p></div>
                  <div className="rounded-xl bg-slate-50 px-4 py-3"><p className="text-xs text-slate-500">明显停顿</p><p className="mt-1 text-base font-semibold text-slate-900">{delivery.pauseAnalysis?.status === "available" ? `${delivery.pauseAnalysis.significantPauseCount ?? 0} 次` : "暂不可用"}</p></div>
                </div>
                {delivery.pauseAnalysis?.status === "available" && delivery.pauseAnalysis.source === "sentence" ? <p className="mt-3 text-xs text-slate-400">停顿数据来自句级时间戳，属于粗粒度分析。</p> : null}
                {delivery.fluency.fillerWords.length ? <p className="mt-3 text-xs text-slate-500">高频填充词：{delivery.fluency.fillerWords.map((item) => `“${item.word}” ×${item.count}`).join("、")}</p> : null}
                <p className="mt-3 text-sm leading-6 text-slate-500">{delivery.fluency.feedback}</p>
              </>
            ) : <p className="mt-4 text-sm leading-6 text-slate-500">这份旧评分没有保存录音时长或原始转写，因此表达表现暂不可分析。</p>}
            </div>
          </section>

          <section className="rounded-3xl border border-primary/20 bg-white p-6 shadow-[0_12px_36px_rgba(49,70,196,.06)] sm:p-8">
            <div className="flex items-center gap-2 text-primary"><MessageSquareQuote className="size-5" /><h2 className="text-xl font-semibold tracking-[-0.02em] text-slate-950">本轮最该改的一件事</h2></div>
            <div className="mt-6 grid gap-5 lg:grid-cols-[1fr_1fr]">
              <div><p className="text-xs font-semibold text-slate-400">问题</p><p className="mt-2 text-lg font-semibold leading-7 text-slate-900">{content.mainProblem}</p></div>
              {mainIssueEvidence ? <div><p className="text-xs font-semibold text-slate-400">为什么</p><p className="mt-2 text-sm leading-6 text-slate-600">{mainIssueEvidence}</p></div> : null}
            </div>
            <div className="mt-5 rounded-2xl bg-primary/5 p-5"><p className="text-xs font-semibold text-primary">下一轮怎么做</p><p className="mt-2 text-base leading-7 text-slate-800">{content.nextStep}</p></div>
          </section>

          {previousResult ? (
            <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h2 className="text-xl font-semibold tracking-[-0.02em] text-slate-950">{t.feedback.comparisonTitle}</h2>
                  <p className="mt-1 text-sm text-slate-500">{t.feedback.comparisonSubtitle}</p>
                </div>
                <span className={`inline-flex self-start rounded-full border px-3 py-1.5 text-xs font-semibold ${comparisonDelta > 0 ? "border-emerald-100 bg-emerald-50 text-emerald-700" : comparisonDelta < 0 ? "border-amber-100 bg-amber-50 text-amber-700" : "border-slate-200 bg-slate-100 text-slate-600"}`}>
                  {comparisonDelta > 0 ? `+${comparisonDelta}` : comparisonDelta}
                </span>
              </div>

              <div className="mt-7 grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-5">
                <div className="rounded-2xl bg-slate-50 p-4 text-center">
                  <p className="text-xs font-semibold text-slate-400">{t.feedback.comparisonPrevious}</p>
                  <p className="mt-2 text-3xl font-semibold tabular-nums text-slate-900">{previousContent?.totalScore}</p>
                </div>
                <span className="text-xl text-slate-300">→</span>
                <div className="rounded-2xl bg-primary/5 p-4 text-center">
                  <p className="text-xs font-semibold text-primary">{t.feedback.comparisonCurrent}</p>
                  <p className="mt-2 text-3xl font-semibold tabular-nums text-primary">{content.totalScore}</p>
                </div>
              </div>

              <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {content.dimensions.map((item, index) => {
                  const previousScore = previousDimensionByKey.get(item.key)?.score ?? item.score;
                  const delta = item.score - previousScore;
                  return (
                    <div key={`${item.key}-comparison`} className="rounded-2xl bg-slate-50/60 p-4">
                      <p className="text-xs font-semibold text-slate-500">{dimensionNames[index] ?? item.name}</p>
                      <p className="mt-2 text-sm font-semibold tabular-nums text-slate-900">{previousScore} → {item.score}</p>
                      <p className={`mt-1 text-xs font-semibold ${delta > 0 ? "text-emerald-700" : delta < 0 ? "text-amber-700" : "text-slate-400"}`}>
                        {delta > 0 ? `+${delta}` : delta}
                      </p>
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 grid gap-4 md:grid-cols-3">
                <div className="rounded-2xl border border-slate-200 p-4">
                  <p className="text-xs font-semibold text-slate-400">{t.feedback.comparisonFirstProblem}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">{previousContent?.mainProblem}</p>
                </div>
                <div className="rounded-2xl border border-primary/15 bg-primary/5 p-4">
                  <p className="text-xs font-semibold text-primary">{t.feedback.comparisonImprovement}</p>
                  <p className="mt-2 text-sm font-semibold leading-6 text-slate-800">
                    {comparisonDelta > 0 ? t.feedback.comparisonScoreUp(comparisonDelta) : comparisonDelta < 0 ? t.feedback.comparisonScoreDown(comparisonDelta) : t.feedback.comparisonScoreSame}
                  </p>
                  <p className="mt-1 text-sm leading-6 text-slate-600">{t.feedback.comparisonDimensionsImproved(comparisonImprovedCount)}</p>
                  {comparisonDeclinedCount > 0 ? <p className="mt-1 text-sm leading-6 text-amber-700">{t.feedback.comparisonDimensionsDeclined(comparisonDeclinedCount)}</p> : null}
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/60 p-4">
                  <p className="text-xs font-semibold text-amber-700">{t.feedback.comparisonRemaining}</p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">{content.mainProblem}</p>
                </div>
              </div>

              {delivery.status === "available" && previousDelivery?.status === "available" ? (
                <div className="mt-6 border-t border-slate-200 pt-6">
                  <p className="text-sm font-semibold text-slate-900">表达表现变化</p>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {delivery.speakingRate && previousDelivery.speakingRate ? <div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs text-slate-500">语速</p><p className="mt-2 font-semibold text-slate-900">{previousDelivery.speakingRate.value} → {delivery.speakingRate.value} {delivery.speakingRate.unit === "chars_per_minute" ? "字/分钟" : "词/分钟"}</p></div> : null}
                    {delivery.fluency && previousDelivery.fluency ? <><div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs text-slate-500">填充表达</p><p className="mt-2 font-semibold text-slate-900">{previousDelivery.fluency.fillerCount} → {delivery.fluency.fillerCount}</p></div><div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs text-slate-500">重复表达</p><p className="mt-2 font-semibold text-slate-900">{previousDelivery.fluency.repetitionCount} → {delivery.fluency.repetitionCount}</p></div></> : null}
                    {delivery.pauseAnalysis?.status === "available" && previousDelivery.pauseAnalysis?.status === "available" ? <div className="rounded-2xl bg-slate-50 p-4"><p className="text-xs text-slate-500">明显停顿</p><p className="mt-2 font-semibold text-slate-900">{previousDelivery.pauseAnalysis.significantPauseCount ?? 0} → {delivery.pauseAnalysis.significantPauseCount ?? 0}</p><p className="mt-1 text-xs text-slate-500">最长 {((previousDelivery.pauseAnalysis.longestPauseMs ?? 0) / 1000).toFixed(1)}s → {((delivery.pauseAnalysis.longestPauseMs ?? 0) / 1000).toFixed(1)}s</p></div> : null}
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          <section className="rounded-3xl border border-slate-200 bg-white">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-6 [&::-webkit-details-marker]:hidden sm:p-8">
                <span>
                  <span className="block text-lg font-semibold text-slate-950">{isBasicMode ? t.feedback.viewCurrentAnswer : t.feedback.conversation}</span>
                  <span className="mt-1 block text-sm text-slate-500">{isBasicMode ? t.feedback.viewCurrentAnswerSubtitle : t.feedback.conversationSubtitle(session.turns.length)}</span>
                </span>
                <ChevronDown className="size-5 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
              </summary>
              <div className="border-t border-slate-200 px-6 pb-6 sm:px-8 sm:pb-8">
                {isBasicMode ? (
                  <div className="py-7">
                    <span className="inline-flex rounded-full bg-primary/8 px-3 py-1 text-xs font-semibold text-primary">{session.mode === "concept" ? t.feedback.currentConcept : t.feedback.currentTopic}</span>
                    <p className="mt-4 text-base font-medium leading-7 text-slate-900">{session.turns[0]?.question}</p>
                    <div className="mt-5 rounded-2xl bg-slate-50 p-4 sm:p-5">
                      <p className="text-xs font-semibold text-slate-400">{t.feedback.yourAnswer}</p>
                      <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-600">{session.turns[0]?.answer?.trim() || t.feedback.emptyAnswer}</p>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200">
                    {session.turns.map((turn, index) => (
                      <div key={`${index}-${turn.question}`} className="py-7 first:pt-6 last:pb-0">
                        <span className="inline-flex rounded-full bg-primary/8 px-3 py-1 text-xs font-semibold text-primary">{index === 0 ? t.feedback.mainQuestion : t.feedback.followUp(index)}</span>
                        <p className="mt-4 text-base font-medium leading-7 text-slate-900">{turn.question}</p>
                        <div className="mt-5 rounded-2xl bg-slate-50 p-4 sm:p-5">
                          <p className="text-xs font-semibold text-slate-400">{t.feedback.yourAnswer}</p>
                          <p className="mt-2 whitespace-pre-wrap text-sm leading-7 text-slate-600">{turn.answer?.trim() || t.feedback.emptyAnswer}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>
          </section>

          <div className="flex flex-col gap-3 pt-2 sm:items-end">
            {errorMessage ? <p className="text-xs leading-5 text-amber-700">{errorMessage}</p> : null}
            <div className="flex flex-col-reverse gap-3 sm:flex-row">
              <Button onClick={() => window.location.href = "/"} variant="ghost" size="lg" className="h-12 w-full rounded-xl px-6 text-slate-500 hover:text-slate-700 sm:w-auto">{t.feedback.endPractice}</Button>
              <Button onClick={() => void restart()} disabled={isRestarting || isRetrying} variant="outline" size="lg" className="h-12 w-full rounded-xl border-slate-200 px-6 sm:w-auto">{t.feedback.tryAgain}</Button>
              <Button onClick={retry} disabled={isRetrying || isRestarting} size="lg" className="h-12 w-full rounded-xl bg-primary px-6 text-primary-foreground hover:bg-primary/90 sm:w-auto"><RotateCcw />{t.feedback.retryWithAdvice}</Button>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
