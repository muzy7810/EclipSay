import { signUpWithEmail, verifyEmailCode } from "@/lib/server/auth/cloudbase";
import { authFailure, authResponse, clearAuthCookie, readAuthJson } from "@/lib/server/auth/http";
import { authenticationEpoch, createStoredSession } from "@/lib/server/auth/session-store";
import { emailFlow, limitAuthOperation, validatedCode, validatedPassword, validateFields } from "@/lib/server/auth/verification";

export async function POST(request: Request) {
  try {
    const data = await readAuthJson(request);validateFields(data, ["code", "password"]);
    const password = validatedPassword(data.password);const code = validatedCode(data.code);
    const flow = emailFlow(request, "register");limitAuthOperation(request, "auth-sign-up");
    const generation = await authenticationEpoch();
    const verified = await verifyEmailCode({ verificationId: flow.verificationId, code, deviceId: flow.deviceId });
    const tokens = await signUpWithEmail({ email: flow.email, password, verificationToken: verified.verificationToken, deviceId: flow.deviceId });
    const session = await createStoredSession(tokens, flow.deviceId, generation);
    const response = authResponse({ user: session.user, expiresAt: new Date(session.expiresAt).toISOString() }, 200, session.header);
    response.headers.append("Set-Cookie", clearAuthCookie("verification"));return response;
  } catch (error) { return authFailure(error); }
}
