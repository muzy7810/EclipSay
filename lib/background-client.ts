import { backgroundPayloadFingerprint, type BackgroundFields } from '@/lib/background-contract';
import { visibleEntryDetails } from '@/lib/background-profile';
import { trainingOwner } from '@/lib/training-client';

export class BackgroundClientError extends Error {
    constructor(message: string, public readonly status: number, public readonly code: string) { super(message); }
}
export type BackgroundClientEnvironment = {
    storage?: Storage;
    fetch?: typeof fetch;
    owner?: () => Promise<string | null>;
    isCurrent?: () => boolean;
};
function ownerChanged(): never { throw new BackgroundClientError('账号已变化，旧账号材料未继续处理。请重新选择当前账号的档案。', 409, 'BACKGROUND_OWNER_CHANGED'); }
export async function backgroundClientRequest<T>(path: string, method = 'GET', body?: unknown, expectedOwner?: string | null,
    options: { renewKey?: boolean; environment?: BackgroundClientEnvironment } = {}): Promise<T> {
    const env = options.environment || {}, storage = env.storage || sessionStorage, getOwner = env.owner || trainingOwner;
    const current = () => { if (env.isCurrent && !env.isCurrent()) ownerChanged(); };
    current();
    if (!expectedOwner || await getOwner() !== expectedOwner) ownerChanged();
    current();
    const isFile = body instanceof FormData;
    const headers: Record<string, string> = { 'X-EclipSay-Owner': expectedOwner };
    if (method !== 'GET') {
        const fingerprint = await backgroundPayloadFingerprint(path, method, body);
        current();
        const storageKey = `eclipsay:background-operation:v2:${expectedOwner}:${fingerprint}`;
        let key = options.renewKey ? null : storage.getItem(storageKey);
        if (!key) { key = crypto.randomUUID(); storage.setItem(storageKey, key); }
        headers['Idempotency-Key'] = key;
    }
    if (body !== undefined && !isFile) headers['Content-Type'] = 'application/json';
    current();
    let response: Response;
    try { response = await (env.fetch || fetch)(`/api/training-profiles${path}`, { method, headers,
        body: isFile ? body as FormData : body === undefined ? undefined : JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(65000) });
    } catch {
        current();
        throw new BackgroundClientError('连接中断或等待超时，暂时无法确认操作结果。请保留当前内容，恢复连接后使用原请求重试。', 0, 'BACKGROUND_CONNECTION_UNKNOWN');
    }
    const payload = await response.json().catch(() => null) as { data?: T; error?: { code?: string; message?: string } } | null;
    if (await getOwner() !== expectedOwner) ownerChanged();
    current();
    if (!response.ok) throw new BackgroundClientError(payload?.error?.message || '操作未完成，请保留内容后重试。', response.status, payload?.error?.code || 'BACKGROUND_REQUEST_FAILED');
    if (!payload || !Object.hasOwn(payload, 'data')) throw new BackgroundClientError('暂时无法确认结果，请保留内容并使用原请求重试。', 502, 'BACKGROUND_RESPONSE_UNKNOWN');
    return payload.data as T;
}
export const BACKGROUND_DRAFT_TTL_MS = 20 * 60 * 1000;
const DRAFT_PREFIX = 'eclipsay:background-draft:v1:';
const CREATION_PREFIX = 'eclipsay:background-create-identity:v1:';
const OLD_PENDING_PREFIX = 'eclipsay:background-pending:';
export type BackgroundPreparationDraft = {
    version: 1; owner: string; expiresAt: number; profileId: string | null; baseVersion: number | null;
    fields: BackgroundFields | null; text: string; jd: string; intentRole?: string; intentIndustry?: string; language: 'zh' | 'en';
};
function validDraftFields(value: unknown): value is BackgroundFields {
    if (!value || typeof value !== 'object') return false;
    return (['education', 'experiences', 'skills'] as const).every(group => {
        const rows = (value as Record<string, unknown>)[group];
        return Array.isArray(rows) && rows.length <= 50 && rows.every(row => row && typeof row === 'object'
            && typeof row.id === 'string' && typeof row.text === 'string' && typeof row.personalAction === 'string' && typeof row.result === 'string'
            && Array.isArray(row.sourceIds) && row.sourceIds.length <= 20 && row.sourceIds.every((id: unknown) => typeof id === 'string')
            && Array.isArray(row.clarifications) && row.clarifications.length <= 10 && row.clarifications.every((item: unknown) => typeof item === 'string'));
    });
}
export function writeBackgroundPreparationDraft(storage: Storage, owner: string,
    draft: Omit<BackgroundPreparationDraft, 'version' | 'owner' | 'expiresAt'>, now = Date.now()): boolean {
    try {
        const value: BackgroundPreparationDraft = { ...draft, version: 1, owner, expiresAt: now + BACKGROUND_DRAFT_TTL_MS };
        const serialized = JSON.stringify(value);
        if (serialized.length > 256000) { storage.removeItem(DRAFT_PREFIX + owner); return false; }
        storage.setItem(DRAFT_PREFIX + owner, serialized); return true;
    } catch { try { storage.removeItem(DRAFT_PREFIX + owner); } catch { /* Storage is unavailable; no partial draft is written. */ } return false; }
}
export function readBackgroundPreparationDraft(storage: Storage, owner: string, now = Date.now()): BackgroundPreparationDraft | null {
    try {
        const raw = storage.getItem(DRAFT_PREFIX + owner); if (!raw) return null;
        if (raw.length > 256000) { storage.removeItem(DRAFT_PREFIX + owner); return null; }
        const draft: unknown = JSON.parse(raw);
        if (!draft || typeof draft !== 'object') return null;
        const row = draft as Record<string, unknown>;
        if (row.version !== 1 || row.owner !== owner || typeof row.expiresAt !== 'number' || row.expiresAt <= now || row.expiresAt > now + BACKGROUND_DRAFT_TTL_MS
            || (row.profileId !== null && typeof row.profileId !== 'string') || (row.baseVersion !== null && (!Number.isSafeInteger(row.baseVersion) || Number(row.baseVersion) < 1))
            || (row.intentRole !== undefined && typeof row.intentRole !== 'string') || (row.intentIndustry !== undefined && typeof row.intentIndustry !== 'string') || typeof row.text !== 'string' || typeof row.jd !== 'string' || !['zh', 'en'].includes(String(row.language))
            || (row.fields !== null && !validDraftFields(row.fields))) { storage.removeItem(DRAFT_PREFIX + owner); return null; }
        return draft as BackgroundPreparationDraft;
    } catch { return null; }
}
export function clearBackgroundPreparationDraft(storage: Storage, owner: string): void { storage.removeItem(DRAFT_PREFIX + owner); }
export function clearBackgroundPreparationMaterial(storage: Storage, keepOwner?: string): void {
    const keys = Array.from({ length: storage.length }, (_, index) => storage.key(index)).filter((key): key is string => key !== null);
    for (const key of keys) {
        if (key.startsWith(DRAFT_PREFIX) && key !== DRAFT_PREFIX + keepOwner) storage.removeItem(key);
        if (key.startsWith(OLD_PENDING_PREFIX)) {
            // Migrate only the non-material identity of an uncertain creation.
            // Never lose its idempotent request identity during account changes.
            try { const value = JSON.parse(storage.getItem(key) || 'null'); if (value && typeof value.id === 'string' && typeof value.startedAt === 'string')
                storage.setItem(CREATION_PREFIX + key.slice(OLD_PENDING_PREFIX.length), JSON.stringify({ id: value.id, startedAt: value.startedAt })); } catch { /* Unreadable old cache is not a trusted source. */ }
            storage.removeItem(key);
        }
    }
}
export function backgroundDraftRecovery(draft: BackgroundPreparationDraft, latest: { id: string; version: number } | null): 'restore' | 'deleted' | 'version_conflict' {
    if (!draft.profileId) return 'restore';
    if (!latest || latest.id !== draft.profileId) return 'deleted';
    return draft.baseVersion === latest.version ? 'restore' : 'version_conflict';
}
export function pendingBackgroundCreationIdentity(storage: Storage, owner: string, profileId: string, profileVersion: number, questionId: string): { id: string; startedAt: string } {
    const suffix = `${owner}:${profileId}:${profileVersion}:${questionId}`, key = CREATION_PREFIX + suffix;
    const old = storage.getItem(OLD_PENDING_PREFIX + suffix);
    const current = storage.getItem(key);
    try { const value = JSON.parse(current || old || 'null'); if (value && typeof value.id === 'string' && typeof value.startedAt === 'string') {
        const identity = { id: value.id, startedAt: value.startedAt }; storage.setItem(key, JSON.stringify(identity)); storage.removeItem(OLD_PENDING_PREFIX + suffix); return identity;
    } } catch { /* A new identity is generated only when there was no readable pending request. */ }
    const identity = { id: crypto.randomUUID(), startedAt: new Date().toISOString() }; storage.setItem(key, JSON.stringify(identity)); return identity;
}
export function finishBackgroundCreation(storage: Storage, owner: string, profileId: string, profileVersion: number, questionId: string): void {
    const suffix = `${owner}:${profileId}:${profileVersion}:${questionId}`;
    storage.removeItem(CREATION_PREFIX + suffix); storage.removeItem(OLD_PENDING_PREFIX + suffix);
}

/** Canonical headings are part of the extraction contract, not display copy. */
export function backgroundDraftAsText(fields: BackgroundFields): string {
    const headings = { education: '教育背景', experiences: '项目经历', skills: '技能' };
    return (['education', 'experiences', 'skills'] as const).flatMap(group => [headings[group], ...fields[group].flatMap(entry => {
        const visible=visibleEntryDetails(entry);
        return [entry.text,visible.personalAction?`个人行动：${visible.personalAction}`:'',visible.result?`成果：${visible.result}`:''].filter(Boolean);
    })]).join('\n');
}
