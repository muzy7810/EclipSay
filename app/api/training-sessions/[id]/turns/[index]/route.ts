import { authFailure, authResponse } from "@/lib/server/auth/http";
import { trainingWrite } from "@/lib/server/training";
export async function PUT(request: Request, context: {params:Promise<{id:string;index:string}>}) { try { const {id,index}=await context.params; return authResponse(await trainingWrite(request,"turn",id,index)); } catch(e) { return authFailure(e); } }