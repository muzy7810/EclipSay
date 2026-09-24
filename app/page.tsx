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
      return <span className="inline-flex h-8 items-center rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600">{languageLabel(mode.supportedLanguages[0])}</span>;
    }

    return (
      <div className="inline-flex items-center gap-0.5 rounded-full border border-slate-200 bg-white p-0.5 text-xs font-medium">
        {mode.supportedLanguages.map((language) => (
          <button
            key={language}
            type="button"
            disabled={mode.availability === "coming_soon"}
            onClick={() => setModeLanguage(mode.id, language)}
            className={`rounded-full px-2.5 py-1 transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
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
        className={`flex flex-col rounded-3xl border bg-white ${
          prominent
            ? "min-h-[300px] border-slate-200 p-6 shadow-[0_18px_50px_rgba(15,23,42,.056)] sm:p-7"
            : "min-h-[220px] border-slate-200/80 p-5"
        }`}
      >
        <div className="flex items-start justify-between gap-4">
          <span className={`grid shrink-0 place-items-center rounded-2xl ${prominent ? "size-12" : "size-10"} ${comingSoon ? "bg-slate-100 text-slate-400" : "bg-primary/8 text-primary"}`}>
            <Icon className={prominent ? "size-5.5" : "size-4.5"} />
          </span>
          {comingSoon ? <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-500">{t.comingSoon}</span> : null}
        </div>

        <h3 className={`mt-5 font-semibold tracking-[-0.02em] text-slate-950 ${prominent ? "text-xl" : "text-lg"}`}>{copy.name}</h3>
        <p className={`mt-2 leading-6 text-slate-600 ${prominent ? "text-sm sm:text-base" : "text-sm"}`}>{copy.description}</p>
        {prominent ? <p className="mt-4 text-xs leading-5 text-primary/60">{copy.flowLabel}</p> : null}

        <div className="mt-auto flex flex-col gap-4 pt-6">
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-slate-400">{t.trainingLanguageLabel}</span>
            {renderLanguageControl(mode)}
          </div>
          <Button
            onClick={() => void startPractice(mode.id)}
            disabled={!available}
            size={prominent ? "lg" : "default"}
            className={`w-full rounded-xl ${prominent ? "h-12 text-base" : "h-10 text-sm"} ${available ? "bg-primary text-primary-foreground hover:bg-primary/90" : "bg-slate-100 text-slate-400 hover:bg-slate-100"}`}
          >
            {available ? copy.startLabel : t.comingSoon}
            {available ? <ArrowRight className="size-4" /> : null}
          </Button>
        </div>
      </article>
    );
  }

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-[1120px]">
        <header className="flex items-center justify-between gap-4">
          <a href="/" className="inline-flex items-center gap-3" aria-label="EclipSay">
            <span className="grid size-9 place-items-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">E</span>
            <span className="text-lg font-semibold tracking-[-0.035em] text-slate-950">{t.brandTitle}</span>
          </a>
        </header>

        <section className="mt-14">
          <div className="max-w-2xl">
            <h1 className="text-3xl font-semibold tracking-[-0.04em] text-slate-950 sm:text-4xl">把想法说清楚，把知识讲明白。</h1>
          </div>

          <div className="mt-10">
            <div className="flex items-end justify-between gap-4">
              <div>
                <h2 className="text-xl font-semibold tracking-[-0.025em] text-slate-950">{t.basicTraining}</h2>
                <p className="mt-1 text-sm text-slate-500">{t.basicTrainingSubtitle}</p>
              </div>
            </div>
            <div className="mt-5 grid gap-5 lg:grid-cols-2">
              {basicModes.map((mode) => renderModeCard(mode, true))}
            </div>
          </div>

          <div className="mt-12">
            <div>
              <h2 className="text-xl font-semibold tracking-[-0.025em] text-slate-950">{t.specializedTraining}</h2>
              <p className="mt-1 text-sm text-slate-500">{t.specializedTrainingSubtitle}</p>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {specializedModes.map((mode) => renderModeCard(mode, false))}
            </div>
          </div>
        </section>
      </div>
    </main>
  );
}
