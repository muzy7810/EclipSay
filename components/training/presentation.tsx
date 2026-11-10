import type { ReactNode } from "react";
import { Clock3, type LucideIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";

/** Formatting only; countdowns and recording limits remain owned by each page. */
function formatTrainingTime(seconds: number) {
  const value = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

export function TrainingPromptTitle({ children, id, className = "" }: { children: ReactNode; id?: string; className?: string }) {
  return <h1 id={id} className={`mt-4 max-w-[28em] break-words text-[26px] font-semibold leading-[1.45] text-foreground sm:text-[30px] lg:text-[32px] ${className}`}>{children}</h1>;
}

export function DifficultyBadge({ difficulty, label }: { difficulty: "简单" | "普通" | "困难"; label: string }) {
  return <Badge variant="outline" data-difficulty={difficulty} className="training-difficulty ml-auto rounded-md px-2.5 py-1 text-[13px] font-semibold">{label}</Badge>;
}

export function TrainingInfoCard({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return <div className="min-w-0 rounded-lg bg-[var(--ds-surface-subtle)] p-4">
    <dt className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground"><Icon aria-hidden="true" className="size-3.5 shrink-0" />{label}</dt>
    <dd className="mt-2 break-words text-base font-semibold leading-7 text-foreground">{children}</dd>
  </div>;
}

export function TrainingPreparation({ kind, seconds = 0, language = "zh", hint, automatic = false, recordingLimitSeconds }: {
  kind: "timed" | "research" | "untimed";
  seconds?: number;
  language?: "zh" | "en";
  hint?: ReactNode;
  automatic?: boolean;
  recordingLimitSeconds?: number;
}) {
  const english = language === "en";
  const limitInMinutes = recordingLimitSeconds !== undefined && recordingLimitSeconds % 60 === 0;
  const limit = recordingLimitSeconds === undefined ? "" : english
    ? `Maximum recording time: ${formatTrainingTime(recordingLimitSeconds)}.`
    : `本题最多录制 ${limitInMinutes ? `${recordingLimitSeconds / 60} 分钟` : `${recordingLimitSeconds} 秒`}。`;
  return <div>
    {kind === "timed" ? <>
      <p className="text-sm font-medium text-muted-foreground">{english ? "Preparing" : "准备中"}</p>
      <p className="mt-2 text-[40px] font-semibold leading-none tabular-nums text-foreground sm:text-5xl" role="timer" aria-label={english ? "Preparation time remaining" : "剩余准备时间"}>{formatTrainingTime(seconds)}</p>
      {automatic ? <p className="mt-3 text-sm leading-6 text-muted-foreground">{english ? "Recording starts automatically when preparation ends." : "准备结束后自动开始录音。"}</p> : null}
      {limit ? <p className="mt-1 text-sm leading-6 text-muted-foreground">{limit}</p> : null}
    </> : <p className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
      <Clock3 aria-hidden="true" className="size-4 shrink-0" />
      {kind === "research" ? english ? "Research allowed · Untimed preparation" : "可查阅资料 · 不限时准备" : english ? "Untimed preparation" : "不限时准备"}
    </p>}
    {hint ? <p className="mt-2 max-w-prose text-sm leading-6 text-muted-foreground">{hint}</p> : null}
  </div>;
}

export function IeltsCueCard({ prompts, recording = false }: { prompts: readonly string[]; recording?: boolean }) {
  return <section className={`mt-5 rounded-lg border border-border bg-[var(--ds-surface-subtle)] p-4 sm:p-5 ${recording ? "max-h-[30svh] overflow-y-auto overscroll-contain sm:max-h-none sm:overflow-visible" : ""}`} aria-label="Cue card">
    <h2 className="text-base font-semibold leading-6 text-foreground">You should say:</h2>
    <ul className="mt-3 list-disc space-y-2 pl-5 text-base font-normal leading-7 text-foreground">{prompts.map((prompt) => <li key={prompt} className="break-words">{prompt}</li>)}</ul>
  </section>;
}
