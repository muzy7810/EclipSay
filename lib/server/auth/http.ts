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
  const failure = Response.json({
    error: {
      code: known ? error.code : "AUTH_SERVICE_UNAVAILABLE",
      message: known ? error.message : "账号服务暂时不可用，请稍后再试。",
      retryable: known ? error.retryable : true,
    },
    requestId: randomUUID(),
  }, { status, headers: response.headers });
  if (known && ["AUTH_CAPTCHA_REQUIRED", "AUTH_CAPTCHA_INVALID", "AUTH_INVALID_CREDENTIALS"].includes(error.code)) {
    try { failure.headers.append("Set-Cookie", clearAuthCookie("captcha")); } catch { /* Configuration errors never become cookie writes. */ }
  }
  return failure;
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

// Purpose-separated AEAD is also used for opaque session handles, encrypted
// database state and short-lived verification challenges. Tokens stay server-side.
export function sealAuthValue(value: unknown, purpose: string) {
  const settings = authSettings();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", settings.key, nonce);
  cipher.setAAD(Buffer.concat([settings.aad, Buffer.from(":" + purpose)]));
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(value), "utf8"), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), encrypted]).toString("base64url");
}

export function openAuthValue(value: string, purpose: string): unknown {
  const settings = authSettings();
  try {
    if (!/^[A-Za-z0-9_-]{40,22000}$/.test(value)) throw new Error();
    const bytes = Buffer.from(value, "base64url");
    const decipher = createDecipheriv("aes-256-gcm", settings.key, bytes.subarray(0, 12));
    decipher.setAAD(Buffer.concat([settings.aad, Buffer.from(":" + purpose)]));
    decipher.setAuthTag(bytes.subarray(12, 28));
    return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8"));
  } catch { throw new AuthError(401, "AUTH_REQUIRED", "登录或验证信息已失效，请重新开始。", false); }
}

export function authCookie(value: Record<string, unknown>, purpose: string, suffix: string, maxAge: number) {
  const settings = authSettings();
  const expiresAt = Date.now() + maxAge * 1000;
  const payload: Record<string, unknown> = { ...value, expiresAt };
  if (purpose === "email-flow-v1") {
    // Equal-sized real/dummy challenges do not reveal account membership via
    // variable verification ID or ciphertext lengths.
    payload.padding = "";
    const room = 2048 - Buffer.byteLength(JSON.stringify(payload), "utf8");
    if (room < 0) throw new AuthError(502, "INVALID_AUTH_RESPONSE", "账号服务响应异常，请重试。", true);
    payload.padding = "0".repeat(room);
  }
  const encoded = sealAuthValue(payload, purpose);
  if (encoded.length > 3800) throw new AuthError(502, "INVALID_AUTH_RESPONSE", "账号服务响应异常，请重试。", true);
  return { header: cookieHeader({ ...settings, name: settings.name.replace(/session$/, suffix) }, encoded, maxAge), expiresAt };
}

export function readAuthCookie(request: Request, purpose: string, suffix: string): Record<string, unknown> | null {
  const settings = authSettings();
  const name = settings.name.replace(/session$/, suffix);
  const cookies = (request.headers.get("cookie") ?? "").split(";").map((v) => v.trim()).filter((v) => v.startsWith(name + "="));
  if (!cookies.length) return null;
  if (cookies.length !== 1 || cookies[0].length > 3900) throw new AuthError(401, "AUTH_REQUIRED", "登录或验证信息已失效，请重新开始。", false);
  const data = openAuthValue(cookies[0].slice(name.length + 1), purpose);
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new AuthError(401, "AUTH_REQUIRED", "请重新登录或验证。", false);
  const parsed = data as Record<string, unknown>;
  if (typeof parsed.expiresAt !== "number" || parsed.expiresAt <= Date.now() || parsed.expiresAt > Date.now() + 86_401_000) throw new AuthError(401, "AUTH_REQUIRED", "登录或验证信息已失效，请重新开始。", false);
  return parsed;
}

export function clearAuthCookie(suffix: string) {
  const settings = authSettings();
  return cookieHeader({ ...settings, name: settings.name.replace(/session$/, suffix) }, "", 0);
}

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
