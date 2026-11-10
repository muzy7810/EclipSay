import { authFailure, authResponse } from "@/lib/server/auth/http";
import { currentStoredIdentity } from "@/lib/server/auth/session-store";
import { getLeaderboard } from "@/lib/server/leaderboard";

export async function GET(request: Request) {
  try { return authResponse(await getLeaderboard(await currentStoredIdentity(request))); }
  catch (error) { return authFailure(error); }
}
