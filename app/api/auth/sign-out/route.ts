import { AuthError } from "@/lib/server/auth/cloudbase";
import { assertAuthWriteOrigin, authFailure, authResponse, clearAuthCookie } from "@/lib/server/auth/http";
import { endStoredSession } from "@/lib/server/auth/session-store";

export async function POST(request: Request) {
  try {
    assertAuthWriteOrigin(request);
    try {
      await endStoredSession(request);
    } catch (error) {
      // Invalid/expired credentials are already signed out. Provider outages are not success.
      if (!(error instanceof AuthError && error.status === 401)) throw error;
    }
    return authResponse({ signedOut: true }, 200, clearAuthCookie("session"));
  } catch (error) { return authFailure(error); }
}
