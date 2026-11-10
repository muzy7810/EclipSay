import { createCaptcha } from "@/lib/server/auth/cloudbase";
import { authCookie, authFailure, authResponse, readAuthJson } from "@/lib/server/auth/http";
import { freshDeviceId, limitAuthOperation, validateFields } from "@/lib/server/auth/verification";

export async function POST(request: Request) {
  try {
    const data = await readAuthJson(request);validateFields(data, []);limitAuthOperation(request, "auth-captcha", 12);
    const deviceId = freshDeviceId();const result = await createCaptcha(deviceId);
    const maxAge = Math.min(300, result.expiresIn);
    const cookie = authCookie({ stage: "challenge", token: result.challengeToken, deviceId }, "captcha-v1", "captcha", maxAge);
    return authResponse({ imageData: result.imageData, expiresIn: maxAge }, 200, cookie.header);
  } catch (error) { return authFailure(error); }
}
