import { guestCompleted, guestHasAnswers } from "./training-state";
import type { TrainingSnapshot } from '@/lib/training-client';

export const GUEST_ACCESS_KEY = 'eclipsay:guest-access:v1';
export const GUEST_HISTORY_KEY = 'eclipsay:guest-history:v1';
export type GuestRecord = { snapshot: TrainingSnapshot; updatedAt: string; result?: unknown };
function scoreMaterial(snapshot: TrainingSnapshot): string {
  return JSON.stringify([snapshot.mode, snapshot.trainingLanguage, 'difficulty' in snapshot ? snapshot.difficulty : snapshot.scope, snapshot.turns]);
}
function scoreKey(snapshot: TrainingSnapshot): string {
  return snapshot.mode === 'ielts' ? `eclipsay:ielts:score:v5:${snapshot.id}` : `speakup-score:${snapshot.id}`;
}
export function restoreGuestRecord(record: GuestRecord, storage: Storage = sessionStorage): string {
  storage.setItem('speakup-session', JSON.stringify(record.snapshot));
  if (record.result === undefined) storage.removeItem(scoreKey(record.snapshot));
  else storage.setItem(scoreKey(record.snapshot), JSON.stringify(record.result));
  return record.snapshot.mode === 'ielts'
    ? record.result === undefined && !guestCompleted(record.snapshot) ? '/ielts/practice' : '/ielts/result'
    : record.result === undefined && !guestCompleted(record.snapshot) ? '/practice' : '/feedback';
}
function readGuestRows(storage: Storage): GuestRecord[] {
  try {
    const rows: unknown = JSON.parse(storage.getItem(GUEST_HISTORY_KEY) || '[]');
    if (!Array.isArray(rows)) return [];
    return rows.filter((r): r is GuestRecord => r && typeof r.snapshot?.id === 'string' && Array.isArray(r.snapshot.turns) && typeof r.updatedAt === 'string');
  } catch { return []; }
}
export function readGuestHistory(storage: Storage = localStorage): GuestRecord[] {
  return [...new Map(readGuestRows(storage).filter(row=>guestHasAnswers(row.snapshot)).map(row=>[row.snapshot.id,row])).values()].slice(0,50);
}
/** Legacy empty records stay stored and can be resumed/deleted explicitly. */
export function readGuestDrafts(storage: Storage = localStorage, active?: Storage): GuestRecord[] {
  const rows=readGuestRows(storage).filter(row=>!guestHasAnswers(row.snapshot));
  if(active) try {
    const snapshot=JSON.parse(active.getItem("speakup-session")||"null");
    const bindings=JSON.parse(active.getItem("eclipsay:training-bindings:v1")||"{}");
    if(snapshot?.id && Array.isArray(snapshot.turns) && !bindings[snapshot.id] && !guestHasAnswers(snapshot)) rows.push({snapshot,updatedAt:snapshot.startedAt});
  }catch { /* Ignore unreadable active state without rewriting storage. */ }
  return [...new Map(rows.map(row=>[row.snapshot.id,row])).values()];
}
export function saveGuestRecord(snapshot: TrainingSnapshot, result?: unknown, storage: Storage = localStorage): void {
  if(!guestHasAnswers(snapshot)) return;
  const rows = readGuestHistory(storage);
  const previous = rows.find(row => row.snapshot.id === snapshot.id);
  const unchanged = previous && scoreMaterial(previous.snapshot) === scoreMaterial(snapshot);
  const record = { snapshot, updatedAt: new Date().toISOString(), ...(!unchanged || previous.result === undefined ? {} : { result: previous.result }), ...(result === undefined ? {} : { result }) };
  storage.setItem(GUEST_HISTORY_KEY, JSON.stringify([...readGuestDrafts(storage).filter(row=>row.snapshot.id!==snapshot.id), ...[record, ...rows.filter(row => row.snapshot.id !== snapshot.id)].slice(0, 50)]));
}
export function archiveGuestSnapshot(snapshot: TrainingSnapshot, result?: unknown): void {
  if (typeof window === 'undefined' || typeof sessionStorage === 'undefined'
    || sessionStorage.getItem(GUEST_ACCESS_KEY) !== 'yes') return;
  let bindings: Record<string, unknown> = {};
  try { bindings = JSON.parse(sessionStorage.getItem('eclipsay:training-bindings:v1') || '{}'); }
  catch { bindings = {}; }
  if (!bindings[snapshot.id]) {
    const previous = readGuestHistory().find(row => row.snapshot.id === snapshot.id);
    if (result === undefined && previous && scoreMaterial(previous.snapshot) !== scoreMaterial(snapshot)) sessionStorage.removeItem(scoreKey(snapshot));
    saveGuestRecord(snapshot, result);
  }
}
export function removeGuestRecord(id: string, storage: Storage = localStorage): void {
  storage.setItem(GUEST_HISTORY_KEY, JSON.stringify(readGuestRows(storage).filter(row => row.snapshot.id !== id)));
  if(typeof sessionStorage!=="undefined") {
    try {const current=JSON.parse(sessionStorage.getItem('speakup-session')||'null');if(current?.id===id && !JSON.parse(sessionStorage.getItem('eclipsay:training-bindings:v1')||'{}')[id]) {sessionStorage.removeItem('speakup-session');sessionStorage.removeItem(scoreKey(current));}} catch { /* Stored history was removed; unreadable active state is left untouched. */ }
  }
}

export function clearGuestLocalData(local: Storage = localStorage, session: Storage = sessionStorage): void {
  local.removeItem(GUEST_HISTORY_KEY);
  for (let index = local.length - 1; index >= 0; index -= 1) {
    const key = local.key(index);
    if (key?.startsWith('speakup-score:')) local.removeItem(key);
  }
  for (let index = session.length - 1; index >= 0; index -= 1) {
    const key = session.key(index);
    if (key?.startsWith('eclipsay:') || key === 'speakup-session') session.removeItem(key);
  }
  for (let index = session.length - 1; index >= 0; index -= 1) {
    const key = session.key(index);
    if (key?.startsWith('speakup-score:')) session.removeItem(key);
  }
}
