import { authFailure, authResponse } from "@/lib/server/auth/http";
import { trainingWrite } from "@/lib/server/training";
export async function POST(request: Request, context: {params:Promise<{id:string}>}) { try { return authResponse(await trainingWrite(request,"complete",(await context.params).id)); } catch(e) { return authFailure(e); } }