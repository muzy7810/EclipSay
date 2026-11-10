import { AuthError, verifyCaptcha } from "@/lib/server/auth/cloudbase";
import { authCookie, authFailure, authResponse, readAuthCookie, readAuthJson } from "@/lib/server/auth/http";
import { limitAuthOperation, validateFields } from "@/lib/server/auth/verification";

export async function POST(request: Request) {
  try {
    const data = await readAuthJson(request);validateFields(data, ["answer"]);limitAuthOperation(request, "auth-captcha-verify", 8);
    if (typeof data.answer !== "string" || !/^[A-Za-z0-9]{4,8}$/.test(data.answer.trim())) throw new AuthError(400, "AUTH_CAPTCHA_INVALID", "请填写图片中的验证码。", false);
    const flow = readAuthCookie(request, "captcha-v1", "captcha");
    if (!flow || flow.stage !== "challenge" || typeof flow.token !== "string" || typeof flow.deviceId !== "string") throw new AuthError(400, "AUTH_CAPTCHA_INVALID", "图片验证码已失效，请重新获取。", false);
    const result = await verifyCaptcha({ challengeToken: flow.token, key: data.answer.trim(), deviceId: flow.deviceId });
    const cookie = authCookie({ stage: "verified", token: result.captchaToken, deviceId: flow.deviceId }, "captcha-v1", "captcha", Math.min(300, result.expiresIn));
    return authResponse({ verified: true }, 200, cookie.header);
  } catch (error) { return authFailure(error); }
}
