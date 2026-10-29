import { authFailure, authResponse } from "@/lib/server/auth/http";
import { trainingList, trainingWrite } from "@/lib/server/training";
export async function GET(request: Request) { try { return authResponse(await trainingList(request)); } catch(e) { return authFailure(e); } }
export async function POST(request: Request) { try { return authResponse(await trainingWrite(request,"create")); } catch(e) { return authFailure(e); } }