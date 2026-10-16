"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowRight, Check, Globe2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TrainingPromptTitle } from "@/components/training/presentation";
import {
  createIeltsSession,
  loadIeltsSession,
  saveIeltsSession,
  type IeltsPracticeSession,
  type IeltsTrainingScope,
} from "@/lib/ielts/session";

const scopeOptions: Array<{ id: IeltsTrainingScope; name: string; description: string; hint: string }> = [
  { id: "part1", name: "Part 1", description: "日常话题问答", hint: "短问题，快速作答" },
  { id: "part2", name: "Part 2", description: "个人陈述", hint: "围绕题卡连续表达" },
  { id: "part3", name: "Part 3", description: "深入讨论", hint: "探讨观点、原因与社会话题" },
  { id: "full_mock", name: "完整模拟", description: "完整口语流程", hint: "依次完成三个部分" },
];

export default function IeltsSetupPage() {
  const router = useRouter();
  const [selectedScope, setSelectedScope] = useState<IeltsTrainingScope | null>(null);
  const [session, setSession] = useState<IeltsPracticeSession | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saveError, setSaveError] = useState("");

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const savedSession = loadIeltsSession();
      if (savedSession) {
        setSession(savedSession);
        setSelectedScope(savedSession.scope);
      }
      setLoaded(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  function saveSetup() {
    if (!selectedScope) return;
    try {
      const nextSession = createIeltsSession(selectedScope);
      saveIeltsSession(nextSession);
      setSession(nextSession);
      setSaveError("");
      router.push("/ielts/practice");
    } catch {
      setSaveError("无法保存训练设置。请检查浏览器是否允许此网站保存会话数据，然后重试。");
    }
  }

  const setupSaved = session?.scope === selectedScope && session.turns.length > 0;

  return (
    <main className="ds-v1 training-page min-h-screen px-4 pb-12 pt-4 sm:px-8 sm:pt-6">
      <div className="mx-auto max-w-[860px]">
        <header className="flex items-center justify-between gap-4 border-b border-border pb-4">
          <Link href="/" className="inline-flex items-center gap-3" aria-label="返回 EclipSay 首页">
            <span className="brand-mark">E</span>
            <span className="text-lg font-semibold tracking-[-0.035em] text-foreground">EclipSay</span>
          </Link>
          <Link href="/" className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" />返回首页
          </Link>
        </header>

        <section className="mt-8 sm:mt-12">
          <div className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
            <Globe2 className="size-3.5" />训练语言：英语
          </div>
          <TrainingPromptTitle>雅思口语训练</TrainingPromptTitle>
          <p className="mt-3 max-w-2xl text-base leading-7 text-muted-foreground">选择本次练习范围，用英语回答问题。</p>
        </section>

        <section className="mt-8 sm:mt-10" aria-labelledby="scope-heading">
          <h2 id="scope-heading" className="text-base font-semibold leading-6 text-foreground">选择训练范围</h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2" role="group" aria-labelledby="scope-heading">
            {scopeOptions.map((option) => {
              const selected = selectedScope === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => { setSelectedScope(option.id); setSaveError(""); }}
                  className="ds-choice flex min-h-36 w-full min-w-0 flex-col items-start p-4 text-left transition-colors sm:p-5"
                >
                  <span className="flex w-full items-center justify-between gap-3">
                    <span className="text-lg font-semibold text-foreground">{option.name}</span>
                    <span className={`grid size-5 shrink-0 place-items-center rounded-full border ${selected ? "border-primary bg-primary text-primary-foreground" : "border-input"}`} aria-hidden="true">{selected ? <Check className="size-3.5" /> : null}</span>
                  </span>
                  <span className="mt-2 text-base leading-6 text-foreground">{option.description}</span>
                  <span className="mt-1 text-sm leading-6 text-muted-foreground">{option.hint}</span>
                </button>
              );
            })}
          </div>
        </section>

        {loaded ? (
          <section className="mt-6 border-t border-border pt-5" aria-live="polite">
            {setupSaved ? (
              <>
                <p className="flex items-center gap-2 font-semibold text-foreground"><Check className="size-5 text-primary" />{session.phase === "complete" ? "本次练习已完成" : "可以继续上次的练习"}</p>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">已选择 {scopeOptions.find((option) => option.id === session.scope)?.name}，用英语作答。</p>
                <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                  <Button onClick={() => router.push(session.phase === "complete" ? "/ielts/result" : "/ielts/practice")} className="ds-primary-button w-full sm:w-auto">{session.phase === "complete" ? "查看结果" : "继续练习"}<ArrowRight className="size-4" /></Button>
                  <Button variant="outline" onClick={saveSetup} className="ds-secondary-button w-full sm:w-auto">重新抽题</Button>
                </div>
              </>
            ) : (
              <>
                <p className="text-sm leading-6 text-muted-foreground">{selectedScope ? `已选择${scopeOptions.find((option) => option.id === selectedScope)?.name}，抽取题目后开始练习。` : "请先选择训练范围"}</p>
                <Button onClick={saveSetup} disabled={!selectedScope} size="lg" className="ds-primary-button mt-4 w-full sm:w-auto">
                  抽题并开始<ArrowRight className="size-4" />
                </Button>
                {saveError ? <p role="alert" className="mt-3 rounded-lg bg-[var(--ds-error-subtle)] p-3 text-sm text-[var(--ds-error)]">{saveError}</p> : null}
              </>
            )}
          </section>
        ) : null}
      </div>
    </main>
  );
}
