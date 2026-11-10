export type AnswerDraft = { transcript: string; rawTranscript?: string; durationMs?: number };
const key = (id: string, index: number) => `eclipsay:answer-draft:${id}:${index}`;
export function writeAnswerDraft(id: string, index: number, draft: AnswerDraft): boolean {
  try { sessionStorage.setItem(key(id,index), JSON.stringify({...draft, expiresAt: Date.now()+20*60*1000})); return true; }
  catch { return false; }
}
export function clearAnswerDraft(id: string, index: number) { try { sessionStorage.removeItem(key(id,index)); } catch { /* Never erase a confirmed answer on cleanup failure. */ } }
export function readAnswerDraft(id: string, index: number): AnswerDraft | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(key(id,index)) || "null");
    if (!value || !Number.isFinite(value.expiresAt) || value.expiresAt <= Date.now() || typeof value.transcript !== "string" || value.transcript.length > 50000) return null;
    return { transcript: value.transcript, ...(typeof value.rawTranscript === "string" ? {rawTranscript:value.rawTranscript}:{}), ...(Number.isFinite(value.durationMs) && value.durationMs >= 0 ? {durationMs:value.durationMs}:{}) };
  } catch { return null; }
}
