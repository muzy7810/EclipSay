"use client";

import { useRef, useState } from "react";
import { ArrowRight, AudioLines, BookOpenText, ShieldQuestion } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MODES, createSession, requestGeneratedQuestion, type PracticeMode } from "@/lib/practice-session";

const modeIcons = { impromptu: AudioLines, concept: BookOpenText, defense: ShieldQuestion };

export default function Home() {
  const [selectedMode, setSelectedMode] = useState<PracticeMode>("impromptu");
  const startPendingRef = useRef(false);
  const activeMode = MODES.find((mode) => mode.id === selectedMode) ?? MODES[0];

  async function startPractice() {
    if (startPendingRef.current) return;
    startPendingRef.current = true;
    const generated = await requestGeneratedQuestion(selectedMode).catch(() => undefined);
    window.sessionStorage.setItem("speakup-session", JSON.stringify(createSession(selectedMode, generated)));
    window.location.href = "/practice";
  }

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-[1080px] flex-col">
        <header className="flex items-center">
          <a href="/" className="inline-flex items-center gap-3" aria-label="EclipSay 即言首页">
            <span className="grid size-9 place-items-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">E</span>
            <span className="flex items-baseline gap-2">
              <span className="text-lg font-semibold tracking-[-0.035em] text-slate-950">EclipSay</span>
              <span className="text-sm font-medium tracking-[0.06em] text-slate-400">即言</span>
            </span>
          </a>
        </header>

        <section className="grid flex-1 items-center gap-12 py-12 lg:grid-cols-[0.78fr_1.22fr] lg:gap-16 lg:py-8">
          <div className="max-w-md">
            <h1 className="text-balance text-[clamp(2.25rem,4.2vw,2.625rem)] font-semibold leading-[1.14] tracking-[-0.045em] text-slate-950">
              今天想训练哪种
              <span className="block text-primary">表达能力？</span>
            </h1>
            <p className="mt-6 max-w-sm text-base leading-7 text-slate-600">
              选择一种模式，开始一次专注的表达练习。
            </p>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-[0_18px_50px_rgba(15,23,42,.056)] sm:p-6">
            <div className="mb-5 px-1">
              <p className="text-base font-semibold text-slate-950">选择训练模式</p>
            </div>

            <div className="grid gap-3">
              {MODES.map((mode) => {
                const Icon = modeIcons[mode.id];
                const selected = mode.id === selectedMode;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setSelectedMode(mode.id)}
                    aria-pressed={selected}
                    className={`group flex min-h-24 items-center gap-4 rounded-2xl border p-3.5 text-left transition-[border-color,background-color,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 sm:px-5 sm:py-4 ${
                      selected
                        ? "border-primary/80 bg-primary/5"
                        : "border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-400 hover:bg-slate-50/60"
                    }`}
                  >
                    <span
                      className={`grid size-11 shrink-0 place-items-center rounded-xl transition-colors duration-200 ${
                        selected ? "bg-primary text-primary-foreground" : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      <Icon className="size-5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[17px] font-semibold tracking-[-0.015em] text-slate-950">{mode.name}</span>
                      <span className="mt-1 block text-[15px] leading-6 text-slate-600">{mode.description}</span>
                      <span className="mt-1 block text-[13px] leading-5 text-slate-300">{mode.flowLabel}</span>
                    </span>
                    <span
                      className={`size-4 shrink-0 rounded-full border-2 transition-colors duration-200 ${
                        selected ? "border-[5px] border-primary" : "border-slate-300 group-hover:border-slate-400"
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <Button
              onClick={() => void startPractice()}
              size="lg"
              className="mt-6 h-13 w-full rounded-xl bg-primary text-base font-semibold text-primary-foreground shadow-[var(--shadow-primary-button)] transition-colors duration-200 hover:bg-primary/90"
            >
              {activeMode.startLabel}
              <ArrowRight className="size-4.5" />
            </Button>
          </div>
        </section>
      </div>
    </main>
  );
}
