import { cloudbasePublishableKey } from "@/lib/server/cloudbase-publishable-key";
import { DEFAULT_PROFILE_NAME } from "@/lib/public-nickname";
import { AuthError, type CurrentUser } from "@/lib/server/auth/cloudbase";

const ENV_ID = "fresh-bird-d9gul4kvh7a8b733f";
// A valid stored evaluation can contain up to 1 MB of JSON. Keep a bounded
// envelope large enough for that row and metadata; list RPCs omit materials.
const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_EXPORT_RESPONSE_BYTES = 16 * 1024 * 1024;
export const ACCOUNT_DELETE_CONFIRMATION = "DELETE_MY_LEARNING_DATA";
export const DATA_RESOURCES = ["training_profiles", "source_fragments", "training_sessions", "turns", "evaluations", "operations", "product_events"] as const;
export type DataResource = typeof DATA_RESOURCES[number];
export type DataIdentity = { user: CurrentUser; accessToken: string };
export type UserProfile = {
  id: string; displayName: string; leaderboardOptIn: boolean; version: number; createdAt: string; updatedAt: string;
};
export type ProfilePatch = { displayName?: string; leaderboardOptIn?: boolean; expectedVersion: number };
export type ResourceRow = Record<string, unknown> & { id: string; owner_id: string; created_at: string };
export type ResourceCursor = { beforeCreatedAt?: string | null; beforeId?: string | null };
type ObjectValue = Record<string, unknown>;

export class DataError extends AuthError {}
function invalidRequest(): DataError { return new DataError(400, "DATA_INVALID_REQUEST", "提交的数据无效，请检查后重试。", false); }
function unavailable(): DataError { return new DataError(503, "DATA_UNAVAILABLE", "数据服务暂时不可用，请稍后重试。", true); }
function conflict(): DataError { return new DataError(409, "DATA_CONFLICT", "资料已更新，请刷新后重试。", false); }
function isObject(value: unknown): value is ObjectValue { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function positiveInteger(value: unknown): value is number { return typeof value === "number" && Number.isSafeInteger(value) && value > 0; }
function uuid(value: unknown): value is string { return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value); }
function timestamp(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 40) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d{1,6})?(?:Z|([+-])(\d{2}):(\d{2}))$/.exec(value);
  if (!match || !Number.isFinite(Date.parse(value))) return false;
  const [, year, month, day, hour, minute, second, , offsetHour, offsetMinute] = match;
  const y = Number(year), m = Number(month), d = Number(day);
  const lastDay = [31, (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1];
  return y >= 1 && m >= 1 && m <= 12 && d >= 1 && d <= lastDay && Number(hour) <= 23 && Number(minute) <= 59
    && Number(second) <= 59 && (!offsetHour || (Number(offsetHour) <= 23 && Number(offsetMinute) <= 59));
}
function displayName(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && Array.from(value).length <= 64 && !/[\u0000-\u001f\u007f]/.test(value);
}
function assertIdentity(identity: DataIdentity) {
  if (process.env.CLOUDBASE_ENV_ID !== ENV_ID || !identity || !identity.user || typeof identity.user.id !== "string"
    || !identity.user.id || identity.user.id.length > 128 || typeof identity.accessToken !== "string"
    || identity.accessToken.length > 4096 || !/^[A-Za-z0-9._~-]+$/.test(identity.accessToken)
    || identity.accessToken === cloudbasePublishableKey()) throw unavailable();
  // A decoded claim is never accepted as proof of identity. Reject obvious
  // configuration mistakes, while the gateway validates the actual user JWT.
  if (identity.accessToken.split(".").length === 3) {
    let role: unknown;
    try { role = JSON.parse(Buffer.from(identity.accessToken.split(".")[1], "base64url").toString("utf8")).role; }
    catch { /* The provider/gateway remains the authority for opaque user tokens. */ }
    if (role === "anon" || role === "service_role") throw unavailable();
  }
}
async function rpc(identity: DataIdentity, operation: "avatar_get" | "avatar_patch" | "profile_ensure" | "profile_patch" | "get" | "list" | "children" | "training_profile_create" | "training_profile_patch" | "training_profile_delete" | "source_fragment_create" | "source_fragment_delete" | "account_export" | "account_purge", parameters: ObjectValue, maxResponseBytes = MAX_RESPONSE_BYTES) {
  assertIdentity(identity);
  try {
    const response = await fetch(`https://${ENV_ID}.api.tcloudbasegateway.com/v1/rdb/rest/rpc/eclipsay_data_${operation}`, {
      method: "POST", redirect: "error", cache: "no-store", signal: AbortSignal.timeout(10000),
      headers: { "Content-Type": "application/json", Accept: "application/json", Authorization: `Bearer ${identity.accessToken}` },
      body: JSON.stringify(parameters),
    });
    if (!response.ok) {
      // A missing RPC (404) means a missing migration, not an absent user row.
      if (response.status === 400) throw invalidRequest();
      if (response.status === 409) throw conflict();
      throw unavailable();
    }
    const reader = response.body?.getReader();if (!reader) throw unavailable();
    const chunks: Uint8Array[] = [];let size = 0;
    try {
      while (true) {
        const { value, done } = await reader.read();if (done) break;
        size += value.length;if (size > maxResponseBytes) { await reader.cancel();throw unavailable(); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const result: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!isObject(result) || typeof result.status !== "string" || result.error || result.message || result.code) throw unavailable();
    if (result.status === "conflict") throw conflict();
    if (result.status === "invalid") throw invalidRequest();
    if (result.status === "missing") throw new DataError(404, "DATA_NOT_FOUND", "未找到可访问的数据。", false);
    if (result.status !== "ok") throw unavailable();
    return result;
  } catch (error) {
    if (error instanceof DataError) throw error;
    // No provider bodies, SQL diagnostics, user materials or credentials leak.
    throw unavailable();
  }
}

export type DraftFields = { education?: unknown[]; experiences?: unknown[]; skills?: unknown[] };
export type VersionInput = { expectedVersion: number };
export type FragmentInput = VersionInput & { text: string; sourceKind: "uploaded" | "pasted" | "user_edited" };
export type ParentResource = "training_profiles" | "training_sessions";

function objectKeys(input: unknown, allowed: string[]): ObjectValue {
  if (!isObject(input) || Object.keys(input).some((key) => !allowed.includes(key))) throw invalidRequest();
  return input;
}
function expectedVersion(input: ObjectValue): number {
  if (!positiveInteger(input.expectedVersion) || input.expectedVersion >= Number.MAX_SAFE_INTEGER) throw invalidRequest();
  return input.expectedVersion;
}
function draftFields(input: unknown, patch: boolean): ObjectValue {
  const fields = ["education", "experiences", "skills"];
  const value = objectKeys(input, patch ? [...fields, "expectedVersion"] : fields);
  if (patch && !fields.some((field) => Object.hasOwn(value, field))) throw invalidRequest();
  for (const field of fields) {
    if (!Object.hasOwn(value, field)) continue;
    if (!Array.isArray(value[field]) || value[field].length > 100) throw invalidRequest();
    try {
      if (Buffer.byteLength(JSON.stringify(value[field]), "utf8") > (field === "skills" ? 64000 : 200000)) throw invalidRequest();
    } catch { throw invalidRequest(); }
  }
  return value;
}
function draftRow(value: unknown, identity: DataIdentity, id?: string, version?: number): ResourceRow {
  const row = resourceRow(value, identity, id);
  if (row.status !== "draft" || !positiveInteger(row.version) || !timestamp(row.updated_at)
    || (version !== undefined && row.version !== version)
    || !Array.isArray(row.education) || !Array.isArray(row.experiences) || !Array.isArray(row.skills)) throw unavailable();
  return row;
}
export async function createDraftProfile(identity: DataIdentity, input: DraftFields): Promise<ResourceRow> {
  const value = draftFields(input, false);
  return draftRow((await rpc(identity, "training_profile_create", {
    p_education: value.education ?? [], p_experiences: value.experiences ?? [], p_skills: value.skills ?? [],
  })).data, identity, undefined, 1);
}
export async function patchDraftProfile(identity: DataIdentity, id: string, input: DraftFields & VersionInput): Promise<ResourceRow> {
  if (!uuid(id)) throw invalidRequest();
  const value = draftFields(input, true), version = expectedVersion(value);
  return draftRow((await rpc(identity, "training_profile_patch", {
    p_id: id.toLowerCase(), p_expected_version: version,
    p_education: value.education ?? null, p_experiences: value.experiences ?? null, p_skills: value.skills ?? null,
  })).data, identity, id.toLowerCase(), version + 1);
}
export async function deleteDraftProfile(identity: DataIdentity, id: string, input: VersionInput): Promise<{ id: string }> {
  if (!uuid(id)) throw invalidRequest();
  const value = objectKeys(input, ["expectedVersion"]), version = expectedVersion(value);
  const result = await rpc(identity, "training_profile_delete", { p_id: id.toLowerCase(), p_expected_version: version });
  if (result.id !== id.toLowerCase()) throw unavailable();
  return { id: id.toLowerCase() };
}
export async function createSourceFragment(identity: DataIdentity, profileId: string, input: FragmentInput): Promise<{ data: ResourceRow; parentVersion: number }> {
  if (!uuid(profileId)) throw invalidRequest();
  const value = objectKeys(input, ["expectedVersion", "text", "sourceKind"]), version = expectedVersion(value);
  if (typeof value.text !== "string" || !value.text.trim() || Array.from(value.text).length > 20000 || value.text.includes("\0")
    || typeof value.sourceKind !== "string" || !["uploaded", "pasted", "user_edited"].includes(value.sourceKind)) throw invalidRequest();
  const result = await rpc(identity, "source_fragment_create", { p_profile_id: profileId.toLowerCase(),
    p_expected_version: version, p_text: value.text, p_source_kind: value.sourceKind });
  const row = resourceRow(result.data, identity);
  if (row.profile_id !== profileId.toLowerCase() || row.text !== value.text || row.source_kind !== value.sourceKind || result.parent_version !== version + 1) throw unavailable();
  return { data: row, parentVersion: result.parent_version as number };
}
export async function deleteSourceFragment(identity: DataIdentity, profileId: string, id: string, input: VersionInput): Promise<{ id: string; parentVersion: number }> {
  if (!uuid(profileId) || !uuid(id)) throw invalidRequest();
  const value = objectKeys(input, ["expectedVersion"]), version = expectedVersion(value);
  const result = await rpc(identity, "source_fragment_delete", { p_profile_id: profileId.toLowerCase(), p_id: id.toLowerCase(), p_expected_version: version });
  if (result.id !== id.toLowerCase() || result.parent_version !== version + 1) throw unavailable();
  return { id: id.toLowerCase(), parentVersion: result.parent_version as number };
}
export async function listOwnedChildren(identity: DataIdentity, parentResource: ParentResource, parentId: string, name: DataResource,
  options: ResourceCursor & { limit?: number } = {}): Promise<ResourceRow[]> {
  const table = resource(name);
  const allowed = parentResource === "training_profiles" ? ["source_fragments"]
    : parentResource === "training_sessions" ? ["turns", "evaluations", "operations", "product_events"] : [];
  if (!uuid(parentId) || !allowed.includes(table)) throw invalidRequest();
  const value = objectKeys(options, ["limit", "beforeCreatedAt", "beforeId"]);
  const limit = value.limit === undefined ? 20 : value.limit;
  const beforeCreatedAt = value.beforeCreatedAt ?? null, beforeId = value.beforeId ?? null;
  if (!positiveInteger(limit) || limit > 50 || ((beforeCreatedAt === null) !== (beforeId === null))
    || (beforeCreatedAt !== null && (!timestamp(beforeCreatedAt) || !uuid(beforeId)))) throw invalidRequest();
  const result = await rpc(identity, "children", { p_parent_resource: parentResource, p_parent_id: parentId.toLowerCase(), p_resource: table,
    p_limit: limit, p_before_created_at: beforeCreatedAt, p_before_id: beforeId === null ? null : (beforeId as string).toLowerCase() });
  if (!Array.isArray(result.items) || result.items.length > limit) throw unavailable();
  return result.items.map((item) => {
    const row = resourceRow(item, identity);
    if (row[parentResource === "training_profiles" ? "profile_id" : "session_id"] !== parentId.toLowerCase()) throw unavailable();
    return row;
  });
}
function profile(value: unknown, ownerId: string): UserProfile {
  if (!isObject(value) || value.id !== ownerId || !displayName(value.displayName) || typeof value.leaderboardOptIn !== "boolean"
    || !positiveInteger(value.version) || !timestamp(value.createdAt) || !timestamp(value.updatedAt)) throw unavailable();
  return { id: ownerId, displayName: value.displayName, leaderboardOptIn: value.leaderboardOptIn,
    version: value.version, createdAt: value.createdAt, updatedAt: value.updatedAt };
}
export function validateProfilePatch(value: unknown): ProfilePatch {
  if (!isObject(value) || Object.keys(value).some((key) => !["displayName", "leaderboardOptIn", "expectedVersion"].includes(key))
    || !positiveInteger(value.expectedVersion) || (value.displayName === undefined && value.leaderboardOptIn === undefined)
    || (value.displayName !== undefined && !displayName(value.displayName))
    || (value.leaderboardOptIn !== undefined && typeof value.leaderboardOptIn !== "boolean")) throw invalidRequest();
  return { expectedVersion: value.expectedVersion,
    ...(value.displayName === undefined ? {} : { displayName: value.displayName.trim() }),
    ...(value.leaderboardOptIn === undefined ? {} : { leaderboardOptIn: value.leaderboardOptIn }) };
}
export async function ensureCurrentProfile(identity: DataIdentity): Promise<UserProfile> {
  assertIdentity(identity);
  return profile((await rpc(identity, "profile_ensure", { p_display_name: DEFAULT_PROFILE_NAME })).data, identity.user.id);
}
export async function patchCurrentProfile(identity: DataIdentity, input: ProfilePatch): Promise<UserProfile> {
  const patch = validateProfilePatch(input);
  return profile((await rpc(identity, "profile_patch", {
    p_display_name: patch.displayName ?? null, p_leaderboard_opt_in: patch.leaderboardOptIn ?? null, p_expected_version: patch.expectedVersion,
  })).data, identity.user.id);
}
function resource(value: unknown): DataResource {
  if (typeof value !== "string" || !(DATA_RESOURCES as readonly string[]).includes(value)) throw invalidRequest();
  return value as DataResource;
}
function resourceRow(value: unknown, identity: DataIdentity, expectedId?: string): ResourceRow {
  if (!isObject(value) || !uuid(value.id) || value.owner_id !== identity.user.id || !timestamp(value.created_at)
    || (expectedId !== undefined && value.id.toLowerCase() !== expectedId)) throw unavailable();
  return value as ResourceRow;
}
export async function getOwnedResource(identity: DataIdentity, name: DataResource, id: string): Promise<ResourceRow> {
  const table = resource(name);if (!uuid(id)) throw invalidRequest();
  const normalizedId = id.toLowerCase();
  return resourceRow((await rpc(identity, "get", { p_resource: table, p_id: normalizedId })).data, identity, normalizedId);
}
export async function listOwnedResources(identity: DataIdentity, name: DataResource, options: ResourceCursor & { limit?: number } = {}): Promise<ResourceRow[]> {
  const table = resource(name);
  if (!isObject(options) || Object.keys(options).some((key) => !["limit", "beforeCreatedAt", "beforeId"].includes(key))) throw invalidRequest();
  const limit = options.limit === undefined ? 20 : options.limit;
  const beforeCreatedAt = options.beforeCreatedAt ?? null, beforeId = options.beforeId ?? null;
  if (!positiveInteger(limit) || limit > 50 || ((beforeCreatedAt === null) !== (beforeId === null))
    || (beforeCreatedAt !== null && (!timestamp(beforeCreatedAt) || !uuid(beforeId)))) throw invalidRequest();
  const result = await rpc(identity, "list", { p_resource: table, p_limit: limit,
    p_before_created_at: beforeCreatedAt, p_before_id: beforeId === null ? null : beforeId.toLowerCase() });
  if (!Array.isArray(result.items) || result.items.length > limit) throw unavailable();
  return result.items.map((item) => resourceRow(item, identity));
}

export type AccountDataExport = {
  schemaVersion: 1;
  exportedAt: string;
  profile: unknown;
  trainingProfiles: unknown[];
  sourceFragments: unknown[];
  trainingSessions: unknown[];
  turns: unknown[];
  evaluations: unknown[];
  activityEvents: unknown[];
};

export type AccountDataPurge = {
  schemaVersion: 1;
  profileMatched: boolean;
  trainingProfilesDeleted: number;
  trainingSessionsDeleted: number;
  turnsDeleted: number;
  evaluationsDeleted: number;
  credentialsDeleted: false;
};

function nonnegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

export async function exportAccountData(identity: DataIdentity): Promise<AccountDataExport> {
  const value = (await rpc(identity, "account_export", {}, MAX_EXPORT_RESPONSE_BYTES)).data;
  if (!isObject(value) || value.schemaVersion !== 1 || !timestamp(value.exportedAt)
    || !["trainingProfiles", "sourceFragments", "trainingSessions", "turns", "evaluations", "activityEvents"]
      .every((key) => Array.isArray(value[key]))) throw unavailable();
  return value as AccountDataExport;
}

export async function purgeAccountData(identity: DataIdentity): Promise<AccountDataPurge> {
  const value = (await rpc(identity, "account_purge", { p_confirmation: ACCOUNT_DELETE_CONFIRMATION })).data;
  if (!isObject(value) || value.schemaVersion !== 1 || typeof value.profileMatched !== "boolean"
    || !nonnegativeInteger(value.trainingProfilesDeleted) || !nonnegativeInteger(value.trainingSessionsDeleted)
    || !nonnegativeInteger(value.turnsDeleted) || !nonnegativeInteger(value.evaluationsDeleted)
    || value.credentialsDeleted !== false) throw unavailable();
  return value as AccountDataPurge;
}

export async function avatarProfile(identity:DataIdentity, patch?:{avatarData:string;expectedVersion:number}) {
 const result=await rpc(identity,patch?"avatar_patch":"avatar_get",patch?{p_avatar:patch.avatarData,p_expected_version:patch.expectedVersion}:{});
 const value=result.data;
 if(!isObject(value)||typeof value.avatarData!=="string"||!positiveInteger(value.version))throw unavailable();
 return {avatarData:value.avatarData,version:value.version};
}
