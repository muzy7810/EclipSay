import { authFailure,authResponse } from '@/lib/server/auth/http';
import { generateBackgroundQuestionRequest } from '@/lib/server/background';
export async function POST(request:Request,c:{params:Promise<{id:string}>}){try{return authResponse(await generateBackgroundQuestionRequest(request,(await c.params).id,true));}catch(e){return authFailure(e);}}
