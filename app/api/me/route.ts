import { AuthError, getCurrentUser } from "@/lib/server/auth/cloudbase";
import { authFailure, authResponse, readAuthSession } from "@/lib/server/auth/http";

export async function GET(request: Request) {
  try {
    const session = readAuthSession(request);
    if (!session) throw new AuthError(401, "UNAUTHENTICATED", "请先登录。", false);
    const user = await getCurrentUser(session.accessToken, session.deviceId);
    return authResponse(user);
  } catch (error) { return authFailure(error); }
}
