import { randomUUID } from "node:crypto";
import { AuthError } from "@/lib/server/auth/cloudbase";
import { assertAuthWriteOrigin, authCookie, readAuthCookie } from "@/lib/server/auth/http";
import { currentStoredIdentity } from "@/lib/server/auth/session-store";
import { executePaid } from "./client";

type Actor = { kind: "user" | "guest"; id: string };
type Kind = "model" | "asr" | "soe";
type CachedResponse = { body: unknown; status: number; serverTiming?: string };

export async function resolveQuotaActor(request: Request): Promise<{ actor: Actor; cookie?: string }> {
  const settings = assertAuthWriteOrigin(request);
  const hasSession = (request.headers.get("cookie") ?? "").split(";").some((value) => value.trim().startsWith(settings.name + "="));
  if (hasSession) {
    // An invalid/revoked login must never silently acquire guest privileges.
    const identity = await currentStoredIdentity(request);
    return { actor: { kind: "user", id: identity.user.id } };
  }
  const guest = readAuthCookie(request, "quota-guest-v1", "guest");
  if (guest) {
    if (typeof guest.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(guest.id)) {
      throw new AuthError(401, "QUOTA_GUEST_INVALID", "访客凭据已失效，请刷新页面后重试。", false);
    }
    return { actor: { kind: "guest", id: guest.id } };
  }
  const id = randomUUID();
  return { actor: { kind: "guest", id }, cookie: authCookie({ id }, "quota-guest-v1", "guest", 86400).header };
}

export function quotaRequestKey(request: Request): string {
  const value = request.headers.get("idempotency-key");
  if (value === null) return randomUUID(); // Compatibility for earlier clients.
  if (!/^[A-Za-z0-9._:-]{16,128}$/.test(value)) throw new AuthError(400, "QUOTA_INVALID_KEY", "请求标识无效，请重新发起操作。", false);
  return value;
}

export async function executePaidResponse(request: Request, options: { kind: Kind; units: number; input: unknown }, run: () => Promise<Response>): Promise<Response> {
  let cookie: string | undefined;
  const headers = () => ({ "Cache-Control": "no-store, private", Vary: "Cookie, Origin", ...(cookie ? { "Set-Cookie": cookie } : {}) });
  try {
    const idempotencyKey = quotaRequestKey(request);
    const identity = await resolveQuotaActor(request);cookie = identity.cookie;
    const result = await executePaid<CachedResponse>({ actor: identity.actor, kind: options.kind, units: options.units,
      idempotencyKey, request: { path: new URL(request.url).pathname, input: options.input }, run: async () => {
        const response = await run();
        // Transport/server failures can conceal an already-billed request.
        // Do not turn them into a successful cache entry or retry/fallback.
        if (response.status >= 500 || response.headers.get("content-type")?.split(";")[0] !== "application/json") throw new Error("Paid result is unknown");
        const body: unknown = await response.json();
        return { body, status: response.status, ...(response.headers.get("server-timing") ? { serverTiming: response.headers.get("server-timing")! } : {}) };
      } });
    return Response.json(result.body, { status: result.status, headers: { ...headers(), ...(result.serverTiming ? { "Server-Timing": result.serverTiming } : {}) } });
  } catch (error) {
    const known = error instanceof AuthError;
    return Response.json({ error: known ? error.message : "本次操作结果暂时无法确认，请稍后查看，勿重复提交。",
      code: known ? error.code : "QUOTA_UNAVAILABLE", retryable: known ? error.retryable : false },
    { status: known ? error.status : 503, headers: headers() });
  }
}
