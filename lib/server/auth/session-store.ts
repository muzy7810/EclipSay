import { cloudbasePublishableKey } from "@/lib/server/cloudbase-publishable-key";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { AuthError, getCurrentUser, refreshSession, signOut, type SignInResult } from "./cloudbase";
import { authCookie, authSettings, openAuthValue, readAuthCookie, sealAuthValue } from "./http";

const ENV_ID = "fresh-bird-d9gul4kvh7a8b733f";
const MAX_AGE = 28800;
type Capability = { sid: string; secret: string };
type State = { accessToken: string; refreshToken: string; deviceId: string; owner: string; accessExpiresAt: number };
type Row = { status: string; owner_id?: string; sealed_state?: string; version?: number; lease_until?: string };

function required(): never { throw new AuthError(401, "AUTH_REQUIRED", "登录状态已失效，请重新登录。", false); }
export function sessionCapability(request: Request): Capability | null {
  const value = readAuthCookie(request, "session-v2", "session");
  if (!value) return null;
  if (typeof value.sid !== "string" || !/^[0-9a-f-]{36}$/.test(value.sid) || typeof value.secret !== "string" || !/^[a-f0-9]{64}$/.test(value.secret)) return required();
  return { sid: value.sid, secret: value.secret };
}

export async function authRpc(name: string, parameters: Record<string, unknown>, accessToken?: string): Promise<Record<string, unknown>> {
  authSettings();
  const token = accessToken ?? cloudbasePublishableKey();
  if (!token || token.length > 4096 || !/^[A-Za-z0-9._~-]+$/.test(token)) throw new AuthError(503, "AUTH_STORE_NOT_CONFIGURED", "账号服务尚未配置，请稍后再试。", false);
  if (!accessToken) {
    let role: unknown;
    try { role = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8")).role; } catch { /* Invalid configuration fails closed below. */ }
    if (role !== "anon") throw new AuthError(503, "AUTH_STORE_NOT_CONFIGURED", "账号服务尚未配置，请稍后再试。", false);
  }
  if (!/^(epoch|open|read|claim|finish|revoke|recover_begin|recover_finish)$/.test(name)) throw new AuthError(503, "AUTH_STORE_UNAVAILABLE", "账号服务暂时不可用。", true);
  try {
    const response = await fetch(`https://${ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/eclipsay_auth_${name}`, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify(parameters),
    });
    if (!response.ok) throw new Error();
    const reader = response.body?.getReader();if (!reader) throw new Error();
    let bytes = 0;const chunks: Uint8Array[] = [];
    try {
      while (true) {
        const value = await reader.read();if (value.done) break;
        bytes += value.value.length;
        if (bytes > 24000) { await reader.cancel();throw new Error(); }
        chunks.push(value.value);
      }
    } finally { reader.releaseLock(); }
    const result: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error();
    return result as Record<string, unknown>;
  } catch {
    throw new AuthError(503, "AUTH_STORE_UNAVAILABLE", "账号服务暂时不可用，请稍后重试。", true);
  }
}

export async function authenticationEpoch() {
  const result = await authRpc("epoch", {});
  if (!Number.isSafeInteger(result.generation) || Number(result.generation) < 0) throw new AuthError(503, "AUTH_STORE_UNAVAILABLE", "账号服务暂时不可用。", true);
  return Number(result.generation);
}

export function emailFingerprint(email: string) {
  return createHmac("sha256", authSettings().key).update("eclipsay-email-v1:" + email.trim().toLowerCase()).digest("hex");
}
function recoveryProof() {
  return createHmac("sha256", authSettings().key).update("eclipsay-recovery-capability-v1").digest("hex");
}
export async function beginAccountRecovery(email: string) {
  const operationId = randomUUID();
  const result = await authRpc("recover_begin", { p_email_hash: emailFingerprint(email), p_proof: recoveryProof(), p_operation_id: operationId });
  if (result.status !== "revoked") throw new AuthError(503, "AUTH_STORE_UNAVAILABLE", "暂时无法安全恢复账号，请稍后重试。", true);
  return operationId;
}
export async function finishAccountRecovery(email: string, operationId: string) {
  const result = await authRpc("recover_finish", { p_email_hash: emailFingerprint(email), p_proof: recoveryProof(), p_operation_id: operationId });
  if (result.status !== "finished") throw new AuthError(503, "AUTH_RECOVERY_INCOMPLETE", "恢复操作尚未完成，请稍后重试。", true);
}

function stateFromRow(row: Row, cap: Capability): State {
  if (!["active", "refreshing"].includes(row.status) || typeof row.owner_id !== "string" || typeof row.sealed_state !== "string" || !Number.isSafeInteger(row.version)) return required();
  if (row.status === "refreshing" && (!row.lease_until || Date.parse(row.lease_until) <= Date.now())) return required();
  const value = openAuthValue(row.sealed_state, `db-session:${cap.sid}:${row.owner_id}`) as Partial<State>;
  if (!value || value.owner !== row.owner_id || typeof value.accessToken !== "string" || typeof value.refreshToken !== "string"
    || typeof value.deviceId !== "string" || !/^[a-f0-9-]{36}$/.test(value.deviceId) || typeof value.accessExpiresAt !== "number") return required();
  return value as State;
}

export async function createStoredSession(tokens: SignInResult, deviceId: string, generation: number) {
  const user = await getCurrentUser(tokens.accessToken, deviceId);
  const cap = { sid: randomUUID(), secret: randomBytes(32).toString("hex") };
  const cookie = authCookie(cap, "session-v2", "session", MAX_AGE);
  const state: State = { ...tokens, deviceId, owner: user.id, accessExpiresAt: Date.now() + Math.min(900, tokens.expiresIn) * 1000 };
  const row = await authRpc("open", {
    p_sid: cap.sid, p_secret: cap.secret, p_state: sealAuthValue(state, `db-session:${cap.sid}:${user.id}`),
    p_expires_at: new Date(cookie.expiresAt).toISOString(), p_generation: generation,
    p_email_hash: user.email ? emailFingerprint(user.email) : null,
  }, tokens.accessToken) as Row;
  if (row.status !== "active") {
    await signOut(tokens.accessToken, deviceId).catch(() => undefined);
    throw new AuthError(409, "AUTH_CHANGED", "账号状态已更新，请重新登录。", true);
  }
  return { user, header: cookie.header, expiresAt: cookie.expiresAt };
}

export async function currentStoredIdentity(request: Request, distinguishAbsentSession = false) {
  const cap = sessionCapability(request);
  if (!cap) {
    if (distinguishAbsentSession) throw new AuthError(401, "AUTH_SESSION_ABSENT", "请先登录。", false);
    return required();
  }
  const state = stateFromRow(await authRpc("read", { p_sid: cap.sid, p_secret: cap.secret }) as Row, cap);
  if (state.accessExpiresAt <= Date.now()) return required();
  const user = await getCurrentUser(state.accessToken, state.deviceId);
  if (user.id !== state.owner) return required();
  return { user, accessToken: state.accessToken };
}

export async function currentStoredUser(request: Request) {
  return (await currentStoredIdentity(request)).user;
}

export async function refreshStoredSession(request: Request) {
  const cap = sessionCapability(request);if (!cap) return required();
  const row = await authRpc("read", { p_sid: cap.sid, p_secret: cap.secret }) as Row;
  const previous = stateFromRow(row, cap);
  if (previous.accessExpiresAt > Date.now() + 60000) {
    const user = await getCurrentUser(previous.accessToken, previous.deviceId);if (user.id !== previous.owner) return required();
    return { user, expiresAt: new Date(previous.accessExpiresAt).toISOString() };
  }
  const lease = randomUUID();
  const claimed = await authRpc("claim", { p_sid: cap.sid, p_secret: cap.secret, p_version: row.version, p_lease_id: lease }) as Row;
  if (claimed.status === "busy" || claimed.status === "cached") throw new AuthError(409, "AUTH_REFRESH_BUSY", "正在恢复登录状态，请稍后重试。", true);
  if (claimed.status !== "claimed") return required();
  let tokens: SignInResult | undefined;
  try {
    tokens = await refreshSession({ refreshToken: previous.refreshToken, deviceId: previous.deviceId });
    const user = await getCurrentUser(tokens.accessToken, previous.deviceId);if (user.id !== previous.owner) return required();
    const next: State = { ...tokens, owner: user.id, deviceId: previous.deviceId, accessExpiresAt: Date.now() + Math.min(900, tokens.expiresIn) * 1000 };
    const result = await authRpc("finish", { p_sid: cap.sid, p_secret: cap.secret, p_version: row.version, p_lease_id: lease, p_state: sealAuthValue(next, `db-session:${cap.sid}:${user.id}`) }) as Row;
    if (result.status !== "active") return required();
    return { user, expiresAt: new Date(next.accessExpiresAt).toISOString() };
  } catch (error) {
    // A timeout may already have consumed the one-use RT. Never replay it.
    await authRpc("revoke", { p_sid: cap.sid, p_secret: cap.secret }).catch(() => undefined);
    if (tokens) await signOut(tokens.accessToken, previous.deviceId).catch(() => undefined);
    throw error;
  }
}

export async function endStoredSession(request: Request) {
  const cap = sessionCapability(request);if (!cap) return;
  const row = await authRpc("read", { p_sid: cap.sid, p_secret: cap.secret }) as Row;
  let state: State | undefined;
  try { state = stateFromRow(row, cap); }
  catch (error) { if (!(error instanceof AuthError && error.status === 401)) throw error; }
  const revoked = await authRpc("revoke", { p_sid: cap.sid, p_secret: cap.secret });
  if (revoked.status !== "revoked" && revoked.status !== "denied") throw new AuthError(503, "AUTH_STORE_UNAVAILABLE", "暂时无法完成退出，请重试。", true);
  if (state) {
    try { await signOut(state.accessToken, state.deviceId); }
    catch (error) { if (!(error instanceof AuthError && error.status === 401)) throw error; }
  }
}
