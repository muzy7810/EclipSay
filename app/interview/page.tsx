"use client";
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { createSession, requestGeneratedQuestion, saveSession } from '@/lib/practice-session';
import { activateTraining, trainingOwner, trainingRequest, type TrainingDetail } from '@/lib/training-client';
import type { BackgroundDetail, BackgroundEntry, BackgroundFields, InterviewQuestion } from '@/lib/background-contract';
async function backgroundRequest<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const isFile = body instanceof FormData;
    const serialized = isFile ? null : body === undefined ? undefined : JSON.stringify(body);
    const headers: Record<string, string> = {};
    if (method !== 'GET') {
        const stamp = isFile ? Array.from((body as FormData).values()).map(v => v instanceof File ? `${v.name}:${v.size}:${v.lastModified}` : v).join('|') : serialized || '';
        const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${path}:${method}:${stamp}`))), v => v.toString(16).padStart(2, '0')).join('');
        const storageKey = `eclipsay:background-operation:${digest}`;
        let key = sessionStorage.getItem(storageKey);
        if (!key) {
            key = crypto.randomUUID();
            sessionStorage.setItem(storageKey, key);
        }
        headers['Idempotency-Key'] = key;
    }
    if (serialized !== undefined && !isFile)
        headers['Content-Type'] = 'application/json';
    const response = await fetch(`/api/training-profiles${path}`, { method, headers, body: isFile ? body as FormData : serialized, cache: 'no-store', signal: AbortSignal.timeout(65000) });
    const json = await response.json() as {
        data: T;
        error?: {
            message?: string;
        };
    };
    if (!response.ok)
        throw new Error(json.error?.message || '操作未完成，请重试。');
    return json.data;
}
const labels = { education: '教育', experiences: '经历、个人行动与成果', skills: '技能' };
export default function InterviewPreparation() {
    const [language, setLanguage] = useState<'zh' | 'en'>('zh');
    const [text, setText] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [detail, setDetail] = useState<BackgroundDetail | null>(null);
    const [fields, setFields] = useState<BackgroundFields>({ education: [], experiences: [], skills: [] });
    const [profiles, setProfiles] = useState<Array<{
        id: string;
        version: number;
        status: string;
    }>>([]);
    const [jd, setJd] = useState('');
    const [dirty, setDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [owner, setOwner] = useState<string | null>(null);
    const lock = useRef(false);
    useEffect(() => { let active = true; const timer = setTimeout(() => { setLanguage(new URLSearchParams(location.search).get('language') === 'en' ? 'en' : 'zh'); void trainingOwner().then(async (id) => { if (!active)
        return; setOwner(id); if (id) {
        const list = await backgroundRequest<Array<{
            id: string;
            version: number;
            status: string;
        }>>('');
        if (active)
            setProfiles(list);
    } }).catch(() => { if (active)
        setError('账号状态暂时无法读取，请稍后重试或选择通用面试。'); }); }, 0); return () => { active = false; clearTimeout(timer); }; }, []);
    async function run(task: () => Promise<void>) { if (lock.current)
        return; lock.current = true; setBusy(true); setError(''); setMessage(''); try {
        await task();
    }
    catch (e) {
        setError(e instanceof Error ? e.message : '操作未完成，请重试。');
    }
    finally {
        lock.current = false;
        setBusy(false);
    } }
    function adopt(next: BackgroundDetail) { setDetail(next); setFields({ education: next.profile.education, experiences: next.profile.experiences, skills: next.profile.skills }); setDirty(false); }
    async function parse() { await run(async () => { if (!owner)
        throw new Error('基于背景的面试需要先登录。'); let body: unknown = { text }; if (file) {
        if (file.size > 5 * 1024 * 1024)
            throw new Error('文件超过5MB，请删减或粘贴文本。');
        const form = new FormData();
        form.set('file', file);
        body = form;
    } adopt(await backgroundRequest<BackgroundDetail>('/parse', 'POST', body)); setMessage('已读取草稿。请核对个人行动、成果及来源，再确认档案。'); }); }
    function edit(group: keyof BackgroundFields, index: number, patch: Partial<BackgroundEntry>) { setDirty(true); setFields(old => ({ ...old, [group]: old[group].map((entry, i) => i === index ? { ...entry, ...patch } : entry) })); }
    async function save(confirm: boolean) { if (!detail)
        return; await run(async () => { adopt(await backgroundRequest<BackgroundDetail>(`/${detail.profile.id}`, 'PUT', { expectedVersion: detail.profile.version, confirm, fields })); setMessage(confirm ? '档案已确认。你可填写独立的岗位要求后开始面试。' : '草稿已保存，尚未确认。'); }); }
    async function startPersonalized() {
        if (!detail)
            return;
        await run(async () => {
            if (dirty || detail.profile.status !== 'confirmed')
                throw new Error('请先保存并确认最新档案。');
            const question = await backgroundRequest<InterviewQuestion>(`/${detail.profile.id}/question`, 'POST', { expectedVersion: detail.profile.version, jobDescription: jd, language });
            const activeOwner = await trainingOwner();
            if (!activeOwner || activeOwner !== owner)
                throw new Error('账号已变化，请刷新准备页。');
            const pendingKey = `eclipsay:background-pending:${activeOwner}:${detail.profile.id}:${detail.profile.version}:${question.id}`;
            const pending = sessionStorage.getItem(pendingKey);
            const snapshot = pending ? JSON.parse(pending) as ReturnType<typeof createSession> : createSession('defense', { mode: 'defense', difficulty: '普通', question: question.question, language, generationSource: 'ai' }, language);
            snapshot.turns[0] = { ...snapshot.turns[0], questionId: question.id, evidenceRefs: question.sourceRefs, interviewFocus: question.focus };
            sessionStorage.setItem(pendingKey, JSON.stringify(snapshot));
            const created = await trainingRequest<TrainingDetail>('', 'POST', { snapshot, confirmedProfileId: detail.profile.id, profileVersion: detail.profile.version, jobDescription: jd }, `background-create:${detail.profile.id}:${detail.profile.version}:${question.id}`);
            await activateTraining(created);
            sessionStorage.removeItem(pendingKey);
            location.assign('/practice');
        });
    }
    async function startGeneral() { await run(async () => { const generated = await requestGeneratedQuestion('defense', language).catch(() => undefined); saveSession(createSession('defense', generated, language)); location.assign('/practice'); }); }
    async function removeProfile() { if (!detail)
        return; const removeHistory = window.confirm('是否同时删除使用此档案的训练历史？点击“确定”一并删除；“取消”保留历史及其当次背景快照。'); if (!window.confirm(removeHistory ? '确认删除档案及其相关历史？' : '确认只删除档案？历史中的当次快照仍会保留。'))
        return; await run(async () => { await backgroundRequest(`/${detail.profile.id}`, 'DELETE', { expectedVersion: detail.profile.version, deleteRelatedHistory: removeHistory }); setDetail(null); setProfiles(await backgroundRequest('')); setMessage('档案已删除。'); }); }
    return <main className="ds-v1 min-h-screen px-5 py-8"><div className="mx-auto max-w-4xl"><nav className="flex gap-5 text-sm"><Link href="/">返回首页</Link><Link href="/account">账号</Link><Link href="/history">训练历史</Link></nav><h1 className="mt-8 text-2xl font-semibold">面试准备</h1><p className="mt-3 text-sm leading-7 text-muted-foreground">主问题 + 5 次追问。通用练习由你自行选择真实素材；基于背景练习使用你核对确认的档案。</p><label className="mt-5 block text-sm">训练语言 <select aria-label="训练语言" className="rounded border bg-background p-2" value={language} disabled={busy} onChange={e => setLanguage(e.target.value === 'en' ? 'en' : 'zh')}><option value="zh">中文</option><option value="en">English</option></select></label><Button variant="outline" className="mt-4" disabled={busy} onClick={() => void startGeneral()}>选择通用面试</Button>
 {error ? <p role="alert" className="mt-5 rounded border p-4 text-sm">{error} <span>个性化失败不会自动转为通用面试；上方可由你主动选择。</span></p> : null}{message ? <p role="status" className="mt-5 text-sm">{message}</p> : null}
 <section className="mt-7 rounded-xl border p-5"><h2 className="text-lg font-semibold">基于背景练习</h2>{!owner ? <p className="mt-3 text-sm">请先<Link href="/account" className="underline">登录账号</Link>，再输入并保存背景。</p> : <>
 {profiles.length ? <label className="mt-4 block text-sm">已有档案 <select aria-label="选择已有档案" defaultValue="" disabled={busy} className="rounded border bg-background p-2" onChange={e => { const id = e.target.value; if (id)
            void run(async () => adopt(await backgroundRequest<BackgroundDetail>(`/${id}`))); }}><option value="">选择档案</option>{profiles.map((p, i) => <option key={p.id} value={p.id}>档案 {i + 1} · {p.status === 'confirmed' ? '已确认' : '草稿'} · v{p.version}</option>)}</select></label> : null}
 <label className="mt-5 block text-sm font-medium">粘贴简历文本<textarea aria-label="简历文本" value={text} disabled={busy} onChange={e => { setText(e.target.value); setFile(null); }} className="mt-2 min-h-36 w-full rounded border bg-background p-3 text-sm" placeholder="教育、项目/实习经历、个人行动、成果与技能；请勿粘贴无关联系方式。"/></label><label className="mt-4 block text-sm">或上传 PDF / DOCX<input aria-label="上传简历" type="file" accept=".pdf,.docx" disabled={busy} onChange={e => setFile(e.target.files?.[0] || null)} className="mt-2 block text-sm"/></label><p className="mt-3 text-xs leading-6 text-muted-foreground">文件不超过 5MB，PDF 不超过 20 页，文字不超过 20000 字符。不支持扫描件、加密文档或无法可靠读取的复杂排版。姓名和联系方式会在保存前移除；请继续核对解析结果。原文件不保存。</p><Button className="mt-4" disabled={busy || (!file && !text.trim())} onClick={() => void parse()}>读取并核对档案</Button>
 </>}</section>
 {detail ? <section className="mt-6 rounded-xl border p-5"><h2 className="text-lg font-semibold">核对档案 · {dirty ? '有未保存修改' : detail.profile.status === 'confirmed' ? '已确认' : '草稿'}</h2><p className="mt-2 text-sm leading-7">请删除不准确内容，区分团队工作和个人行动；成果可以是课程演示、文档或未量化观察。编辑后的内容会成为你确认的来源片段。</p>{(['education', 'experiences', 'skills'] as const).map(group => <div key={group} className="mt-6"><h3 className="font-semibold">{labels[group]}</h3>{fields[group].map((entry, index) => <article className="mt-3 rounded border p-4" key={entry.id}><label className="block text-sm">背景内容<textarea aria-label={`${labels[group]}背景${index + 1}`} value={entry.text} onChange={e => edit(group, index, { text: e.target.value })} disabled={busy} className="mt-2 min-h-20 w-full rounded border bg-background p-2"/></label>{group === 'experiences' ? <><label className="mt-3 block text-sm">个人行动<textarea aria-label={`个人行动${index + 1}`} value={entry.personalAction} onChange={e => edit(group, index, { personalAction: e.target.value })} disabled={busy} className="mt-2 w-full rounded border bg-background p-2"/></label><label className="mt-3 block text-sm">成果及依据<textarea aria-label={`成果${index + 1}`} value={entry.result} onChange={e => edit(group, index, { result: e.target.value })} disabled={busy} className="mt-2 w-full rounded border bg-background p-2"/></label></> : null}{entry.clarifications.length ? <p className="mt-2 text-xs leading-6 text-muted-foreground">待澄清：{entry.clarifications.join(' ')}</p> : null}<details className="mt-3 text-xs"><summary>查看来源片段（{entry.sourceIds.length}）</summary>{entry.sourceIds.map(id => <p key={id} className="mt-2 whitespace-pre-wrap">片段 {id.slice(0, 8)}：{detail.sources.find(s => s.id === id)?.text || '编辑后的来源将在保存时生成。'}</p>)}</details><Button variant="ghost" disabled={busy} className="mt-2" onClick={() => { setDirty(true); setFields(old => ({ ...old, [group]: old[group].filter((_, i) => i !== index) })); }}>删除此条</Button></article>)}<Button variant="outline" className="mt-3" disabled={busy} onClick={() => { setDirty(true); setFields(old => ({ ...old, [group]: [...old[group], { id: crypto.randomUUID(), text: '', personalAction: '', result: '', sourceIds: [crypto.randomUUID()], clarifications: [] }] })); }}>添加{group === 'experiences' ? '经历' : labels[group]}</Button></div>)}<div className="mt-6 flex flex-wrap gap-3"><Button variant="outline" disabled={busy} onClick={() => void save(false)}>保存草稿</Button><Button disabled={busy} onClick={() => void save(true)}>核对无误，确认档案</Button><Button variant="ghost" disabled={busy} onClick={() => void removeProfile()}>删除档案</Button></div>
 <label className="mt-6 block text-sm font-semibold">岗位描述（可选，独立于个人经历）<textarea aria-label="岗位描述" value={jd} onChange={e => setJd(e.target.value)} maxLength={10000} disabled={busy} className="mt-2 min-h-28 w-full rounded border bg-background p-3 font-normal" placeholder="岗位职责、能力要求；这些要求不会被当作你已有的经历。"/></label><p className="mt-2 text-xs text-muted-foreground">本次训练会绑定确认版本；之后修改或删除档案不会悄悄改变本次背景。</p><Button className="mt-5" disabled={busy || dirty || detail.profile.status !== 'confirmed'} onClick={() => void startPersonalized()}>使用已确认背景开始面试</Button></section> : null}{busy ? <p role="status" className="mt-5 text-sm">正在处理，请稍候…</p> : null}</div></main>;
}
