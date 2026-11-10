import { isFormalTraining, hasAnswer } from "./training-state";
import type { TrainingDetail } from "./training-client";

const DAY = 86_400_000;
const SHANGHAI_OFFSET = 8 * 3_600_000;

export function leaderboardWeek(start: string, endExclusive: string) {
  const startMs = Date.parse(start);
  const endMs = Date.parse(endExclusive);
  const monday = new Date(startMs + SHANGHAI_OFFSET);
  if (!Number.isFinite(startMs) || endMs - startMs !== 7 * DAY
    || (startMs + SHANGHAI_OFFSET) % DAY !== 0 || monday.getUTCDay() !== 1) {
    throw new Error("榜单统计周期暂时无法确认，请重新读取。");
  }
  return { startMs, endMs };
}

export function hasSuccessfulScore(record: TrainingDetail) {
  return isFormalTraining(record) && record.session.status === "completed" && record.evaluations.some((evaluation) => evaluation.status === "succeeded");
}

export function canResumeTraining(record: TrainingDetail) {
  return record.session.status === "in_progress" && Boolean(record.snapshot?.turns?.[0]?.question?.trim());
}

export function effectiveWeekday(record: TrainingDetail, week: ReturnType<typeof leaderboardWeek>): number | null {
  const completed = Date.parse(record.session.completed_at ?? "");
  if (record.session.status !== "completed" || !Number.isFinite(completed)
    || completed < week.startMs || completed >= week.endMs || !hasSuccessfulScore(record)) return null;

  // Use persisted confirmed answers. SQL migration 013 uses the same whitespace set.
  if (!record.turns.some((turn) => hasAnswer(turn.confirmed_answer))) return null;
  return Math.floor((completed - week.startMs) / DAY);
}
