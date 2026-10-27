import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import { readJsonRequest } from "@/lib/api-request";
import { AuthError } from "./cloudbase";

const TEST_ENVIRONMENT = "fresh-bird-d9gul4kvh7a8b733f";
const MAX_SESSION_SECONDS = 900;
type Settings = { origin: string; secure: boolean; name: string; key: Buffer; aad: Buffer };
export type AuthSession = { accessToken: string; deviceId: string; expiresAt: number };

export function authSettings(): Settings {
  const configuredOrigin = process.env.ECLIPSAY_APP_ORIGIN;
  const secret = process.env.ECLIPSAY_AUTH_COOKIE_SECRET;
  if (process.env.CLOUDBASE_ENV_ID !== TEST_ENVIRONMENT || !configuredOrigin || !secret || !/^[a-f0-9]{64}$/i.test(secret)) {
    throw new AuthError(503, "AUTH_NOT_CONFIGURED", "账号服务尚未配置，请稍后再试。", false);
  }
  let url: URL;
  try { url = new URL(configuredOrigin); }
  catch { throw new AuthError(503, "AUTH_NOT_CONFIGURED", "账号服务尚未配置，请稍后再试。", false); }
  const localHttp = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.origin !== configuredOrigin || (url.protocol !== "https:" && !localHttp)) {
    throw new AuthError(503, "AUTH_NOT_CONFIGURED", "账号服务尚未配置，请稍后再试。", false);
  }
  const secure = url.protocol === "https:";
  return {
    origin: url.origin, secure, name: secure ? "__Host-eclipsay_session" : "eclipsay_session",
    key: Buffer.from(secret, "hex"), aad: Buffer.from(`eclipsay-auth-v1:${TEST_ENVIRONMENT}:${url.origin}`),
  };
}

export function assertAuthWriteOrigin(request: Request) {
  const settings = authSettings();
  const origin = request.headers.get("origin");
  if (origin !== settings.origin || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new AuthError(403, "INVALID_ORIGIN", "请从本站页面重新发起请求。", false);
  }
  return settings;
}

export function authResponse(data: unknown, status = 200, cookie?: string) {
  const headers: Record<string, string> = {
    "Cache-Control": "no-store, private", Pragma: "no-cache", Vary: "Cookie, Origin",
    "X-Content-Type-Options": "nosniff",
  };
  if (cookie) headers["Set-Cookie"] = cookie;
  return Response.json({ data, requestId: randomUUID() }, { status, headers });
}

export function authFailure(error: unknown) {
  const known = error instanceof AuthError;
  const status = known ? error.status : 502;
  const response = authResponse(null, status);
  // Unknown failures and raw provider errors are never serialized or logged.
  return Response.json({
    error: {
      code: known ? error.code : "AUTH_SERVICE_UNAVAILABLE",
      message: known ? error.message : "账号服务暂时不可用，请稍后再试。",
      retryable: known ? error.retryable : true,
    },
    requestId: randomUUID(),
  }, { status, headers: response.headers });
}

export async function readAuthJson(request: Request) {
  assertAuthWriteOrigin(request);
  const incoming = await readJsonRequest(request, 8192);
  if (incoming.error) {
    const status = incoming.error.status;
    throw new AuthError(status, status === 413 ? "REQUEST_TOO_LARGE" : status === 415 ? "UNSUPPORTED_MEDIA_TYPE" : "INVALID_REQUEST", "提交内容无效，请检查后重试。", false);
  }
  return incoming.data;
}

function cookieHeader(settings: Settings, value: string, maxAge: number) {
  return `${settings.name}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${settings.secure ? "; Secure" : ""}`;
}

export function sessionCookie(accessToken: string, deviceId: string, expiresIn: number) {
  const settings = authSettings();
  const maxAge = Math.min(MAX_SESSION_SECONDS, Math.floor(expiresIn));
  if (!Number.isFinite(maxAge) || maxAge < 1) throw new AuthError(502, "INVALID_AUTH_RESPONSE", "账号服务响应异常，请重试。", true);
  const expiresAt = Date.now() + maxAge * 1000;
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", settings.key, nonce);
  cipher.setAAD(settings.aad);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify({ accessToken, deviceId, expiresAt }), "utf8"), cipher.final()]);
  const value = Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64url");
  if (value.length > 3800) throw new AuthError(502, "INVALID_AUTH_RESPONSE", "账号服务响应异常，请重试。", true);
  return { header: cookieHeader(settings, value, maxAge), expiresAt };
}

export function clearSessionCookie() { return cookieHeader(authSettings(), "", 0); }

export function readAuthSession(request: Request): AuthSession | null {
  const settings = authSettings();
  const matches = (request.headers.get("cookie") ?? "").split(";").map((part) => part.trim()).filter((part) => part.startsWith(settings.name + "="));
  if (!matches.length) return null;
  if (matches.length !== 1) throw new AuthError(401, "UNAUTHENTICATED", "请重新登录。", false);
  const value = matches[0].slice(settings.name.length + 1);
  try {
    if (!/^[a-zA-Z0-9_-]{40,3800}$/.test(value)) throw new Error();
    const bytes = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", settings.key, bytes.subarray(0, 12));
    decipher.setAAD(settings.aad);
    decipher.setAuthTag(bytes.subarray(12, 28));
    const data: AuthSession = JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"));
    if (typeof data.accessToken !== "string" || data.accessToken.length < 1 || data.accessToken.length > 3000
      || typeof data.deviceId !== "string" || !/^[a-f0-9-]{36}$/.test(data.deviceId)
      || typeof data.expiresAt !== "number" || !Number.isFinite(data.expiresAt)
      || data.expiresAt <= Date.now() || data.expiresAt > Date.now() + MAX_SESSION_SECONDS * 1000) throw new Error();
    return data;
  } catch { throw new AuthError(401, "UNAUTHENTICATED", "请重新登录。", false); }
}
