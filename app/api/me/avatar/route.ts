import { authFailure, authResponse, assertAuthWriteOrigin } from "@/lib/server/auth/http";
import { AuthError } from "@/lib/server/auth/cloudbase";
import { currentStoredIdentity } from "@/lib/server/auth/session-store";
import { avatarProfile, ensureCurrentProfile } from "@/lib/server/data/client";
import { readJsonRequest } from "@/lib/api-request";
import { validatedAvatar } from "@/lib/server/avatar";
function ownerCheck(request:Request,owner:string){if(request.headers.get("X-EclipSay-Owner")!==owner)throw new AuthError(409,"PROFILE_OWNER_CHANGED","账号已变化，请重新读取头像。",false);}
export async function GET(request:Request){try{const identity=await currentStoredIdentity(request);ownerCheck(request,identity.user.id);await ensureCurrentProfile(identity);return authResponse(await avatarProfile(identity));}catch(error){return authFailure(error);}}
export async function PATCH(request:Request){try{
 assertAuthWriteOrigin(request);const identity=await currentStoredIdentity(request);ownerCheck(request,identity.user.id);const incoming=await readJsonRequest(request,100000);
 if(incoming.error)throw new AuthError(incoming.error.status,"AVATAR_INVALID","头像数据过大或格式无效。",false);
 const body=incoming.data as Record<string,unknown>;
 if(!body||typeof body!=="object"||Object.keys(body).some(key=>!["avatarData","expectedVersion"].includes(key))||!Number.isSafeInteger(body.expectedVersion)||(body.expectedVersion as number)<1)throw new AuthError(400,"AVATAR_INVALID","头像数据无效。",false);
 return authResponse(await avatarProfile(identity,{avatarData:validatedAvatar(body.avatarData),expectedVersion:body.expectedVersion as number}));
 }catch(error){return authFailure(error);}}
