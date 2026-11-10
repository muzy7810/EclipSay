import { nicknameError } from "@/lib/public-nickname";
import { AuthError } from "@/lib/server/auth/cloudbase";
import { ensureCurrentProfile, patchCurrentProfile } from "@/lib/server/data/client";
import { signUpWithEmail, verifyEmailCode } from "@/lib/server/auth/cloudbase";
import { authFailure, authResponse, clearAuthCookie, readAuthJson } from "@/lib/server/auth/http";
import { authenticationEpoch, createStoredSession } from "@/lib/server/auth/session-store";
import { emailFlow, limitAuthOperation, validatedCode, validatedPassword, validateFields } from "@/lib/server/auth/verification";

export async function POST(request: Request) {
  try {
    const data = await readAuthJson(request);validateFields(data, ["code", "password", "nickname"]);
    const nickname = data.nickname === undefined ? undefined : typeof data.nickname === "string" ? data.nickname.trim() : "";
    const invalidName = nickname === undefined ? "" : nicknameError(nickname);
    if (invalidName) throw new AuthError(400,"INVALID_PUBLIC_NICKNAME",invalidName,false);
    const password = validatedPassword(data.password);const code = validatedCode(data.code);
    const flow = emailFlow(request, "register");limitAuthOperation(request, "auth-sign-up");
    const generation = await authenticationEpoch();
    const verified = await verifyEmailCode({ verificationId: flow.verificationId, code, deviceId: flow.deviceId });
    const tokens = await signUpWithEmail({ email: flow.email, password, verificationToken: verified.verificationToken, deviceId: flow.deviceId });
    const session = await createStoredSession(tokens, flow.deviceId, generation);
    let profileWarning: string | undefined;
    let user = session.user;
    if (nickname !== undefined) {
      try {
        const identity = { user: session.user, accessToken: tokens.accessToken };
        const profile = await ensureCurrentProfile(identity);
        const saved = await patchCurrentProfile(identity,{displayName:nickname,expectedVersion:profile.version});
        user = {...user,displayName:saved.displayName};
      } catch { profileWarning="账号已创建并登录，昵称暂未保存，请在账号资料中重试。"; }
    }
    // Account creation is already committed. A profile outage must not ask the user to reuse a consumed code.
    const response = authResponse({ user, profileWarning, expiresAt: new Date(session.expiresAt).toISOString() }, 200, session.header);
    response.headers.append("Set-Cookie", clearAuthCookie("verification"));return response;
  } catch (error) { return authFailure(error); }
}
