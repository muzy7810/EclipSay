import { nicknameError } from "@/lib/public-nickname";
import { AuthError } from "@/lib/server/auth/cloudbase";
import { authFailure, authResponse, readAuthJson } from "@/lib/server/auth/http";
import { currentStoredIdentity } from "@/lib/server/auth/session-store";
import { ensureCurrentProfile, patchCurrentProfile, validateProfilePatch } from "@/lib/server/data/client";

export async function GET(request: Request) {
  try {
    return authResponse(await ensureCurrentProfile(await currentStoredIdentity(request, true)));
  } catch (error) { return authFailure(error); }
}

export async function PATCH(request: Request) {
  try {
    const patch = validateProfilePatch(await readAuthJson(request));
    const identity = await currentStoredIdentity(request);
    if(request.headers.has("X-EclipSay-Owner")&&request.headers.get("X-EclipSay-Owner")!==identity.user.id)throw new AuthError(409,"PROFILE_OWNER_CHANGED","账号已变化，请重新读取资料。",false);
    const name = patch.displayName ?? (patch.leaderboardOptIn ? (await ensureCurrentProfile(identity)).displayName : undefined);
    const error = name === undefined ? "" : nicknameError(name);
    if (error) throw new AuthError(400, "INVALID_PUBLIC_NICKNAME", error, false);
    return authResponse(await patchCurrentProfile(identity, patch));
  } catch (error) { return authFailure(error); }
}
