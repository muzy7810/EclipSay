import { authFailure, authResponse, readAuthJson } from "@/lib/server/auth/http";
import { refreshStoredSession } from "@/lib/server/auth/session-store";
import { validateFields } from "@/lib/server/auth/verification";

export async function POST(request: Request) {
  try { const data = await readAuthJson(request);validateFields(data, []);return authResponse(await refreshStoredSession(request)); }
  catch (error) { return authFailure(error); }
}
