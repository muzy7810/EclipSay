"use client";

import { useState } from "react";
import { ArrowRight, AudioLines, BookOpenText, ShieldQuestion, Sparkles, Star } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DIFFICULTIES, MODES, createSession, type PracticeMode, type QuestionDifficulty } from "@/lib/practice-session";

const modeIcons = { impromptu: AudioLines, concept: BookOpenText, defense: ShieldQuestion };

export default function Home() {
  const [selectedMode, setSelectedMode] = useState<PracticeMode>("impromptu");
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>("普通");
  const activeMode = MODES.find((mode) => mode.id === selectedMode) ?? MODES[0];

  function startPractice() {
    window.sessionStorage.setItem("speakup-session", JSON.stringify(createSession(selectedMode, difficulty)));
    window.location.href = "/practice";
  }

  return (
    <main className="min-h-screen overflow-hidden px-5 pb-10 pt-5 sm:px-8 sm:pt-7">
      <div className="mx-auto flex min-h-[calc(100vh-3rem)] max-w-6xl flex-col">
        <header className="flex items-center justify-between">
          <a href="/" className="flex items-center gap-3" aria-label="SpeakUp 首页">
            <span className="grid size-10 place-items-center rounded-2xl bg-[#1428e6] text-white shadow-[0_8px_24px_rgba(20,40,230,.24)]"><Sparkles className="size-5" /></span>
            <span className="text-lg font-semibold tracking-[-0.03em] text-slate-950">SpeakUp</span>
          </a>
          <span className="rounded-full border border-slate-200 bg-white/80 px-3 py-1.5 text-xs font-medium text-slate-500 shadow-sm">MVP V0.1</span>
        </header>

        <section className="grid flex-1 items-center gap-12 py-14 lg:grid-cols-[.85fr_1.15fr] lg:py-8">
          <div className="max-w-xl">
            <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-blue-100 bg-blue-50 px-3 py-1.5 text-sm font-medium text-blue-700">
              <span className="size-1.5 rounded-full bg-blue-600" />约 5 分钟完成一次训练
            </div>
            <h1 className="text-balance text-[clamp(2.7rem,7vw,5.6rem)] font-semibold leading-[.97] tracking-[-0.065em] text-slate-950">
              今天想训练哪种<span className="block text-[#1428e6]">表达能力？</span>
            </h1>
            <p className="mt-7 max-w-md text-lg leading-8 text-slate-600">练即兴组织、概念讲解，或在连续质疑中守住自己的逻辑。</p>
          </div>

          <div className="relative">
            <div className="absolute -left-10 -top-10 size-44 rounded-full bg-blue-200/40 blur-3xl" />
            <div className="relative rounded-[2rem] border border-white/80 bg-white/85 p-4 shadow-[0_32px_90px_rgba(31,42,84,.13)] backdrop-blur sm:p-6">
              <div className="mb-5 flex items-center justify-between px-1">
                <div><p className="text-sm font-semibold text-slate-950">选择训练目标</p><p className="mt-1 text-sm text-slate-500">三种模式对应三种不同能力</p></div>
                <span className="hidden text-xs font-medium text-slate-400 sm:block">01 / 03</span>
              </div>
              <div className="grid gap-3">
                {MODES.map((mode) => {
                  const Icon = modeIcons[mode.id];
                  const selected = mode.id === selectedMode;
                  return (
                    <button key={mode.id} type="button" onClick={() => setSelectedMode(mode.id)} aria-pressed={selected}
                      className={`group flex min-h-28 items-center gap-4 rounded-2xl border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 sm:p-5 ${selected ? "border-blue-500 bg-blue-50/80 shadow-[0_12px_30px_rgba(20,40,230,.10)]" : "border-slate-200 bg-white hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-lg"}`}>
                      <span className={`grid size-12 shrink-0 place-items-center rounded-2xl ${selected ? "bg-[#1428e6] text-white" : "bg-slate-100 text-slate-600"}`}><Icon className="size-5" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-2 font-semibold text-slate-950">{mode.name}{mode.recommended && <span className="rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">推荐</span>}</span>
                        <span className="mt-1 block text-sm leading-6 text-slate-500">{mode.description}</span>
                        <span className="mt-1.5 block text-xs font-medium text-slate-400">{mode.flowLabel}</span>
                      </span>
                      <span className={`size-4 rounded-full border-2 ${selected ? "border-[5px] border-blue-600" : "border-slate-300"}`} />
                    </button>
                  );
                })}
              </div>
              <div className="mt-5 px-1">
                <p className="text-sm font-semibold text-slate-950">选择难度</p>
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {DIFFICULTIES.map((item) => {
                    const selected = item.id === difficulty;
                    return <button key={item.id} type="button" onClick={() => setDifficulty(item.id)} aria-pressed={selected} className={`rounded-xl border px-2 py-3 text-center transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-200 ${selected ? "border-blue-500 bg-blue-50 text-blue-700" : "border-slate-200 bg-white text-slate-500 hover:border-slate-300"}`}>
                      <span className="block text-sm font-semibold">{item.id}</span>
                      <span className="mt-1 flex justify-center gap-0.5" aria-label={`${item.stars} 星难度`}>{Array.from({ length: 3 }, (_, index) => <Star key={index} className={`size-3.5 ${index < item.stars ? "fill-current" : "text-slate-200"}`} />)}</span>
                    </button>;
                  })}
                </div>
              </div>
              <Button onClick={startPractice} size="lg" className="mt-5 h-14 w-full rounded-2xl bg-[#1428e6] text-base font-semibold shadow-[0_14px_30px_rgba(20,40,230,.22)] hover:bg-[#1021bf]">
                {activeMode.startLabel}<ArrowRight className="size-5" />
              </Button>
            </div>
          </div>
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200/80 pt-5 text-xs text-slate-400">
          <span>中文 · Desktop Web</span><span>三种训练模式 · 一至三星难度 · AI 追问仍为模拟</span>
        </footer>
      </div>
    </main>
  );
}
