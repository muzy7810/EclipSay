export const DEFAULT_PROFILE_NAME = "EclipSay用户";

export function nicknameError(value: string): string {
  const name = value.trim();
  if (!name || name === DEFAULT_PROFILE_NAME) return "请设置一个公开昵称。";
  if (Array.from(name).length > 64 || /[\u0000-\u001f\u007f]/.test(value)) return "昵称最多 64 个字符，不能包含控制字符。";
  const compact = name.replace(/[\s().+-]/g, "");
  if (/[@＠]/.test(name) || /\d{7,}/.test(compact)) return "请勿在昵称中填写邮箱或电话号码。";
  return "";
}

export function nicknamePromptKey(owner: string): string {
  return "eclipsay:nickname-prompt:v1:" + owner;
}

export type PublicProfile = { displayName: string; leaderboardOptIn: boolean; version: number };

export class ProfileRequestError extends Error {
  constructor(message: string, public readonly status: number) { super(message); }
}

export async function profileRequest<T>(path: "/api/me" | "/api/me/avatar" | "/api/leaderboard", body?: object, signal?: AbortSignal, expectedOwner?: string): Promise<T> {
  try {
    const timeout = AbortSignal.timeout(15000);
    const response = await fetch(path, {
      method: body ? "PATCH" : "GET", cache: "no-store",
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...(expectedOwner ? {"X-EclipSay-Owner":expectedOwner} : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const payload = await response.json().catch(() => ({})) as { data?: T; error?: { message?: string } };
    if (!response.ok || !payload.data) throw new ProfileRequestError(payload.error?.message || "暂时无法读取或保存数据，请重试。", response.status);
    return payload.data;
  } catch (error) {
    if (error instanceof TypeError || (error instanceof DOMException && error.name === "TimeoutError")) {
      throw new Error("连接失败或请求超时，请检查网络后重试。");
    }
    throw error;
  }
}
