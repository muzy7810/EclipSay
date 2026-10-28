import { authFailure, authResponse, readAuthJson } from "@/lib/server/auth/http";
import { currentStoredIdentity } from "@/lib/server/auth/session-store";
import { ensureCurrentProfile, patchCurrentProfile, validateProfilePatch } from "@/lib/server/data/client";

export async function GET(request: Request) {
  try {
    return authResponse(await ensureCurrentProfile(await currentStoredIdentity(request)));
  } catch (error) { return authFailure(error); }
}

export async function PATCH(request: Request) {
  try {
    const patch = validateProfilePatch(await readAuthJson(request));
    return authResponse(await patchCurrentProfile(await currentStoredIdentity(request), patch));
  } catch (error) { return authFailure(error); }
}
