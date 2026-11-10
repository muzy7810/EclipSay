import { nicknameError } from "@/lib/public-nickname";
import { leaderboardWeek } from "@/lib/weekly-training";
import { AuthError } from "@/lib/server/auth/cloudbase";
import type { DataIdentity } from "@/lib/server/data/client";

const ENV_ID = "fresh-bird-d9gul4kvh7a8b733f";
export type LeaderboardEntry = { rank: number; displayName: string; trainingDays: number };
export type LeaderboardView = {
  weekStart: string; weekEndExclusive: string; timezone: "Asia/Shanghai";
  profile: { displayName: string; leaderboardOptIn: boolean; version: number };
  me: { rank: number | null; displayName: string; trainingDays: number };
  entries: LeaderboardEntry[];
};

function invalid(): never { throw new AuthError(503, "LEADERBOARD_INVALID", "训练榜数据暂时无法确认，请稍后重试。", true); }
function name(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && Array.from(value).length <= 64 && !/[\u0000-\u001f\u007f]/.test(value);
}
function score(value: unknown): value is number { return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 7; }
function entry(value: unknown): LeaderboardEntry {
  if (!value || typeof value !== "object") invalid();
  const row = value as Record<string, unknown>;
  if (!Number.isInteger(row.rank) || (row.rank as number) < 1 || !name(row.displayName) || !score(row.trainingDays) || row.trainingDays === 0) invalid();
  return { rank: row.rank as number, displayName: nicknameError(row.displayName) ? "昵称待完善" : row.displayName, trainingDays: row.trainingDays };
}
function view(value: unknown): LeaderboardView {
  if (!value || typeof value !== "object") invalid();
  const data = value as Record<string, unknown>;
  const profile = data.profile as Record<string, unknown> | null;
  const me = data.me as Record<string, unknown> | null;
  if (!profile || !me || !name(profile.displayName) || typeof profile.leaderboardOptIn !== "boolean"
    || !Number.isInteger(profile.version) || (profile.version as number) < 1
    || !name(me.displayName) || !score(me.trainingDays) || (me.rank !== null && (!Number.isInteger(me.rank) || (me.rank as number) < 1))
    || typeof data.weekStart !== "string" || typeof data.weekEndExclusive !== "string" || data.timezone !== "Asia/Shanghai"
    || !Array.isArray(data.entries) || data.entries.length > 200) invalid();
  try { leaderboardWeek(data.weekStart, data.weekEndExclusive); } catch { invalid(); }
  return {
    weekStart: data.weekStart, weekEndExclusive: data.weekEndExclusive, timezone: "Asia/Shanghai",
    profile: { displayName: profile.displayName, leaderboardOptIn: profile.leaderboardOptIn, version: profile.version as number },
    me: { rank: me.rank as number | null, displayName: me.displayName, trainingDays: me.trainingDays },
    entries: data.entries.map(entry),
  };
}

export async function getLeaderboard(identity: DataIdentity): Promise<LeaderboardView> {
  if (process.env.CLOUDBASE_ENV_ID !== ENV_ID || !identity?.user?.id || !identity.accessToken) {
    throw new AuthError(503, "LEADERBOARD_UNAVAILABLE", "训练榜服务暂时不可用。", true);
  }
  let response: Response;
  try {
    response = await fetch(`https://${ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/eclipsay_leaderboard_get`, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${identity.accessToken}` }, body: "{}",
    });
  } catch { throw new AuthError(503, "LEADERBOARD_UNAVAILABLE", "训练榜服务暂时不可用。", true); }
  if (!response.ok) throw new AuthError(503, "LEADERBOARD_UNAVAILABLE", "训练榜服务暂时不可用。", true);
  let payload: unknown;
  try { payload = await response.json(); } catch { invalid(); }
  if (!payload || typeof payload !== "object" || (payload as Record<string, unknown>).status !== "ok") invalid();
  return view((payload as Record<string, unknown>).data);
}
