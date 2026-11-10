import { randomUUID } from "node:crypto";
import { AuthError, signInWithPassword } from "@/lib/server/auth/cloudbase";
import { authFailure, authResponse, clearAuthCookie, readAuthJson } from "@/lib/server/auth/http";
import { enforceRateLimit } from "@/lib/api-rate-limit";
import { authenticationEpoch, createStoredSession } from "@/lib/server/auth/session-store";
import { captchaCredentials } from "@/lib/server/auth/verification";

export async function POST(request: Request) {
  try {
    const data = await readAuthJson(request);
    if (Object.keys(data).some((key) => !["username", "password"].includes(key))
      || typeof data.username !== "string" || !data.username.trim() || data.username.length > 254
      || typeof data.password !== "string" || !data.password || data.password.length > 128) {
      throw new AuthError(400, "INVALID_REQUEST", "请填写有效的账号和密码。", false);
    }
    if (enforceRateLimit(request, { scope: "auth-sign-in", limit: 10 })) {
      throw new AuthError(429, "AUTH_RETRY_LATER", "登录尝试较多，请稍后重试。", true);
    }
    const captcha = captchaCredentials(request);
    const deviceId = captcha?.deviceId ?? randomUUID();
    const generation = await authenticationEpoch();
    const result = await signInWithPassword({ username: data.username.trim(), password: data.password, deviceId, captchaToken: captcha?.token });
    const session = await createStoredSession(result, deviceId, generation);
    const response = authResponse({ user: session.user, expiresAt: new Date(session.expiresAt).toISOString() }, 200, session.header);
    response.headers.append("Set-Cookie", clearAuthCookie("captcha"));
    return response;
  } catch (error) { return authFailure(error); }
}
