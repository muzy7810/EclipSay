import { authFailure,authResponse } from '@/lib/server/auth/http';
import { currentStoredIdentity } from '@/lib/server/auth/session-store';
import { getBackground,saveBackgroundRequest,deleteBackgroundRequest } from '@/lib/server/background';
type Context={params:Promise<{id:string}>};
export async function GET(request:Request,c:Context){try{return authResponse(await getBackground(await currentStoredIdentity(request),(await c.params).id));}catch(e){return authFailure(e);}}
export async function PUT(request:Request,c:Context){try{return authResponse(await saveBackgroundRequest(request,(await c.params).id));}catch(e){return authFailure(e);}}
export async function DELETE(request:Request,c:Context){try{return authResponse(await deleteBackgroundRequest(request,(await c.params).id));}catch(e){return authFailure(e);}}
