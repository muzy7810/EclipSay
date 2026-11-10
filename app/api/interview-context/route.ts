import { assertAuthWriteOrigin, authResponse, authFailure } from '@/lib/server/auth/http';
import { currentStoredIdentity } from '@/lib/server/auth/session-store';
import { readResumeUpload } from '@/lib/server/background-parser';
import { AuthError } from '@/lib/server/auth/cloudbase';

import { enforceRateLimit } from '@/lib/api-rate-limit';

export async function POST(request: Request) {
  const limited=enforceRateLimit(request,{scope:'interview-context',limit:6});
  if(limited)return limited;
  try {
    assertAuthWriteOrigin(request);
    const identity=await currentStoredIdentity(request);
    if(request.headers.get('X-EclipSay-Owner')!==identity.user.id)throw new AuthError(409,'BACKGROUND_OWNER_CHANGED','账号已变化，请重新选择岗位文件。',false);
    const { text } = await readResumeUpload(request);
    if (text.length > 8000) throw new AuthError(413, 'JD_TOO_LONG', '岗位描述过长，请保留8000字符以内的岗位职责和要求。', false);
    return authResponse({ text });
  } catch (error) { return authFailure(error); }
}
