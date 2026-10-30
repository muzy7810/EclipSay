import { authFailure,authResponse } from '@/lib/server/auth/http';
import { currentStoredIdentity } from '@/lib/server/auth/session-store';
import { trainingRpc } from '@/lib/server/training';
export async function GET(request:Request){try{return authResponse(await trainingRpc(await currentStoredIdentity(request),'list',{},'background'));}catch(e){return authFailure(e);}}
