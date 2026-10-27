import { randomUUID } from "node:crypto";
import { AuthError } from "./cloudbase";
import { readAuthCookie } from "./http";
import { enforceRateLimit } from "@/lib/api-rate-limit";

export function validateFields(data: Record<string, unknown>, fields: string[]) {
  if (Object.keys(data).some((key) => !fields.includes(key))) throw new AuthError(400, "INVALID_REQUEST", "提交信息无效，请重新填写。", false);
}
export function validatedEmail(value: unknown) {
  if (typeof value !== "string" || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) throw new AuthError(400, "INVALID_REQUEST", "请填写有效的邮箱地址。", false);
  return value.trim().toLowerCase();
}
export function validatedPassword(value: unknown) {
  if (typeof value !== "string" || value.length < 8 || value.length > 32 || /\s/.test(value)
    || [/[a-z]/, /[A-Z]/, /[0-9]/, /[^a-zA-Z0-9]/].filter((rule) => rule.test(value)).length < 3) {
    throw new AuthError(400, "AUTH_PASSWORD_INVALID", "密码需为8–32位，包含大写字母、小写字母、数字、符号中的至少三类，且不含空格。", false);
  }
  return value;
}
export function validatedCode(value: unknown) {
  if (typeof value !== "string" || !/^[0-9]{6}$/.test(value)) throw new AuthError(400, "AUTH_VERIFICATION_INVALID", "请输入6位邮箱验证码。", false);
  return value;
}
export function limitAuthOperation(request: Request, scope: string, limit = 8) {
  if (enforceRateLimit(request, { scope, limit })) throw new AuthError(429, "AUTH_RETRY_LATER", "操作较多，请稍后重试。", true);
}
export function captchaCredentials(request: Request) {
  try {
    const flow = readAuthCookie(request, "captcha-v1", "captcha");
    if (!flow || flow.stage !== "verified" || typeof flow.token !== "string" || typeof flow.deviceId !== "string") return null;
    return { token: flow.token, deviceId: flow.deviceId };
  } catch (error) { if (error instanceof AuthError && error.status === 401) return null;throw error; }
}
export type EmailFlow = { email: string; purpose: "register" | "recover"; verificationId: string; deviceId: string; sentAt: number; expiresAt: number };
export function emailFlow(request: Request, purpose: "register" | "recover"): EmailFlow {
  try {
    const flow = readAuthCookie(request, "email-flow-v1", "verification");
    if (!flow || flow.purpose !== purpose || typeof flow.email !== "string" || typeof flow.verificationId !== "string"
      || typeof flow.deviceId !== "string" || typeof flow.sentAt !== "number") throw new Error();
    validatedEmail(flow.email);return flow as EmailFlow;
  } catch { throw new AuthError(400, "AUTH_VERIFICATION_EXPIRED", "邮箱验证已失效，请重新发送验证码。", false); }
}
export function freshDeviceId() { return randomUUID(); }
