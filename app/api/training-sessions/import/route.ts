import { authFailure, authResponse } from "@/lib/server/auth/http";
import { trainingWrite } from "@/lib/server/training";
export async function POST(request: Request) { try { return authResponse(await trainingWrite(request,"import")); } catch(e) { return authFailure(e); } }