import { authFailure, authResponse } from "@/lib/server/auth/http";
import { currentStoredUser } from "@/lib/server/auth/session-store";

export async function GET(request: Request) {
  try {
    return authResponse(await currentStoredUser(request));
  } catch (error) { return authFailure(error); }
}
