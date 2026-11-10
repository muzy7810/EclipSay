import { AuthError, resetPasswordWithEmail, verifyEmailCode } from "@/lib/server/auth/cloudbase";
import { authFailure, authResponse, clearAuthCookie, readAuthJson } from "@/lib/server/auth/http";
import { beginAccountRecovery, finishAccountRecovery } from "@/lib/server/auth/session-store";
import { emailFlow, limitAuthOperation, validatedCode, validatedPassword, validateFields } from "@/lib/server/auth/verification";

export async function POST(request: Request) {
  let resetStarted = false;
  try {
    const data = await readAuthJson(request);validateFields(data, ["code", "password"]);
    const password = validatedPassword(data.password);const code = validatedCode(data.code);
    const flow = emailFlow(request, "recover");limitAuthOperation(request, "auth-recover");
    const verified = await verifyEmailCode({ verificationId: flow.verificationId, code, deviceId: flow.deviceId });
    const recoveryId = await beginAccountRecovery(flow.email);
    resetStarted = true;
    await resetPasswordWithEmail({ email: flow.email, password, verificationToken: verified.verificationToken, deviceId: flow.deviceId });
    await finishAccountRecovery(flow.email, recoveryId);
    const response = authResponse({ recovered: true }, 200, clearAuthCookie("session"));
    response.headers.append("Set-Cookie", clearAuthCookie("verification"));return response;
  } catch (error) {
    if (resetStarted) {
      const response = authFailure(new AuthError(503, "AUTH_RECOVERY_INCOMPLETE", "暂时无法确认密码更新结果。原有登录已退出，为保护账号请5分钟后重新登录或找回。", true));
      response.headers.append("Set-Cookie", clearAuthCookie("verification"));return response;
    }
    return authFailure(error);
  }
}
