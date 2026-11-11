import { cloudbasePublishableKey } from "@/lib/server/cloudbase-publishable-key";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { AuthError } from "@/lib/server/auth/cloudbase";
import { authSettings } from "@/lib/server/auth/http";
import { PreviewBudgetExhaustedError, QuotaNotExecutedError } from "./pre-dispatch";
export { isPreviewBudgetRejection, PreviewBudgetExhaustedError, QuotaNotExecutedError } from "./pre-dispatch";

// This module is a server capability boundary, never a browser API.
if (typeof window !== "undefined") throw new Error("Server quota module required");

const ENV_ID = "fresh-bird-d9gul4kvh7a8b733f";
const MAX_PLAINTEXT_BYTES = 1_500_000;
const MAX_CIPHERTEXT_BYTES = 2 * 1024 * 1024;
const MAX_REQUEST_BYTES = 32 * 1024 * 1024;
export type QuotaKind = "model" | "asr" | "soe";
export type QuotaActor = { kind: "user" | "guest"; id: string };
export type PaidExecution<T> = {
  actor: QuotaActor; kind: QuotaKind; idempotencyKey: string;
  request: unknown; units: number; run: () => Promise<T>;
};
type ObjectValue = Record<string, unknown>;
type QuotaOperation = "reserve" | "start" | "finish" | "unknown" | "release" | "recover";

export class QuotaError extends AuthError {}
// Only throw this when no external request, including earlier calls in the
// same batch, was dispatched. Generic provider failures are NEVER releasable.

function unavailable() { return new QuotaError(503, "QUOTA_UNAVAILABLE", "额度服务暂时不可用，请稍后重试。", true); }
function invalid() { return new QuotaError(400, "QUOTA_INVALID_REQUEST", "请求标识或额度参数无效。", false); }
function unknown() { return new QuotaError(409, "QUOTA_UNKNOWN", "本次调用结果尚未确认，请勿重复发起。", false); }
function object(value: unknown): value is ObjectValue { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function uuid(value: unknown): value is string { return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value); }

function purposeMac(purpose: string, value: string) {
  return createHmac("sha256", authSettings().key).update(`eclipsay-quota-${purpose}-v1:`).update(value).digest("hex");
}
function proof() { return createHmac("sha256", authSettings().key).update("eclipsay-quota-capability-v1").digest("hex"); }

// Deterministic JSON preserves array order and normalizes object-key order.
// Reject non-JSON values rather than quietly hashing a different request.
export function canonicalQuotaRequest(value: unknown): string {
  const parents = new Set<object>();
  let nodes = 0;
  function visit(input: unknown, depth: number): string {
    if (++nodes > 200000 || depth > 64) throw invalid();
    if (input === null) return "null";
    if (typeof input === "string" || typeof input === "boolean") return JSON.stringify(input);
    if (typeof input === "number") { if (!Number.isFinite(input)) throw invalid();return JSON.stringify(input); }
    if (!input || typeof input !== "object" || parents.has(input)) throw invalid();
    if (!Array.isArray(input) && Object.getPrototypeOf(input) !== Object.prototype && Object.getPrototypeOf(input) !== null) throw invalid();
    parents.add(input);
    let result: string;
    if (Array.isArray(input)) {
      if (Object.keys(input).length !== input.length) throw invalid();
      result = `[${input.map((item) => visit(item, depth + 1)).join(",")}]`;
    } else {
      if (Object.getOwnPropertySymbols(input).length) throw invalid();
      result = `{${Object.keys(input).sort().map((key) => `${JSON.stringify(key)}:${visit((input as ObjectValue)[key], depth + 1)}`).join(",")}}`;
    }
    parents.delete(input);
    if (Buffer.byteLength(result, "utf8") > MAX_REQUEST_BYTES) throw invalid();
    return result;
  }
  const result = visit(value, 0);
  if (Buffer.byteLength(result, "utf8") > MAX_REQUEST_BYTES) throw invalid();
  return result;
}

function encryptionKey() {
  return createHmac("sha256", authSettings().key).update("eclipsay-quota-cache-key-v1").digest();
}
function cacheAad(id: string, actorHash: string, digest: string) {
  return Buffer.from(`eclipsay-quota-cache-v1:${ENV_ID}:${authSettings().origin}:${id}:${actorHash}:${digest}`);
}
function sealResult(value: unknown, id: string, actorHash: string, digest: string) {
  // Validate the same JSON domain on the first response and cache replay:
  // JSON.stringify alone silently changes NaN, undefined and class instances.
  const serialized = canonicalQuotaRequest(value);
  if (Buffer.byteLength(serialized, "utf8") > MAX_PLAINTEXT_BYTES) throw unknown();
  const nonce = randomBytes(12), cipher = createCipheriv("aes-256-gcm", encryptionKey(), nonce);
  cipher.setAAD(cacheAad(id, actorHash, digest));
  const encrypted = Buffer.concat([cipher.update(serialized, "utf8"), cipher.final()]);
  const result = Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64url");
  if (Buffer.byteLength(result, "utf8") > MAX_CIPHERTEXT_BYTES) throw unknown();
  return result;
}
function openResult(value: unknown, id: string, actorHash: string, digest: string): unknown {
  try {
    if (typeof value !== "string" || value.length > MAX_CIPHERTEXT_BYTES || !/^[A-Za-z0-9_-]{40,}$/.test(value)) throw new Error();
    const bytes = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), bytes.subarray(0, 12));
    decipher.setAAD(cacheAad(id, actorHash, digest));decipher.setAuthTag(bytes.subarray(12, 28));
    const text = Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]);
    if (text.length > MAX_PLAINTEXT_BYTES) throw new Error();
    return JSON.parse(text.toString("utf8"));
  } catch { throw unavailable(); }
}

// Low-level server/testing interface. A caller can never override p_proof.
export async function quotaRpc(operation: QuotaOperation, parameters: ObjectValue = {}): Promise<ObjectValue> {
  const capability = proof();
  const token = cloudbasePublishableKey();
  if (!token || token.length > 4096 || !/^[A-Za-z0-9._~-]+$/.test(token)
    || !["reserve", "start", "finish", "unknown", "release", "recover"].includes(operation)) throw unavailable();
  try {
    const claims: unknown = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8"));
    if (!object(claims) || claims.role !== "anon") throw unavailable();
    const response = await fetch(`https://${ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/eclipsay_quota_${operation}`, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...parameters, p_proof: capability }),
    });
    if (!response.ok) throw unavailable();
    const reader = response.body?.getReader();if (!reader) throw unavailable();
    const chunks: Uint8Array[] = [];let size = 0;
    try {
      while (true) {
        const next = await reader.read();if (next.done) break;
        size += next.value.length;
        if (size > MAX_CIPHERTEXT_BYTES + 65536) { await reader.cancel();throw unavailable(); }
        chunks.push(next.value);
      }
    } finally { reader.releaseLock(); }
    const result: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!object(result) || typeof result.status !== "string" || result.error || result.message || result.code) throw unavailable();
    return result;
  } catch { throw unavailable(); }
}

export async function recoverQuota() {
  const result = await quotaRpc("recover");
  if (result.status !== "ok" || ![result.released, result.unknown, result.cleared].every((v) => Number.isSafeInteger(v) && Number(v) >= 0)) throw unavailable();
  return { released: Number(result.released), unknown: Number(result.unknown), cleared: Number(result.cleared) };
}

export async function executePaid<T>(input: PaidExecution<T>): Promise<T> {
  if (!input || !input.actor || !["user", "guest"].includes(input.actor.kind) || typeof input.actor.id !== "string"
    || input.actor.id.length < 1 || input.actor.id.length > 128 || !["model", "asr", "soe"].includes(input.kind)
    || typeof input.idempotencyKey !== "string" || !/^[A-Za-z0-9._:-]{16,128}$/.test(input.idempotencyKey)
    || !Number.isInteger(input.units) || input.units < 1 || input.units > 16 || typeof input.run !== "function") throw invalid();
  const actorHash = purposeMac("actor", `${input.actor.kind}:${input.actor.id}`);
  const keyHash = purposeMac("key", input.idempotencyKey);
  const digest = purposeMac("request", canonicalQuotaRequest({ units: input.units, request: input.request }));
  const leaseId = randomUUID();
  const reservation = await quotaRpc("reserve", {
    p_actor_kind: input.actor.kind, p_actor_hash: actorHash, p_kind: input.kind,
    p_key_hash: keyHash, p_request_digest: digest, p_units: input.units, p_lease_id: leaseId,
  });
  if (reservation.status === "limited") throw new QuotaError(429, "QUOTA_EXCEEDED", "今日可用额度已用完，请明天再试。", false);
  if (reservation.status === "conflict") throw new QuotaError(409, "QUOTA_IDEMPOTENCY_CONFLICT", "同一请求标识不能用于不同内容。", false);
  if (reservation.status === "busy") throw new QuotaError(409, "QUOTA_IN_PROGRESS", "相同请求正在处理中，请稍后查询。", true);
  if (reservation.status === "unknown") throw unknown();
  if (reservation.status === "expired") throw new QuotaError(409, "QUOTA_RESULT_EXPIRED", "本次请求结果已过期，请勿用原标识重新发起。", false);
  if (!uuid(reservation.id)) throw unavailable();
  const id = reservation.id;
  if (reservation.status === "cached") return openResult(reservation.sealed_result, id, actorHash, digest) as T;
  if (reservation.status !== "reserved") throw unavailable();
  try {
    const started = await quotaRpc("start", { p_id: id, p_lease_id: leaseId });
    if (started.status !== "running" || started.id !== id) throw unavailable();
  } catch {
    // run was never entered, so even a lost start response cannot have called
    // our supplier. Releasing this exact lease is safe; failures remain closed.
    await quotaRpc("release", { p_id: id, p_lease_id: leaseId }).catch(() => undefined);
    throw unavailable();
  }
  try {
    const result = await input.run();
    const sealed = sealResult(result, id, actorHash, digest);
    const settled = await quotaRpc("finish", { p_id: id, p_lease_id: leaseId, p_result: sealed });
    if (settled.status !== "succeeded" || settled.id !== id) throw unknown();
    return result;
  } catch (error) {
    if (error instanceof QuotaNotExecutedError) {
      const released = await quotaRpc("release", { p_id: id, p_lease_id: leaseId }).catch(() => null);
      if (released?.status === "released") {
        if (error instanceof PreviewBudgetExhaustedError) throw new QuotaError(503, "QUOTA_PREVIEW_BUDGET", "本地预览的 AI 预算不足，本次请求没有发给评分服务。", false);
        throw new QuotaError(503, "QUOTA_NOT_EXECUTED", "本次请求尚未执行，可以稍后重试。", true);
      }
    }
    await quotaRpc("unknown", { p_id: id, p_lease_id: leaseId }).catch(() => undefined);
    throw unknown();
  }
}

// Useful to deployment tooling without exposing the purpose proof itself.
export function quotaCapabilityHash() { return createHash("sha256").update(proof()).digest("hex"); }
