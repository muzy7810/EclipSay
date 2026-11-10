import { authFailure,authResponse } from '@/lib/server/auth/http';
import { parseBackgroundRequest } from '@/lib/server/background';
export async function POST(request:Request){try{return authResponse(await parseBackgroundRequest(request));}catch(e){return authFailure(e);}}
