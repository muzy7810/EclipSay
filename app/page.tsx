"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { DIFFICULTIES, MODES, createSession, type PracticeMode, type QuestionDifficulty } from "@/lib/practice-session";

const modeCopy: Record<PracticeMode, { description: string; flow: string }> = {
  impromptu: {
    description: "面对随机问题，快速组织观点并应对追问。",
    flow: "随机问题 · 即时表达 · 2 次追问",
  },
  concept: {
    description: "理解一个陌生概念，并尝试把它讲清楚。",
    flow: "理解概念 · 清晰解释 · 知识追问",
  },
  defense: {
    description: "在连续追问中解释、论证并守住自己的观点。",
    flow: "真实场景 · 连续作答 · 深度追问",
  },
};

export default function Home() {
  const router = useRouter();
  const [selectedMode, setSelectedMode] = useState<PracticeMode>("impromptu");
  const [difficulty, setDifficulty] = useState<QuestionDifficulty>("普通");

  function startPractice() {
    window.sessionStorage.setItem("speakup-session", JSON.stringify(createSession(selectedMode, difficulty)));
    router.push("/practice");
  }

  return (
    <main className="min-h-screen px-5 pb-12 sm:px-8 sm:pb-16">
      <div className="mx-auto max-w-[1024px]">
        <header className="flex h-20 items-center border-b border-neutral-200/90 sm:h-24">
          <Link href="/" className="inline-flex items-baseline gap-2.5" aria-label="EclipSay 即言首页">
            <span className="text-[19px] font-semibold tracking-[-0.045em] text-neutral-950">EclipSay</span>
            <span className="text-sm font-medium tracking-[0.08em] text-neutral-400">即言</span>
          </Link>
        </header>

        <section className="pb-16 pt-16 text-center sm:pb-20 sm:pt-24">
          <h1 className="text-balance text-[clamp(2.5rem,6vw,3.25rem)] font-semibold leading-[1.12] tracking-[-0.055em] text-neutral-950">
            今天想训练哪种表达能力？
          </h1>
          <p className="mt-5 text-[17px] leading-7 text-neutral-500 sm:text-lg">
            选择一种模式，开始一次 5 分钟表达训练。
          </p>
        </section>

        <section aria-labelledby="mode-title">
          <h2 id="mode-title" className="mb-5 text-[15px] font-medium text-neutral-500">
            训练模式
          </h2>
          <div className="grid gap-3 md:grid-cols-3 md:gap-4">
            {MODES.map((mode) => {
              const selected = mode.id === selectedMode;
              const copy = modeCopy[mode.id];

              return (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setSelectedMode(mode.id)}
                  aria-pressed={selected}
                  className={`flex min-h-48 flex-col rounded-xl border p-6 text-left transition-[border-color,background-color,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2 focus-visible:ring-offset-[#f7f7f5] md:min-h-56 ${
                    selected
                      ? "border-neutral-900 bg-neutral-100/80"
                      : "border-neutral-300 bg-transparent hover:-translate-y-0.5 hover:border-neutral-500"
                  }`}
                >
                  <span className="text-xl font-semibold tracking-[-0.025em] text-neutral-950">{mode.name}</span>
                  <span className="mt-3 block text-base leading-7 text-neutral-600">{copy.description}</span>
                  <span className="mt-auto pt-8 text-sm leading-6 text-neutral-400">{copy.flow}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section
          className="mt-14 border-t border-neutral-200/90 pt-10 sm:mt-16 sm:flex sm:items-end sm:justify-between sm:gap-12"
          aria-labelledby="difficulty-title"
        >
          <div>
            <h2 id="difficulty-title" className="text-[15px] font-medium text-neutral-500">
              难度
            </h2>
            <div className="mt-4 inline-flex rounded-lg bg-neutral-200/70 p-1" role="group" aria-label="选择训练难度">
              {DIFFICULTIES.map((item) => {
                const selected = item.id === difficulty;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDifficulty(item.id)}
                    aria-pressed={selected}
                    className={`min-w-[5.5rem] rounded-md px-5 py-2.5 text-[15px] font-medium transition-[color,background-color] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 ${
                      selected ? "bg-white text-neutral-950" : "text-neutral-500 hover:text-neutral-800"
                    }`}
                  >
                    {item.id}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="button"
            onClick={startPractice}
            className="mt-9 inline-flex h-13 items-center justify-center rounded-lg bg-neutral-950 px-9 text-base font-medium text-white transition-colors duration-200 hover:bg-neutral-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-950 focus-visible:ring-offset-2 focus-visible:ring-offset-[#f7f7f5] sm:mt-0"
          >
            开始练习
          </button>
        </section>
      </div>
    </main>
  );
}
