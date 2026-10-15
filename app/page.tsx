"use client";

import { useRef, useState } from "react";
import { ArrowRight, AudioLines, BookOpenText, Briefcase, FileText, Globe2, Presentation } from "lucide-react";
import { Button } from "@/components/ui/button";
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
      window.location.href = "/ielts/setup";
      return;
    }
    if (!isPracticeMode(modeId)) return;

    startPendingRef.current = true;
    const trainingLanguage = trainingLanguages[modeId] ?? mode.defaultTrainingLanguage;
    try {
      const generated = await requestGeneratedQuestion(modeId, trainingLanguage).catch((error) => {
        if (process.env.NODE_ENV === "development") console.error("question_generation_fallback", error);
        return undefined;
      });
      window.sessionStorage.setItem("speakup-session", JSON.stringify(createSession(modeId, generated, trainingLanguage)));
      window.location.href = "/practice";
    } finally {
      startPendingRef.current = false;
    }
  }

  function renderLanguageControl(mode: ModeProductConfig) {
    if (mode.supportedLanguages.length === 1) {
      return <span className="inline-flex min-h-10 items-center rounded-lg border border-border bg-background px-3 text-xs font-semibold text-muted-foreground">{languageLabel(mode.supportedLanguages[0])}</span>;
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
      <article key={mode.id} className={`ds-card flex min-w-0 flex-col p-5 transition-colors sm:p-6 ${comingSoon ? "bg-[var(--ds-surface-subtle)]" : ""}`}>
        <div className="flex items-start justify-between gap-4">
          <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${comingSoon ? "bg-[var(--ds-border)] text-[var(--ds-text-secondary)]" : "bg-[var(--ds-primary-subtle)] text-primary"}`}>
            <Icon className="size-5" />
          </span>
          {comingSoon ? <span className="text-xs font-medium text-muted-foreground">{t.comingSoon}</span> : null}
        </div>

        <h3 className="mt-4 text-lg font-semibold leading-7 text-foreground">{copy.name}</h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">{copy.description}</p>
        {prominent ? <p className="mt-2 text-xs leading-5 text-muted-foreground">{copy.flowLabel}</p> : null}

        <div className="mt-auto flex flex-col gap-3 pt-4">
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
    <main className="ds-v1 min-h-screen px-4 pb-12 pt-4 sm:px-8 sm:pt-6">
      <div className="page-shell">
        <header className="flex items-center justify-between gap-4 border-b border-border pb-4">
          <a href="/" className="inline-flex items-center gap-3" aria-label="EclipSay">
            <span className="brand-mark">E</span>
            <span className="text-lg font-semibold tracking-[-0.035em] text-foreground">{t.brandTitle}</span>
          </a>
          <span className="hidden text-xs font-medium text-muted-foreground sm:block">把练习变成清晰的表达</span>
        </header>

        <section className="mt-8 sm:mt-12">
          <div className="max-w-3xl">
            <p className="section-kicker">ECLIPSAY · 表达练习</p>
            <h1 className="page-title mt-3">把想法说清楚，<br className="hidden sm:block" />把知识讲明白。</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground sm:text-base">选择一种练习，按自己的节奏准备、录音，再获得具体反馈。</p>
          </div>

          <div className="mt-8 sm:mt-10">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="section-kicker">01 · 从这里开始</p>
                <h2 className="section-title mt-2">{t.basicTraining}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{t.basicTrainingSubtitle}</p>
              </div>
            </div>
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              {basicModes.map((mode) => renderModeCard(mode, true))}
            </div>
          </div>

          <div className="mt-10 sm:mt-12">
            <div>
              <p className="section-kicker">02 · 针对性练习</p>
              <h2 className="section-title mt-2">{t.specializedTraining}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{t.specializedTrainingSubtitle}</p>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {specializedModes.map((mode) => renderModeCard(mode, false))}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
