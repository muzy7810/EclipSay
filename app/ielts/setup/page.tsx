"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Globe2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  createIeltsSession,
  loadIeltsSession,
  saveIeltsSession,
  type IeltsPracticeSession,
  type IeltsTrainingScope,
} from "@/lib/ielts/session";

const scopeOptions: Array<{ id: IeltsTrainingScope; name: string; description: string }> = [
  { id: "part1", name: "Part 1", description: "日常话题问答" },
  { id: "part2", name: "Part 2", description: "个人陈述" },
  { id: "part3", name: "Part 3", description: "深入讨论" },
  { id: "full_mock", name: "完整模拟", description: "依次完成三个部分" },
];

export default function IeltsSetupPage() {
  const [selectedScope, setSelectedScope] = useState<IeltsTrainingScope | null>(null);
  const [session, setSession] = useState<IeltsPracticeSession | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    const savedSession = loadIeltsSession();
    if (savedSession) {
      setSession(savedSession);
      setSelectedScope(savedSession.scope);
    }
    setLoaded(true);
  }, []);

  function saveSetup() {
    if (!selectedScope) return;
    try {
      const nextSession = createIeltsSession(selectedScope);
      saveIeltsSession(nextSession);
      setSession(nextSession);
      setSaveError("");
    } catch {
      setSaveError("无法保存训练设置。请检查浏览器是否允许此网站保存会话数据，然后重试。");
    }
  }

  const setupSaved = session?.scope === selectedScope;

  return (
    <main className="min-h-screen px-5 py-6 sm:px-8 sm:py-8">
      <div className="mx-auto max-w-[920px]">
        <header className="flex items-center justify-between gap-4">
          <a href="/" className="inline-flex items-center gap-3" aria-label="返回 EclipSay 首页">
            <span className="grid size-9 place-items-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground">E</span>
            <span className="text-lg font-semibold tracking-[-0.035em] text-slate-950">EclipSay</span>
          </a>
          <a href="/" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-900">
            <ArrowLeft className="size-4" />返回首页
          </a>
        </header>

        <section className="mt-14">
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/15 bg-primary/5 px-3 py-1.5 text-xs font-semibold text-primary">
            <Globe2 className="size-3.5" />训练语言：English
          </div>
          <h1 className="mt-5 text-3xl font-semibold tracking-[-0.04em] text-slate-950 sm:text-4xl">雅思口语训练</h1>
          <p className="mt-3 max-w-2xl text-base leading-7 text-slate-600">选择本次训练范围。训练内容将使用英语。</p>
        </section>

        <section className="mt-10" aria-labelledby="scope-heading">
          <h2 id="scope-heading" className="text-xl font-semibold tracking-[-0.025em] text-slate-950">选择训练范围</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-2" role="group" aria-label="训练范围">
            {scopeOptions.map((option) => {
              const selected = selectedScope === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => { setSelectedScope(option.id); setSaveError(""); }}
                  className={`flex min-h-32 flex-col items-start rounded-2xl border p-5 text-left transition-colors ${selected ? "border-primary bg-primary/5" : "border-slate-200 bg-white hover:border-primary/35"}`}
                >
                  <span className="flex w-full items-center justify-between gap-3">
                    <span className="text-lg font-semibold text-slate-950">{option.name}</span>
                    {selected ? <Check className="size-5 text-primary" aria-hidden="true" /> : null}
                  </span>
                  <span className="mt-2 text-sm text-slate-600">{option.description}</span>
                </button>
              );
            })}
          </div>
        </section>

        {loaded ? (
          <section className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6" aria-live="polite">
            {setupSaved ? (
              <>
                <p className="flex items-center gap-2 font-semibold text-slate-950"><Check className="size-5 text-primary" />训练设置已保存</p>
                <p className="mt-2 text-sm leading-6 text-slate-600">已选择 {scopeOptions.find((option) => option.id === session.scope)?.name}，训练语言为 English。题目和作答流程将在后续开放。</p>
              </>
            ) : (
              <>
                <p className="text-sm leading-6 text-slate-600">目前可以保存训练范围；题目和正式作答流程将在后续开放。</p>
                <Button onClick={saveSetup} disabled={!selectedScope} className="mt-5 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90">
                  保存训练设置<ArrowRight className="size-4" />
                </Button>
                {saveError ? <p role="alert" className="mt-3 text-sm text-red-600">{saveError}</p> : null}
              </>
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}
