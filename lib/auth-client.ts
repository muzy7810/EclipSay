import { GUEST_ACCESS_KEY } from "@/lib/guest-history";

export type ClientUser = { id: string; displayName: string };

export class ClientAuthError extends Error {
  constructor(message: string, readonly code = "", readonly status = 0) {
    super(message);
  }
}

type Envelope = {
  data?: unknown;
  error?: { code?: string; message?: string };
};

async function authRequest(pathname: string, signal: AbortSignal, method: "GET" | "POST" = "GET") {
  let response: Response;
  try {
    response = await fetch(pathname, {
      method,
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal,
      ...(method === "POST" ? { headers: { "Content-Type": "application/json" }, body: "{}" } : {}),
    });
  } catch {
    throw new ClientAuthError(signal.aborted ? "登录状态检查已中断，请重试。" : "暂时无法连接账号服务，请检查网络后重试。");
  }

  let payload: Envelope;
  try {
    payload = await response.json() as Envelope;
  } catch {
    throw new ClientAuthError("账号服务返回了无法识别的响应，请稍后重试。", "AUTH_RESPONSE_INVALID", response.status);
  }
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new ClientAuthError("账号服务返回了无法识别的响应，请稍后重试。", "AUTH_RESPONSE_INVALID", response.status);
  }
  if (response.ok) return { response, payload };
  const message = typeof payload.error?.message === "string" && payload.error.message.length <= 240
    ? payload.error.message
    : "账号服务暂时不可用，请稍后重试。";
  throw new ClientAuthError(message, payload.error?.code ?? "", response.status);
}

function readUser(value: unknown): ClientUser | null {
  if (!value || typeof value !== "object") return null;
  const user = value as Partial<ClientUser>;
  if (typeof user.id !== "string" || !user.id || typeof user.displayName !== "string") return null;
  return { id: user.id, displayName: user.displayName || "EclipSay用户" };
}

function isMissingSession(error: unknown) {
  return error instanceof ClientAuthError
    && error.status === 401 && ["", "AUTH_REQUIRED", "UNAUTHENTICATED", "AUTH_SESSION_ABSENT"].includes(error.code);
}

/**
 * Resolve the same server-owned auth session used by the rest of the product.
 * One bounded refresh is allowed when only the short access window expired.
 */
let resolving: Promise<ClientUser | null> | null = null;
export function invalidateIdentityRequest() { resolving = null; }
export async function resolveCurrentUser(signal: AbortSignal): Promise<ClientUser | null> {
  if (signal.aborted) throw new ClientAuthError("登录状态检查已中断，请重试。");
  // Coalesce concurrent reads, never persist identity or bypass server authorization.
  if (!resolving) {
    const pending = resolveUserRequest(AbortSignal.timeout(20000));
    resolving = pending;
    void pending.finally(() => { if (resolving === pending) resolving = null; }).catch(() => {});
  }
  const user = await resolving;
  if (signal.aborted) throw new ClientAuthError("登录状态检查已中断，请重试。");
  return user;
}
async function resolveUserRequest(signal: AbortSignal): Promise<ClientUser | null> {
  let first: Response;
  let firstPayload: Envelope;
  try {
    ({ response: first, payload: firstPayload } = await authRequest("/api/me", signal));
  } catch (error) {
    if (error instanceof ClientAuthError && error.status === 401 && error.code === "AUTH_SESSION_ABSENT") return null;
    if (!isMissingSession(error)) throw error;
    return refreshThenResolve(signal);
  }

  const user = readUser(firstPayload.data);
  if (!user) throw new ClientAuthError("登录信息暂时无法读取，请重试。", "AUTH_USER_INVALID", first.status);
  return user;
}

async function refreshThenResolve(signal: AbortSignal): Promise<ClientUser | null> {
  try {
    await authRequest("/api/auth/refresh", signal, "POST");
  } catch (error) {
    if (isMissingSession(error)) return null;
    if (!(error instanceof ClientAuthError) || error.code !== "AUTH_REFRESH_BUSY") throw error;

    for (const milliseconds of [500, 750, 1000, 1500, 2000, 3000, 4000, 5000]) {
      await new Promise<void>((resolve) => setTimeout(resolve, milliseconds));
      if (signal.aborted) throw new ClientAuthError("登录恢复已中断，请刷新页面重试。", "AUTH_REFRESH_PENDING");
      try {
        const current = await authRequest("/api/me", signal);
        const user = readUser(current.payload.data);
        if (!user) throw new ClientAuthError("登录信息暂时无法读取，请重试。", "AUTH_USER_INVALID", current.response.status);
        return user;
      } catch (pollError) {
        if (!isMissingSession(pollError)) throw pollError;
      }
    }
    throw new ClientAuthError("另一页面仍在恢复登录，请稍后重试。", "AUTH_REFRESH_PENDING");
  }

  try {
    const current = await authRequest("/api/me", signal);
    const user = readUser(current.payload.data);
    if (!user) throw new ClientAuthError("登录信息暂时无法读取，请重试。", "AUTH_USER_INVALID", current.response.status);
    return user;
  } catch (error) {
    if (isMissingSession(error)) return null;
    throw error;
  }
}

export function hasGuestAccess(storage: Storage = sessionStorage): boolean {
  try { return storage.getItem(GUEST_ACCESS_KEY) === "yes"; }
  catch { return false; }
}

export function grantGuestAccess(storage: Storage = sessionStorage, notify = true): void {
  storage.setItem(GUEST_ACCESS_KEY, "yes");
  if (notify) window.dispatchEvent(new Event("eclipsay-auth-change"));
}

export function clearGuestAccess(storage: Storage = sessionStorage, notify = true): void {
  let changed = false;
  try {
    changed = storage.getItem(GUEST_ACCESS_KEY) !== null;
    storage.removeItem(GUEST_ACCESS_KEY);
  }
  catch { /* Storage denial leaves server authorization and route guards authoritative. */ }
  if (changed && notify) window.dispatchEvent(new Event("eclipsay-auth-change"));
}

/**
 * Remove account-bound state from this tab without deleting the user's local
 * guest history or any server-side learning data.
 */
export function clearAccountSensitiveBrowserState(storage: Storage = sessionStorage): boolean {
  try {
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key && (key.startsWith("eclipsay:") || key.startsWith("speakup-score:") || key === "speakup-session")) {
        storage.removeItem(key);
      }
    }
    return true;
  } catch {
    // The server session remains authoritative; an unavailable Storage API
    // cannot be reported as a clean local sign-out.
    return false;
  }
}

export async function signOutCurrentSession(): Promise<void> {
  let response: Response;
  try {
    response = await fetch("/api/auth/sign-out", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ClientAuthError("暂时无法连接账号服务，退出未完成，请重试。");
  }
  const payload = await response.json().catch(() => ({})) as { data?: { signedOut?: boolean }; error?: { message?: string } };
  if (!response.ok || payload.data?.signedOut !== true) {
    throw new ClientAuthError(payload.error?.message || "退出未完成，请重试。", "", response.status);
  }
}
