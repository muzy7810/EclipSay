"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, ChevronDown, LoaderCircle, MessageSquareQuote, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/components/language-provider";
import { getModeCopy, getScoringNames, getUi, type Language } from "@/lib/i18n";
import { createSession, loadSession, requestGeneratedQuestion, saveSession, type PracticeSession } from "@/lib/practice-session";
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
  const { language, feedbackLanguage, setFeedbackLanguage } = useLanguage();
  const requestInFlight = useRef(false);
  const baseResultRef = useRef<ScoringResult | null>(null);
  const baseLanguageRef = useRef<Language>("zh");
  const translationCacheRef = useRef<Partial<Record<Language, ScoringResult>>>({});

  const trainingLanguage = session?.language === "en" ? "en" : language;
  const t = getUi(trainingLanguage);
  const dimensionNames = session ? getScoringNames(session.mode, trainingLanguage) : [];

  const generateScore = useCallback(async (current: PracticeSession, targetLanguage: Language) => {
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
          feedbackLanguage: targetLanguage,
          turns: current.turns.map((turn) => ({ question: turn.question, answer: turn.answer })),
        }),
      });
      const payload = await response.json().catch(() => ({})) as { result?: unknown; error?: string };
      if (!response.ok || !payload.result) throw new Error(payload.error || t.feedback.errorTitle);

      const parsed = validateScoringResult(payload.result, current.mode);
      baseResultRef.current = parsed;
      baseLanguageRef.current = targetLanguage;
      translationCacheRef.current = { [targetLanguage]: parsed };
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
    const defaultLanguage = current.language === "en" ? "en" : "zh";
    setFeedbackLanguage(defaultLanguage);

    const key = scoreStorageKey(current.id);
    const cached = window.sessionStorage.getItem(key);
    if (cached) {
      try {
        const parsed = validateScoringResult(JSON.parse(cached), current.mode);
        baseResultRef.current = parsed;
        baseLanguageRef.current = defaultLanguage;
        translationCacheRef.current = { [defaultLanguage]: parsed };
        setResult(parsed);
        setScoreState("ready");
        return;
      } catch {
        window.sessionStorage.removeItem(key);
      }
    }
    void generateScore(current, defaultLanguage);
  }, [generateScore, setFeedbackLanguage]);

  async function switchFeedbackLanguage(target: Language) {
    if (!session || scoreState !== "ready" || !baseResultRef.current) return;
    if (target === feedbackLanguage) return;
    setFeedbackLanguage(target);
    const cachedTranslation = translationCacheRef.current[target];
    if (cachedTranslation) {
      setResult(cachedTranslation);
      return;
    }
    try {
      const response = await fetch("/api/scoring/translate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ result: baseResultRef.current, targetLanguage: target }),
      });
      const payload = await response.json().catch(() => ({})) as { result?: unknown; error?: string };
      if (!response.ok || !payload.result) throw new Error(payload.error || "Could not localize feedback.");
      const translated = validateScoringResult(payload.result, session.mode);
      translationCacheRef.current = { ...translationCacheRef.current, [target]: translated };
      setResult(translated);
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Could not localize feedback.");
    }
  }

  async function restart() {
    if (!session) return;
    const generated = await requestGeneratedQuestion(session.mode, trainingLanguage).catch(() => undefined);
    saveSession(createSession(session.mode, generated, trainingLanguage));
    window.location.href = "/practice";
  }

  if (!session) return <main className="grid min-h-screen place-items-center text-sm text-slate-500">{t.feedback.loading}</main>;
  const modeName = getModeCopy(session.mode, trainingLanguage).name;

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
        <Button onClick={() => void generateScore(session, feedbackLanguage)} size="lg" className="mt-7 h-12 rounded-xl bg-primary px-7 text-primary-foreground hover:bg-primary/90"><RotateCcw />{t.feedback.regenerate}</Button>
        <p className="mt-4 text-xs text-slate-400">{t.feedback.keepAnswer}</p>
      </div>
    </main>;
  }

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-5xl">
        <header className="flex items-center justify-between gap-4">
          <a href="/" className="inline-flex items-center gap-3" aria-label="EclipSay">
            <span className="grid size-10 place-items-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">E</span>
            <span className="text-lg font-semibold tracking-[-0.03em] text-slate-950">EclipSay · {t.brandSubtitle}</span>
          </a>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-white p-0.5 text-xs font-medium">
              <button type="button" onClick={() => void switchFeedbackLanguage("zh")} className={`rounded-full px-2.5 py-1 transition-colors ${feedbackLanguage === "zh" ? "bg-primary text-primary-foreground" : "text-slate-500 hover:text-slate-800"}`}>中文</button>
              <button type="button" onClick={() => void switchFeedbackLanguage("en")} className={`rounded-full px-2.5 py-1 transition-colors ${feedbackLanguage === "en" ? "bg-primary text-primary-foreground" : "text-slate-500 hover:text-slate-800"}`}>EN</button>
            </div>
            <span className="rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">{t.feedback.completed}</span>
          </div>
        </header>

        <div className="mt-10 space-y-6">
          <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-[0_18px_50px_rgba(15,23,42,.056)]">
            <div className="grid lg:grid-cols-[240px_1fr]">
              <div className="border-b border-slate-200 bg-primary/5 p-7 sm:p-8 lg:border-b-0 lg:border-r">
                <p className="text-sm font-medium text-slate-500">{t.feedback.score}</p>
                <div className="mt-5 flex items-end gap-2">
                  <span className="text-7xl font-semibold leading-none tracking-[-0.06em] text-primary sm:text-8xl">{result.totalScore}</span>
                  <span className="mb-2 text-base text-slate-400">/ 100</span>
                </div>
                <span className="mt-7 inline-flex rounded-full border border-primary/15 bg-white px-3 py-1.5 text-xs font-semibold text-primary">{modeName}</span>
              </div>

              <div className="p-7 sm:p-9">
                <p className="text-xs font-semibold uppercase tracking-[.12em] text-primary">{t.feedback.summary}</p>
                <h1 className="mt-4 text-balance text-2xl font-semibold leading-[1.35] tracking-[-0.025em] text-slate-950 sm:text-[2rem]">{result.summaryTitle}</h1>
                <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">{result.summary}</p>
              </div>
            </div>
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-8">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h2 className="text-xl font-semibold tracking-[-0.02em] text-slate-950">{t.feedback.dimensions}</h2>
                <p className="mt-1 text-sm text-slate-500">{t.feedback.dimensionsSubtitle}</p>
              </div>
            </div>

            <div className="mt-7 grid gap-4 sm:grid-cols-2">
              {result.dimensions.map((item, index) => (
                <article key={item.key} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-5">
                  <div className="flex items-start justify-between gap-4">
                    <h3 className="text-base font-semibold text-slate-900">{dimensionNames[index] ?? item.name}</h3>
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
              <div className={`flex items-center gap-2 ${result.strength.trim() ? "text-emerald-700" : "text-slate-500"}`}>
                {result.strength.trim() ? <CheckCircle2 className="size-5" /> : null}
                <h2 className="font-semibold">{result.strength.trim() ? t.feedback.strength : t.feedback.neutral}</h2>
              </div>
              <p className="mt-5 text-sm leading-7 text-slate-600">{result.strength.trim() || t.feedback.emptyStrength}</p>
            </section>

            <section className="rounded-3xl border border-slate-200 bg-white p-6 sm:p-7">
              <div className="flex items-center gap-2 text-amber-700">
                <MessageSquareQuote className="size-5" />
                <h2 className="font-semibold">{t.feedback.mainProblem}</h2>
              </div>
              <p className="mt-5 text-sm leading-7 text-slate-600">{result.mainProblem}</p>
            </section>
          </div>

          <section className="rounded-3xl border border-primary/15 bg-primary/5 p-6 sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[.12em] text-primary">{t.feedback.nextStep}</p>
            <p className="mt-3 max-w-4xl text-base leading-7 text-slate-800">{result.nextStep}</p>
          </section>

          <section className="rounded-3xl border border-slate-200 bg-white">
            <details className="group">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-4 p-6 [&::-webkit-details-marker]:hidden sm:p-8">
                <span>
                  <span className="block text-lg font-semibold text-slate-950">{t.feedback.conversation}</span>
                  <span className="mt-1 block text-sm text-slate-500">{t.feedback.conversationSubtitle(session.turns.length)}</span>
                </span>
                <ChevronDown className="size-5 shrink-0 text-slate-400 transition-transform group-open:rotate-180" />
              </summary>
              <div className="border-t border-slate-200 px-6 pb-6 sm:px-8 sm:pb-8">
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
              </div>
            </details>
          </section>

          <div className="flex flex-col-reverse gap-3 pt-2 sm:flex-row sm:justify-end">
            <Button onClick={() => window.location.href = "/"} variant="outline" size="lg" className="h-12 w-full rounded-xl border-slate-200 px-6 sm:w-auto">{t.feedback.endPractice}</Button>
            <Button onClick={() => void restart()} size="lg" className="h-12 w-full rounded-xl bg-primary px-6 text-primary-foreground hover:bg-primary/90 sm:w-auto"><RotateCcw />{t.feedback.tryAgain}</Button>
          </div>
        </div>
      </div>
    </main>
  );
}