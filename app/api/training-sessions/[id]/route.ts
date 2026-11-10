import { authFailure, authResponse } from "@/lib/server/auth/http";
import { currentStoredIdentity } from "@/lib/server/auth/session-store";
import { getTraining, trainingWrite } from "@/lib/server/training";
type Context = { params: Promise<{id:string}> };
export async function GET(request: Request, context: Context) { try { return authResponse(await getTraining(await currentStoredIdentity(request),(await context.params).id)); } catch(e) { return authFailure(e); } }
export async function DELETE(request: Request, context: Context) { try { return authResponse(await trainingWrite(request,"delete",(await context.params).id)); } catch(e) { return authFailure(e); } }