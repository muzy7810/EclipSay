"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, AudioLines, BookOpenText, Briefcase, FileText, Globe2, Presentation } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AccountEntry } from "@/components/account-entry";
import { usePracticeOperation } from "@/hooks/use-practice-operation";
import { getModeCopy, getUi, type Language } from "@/lib/i18n";
import {
  MODE_CATALOG,
  createSession,
  isPracticeMode,
  requestGeneratedQuestion,
  type ModeProductConfig,
  type TrainingModeId,
} from "@/lib/practice-session";

const modeIcons = {
  impromptu: AudioLines,
  concept: BookOpenText,
  defense: Briefcase,
  speech: Presentation,
  ielts: Globe2,
  thesis_defense: FileText,
};

function languageLabel(language: Language) {
  return language === "zh" ? "中文" : "EN";
}

export default function Home() {
  const t = getUi("zh");
  const startPendingRef = useRef(false);
  const operations = usePracticeOperation();
  const [startError, setStartError] = useState("");
  const [trainingLanguages, setTrainingLanguages] = useState<Record<TrainingModeId, Language>>(() => Object.fromEntries(
    MODE_CATALOG.map((mode) => [mode.id, mode.defaultTrainingLanguage]),
  ) as Record<TrainingModeId, Language>);

  const basicModes = MODE_CATALOG.filter((mode) => mode.group === "basic");
  const specializedModes = MODE_CATALOG.filter((mode) => mode.group === "specialized");

  function setModeLanguage(modeId: TrainingModeId, language: Language) {
    setTrainingLanguages((current) => ({ ...current, [modeId]: language }));
  }

  async function startPractice(modeId: TrainingModeId) {
    if (startPendingRef.current) return;
    const mode = MODE_CATALOG.find((item) => item.id === modeId);
    if (!mode || mode.availability !== "available") return;

    if (modeId === "ielts") {
      window.location.assign("/ielts/setup");
      return;
    }
    if (modeId === 'defense') {window.location.assign(`/interview?language=${trainingLanguages[modeId]||'zh'}`);return;}
    if (!isPracticeMode(modeId)) return;

    const operation = operations.begin(45_000);
    if (!operation) return;
    startPendingRef.current = true;
    setStartError("");
    const trainingLanguage = trainingLanguages[modeId] ?? mode.defaultTrainingLanguage;
    try {
      const generated = await requestGeneratedQuestion(modeId, trainingLanguage, undefined, operation.signal).catch((error) => {
        if (process.env.NODE_ENV === "development") console.error("question_generation_fallback", error);
        return undefined;
      });
      if (!operation.isCurrent()) return;
      window.sessionStorage.setItem("speakup-session", JSON.stringify(createSession(modeId, generated, trainingLanguage)));
      window.location.assign("/practice");
    } catch {
      if (operation.isCurrent()) setStartError("无法开始练习，请检查浏览器是否允许保存数据后重试。");
    } finally {
      operation.finish();
      startPendingRef.current = false;
    }
  }

  function renderLanguageControl(mode: ModeProductConfig) {
    if (mode.supportedLanguages.length === 1) {
      return <span className={`inline-flex min-h-10 items-center rounded-lg border px-3 text-xs font-semibold ${mode.id === "ielts" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-muted-foreground"}`}>{languageLabel(mode.supportedLanguages[0])}</span>;
    }

    return (
      <div className="inline-flex items-center gap-0.5 rounded-lg border border-border bg-background p-0.5 text-xs font-medium">
        {mode.supportedLanguages.map((language) => (
          <button
            key={language}
            type="button"
            disabled={mode.availability === "coming_soon"}
            onClick={() => setModeLanguage(mode.id, language)}
            aria-pressed={(trainingLanguages[mode.id] ?? mode.defaultTrainingLanguage) === language}
            className={`min-h-10 rounded-md px-3 py-1 transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
              (trainingLanguages[mode.id] ?? mode.defaultTrainingLanguage) === language
                ? "bg-primary text-primary-foreground"
                : "text-slate-500 hover:text-slate-800"
            }`}
          >
            {languageLabel(language)}
          </button>
        ))}
      </div>
    );
  }

  function renderModeCard(mode: ModeProductConfig, prominent: boolean) {
    const copy = getModeCopy(mode.id, "zh");
    const Icon = modeIcons[mode.id];
    const comingSoon = mode.availability === "coming_soon";
    const available = !comingSoon && (mode.id === "ielts" || isPracticeMode(mode.id));

    return (
      <article
        key={mode.id}
        onPointerDown={available ? (event) => {
          if (event.button !== 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
          const card = event.currentTarget;
          card.getAnimations().filter((animation) => animation.id === "card-press").forEach((animation) => animation.cancel());
          card.animate([
            { transform: "translateY(0) scale(1)", offset: 0 },
            { transform: "translateY(3px) scale(.975)", offset: .25 },
            { transform: "translateY(-3px) scale(1.005)", offset: .7 },
            { transform: "translateY(0) scale(1)", offset: 1 },
          ], { id: "card-press", duration: 360, easing: "ease-out" });
        } : undefined}
        className={`ds-card flex min-w-0 flex-col p-5 sm:p-7 ${available ? "home-mode-interactive" : ""} ${comingSoon ? "bg-[var(--ds-surface-subtle)]" : ""}`}
      >
        <div className="flex items-start justify-between gap-4">
          <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${comingSoon ? "bg-[var(--ds-border)] text-[var(--ds-text-secondary)]" : "bg-[var(--ds-primary-subtle)] text-primary"}`}>
            <Icon className="size-5" />
          </span>
          {comingSoon ? <span className="text-xs font-medium text-muted-foreground">{t.comingSoon}</span> : null}
        </div>

        <h3 className="mt-5 text-xl font-semibold leading-7 tracking-tight text-foreground">{copy.name}</h3>
        <p className="mt-2 max-w-prose text-sm leading-7 text-muted-foreground">{copy.description}</p>
        {prominent ? <p className="mt-3 text-xs leading-6 text-muted-foreground">{copy.flowLabel}</p> : null}

        <div className="mt-auto flex flex-col gap-4 pt-6">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-muted-foreground">{t.trainingLanguageLabel}</span>
            {renderLanguageControl(mode)}
          </div>
          <Button
            onClick={() => void startPractice(mode.id)}
            disabled={!available}
            size="default"
            className={`w-full ${available ? "ds-primary-button" : "bg-[var(--ds-border)] text-[var(--ds-text-secondary)]"}`}
          >
            {available ? copy.startLabel : t.comingSoon}
            {available ? <ArrowRight className="size-4" /> : null}
          </Button>
        </div>
      </article>
    );
  }

  return (
    <main className="ds-v1 min-h-screen px-5 pb-16 pt-5 sm:px-8 sm:pb-20 sm:pt-6">
      {startError ? <p role="alert" className="mx-auto mb-4 max-w-6xl text-sm text-destructive">{startError}</p> : null}
      <div className="page-shell">
        <header className="flex items-center justify-between gap-4 border-b border-border pb-5">
          <Link href="/" className="inline-flex items-center gap-3" aria-label="EclipSay">
            <span className="brand-mark">E</span>
            <span className="text-lg font-semibold tracking-tight text-foreground">{t.brandTitle}</span>
          </Link>
          <AccountEntry />
        </header>

        <section className="mt-10 sm:mt-14">
          <div className="max-w-3xl">
            <h1 className="text-[clamp(2rem,3.4vw,2.75rem)] font-semibold leading-[1.3] tracking-tight text-foreground">把想法说清楚，<br />把知识讲明白。</h1>
          </div>

          <div className="mt-10 sm:mt-12">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold leading-7 tracking-tight text-foreground">{t.basicTraining}</h2>
              </div>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2 sm:gap-6">
              {basicModes.map((mode) => renderModeCard(mode, true))}
            </div>
          </div>

          <div className="mt-12 sm:mt-16">
            <div>
              <h2 className="text-xl font-semibold leading-7 tracking-tight text-foreground">{t.specializedTraining}</h2>
            </div>
            <div className="mt-5 grid gap-4 sm:gap-6 md:grid-cols-2">
              {specializedModes.map((mode) => renderModeCard(mode, false))}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
