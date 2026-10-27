import { randomUUID } from "node:crypto";
import { AuthError, getCurrentUser, signInWithPassword } from "@/lib/server/auth/cloudbase";
import { authFailure, authResponse, readAuthJson, sessionCookie } from "@/lib/server/auth/http";
import { enforceRateLimit } from "@/lib/api-rate-limit";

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
    const deviceId = randomUUID();
    const result = await signInWithPassword({ username: data.username.trim(), password: data.password, deviceId });
    // User identity comes from the protected provider endpoint, never the form or JWT decoding.
    const user = await getCurrentUser(result.accessToken, deviceId);
    const cookie = sessionCookie(result.accessToken, deviceId, result.expiresIn);
    return authResponse({ user, expiresAt: new Date(cookie.expiresAt).toISOString() }, 200, cookie.header);
  } catch (error) { return authFailure(error); }
}
