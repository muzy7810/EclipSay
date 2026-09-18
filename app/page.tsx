"use client";

import { useRef, useState } from "react";
import { ArrowRight, AudioLines, BookOpenText, Briefcase } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLanguage } from "@/components/language-provider";
import { getModeCopy, getUi } from "@/lib/i18n";
import { MODES, createSession, requestGeneratedQuestion, type PracticeMode } from "@/lib/practice-session";

const modeIcons = { impromptu: AudioLines, concept: BookOpenText, defense: Briefcase };

export default function Home() {
  const [selectedMode, setSelectedMode] = useState<PracticeMode>("impromptu");
  const { language, setLanguage } = useLanguage();
  const t = getUi(language);
  const startPendingRef = useRef(false);
  const activeMode = MODES.find((mode) => mode.id === selectedMode) ?? MODES[0];

  async function startPractice() {
    if (startPendingRef.current) return;
    startPendingRef.current = true;
    const generated = await requestGeneratedQuestion(selectedMode, language).catch((error) => {
      if (process.env.NODE_ENV === "development") console.error("question_generation_fallback", error);
      return undefined;
    });
    window.sessionStorage.setItem("speakup-session", JSON.stringify(createSession(selectedMode, generated, language)));
    window.location.href = "/practice";
  }

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-[1120px] flex-col">
        <header className="flex items-center justify-between gap-4">
          <a href="/" className="inline-flex items-center gap-3" aria-label="EclipSay">
            <span className="grid size-9 place-items-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">E</span>
            <span className="flex items-baseline gap-2">
              <span className="text-lg font-semibold tracking-[-0.035em] text-slate-950">{t.brandTitle}</span>
            </span>
          </a>
          <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-white p-0.5 text-xs font-medium">
            <button type="button" onClick={() => setLanguage("zh")} className={`rounded-full px-2.5 py-1 transition-colors ${language === "zh" ? "bg-primary text-primary-foreground" : "text-slate-500 hover:text-slate-800"}`}>中文</button>
            <button type="button" onClick={() => setLanguage("en")} className={`rounded-full px-2.5 py-1 transition-colors ${language === "en" ? "bg-primary text-primary-foreground" : "text-slate-500 hover:text-slate-800"}`}>EN</button>
          </div>
        </header>

        <section className="flex flex-1 items-center justify-center py-8 sm:py-10">
          <div className="w-full max-w-[1040px] rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,.056)] sm:p-8 lg:p-10">
            <div className="mb-6 px-1">
              <p className="text-base font-semibold text-slate-950">{t.selectMode}</p>
            </div>

            <div className="grid gap-4 lg:grid-cols-3 lg:gap-5">
              {MODES.map((mode) => {
                const Icon = modeIcons[mode.id];
                const copy = getModeCopy(mode.id, language);
                const selected = mode.id === selectedMode;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setSelectedMode(mode.id)}
                    aria-pressed={selected}
                    className={`group relative flex min-h-[230px] flex-col rounded-2xl border p-5 text-left transition-[border-color,background-color,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 sm:p-6 lg:min-h-[340px] lg:p-7 ${
                      selected
                        ? "border-primary/80 bg-primary/5"
                        : "border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-400 hover:bg-slate-50/60"
                    }`}
                  >
                    <div className="flex w-full items-start justify-between gap-4">
                      <span
                        className={`grid size-12 shrink-0 place-items-center rounded-xl transition-colors duration-200 ${
                          selected ? "bg-primary text-primary-foreground" : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        <Icon className="size-5.5" />
                      </span>
                      <span
                        className={`size-4 shrink-0 rounded-full border-2 transition-colors duration-200 ${
                          selected ? "border-[5px] border-primary" : "border-slate-300 group-hover:border-slate-400"
                        }`}
                      />
                    </div>
                    <span className="mt-5 block pr-6 text-[18px] font-semibold tracking-[-0.015em] text-slate-950">{copy.name}</span>
                    <span className="mt-2 block text-[15px] leading-6 text-slate-600">{copy.description}</span>
                    <span className="mt-auto block pt-5 text-[13px] leading-5 text-primary/50">{copy.flowLabel}</span>
                  </button>
                );
              })}
            </div>

            <Button
              onClick={() => void startPractice()}
              size="lg"
              className="mt-7 h-13 w-full rounded-xl bg-primary text-base font-semibold text-primary-foreground shadow-[var(--shadow-primary-button)] transition-colors duration-200 hover:bg-primary/90 sm:mt-8"
            >
              {getModeCopy(activeMode.id, language).startLabel}
              <ArrowRight className="size-4.5" />
            </Button>
          </div>
        </section>
      </div>
    </main>
  );
}
