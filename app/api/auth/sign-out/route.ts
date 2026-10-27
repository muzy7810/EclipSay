import { AuthError, signOut } from "@/lib/server/auth/cloudbase";
import { assertAuthWriteOrigin, authFailure, authResponse, clearSessionCookie, readAuthSession } from "@/lib/server/auth/http";

export async function POST(request: Request) {
  try {
    assertAuthWriteOrigin(request);
    try {
      const session = readAuthSession(request);
      if (session) await signOut(session.accessToken, session.deviceId);
    } catch (error) {
      // Invalid/expired credentials are already signed out. Provider outages are not success.
      if (!(error instanceof AuthError && error.status === 401)) throw error;
    }
    return authResponse({ signedOut: true }, 200, clearSessionCookie());
  } catch (error) { return authFailure(error); }
}
