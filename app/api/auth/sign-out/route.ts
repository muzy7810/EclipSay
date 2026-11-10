import { AuthError } from "@/lib/server/auth/cloudbase";
import { assertAuthWriteOrigin, authFailure, authResponse, clearAuthCookie, readAuthCookie } from "@/lib/server/auth/http";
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
    const response = authResponse({ signedOut: true }, 200, clearAuthCookie("session"));
    try { readAuthCookie(request, "quota-guest-v1", "guest"); }
    catch (error) {
      if (!(error instanceof AuthError && error.status === 401)) throw error;
      // Remove only an unreadable/expired credential on explicit sign-out.
      // A valid guest identity (and its consumed quota) must survive sign-out.
      response.headers.append("Set-Cookie", clearAuthCookie("guest"));
    }
    return response;
  } catch (error) { return authFailure(error); }
}
