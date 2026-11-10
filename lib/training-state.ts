import type { TrainingDetail, TrainingSnapshot } from "./training-client";
export function hasAnswer(value: unknown): value is string { return typeof value === "string" && value.trim().length > 0; }
export function confirmedAnswerCount(record: Pick<TrainingDetail,"turns">): number {
  return record.turns.filter(turn => hasAnswer(turn.confirmed_answer)).length;
}
export function isFormalTraining(record: Pick<TrainingDetail,"turns">) { return confirmedAnswerCount(record) > 0; }
export function trainingState(record: Pick<TrainingDetail,"session"|"turns"|"evaluations">): "draft"|"in_progress"|"completed"|"scored" {
  if (!isFormalTraining(record)) return "draft";
  if (record.session.status !== "completed") return "in_progress";
  return record.evaluations.some(e => e.status === "succeeded") ? "scored" : "completed";
}
export function guestHasAnswers(snapshot: TrainingSnapshot) { return snapshot.turns.some(turn => hasAnswer(turn?.answer)); }
export function guestCompleted(snapshot: TrainingSnapshot) {
  return guestHasAnswers(snapshot) && snapshot.turns.every(turn => hasAnswer(turn?.answer)) && (snapshot.mode === "ielts" ? snapshot.phase === "complete" : snapshot.stage === "complete");
}
export function uniqueTrainings<T extends {session:{id:string}}>(records:T[]):T[] { return [...new Map(records.map(record => [record.session.id,record])).values()]; }
