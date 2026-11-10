import type { PracticeSession } from "@/lib/practice-session";
import type { IeltsPracticeSession } from "@/lib/ielts/session";
import { resolveCurrentUser } from "@/lib/auth-client";

export type TrainingSnapshot = PracticeSession | IeltsPracticeSession;
export type TrainingEvaluation = { status: string; result: unknown; error_code?: string | null; rubric_version?: string | null; prompt_version?: string | null; evaluation_version?: number };
export type TrainingCursor = { beforeCreatedAt: string; beforeId: string };
export type TrainingDetail = {
  session: { id: string; owner_id: string; version: number; mode: string; status: string; created_at: string; background_snapshot?: import('@/lib/background-contract').BackgroundSnapshot; job_description?: string; completed_at?: string; training_language?: string };
  snapshot: TrainingSnapshot;
  turns: Array<Record<string, unknown>>;
  evaluations: TrainingEvaluation[];
};
export class TrainingRequestError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

type Binding = { owner: string; id: string; version: number };
const bindingsKey = "eclipsay:training-bindings:v1";
function bindings(): Record<string, Binding> {
  try { return JSON.parse(sessionStorage.getItem(bindingsKey) || "{}"); } catch { return {}; }
}
export function isAccountTrainingId(id: string): boolean { return Boolean(bindings()[id]); }
function binding(snapshot: TrainingSnapshot) { return bindings()[snapshot.id]; }
function remember(detail: TrainingDetail, owner: string) {
  if(detail.session.owner_id!==owner || detail.snapshot.id!==detail.session.id)throw new Error("无法确认训练属于当前账号。");
  const saved = bindings();
  saved[detail.session.id] = { owner, id: detail.session.id, version: detail.session.version };
  sessionStorage.setItem(bindingsKey, JSON.stringify(saved));
  return detail;
}
/** A response can be lost after create commits. Preserve the whole logical
 * retry until both creation and activation are acknowledged. */
export function pendingTrainingRetry(owner: string, sourceId: string, create: () => TrainingSnapshot): TrainingSnapshot {
  const storageKey = `eclipsay:pending-retry:${owner}:${sourceId}`;
  const existing = sessionStorage.getItem(storageKey);
  if (existing) {
    const snapshot = JSON.parse(existing) as TrainingSnapshot;
    if (!snapshot || typeof snapshot.id !== "string" || snapshot.retryOfSessionId !== sourceId || !Array.isArray(snapshot.turns)) {
      throw new Error("待确认的重练记录无法读取，请保留当前页面并检查浏览器存储。");
    }
    return snapshot;
  }
  const snapshot = create();
  sessionStorage.setItem(storageKey, JSON.stringify(snapshot));
  return snapshot;
}
export function finishTrainingRetry(owner: string, sourceId: string): void {
  sessionStorage.removeItem(`eclipsay:pending-retry:${owner}:${sourceId}`);
}

export async function trainingRequest<T>(path: string, method = "GET", body?: unknown, scope?: string, signal?: AbortSignal, expectedOwner?: string): Promise<T> {
  const serialized = body === undefined ? undefined : JSON.stringify(body);
  let key: string | undefined;
  if (method !== "GET") {
    const storageKey = `eclipsay:training-operation:${scope || path}:${method}`;
    const previous = sessionStorage.getItem(storageKey);
    const saved = previous ? JSON.parse(previous) as { body: string; key: string } : null;
    key = saved && saved.body === serialized ? saved.key : crypto.randomUUID();
    if (path === "/import") {
      const owner = await trainingOwner();
      if(!owner || (expectedOwner && expectedOwner!==owner))throw new Error("账号已变化，请重新选择要导入的记录并确认。");
      expectedOwner=owner;
      const snapshotId = (body as { snapshot: TrainingSnapshot }).snapshot.id;
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`import:${owner}:${snapshotId}`));
      key = `import:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
    }
    sessionStorage.setItem(storageKey, JSON.stringify({ body: serialized, key }));
  }
  const timeout = AbortSignal.timeout(method === "GET" ? 15000 : 180000);
  const response = await fetch(`/api/training-sessions${path}`, {
    method, cache: "no-store", signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(key ? { "Idempotency-Key": key } : {}), ...(expectedOwner ? {"X-EclipSay-Owner":expectedOwner} : {}) }, body: serialized,
  });
  const payload = await response.json().catch(() => null) as { data?: unknown; error?: { message?: string; code?: string } | string } | null;
  if (!response.ok) throw new TrainingRequestError(
    (typeof payload?.error === "string" ? payload.error : payload?.error?.message) || "请求未完成，请检查网络后重试。",
    response.status,
    typeof payload?.error === "string" ? undefined : payload?.error?.code,
  );
  if (!payload?.data || typeof payload.data !== "object" || Array.isArray(payload.data) || payload.error) {
    throw new TrainingRequestError(
      method === "GET" ? "无法读取训练记录，请重试。" : "暂时无法确认操作结果，请重新读取记录或重试。",
      response.status, "TRAINING_RESPONSE_INVALID",
    );
  }
  return payload.data as T;
}
export async function* accountTrainingPages(owner: string, signal?: AbortSignal, scope: "history"|"drafts" = "history") {
  const deadline = AbortSignal.timeout(40_000);
  const readSignal = signal ? AbortSignal.any([signal, deadline]) : deadline;
  const seen = new Set<string>();
  const ids = new Set<string>();
  let next: TrainingCursor | null = null;
  do {
    const query = new URLSearchParams({ limit: "20", scope, ...(next ?? {}) });
    const page: { items: TrainingDetail[]; nextCursor: TrainingCursor | null } =
      await trainingRequest(`?${query}`, "GET", undefined, undefined, readSignal);
    if (!Array.isArray(page.items) || page.items.some((item) => item?.session?.owner_id !== owner)) {
      throw new Error("无法确认这些训练属于当前账号，请重新读取。");
    }
    yield page.items.filter(item=>{if(ids.has(item.session.id))return false;ids.add(item.session.id);return true;});
    next = page.nextCursor;
    if (next) {
      const cursor = JSON.stringify([next.beforeCreatedAt, next.beforeId]);
      if (!next.beforeCreatedAt || !next.beforeId || seen.has(cursor)) throw new Error("训练记录读取不完整，请重试。");
      seen.add(cursor);
    }
  } while (next);
}

export async function trainingOwner(): Promise<string | null> {
  const user = await resolveCurrentUser(AbortSignal.timeout(20000));
  return user?.id ?? null;
}
export async function openTraining(snapshot: TrainingSnapshot): Promise<TrainingSnapshot> {
  const owner = await trainingOwner();
  const saved = binding(snapshot);
  if (!owner) {
    if (saved) throw new Error("请登录原账号后继续训练，或从首页开始新训练。");
    return snapshot;
  }
  if (saved) {
    if (saved.owner !== owner) throw new Error("当前训练属于另一个账号，请从历史记录选择训练。");
    const detail = remember(await trainingRequest<TrainingDetail>(`/${saved.id}`), owner);
    return detail.snapshot;
  }
  try {
    const recovered = remember(await trainingRequest<TrainingDetail>(`/${encodeURIComponent(snapshot.id)}`), owner);
    return recovered.snapshot;
  } catch (error) {
    if (!(error instanceof TrainingRequestError) || error.status !== 404) throw error;
  }
  if (snapshot.turns.some((turn) => turn.answer?.trim())) throw new Error("当前是游客记录，请前往训练历史，主动确认导入后再继续。");
  const detail = remember(await trainingRequest<TrainingDetail>("", "POST", { snapshot }, `create:${snapshot.id}`, undefined, owner), owner);
  return detail.snapshot;
}
export async function saveTrainingAnswer(snapshot: TrainingSnapshot, index: number): Promise<void> {
  const saved = binding(snapshot);
  if (!saved) {
    if (await trainingOwner()) throw new Error("训练尚未连接到账号，请刷新后重试。");
    return;
  }
  if (await trainingOwner() !== saved.owner) throw new Error("登录状态已变化，请重新登录原账号。");
  const confirmationKey = `eclipsay:confirmed:${saved.id}:${index}`;
  const material = JSON.stringify(snapshot);
  if (sessionStorage.getItem(confirmationKey) === material) return;
  const detail = await trainingRequest<TrainingDetail>(`/${saved.id}/turns/${index}`, "PUT", { expectedVersion: saved.version, snapshot }, `answer:${saved.id}:${index}`);
  remember(detail, saved.owner);
  sessionStorage.setItem(confirmationKey, material);
}
export async function completeTraining(snapshot: TrainingSnapshot): Promise<void> {
  const saved = binding(snapshot);
  if (!saved) {
    if (await trainingOwner()) throw new Error("训练尚未保存到账号。");
    return;
  }
  if (await trainingOwner() !== saved.owner) throw new Error("登录状态已变化，请重新登录原账号。");
  remember(await trainingRequest<TrainingDetail>(`/${saved.id}/complete`, "POST", { expectedVersion: saved.version, snapshot }, `complete:${saved.id}`), saved.owner);
}
export class SavedScoreBlockedError extends Error {}

function assertScoreCanRetry(evaluation?: TrainingEvaluation) {
  if (evaluation?.error_code === "EVALUATION_UNKNOWN") throw new SavedScoreBlockedError("本次评分结果暂时无法确认，回答已保存。请稍后查看历史，勿重复评分。");
  if (evaluation?.error_code === "QUOTA_PREVIEW_BUDGET") throw new SavedScoreBlockedError("本地预览的 AI 预算不足，本次没有发起评分。已保存的回答仍可复盘。");
  if (evaluation?.error_code === "EVALUATION_MATERIAL_TOO_LONG") throw new SavedScoreBlockedError("这份历史训练的回答超过评分上限，系统没有截断内容。");
  if (evaluation?.status === "pending") throw new SavedScoreBlockedError("评分仍在处理中，回答已保存。请稍后从历史查看结果。");
}

export async function savedTrainingScore(snapshot: TrainingSnapshot, explicitRetry = false): Promise<{ stored: boolean; result?: unknown; evaluation?: TrainingEvaluation }> {
  const saved = binding(snapshot);
  if (!saved) {
    if (await trainingOwner()) throw new Error("游客记录需要先在训练历史中主动导入，才能保存评分。");
    return { stored: false };
  }
  const owner = await trainingOwner();
  if (owner !== saved.owner) throw new Error("请登录原账号查看评分。");
  let detail = remember(await trainingRequest<TrainingDetail>(`/${saved.id}`), owner!);
  const evaluation = detail.evaluations.at(-1);
  if (evaluation?.status === "succeeded") return { stored: true, result: evaluation.result, ...((evaluation.rubric_version||evaluation.prompt_version||evaluation.evaluation_version!=null)?{evaluation}:{}) };
  assertScoreCanRetry(evaluation);
  if (evaluation?.status === "failed" && !explicitRetry) throw new Error("上次评分未执行成功，回答已保存。你可以明确重试评分。");
  detail = remember(await trainingRequest<TrainingDetail>(`/${saved.id}/evaluation`, "POST", { expectedVersion: detail.session.version }, `evaluation:${saved.id}:${detail.evaluations.length}`), owner!);
  const latest = detail.evaluations.at(-1);
  assertScoreCanRetry(latest);
  if (latest?.status !== "succeeded") throw new Error("评分未完成，回答已保存。请稍后查看历史或重试。");
  return { stored: true, result: latest.result, ...((latest.rubric_version||latest.prompt_version||latest.evaluation_version!=null)?{evaluation:latest}:{}) };
}
export async function activateTraining(detail: TrainingDetail): Promise<void> {
  const owner = await trainingOwner();
  if (!owner) throw new Error("请先登录。");
  remember(detail, owner);
  sessionStorage.setItem("speakup-session", JSON.stringify(detail.snapshot));
}

export async function nextSavedInterviewQuestion(snapshot: import('@/lib/practice-session').PracticeSession): Promise<import('@/lib/background-contract').InterviewQuestion> {
 const saved=binding(snapshot);
 if(!saved||await trainingOwner()!==saved.owner)throw new Error('请登录原账号后继续基于背景的面试。');
 return trainingRequest(`/${saved.id}/question`,'POST',{expectedVersion:saved.version},`background-followup:${saved.id}:${snapshot.turns.length}`);
}

/** Forget only the successfully deleted session, leaving every other owner's browser state alone. */
export function forgetDeletedTraining(id:string,owner:string) {
 const saved=bindings();if(saved[id]?.owner!==owner)return;
 delete saved[id];sessionStorage.setItem(bindingsKey,JSON.stringify(saved));
 try {if(JSON.parse(sessionStorage.getItem("speakup-session")||"null")?.id===id)sessionStorage.removeItem("speakup-session");}catch { /* Preserve unreadable unrelated state. */ }
 sessionStorage.removeItem(`speakup-score:${id}`);sessionStorage.removeItem(`eclipsay:ielts:score:v5:${id}`);
 for(let index=sessionStorage.length-1;index>=0;index--){const key=sessionStorage.key(index);if(key?.startsWith(`eclipsay:answer-draft:${id}:`))sessionStorage.removeItem(key);}
}
