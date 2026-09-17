"use client";

import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, MessageSquareQuote, RotateCcw, Sparkles, Target } from "lucide-react";
import { Button } from "@/components/ui/button";
import { createSession, getModeConfig, loadSession, saveSession, type PracticeMode, type PracticeSession } from "@/lib/practice-session";

const feedbackProfiles: Record<PracticeMode, {
  summary: string; detail: string; subjectLabel: string; strengths: string[]; improvement: string; nextAction: string;
  dimensions: Array<{ name: string; value: number; note: string }>;
}> = {
  impromptu: {
    summary: "观点明确，回应追问有进展",
    detail: "你能持续补充理由，并在追问中保持原有立场。下一步重点是让观点更早出现。",
    subjectLabel: "本次题目",
    strengths: ["回答始终围绕核心观点，没有明显偏题。", "面对追问时补充了新的理由，而不是重复原话。"],
    improvement: "第一轮用了较多篇幅说明背景，核心观点出现稍晚。下次可以先用一句话说结论，再解释原因。",
    nextAction: "尝试使用「观点 → 原因 → 例子」的结构回答。",
    dimensions: [
      { name: "观点明确", value: 82, note: "能够给出清楚的核心判断" },
      { name: "结构清晰", value: 78, note: "理由与观点基本连贯" },
      { name: "论据充分", value: 74, note: "还可以增加更具体的例子" },
      { name: "追问应对", value: 84, note: "能够继续展开而不是重复" },
    ],
  },
  concept: {
    summary: "基本讲清概念，例子仍可更具体",
    detail: "解释使用了自己的语言，整体容易理解。下一步要补充概念的边界和更贴近生活的例子。",
    subjectLabel: "本次关键词",
    strengths: ["没有直接照搬定义，使用了较自然的表达。", "能够说明概念的基本作用，并回应应用问题。"],
    improvement: "概念的适用条件和容易混淆的部分还不够清楚，听众可能知道“是什么”，但仍不知道“什么时候不适用”。",
    nextAction: "用「一句定义 → 一个例子 → 一个边界」重新解释一次。",
    dimensions: [
      { name: "理解准确", value: 79, note: "核心含义基本正确" },
      { name: "通俗易懂", value: 84, note: "语言自然，术语较少" },
      { name: "例子恰当", value: 72, note: "例子可以更加具体" },
      { name: "理解稳定", value: 77, note: "追问中能保持基本一致" },
    ],
  },
  defense: {
    summary: "逻辑基本稳定，关键证据需要加强",
    detail: "你能在连续追问中维持核心判断，但部分回答缺少数字、事实和个人贡献的明确区分。",
    subjectLabel: "本次场景",
    strengths: ["面对连续质疑时能够直接回应，没有明显回避问题。", "多轮回答之间的核心逻辑基本一致。"],
    improvement: "部分结论主要依赖主观判断。答辩时应主动提供数据、决策依据，并明确自己具体做了什么。",
    nextAction: "每个关键结论后补一句「证据是什么、我做了什么」。",
    dimensions: [
      { name: "事实可信", value: 73, note: "需要更多可验证的细节" },
      { name: "逻辑防守", value: 81, note: "多轮回答保持一致" },
      { name: "个人贡献", value: 75, note: "角色边界可以更清楚" },
      { name: "压力稳定", value: 83, note: "连续追问下表达较稳定" },
    ],
  },
};

export default function FeedbackPage() {
  const [session, setSession] = useState<PracticeSession | null>(null);

  useEffect(() => {
    const current = loadSession();
    if (!current || current.turns.length < current.followUpCount + 1) { window.location.href = "/"; return; }
    setSession(current);
  }, []);

  function restart() {
    if (!session) return;
    saveSession(createSession(session.mode, session.difficulty));
    window.location.href = "/practice";
  }

  if (!session) return <main className="grid min-h-screen place-items-center text-sm text-slate-500">正在生成反馈…</main>;
  const profile = feedbackProfiles[session.mode];
  const modeConfig = getModeConfig(session.mode);

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-6xl">
        <header className="flex items-center justify-between">
          <a href="/" className="flex items-center gap-3" aria-label="SpeakUp 首页">
            <span className="grid size-10 place-items-center rounded-2xl bg-[#1428e6] text-white"><Sparkles className="size-5" /></span>
            <span className="text-lg font-semibold tracking-[-0.03em] text-slate-950">SpeakUp</span>
          </a>
          <span className="rounded-full border border-emerald-100 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">练习完成</span>
        </header>

        <section className="mt-10 grid gap-6 lg:grid-cols-[.78fr_1.22fr]">
          <aside className="rounded-[2rem] bg-[#1428e6] p-7 text-white shadow-[0_28px_70px_rgba(20,40,230,.25)] sm:p-9">
            <p className="text-sm font-semibold text-blue-100">本次综合表现</p>
            <div className="mt-5 flex items-end gap-2"><span className="text-8xl font-semibold leading-none tracking-[-0.08em]">81</span><span className="mb-2 text-lg text-blue-200">/ 100</span></div>
            <p className="mt-6 text-lg font-semibold">{profile.summary}</p>
            <p className="mt-2 text-sm leading-6 text-blue-100">{profile.detail}</p>
            <div className="mt-8 border-t border-white/20 pt-6"><p className="text-xs font-semibold uppercase tracking-[.12em] text-blue-200">{profile.subjectLabel} · {modeConfig.name}</p><p className="mt-3 text-base leading-7 text-white">{session.turns[0].question}</p></div>
          </aside>

          <div className="space-y-6">
            <section className="rounded-[2rem] border border-white bg-white/90 p-6 shadow-[0_24px_70px_rgba(31,42,84,.10)] sm:p-8">
              <div className="flex items-center justify-between"><div><p className="text-lg font-semibold text-slate-950">四项能力反馈</p><p className="mt-1 text-sm text-slate-500">模拟数据仅用于确认页面与流程</p></div><Target className="size-6 text-blue-600" /></div>
              <div className="mt-7 grid gap-6 sm:grid-cols-2">
                {profile.dimensions.map((item) => <div key={item.name}>
                  <div className="flex items-center justify-between gap-4"><span className="text-sm font-semibold text-slate-800">{item.name}</span><span className="text-sm font-semibold tabular-nums text-blue-700">{item.value}</span></div>
                  <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-[#1428e6]" style={{ width: `${item.value}%` }} /></div>
                  <p className="mt-2 text-xs leading-5 text-slate-500">{item.note}</p>
                </div>)}
              </div>
            </section>

            <div className="grid gap-6 sm:grid-cols-2">
              <section className="rounded-[2rem] border border-white bg-white/90 p-6 shadow-[0_18px_55px_rgba(31,42,84,.08)]">
                <div className="flex items-center gap-2 text-emerald-700"><CheckCircle2 className="size-5" /><h2 className="font-semibold">做得好的地方</h2></div>
                <ul className="mt-5 space-y-4 text-sm leading-6 text-slate-600">
                  {profile.strengths.map((item) => <li key={item} className="flex gap-3"><span className="mt-2 size-1.5 shrink-0 rounded-full bg-emerald-500" />{item}</li>)}
                </ul>
              </section>
              <section className="rounded-[2rem] border border-white bg-white/90 p-6 shadow-[0_18px_55px_rgba(31,42,84,.08)]">
                <div className="flex items-center gap-2 text-amber-700"><MessageSquareQuote className="size-5" /><h2 className="font-semibold">最需要改进</h2></div>
                <p className="mt-5 text-sm leading-6 text-slate-600">{profile.improvement}</p>
              </section>
            </div>

            <section className="flex flex-col gap-5 rounded-[2rem] border border-blue-100 bg-blue-50/80 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
              <div><p className="text-xs font-semibold uppercase tracking-[.12em] text-blue-600">下一次只练这一点</p><p className="mt-2 text-base font-semibold text-slate-950">{profile.nextAction}</p></div>
              <Button onClick={restart} size="lg" className="h-12 shrink-0 rounded-xl bg-[#1428e6] px-6 hover:bg-[#1021bf]"><RotateCcw />再来一题</Button>
            </section>
          </div>
        </section>
        <div className="mt-8 flex justify-end"><Button variant="ghost" onClick={() => window.location.href = "/"} className="rounded-xl text-slate-500">返回首页<ArrowRight /></Button></div>
      </div>
    </main>
  );
}
