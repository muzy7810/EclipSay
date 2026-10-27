import { AuthError, sendEmailVerification } from "@/lib/server/auth/cloudbase";
import { authCookie, authFailure, authResponse, clearAuthCookie, readAuthCookie, readAuthJson } from "@/lib/server/auth/http";
import { captchaCredentials, freshDeviceId, limitAuthOperation, validatedEmail, validateFields } from "@/lib/server/auth/verification";

export async function POST(request: Request) {
  try {
    const data = await readAuthJson(request);validateFields(data, ["email", "purpose"]);
    const email = validatedEmail(data.email);
    if (data.purpose !== "register" && data.purpose !== "recover") throw new AuthError(400, "INVALID_REQUEST", "验证用途无效。", false);
    let previous: Record<string, unknown> | null = null;
    try { previous = readAuthCookie(request, "email-flow-v1", "verification"); }
    catch (error) { if (!(error instanceof AuthError && error.status === 401)) throw error; }
    if (previous && typeof previous.sentAt === "number" && Date.now() - previous.sentAt < 60000) throw new AuthError(429, "AUTH_RETRY_LATER", "请稍等一分钟后再发送验证码。", true);
    limitAuthOperation(request, "auth-verification", 5);
    const captcha = captchaCredentials(request);const deviceId = captcha?.deviceId ?? freshDeviceId();
    let result;
    try { result = await sendEmailVerification({ email, purpose: data.purpose === "register" ? "signup" : "recovery", deviceId, captchaToken: captcha?.token }); }
    catch (error) {
      if (!(data.purpose === "recover" && error instanceof AuthError && error.code === "AUTH_ACCOUNT_UNAVAILABLE")) throw error;
      // Uniform response for a nonexistent account; never disclose membership.
      result = { verificationId: freshDeviceId(), expiresIn: 600, isUser: false };
    }
    const cookie = authCookie({ email, purpose: data.purpose, deviceId, verificationId: result.verificationId, sentAt: Date.now() }, "email-flow-v1", "verification", Math.min(600, result.expiresIn));
    const response = authResponse({ sent: true, retryAfter: 60 }, 200, cookie.header);
    response.headers.append("Set-Cookie", clearAuthCookie("captcha"));return response;
  } catch (error) { return authFailure(error); }
}
