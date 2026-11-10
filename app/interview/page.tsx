"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from 'react';
import { useTrainingLeave } from '@/hooks/use-training-leave';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { FileUpload } from '@/components/ui/file-upload';
import { BackgroundProfileReview } from '@/components/background-profile-review';
import { createSession, requestGeneratedQuestion, saveSession } from '@/lib/practice-session';
import { activateTraining, trainingOwner, trainingRequest, type TrainingDetail } from '@/lib/training-client';
import type { BackgroundDetail, BackgroundEntry, BackgroundFields, InterviewQuestion } from '@/lib/background-contract';
import { BackgroundClientError, BACKGROUND_DRAFT_TTL_MS, backgroundClientRequest, writeBackgroundPreparationDraft, readBackgroundPreparationDraft,
    clearBackgroundPreparationDraft, clearBackgroundPreparationMaterial, backgroundDraftRecovery,
    pendingBackgroundCreationIdentity, finishBackgroundCreation, backgroundDraftAsText, type BackgroundPreparationDraft } from '@/lib/background-client';
import { interviewContextParts, jobFileFailureMessage } from '@/lib/entry-flow';
import { interviewFileError } from '@/lib/interview-file';
import { profileDisplayName } from '@/lib/background-profile';
const emptyFields = (): BackgroundFields => ({education: [], experiences: [], skills: []});
type ProfileSummary = {id: string; version: number; status: string; updated_at?: string; label?: string};
export default function InterviewPreparation() {
  const router = useRouter();
    const [language, setLanguage] = useState<'zh' | 'en'>('zh');
    const [text, setText] = useState('');
    const [file, setFile] = useState<File | null>(null);
    const [fileProblem, setFileProblem] = useState(false);
    const [readFileName, setReadFileName] = useState("");
    const [jobFileReading, setJobFileReading] = useState(false);
    const [jobFileProblem, setJobFileProblem] = useState(false);
    const [jobFileName, setJobFileName] = useState('');
    const [detail, setDetail] = useState<BackgroundDetail | null>(null);
    const [fields, setFields] = useState<BackgroundFields>(emptyFields);
    const [profiles, setProfiles] = useState<ProfileSummary[]>([]);
    const [jd, setJd] = useState('');
    const [intentRole, setIntentRole] = useState('');
    const [intentIndustry, setIntentIndustry] = useState('');
    const [path, setPath] = useState<'choose'|'resume'|'general'>('choose');
    const [dirty, setDirty] = useState(false);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState('');
    const [message, setMessage] = useState('');
    const [owner, setOwner] = useState<string | null>(null);
    const [identityVerified, setIdentityVerified] = useState(false);
    const [cacheReady, setCacheReady] = useState(false);
    const [cacheWarning, setCacheWarning] = useState('');
    const [recovery, setRecovery] = useState<BackgroundPreparationDraft | null>(null);
    const [canRestartInput, setCanRestartInput] = useState(false);
    const [reviewExpanded, setReviewExpanded] = useState(false);
    const lock = useRef(false), ownerRef = useRef<string | null>(null), ownerEpoch = useRef(0), checkSerial = useRef(0), mounted = useRef(true);
    const loadedOwner = useRef<string | null>(null);
    const reviewHeading = useRef<HTMLHeadingElement | null>(null);
    const focusedProfile = useRef<string | null>(null);
    const fileInput = useRef<HTMLInputElement | null>(null);
    useEffect(() => { if (!file && fileInput.current) fileInput.current.value = ''; }, [file]);
    useTrainingLeave(dirty || !!file || !!text.trim() || busy);
    useEffect(() => {
        if (detail?.profile.id && identityVerified && focusedProfile.current !== detail.profile.id && reviewHeading.current) {
            reviewHeading.current.focus(); focusedProfile.current = detail.profile.id;
        }
    }, [detail?.profile.id, identityVerified]);
    useEffect(() => {
        // URL selection takes priority on entry; persist after initialization.
        if(!identityVerified)return;
        try { sessionStorage.setItem('eclipsay:interview-language',language); } catch { /* URL and component state remain usable. */ }
    },[language,identityVerified]);
    function ownerChanged(): never { throw new BackgroundClientError('账号已变化，旧账号材料不会写入当前账号，请重新选择档案。',409,'BACKGROUND_OWNER_CHANGED'); }
    async function backgroundRequest<T>(path: string, method = 'GET', body?: unknown, renewKey = false): Promise<T> {
        const expectedOwner = ownerRef.current, epoch = ownerEpoch.current;
        return backgroundClientRequest<T>(path,method,body,expectedOwner,{renewKey,environment:{isCurrent:()=>mounted.current && ownerRef.current===expectedOwner && ownerEpoch.current===epoch}});
    }
    function resetPrivateState() {
        setText(''); setFile(null); setFileProblem(false); setReadFileName(''); setJobFileName(''); setJobFileProblem(false); setDetail(null); setFields(emptyFields()); setProfiles([]); setJd(''); setIntentRole(''); setIntentIndustry(''); setDirty(false); setRecovery(null); setCacheWarning(''); setCanRestartInput(false);
    }
    function adopt(next: BackgroundDetail) {
        setDetail(next); setFields({education:next.profile.education,experiences:next.profile.experiences,skills:next.profile.skills}); setDirty(false);
        setReviewExpanded(next.profile.status !== 'confirmed');
        setProfiles(old=>[{id:next.profile.id,version:next.profile.version,status:next.profile.status,updated_at:next.profile.updated_at,label:profileDisplayName(next.profile)},...old.filter(item=>item.id!==next.profile.id)]);
    }
    async function labelledProfiles(list:ProfileSummary[]):Promise<ProfileSummary[]>{
        const labelled=await Promise.all(list.slice(0,12).map(async item=>{
            try{
                const saved=await backgroundRequest<BackgroundDetail>(`/${item.id}`);
                return {...item,label:profileDisplayName(saved.profile)};
            }catch{return item;}
        }));
        return [...labelled,...list.slice(labelled.length)];
    }
    async function synchronizeIdentity() {
        const serial = ++checkSerial.current;
        // Native file dialogs also change focus/visibility. Keep an already
        // verified form stable while refreshing identity in the background.
        if (!ownerRef.current) setIdentityVerified(false);
        try {
            const actual = await trainingOwner();
            if (!mounted.current || serial!==checkSerial.current) return;
            const switched = ownerRef.current!==null && ownerRef.current!==actual;
            if (switched || actual===null) {
                setIdentityVerified(false);
                clearBackgroundPreparationMaterial(sessionStorage); resetPrivateState(); loadedOwner.current=null;
                if(switched)setMessage('账号已变化，旧账号的临时材料已清除，请重新选择当前账号的档案。');
            } else if (loadedOwner.current===null) clearBackgroundPreparationMaterial(sessionStorage,actual||undefined);
            if (ownerRef.current!==actual) ownerEpoch.current++;
            ownerRef.current=actual; setOwner(actual);
            if (!actual) {setCacheReady(false);setIdentityVerified(true);return;}
            if (loadedOwner.current!==actual) {
                setCacheReady(false);
                const list = await backgroundRequest<ProfileSummary[]>('');
                if (!mounted.current || serial!==checkSerial.current) return;
                setProfiles(list);
                void labelledProfiles(list).then(labelled=>{
                    if(mounted.current&&serial===checkSerial.current)setProfiles(labelled);
                });
                const draft=readBackgroundPreparationDraft(sessionStorage,actual);
                if(draft){
                    if(new URLSearchParams(location.search).get('path')!=='general')setPath('resume');if(!new URLSearchParams(location.search).has('language'))setLanguage(draft.language);setText(draft.text);setJd(draft.jd);setIntentRole(draft.intentRole||'');setIntentIndustry(draft.intentIndustry||'');
                    if(draft.profileId){
                        let latest:BackgroundDetail|null=null;
                        try{latest=await backgroundRequest<BackgroundDetail>(`/${draft.profileId}`);}catch(e){if(!(e instanceof BackgroundClientError)||e.status!==404)throw e;}
                        if (!mounted.current || serial!==checkSerial.current) return;
                        const outcome=backgroundDraftRecovery(draft,latest?.profile||null);
                        if(latest)adopt(latest);
                        if(outcome==='restore'&&draft.fields){setFields(draft.fields);setDirty(true);setReviewExpanded(true);setMessage('已恢复本标签页的未保存编辑；仍需你保存并确认。文件内容不会暂存，上传需重新选择。');}
                        else if(outcome!=='restore'){setRecovery(draft);setMessage(outcome==='deleted'?'原档案已删除，暂存编辑未自动重建档案。可明确用作新草稿。':'档案已更新，暂存编辑未覆盖新版本。可查看并明确用作新草稿。');}
                    }else setMessage('已恢复本标签页的临时输入；文件需重新选择。');
                }
                loadedOwner.current=actual;setCacheReady(true);
            }
            if(mounted.current&&serial===checkSerial.current)setIdentityVerified(true);
        }catch(e){if(mounted.current&&serial===checkSerial.current){setIdentityVerified(false);setError(e instanceof Error?e.message:'暂时无法核对账号，已隐藏材料。请重新核对后继续。');}}
    }
    useEffect(()=>{
        mounted.current=true;const timer=setTimeout(()=>{setLanguage(new URLSearchParams(location.search).get('language')==='en'?'en':'zh');const selectedPath=new URLSearchParams(location.search).get('path');if(selectedPath==='resume'||selectedPath==='general')setPath(selectedPath);void synchronizeIdentity();},0);
        const focus=()=>{void synchronizeIdentity();};
        const visibility=()=>{if(document.visibilityState==='visible')void synchronizeIdentity();};
        window.addEventListener('focus',focus);document.addEventListener('visibilitychange',visibility);
        return()=>{mounted.current=false;clearTimeout(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',visibility);};
    // Identity synchronization intentionally reads refs; it must not restart on each keystroke.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    },[]);
    useEffect(()=>{
        if(!owner||!identityVerified||!cacheReady||recovery)return;
        const saved=writeBackgroundPreparationDraft(sessionStorage,owner,{profileId:detail?.profile.id||null,baseVersion:detail?.profile.version||null,fields:dirty?fields:null,text,jd,intentRole,intentIndustry,language});
        const timer=setTimeout(()=>setCacheWarning(saved?'':'浏览器暂存失败，当前编辑尚未丢失；离开或刷新前请先保存草稿。'),0);
        const expiry=setTimeout(()=>{clearBackgroundPreparationDraft(sessionStorage,owner);if(mounted.current&&ownerRef.current===owner)setCacheWarning('本标签页的临时缓存已到期，当前页面编辑仍保留；刷新或离开前请先保存草稿。');},BACKGROUND_DRAFT_TTL_MS);
        return ()=>{clearTimeout(timer);clearTimeout(expiry);};
    },[owner,identityVerified,cacheReady,recovery,detail,fields,dirty,text,jd,intentRole,intentIndustry,language]);
    async function run(task:()=>Promise<void>){
        if(lock.current)return;lock.current=true;setBusy(true);setError('');setMessage('');
        const operationOwner=ownerRef.current,operationEpoch=ownerEpoch.current;
        try{if(owner!==operationOwner)ownerChanged();await task();}catch(e){
            if(operationOwner!==ownerRef.current||operationEpoch!==ownerEpoch.current){await synchronizeIdentity();setError('账号已变化，旧操作的响应未写回当前页面。');return;}
            if(e instanceof BackgroundClientError&&e.code==='BACKGROUND_OWNER_CHANGED'){await synchronizeIdentity();setError(e.message);}
            else if(e instanceof BackgroundClientError&&e.status===404){setCanRestartInput(true);if(detail&&ownerRef.current){setRecovery({version:1,owner:ownerRef.current,expiresAt:Date.now()+20*60*1000,profileId:detail.profile.id,baseVersion:detail.profile.version,fields,text,jd,intentRole,intentIndustry,language});setDetail(null);setDirty(false);}setError('档案或原请求关联的记录已删除，未自动重建。可恢复暂存内容为新草稿，或重新选择现有档案。');}
            else{setError(e instanceof Error?e.message:'操作未完成，请保留编辑后重试。');}
        }finally{lock.current=false;if(mounted.current)setBusy(false);}
    }
    async function parse(renewKey=false){await run(async()=>{
        if(renewKey)setCanRestartInput(false);
        if(!ownerRef.current||!identityVerified)ownerChanged();
        if(dirty&&!window.confirm('当前核对编辑尚未保存，是否用新的输入替换？'))return;
        let body:unknown={text};if(file){const problem=interviewFileError(file);if(problem)throw new Error(problem);const form=new FormData();form.set('file',file);body=form;}
        const parsed=await backgroundRequest<BackgroundDetail>('/parse','POST',body,renewKey);
        const latest=await backgroundRequest<BackgroundDetail>(`/${parsed.profile.id}`);
        adopt(latest);setReadFileName(file?.name||'');setText('');setFile(null);setRecovery(null);setCanRestartInput(false);setMessage('简历已读取，请选择面试方向后开始。');
    });}
    function edit(group:keyof BackgroundFields,index:number,patch:Partial<BackgroundEntry>){setDirty(true);setFields(old=>({...old,[group]:old[group].map((entry,i)=>i===index?{...entry,...patch}:entry)}));}
    function deleteEntry(group:keyof BackgroundFields,index:number){setDirty(true);setFields(old=>({...old,[group]:old[group].filter((_,i)=>i!==index)}));}
    function addEntry(group:keyof BackgroundFields){setDirty(true);setFields(old=>({...old,[group]:[...old[group],{id:crypto.randomUUID(),text:'',personalAction:'',result:'',sourceIds:[crypto.randomUUID()],clarifications:[]}]}));}
    async function save(confirm:boolean){if(!detail)return;await run(async()=>{adopt(await backgroundRequest<BackgroundDetail>(`/${detail.profile.id}`,'PUT',{expectedVersion:detail.profile.version,confirm,fields}));setRecovery(null);setMessage(confirm?'档案已确认，可填写独立岗位要求后开始面试。':'草稿已保存，尚未确认。');});}
    async function chooseProfile(id:string){if(!id)return;if(dirty&&!window.confirm('当前核对编辑尚未保存，是否切换档案？'))return;await run(async()=>{adopt(await backgroundRequest<BackgroundDetail>(`/${id}`));setReadFileName('');setRecovery(null);setCanRestartInput(false);});}
    async function startPersonalized(confirmFirst=false){if(!detail)return;await run(async()=>{
        const {jobDescription,careerIntent}=interviewContextParts(jd,intentRole,intentIndustry);
        let currentDetail=detail;
        if(confirmFirst&&(dirty||detail.profile.status!=='confirmed')) {currentDetail=await backgroundRequest<BackgroundDetail>(`/${detail.profile.id}`,'PUT',{expectedVersion:detail.profile.version,confirm:true,fields});adopt(currentDetail);}
        else if(dirty||detail.profile.status!=='confirmed')throw new Error('请先保存并确认最新档案。');

        const expectedOwner=ownerRef.current,epoch=ownerEpoch.current;if(!expectedOwner||!identityVerified)ownerChanged();
        const question=await backgroundRequest<InterviewQuestion>(`/${currentDetail.profile.id}/question`,'POST',{expectedVersion:currentDetail.profile.version,jobDescription,careerIntent,language});
        if(await trainingOwner()!==expectedOwner||ownerRef.current!==expectedOwner||ownerEpoch.current!==epoch)ownerChanged();
        const identity=pendingBackgroundCreationIdentity(sessionStorage,expectedOwner,currentDetail.profile.id,currentDetail.profile.version,question.id);
        const snapshot={...createSession('defense',{mode:'defense',difficulty:'普通',question:question.question,language,generationSource:'ai'},language),...identity,careerIntent};
        snapshot.turns[0]={...snapshot.turns[0],questionId:question.id,evidenceRefs:question.sourceRefs,interviewFocus:question.focus};
        const created=await trainingRequest<TrainingDetail>('','POST',{snapshot,confirmedProfileId:currentDetail.profile.id,profileVersion:currentDetail.profile.version,jobDescription},`background-create:${currentDetail.profile.id}:${currentDetail.profile.version}:${question.id}`);
        if(await trainingOwner()!==expectedOwner||ownerRef.current!==expectedOwner||ownerEpoch.current!==epoch)ownerChanged();
        await activateTraining(created);finishBackgroundCreation(sessionStorage,expectedOwner,currentDetail.profile.id,currentDetail.profile.version,question.id);clearBackgroundPreparationDraft(sessionStorage,expectedOwner);router.push('/practice');
    });}
    async function readJobFile(selected: File | undefined){if(!selected)return;await run(async()=>{
        setJobFileReading(true);setJobFileProblem(false);try {
        const problem=interviewFileError(selected);if(problem)throw new Error(problem);
        const expectedOwner=ownerRef.current;if(!expectedOwner||!identityVerified)ownerChanged();
        const form=new FormData();form.set('file',selected);
        const response=await fetch('/api/interview-context',{method:'POST',headers:{'X-EclipSay-Owner':expectedOwner},body:form,signal:AbortSignal.timeout(30000)});
        const payload=await response.json() as {data?:{text?:string};error?:{message?:string}};
        if(await trainingOwner()!==expectedOwner||ownerRef.current!==expectedOwner)ownerChanged();
        if(!response.ok)throw new Error(payload.error?.message||'JD读取失败，请粘贴岗位描述。');
        if(typeof payload.data?.text!=='string')throw new Error('JD结果暂时无法读取，请保留文件后重试。');
        setJd(payload.data.text);setJobFileName(selected.name);setMessage('岗位JD已读取，请核对后开始面试。');
        } catch(failure) {
            setJobFileProblem(true);
            setMessage(jobFileFailureMessage(jd,jobFileName));
            throw failure;
        } finally {setJobFileReading(false);}
    });}
    async function startGeneral(){if((dirty||text.trim()||file)&&!window.confirm('离开背景准备并开始通用面试？当前未保存内容仅在本标签页暂存20分钟，文件需重新选择。'))return;await run(async()=>{const actualOwner=await trainingOwner();const generated=actualOwner?await requestGeneratedQuestion('defense',language,'普通').catch(()=>undefined):undefined;const snapshot=createSession('defense',generated||{mode:'defense',difficulty:'普通',language,question:language==='en'?'Describe a real learning or practice experience, focusing on your own contribution.':'请介绍一段真实的学习或实践经历，重点说明你自己做了什么。',generationSource:'local-pool'},language);if(!actualOwner)snapshot.followUpCount=2;saveSession(snapshot);router.push('/practice');});}
    async function removeProfile(){if(!detail)return;const removeHistory=window.confirm('是否同时删除使用此档案的训练历史？确定一并删除；取消则保留历史及当次背景快照。');if(!window.confirm(removeHistory?'确认删除档案及相关历史？':'确认只删除档案？当次历史快照仍保留。'))return;await run(async()=>{await backgroundRequest(`/${detail.profile.id}`,'DELETE',{expectedVersion:detail.profile.version,deleteRelatedHistory:removeHistory});if(ownerRef.current)clearBackgroundPreparationDraft(sessionStorage,ownerRef.current);setDetail(null);setReadFileName('');setFields(emptyFields());setDirty(false);setRecovery(null);const list=await backgroundRequest<ProfileSummary[]>('');const expectedOwner=ownerRef.current;setProfiles(list);void labelledProfiles(list).then(labelled=>{if(mounted.current&&ownerRef.current===expectedOwner)setProfiles(labelled);});setMessage('档案已删除。');});}
    function recoverAsNewInput(){if(!recovery?.fields)return;setText(backgroundDraftAsText(recovery.fields));setFile(null);setDetail(null);setFields(emptyFields());setDirty(false);setRecovery(null);setCanRestartInput(true);setMessage('暂存编辑已转为输入，尚未创建或覆盖档案。请明确点击读取新草稿。');}
    return <main className="ds-v1 product-page"><div className="product-container product-container--narrow"><header className="product-heading"><p className="section-kicker">模拟面试</p><h1>准备好，开始下一场面试</h1><p className="mt-3 text-sm leading-7 text-muted-foreground">上传简历，围绕你的经历练；或先不上传，练习通用技能。</p><details className="mt-4"><summary className="cursor-pointer text-sm">当前面试语言：{language==='en'?'English':'中文'} · 更改语言</summary><label className="mt-2 block text-sm">面试语言 <select aria-label="训练语言" className="rounded-lg border bg-background p-2" value={language} disabled={busy} onChange={e=>{const next=e.target.value==='en'?'en':'zh';setLanguage(next);const url=new URL(location.href);url.searchParams.set('language',next);window.history.replaceState(window.history.state,'',url);}}><option value="zh">中文</option><option value="en">English</option></select></label></details></header>
 <div className="mt-6 grid gap-3 sm:grid-cols-2"><button disabled={busy} aria-pressed={path==='resume'} onClick={()=>setPath('resume')} className="ds-choice p-5 text-left"><span className="block text-lg font-semibold">上传简历，针对性面试</span><span className="mt-2 block text-sm text-muted-foreground">根据确认背景和岗位方向选择追问；不计算岗位匹配分</span></button><button disabled={busy} aria-pressed={path==='general'} onClick={()=>setPath('general')} className="ds-choice p-5 text-left"><span className="block text-lg font-semibold">先不上传，通用技能面试</span><span className="mt-2 block text-sm text-muted-foreground">使用通用问题；不读取简历，也不引用具体岗位要求</span></button></div>
 {path==='general'?<section className="ds-card product-panel mt-5"><h2 className="text-xl font-semibold">通用技能面试</h2><p className="mt-2 text-sm leading-7 text-muted-foreground">{owner?'无需简历，6轮问答。请用真实的学习、项目或工作经历回答。':'游客体验3轮，包含追问和反馈；登录后可练完整6轮。请用真实经历回答，记录保存在本机浏览器。'}</p><Button disabled={busy} className="mt-5" onClick={()=>void startGeneral()}>开始通用技能面试</Button></section>:null}
 {cacheWarning&&identityVerified?<p role="alert" className="mt-4 text-sm">{cacheWarning}</p>:null}{error ? <p role="alert" className="mt-5 rounded border p-4 text-sm">{error} <span>个性化失败不会自动转为通用面试；上方可由你主动选择。</span></p> : null}{message ? <p role="status" className="product-notice product-notice--success mt-5">{message}</p> : null}
 <details open={!detail} hidden={path!=='resume'} className="ds-card product-panel mt-5"><summary className="cursor-pointer text-lg font-semibold">{detail?'更换简历或选择已有简历':'上传你的简历'}</summary><p className="mt-2 text-sm text-muted-foreground">没有正式简历也可以，写一段课程项目、实习或社团经历即可。</p>{!identityVerified ? <p className="mt-3 text-sm">正在核对当前账号，材料暂不显示。<Button variant="ghost" disabled={busy} onClick={()=>void synchronizeIdentity()}>重新核对账号</Button></p> : !owner ? <p className="mt-3 text-sm">请先<Link href={`/account?next=${encodeURIComponent(`/interview?path=resume&language=${language}`)}`} className="underline">登录账号</Link>，再输入并保存背景。</p> : null}
 {/* Keep the native input mounted while focus/visibility checks run: the system picker may return its change event during that check. A different owner remounts the form. */}
 <div key={owner || 'anonymous'} hidden={!identityVerified || !owner}>
 {profiles.length ? <label className="mt-4 block text-sm">已有档案 <select aria-label="选择已有档案" value={detail?.profile.id||""} disabled={busy} className="rounded border bg-background p-2" onChange={e => {void chooseProfile(e.target.value);}}><option value="">选择档案</option>{profiles.map((p) => <option key={p.id} value={p.id}>{p.label||'已有背景'} · {p.status === 'confirmed' ? '已确认' : '草稿'} · v{p.version}</option>)}</select></label> : null}
 <FileUpload inputRef={fileInput} title="上传简历" hint="PDF / DOCX，最大 5MB。请先移除不必要的个人信息。" aria-label="上传简历" accept=".pdf,.docx" disabled={busy} pending={busy && !!file} pendingLabel="正在读取简历…" selectedLabel="文件已选择，点击下方按钮读取" fileName={file?.name} error={fileProblem} onChange={e => {const selected=e.target.files?.[0];setMessage('');setError('');if(!selected)return;const problem=interviewFileError(selected);setFileProblem(!!problem);if(problem){setFile(null);e.target.value='';setError(problem);return;}setFile(selected);}}/><details className="mt-4"><summary className="cursor-pointer text-sm text-primary">没有文件？粘贴简历文字</summary><label className="mt-5 block text-sm font-medium">粘贴简历文本<textarea aria-label="简历文本" value={text} disabled={busy} onChange={e => { setText(e.target.value); setFile(null); setFileProblem(false); }} className="mt-2 min-h-36 w-full rounded border bg-background p-3 text-sm" placeholder="例如：我在课程项目中负责访谈同学、梳理借阅流程并设计原型。演示后发现提示不清晰，我修改文案并请同学重新操作。项目尚未上线。请勿粘贴联系方式。"/></label></details><p role="status" className="mt-2 text-sm">{file ? '本次读取文件内容；取消后可使用粘贴文字。' : text.trim()?'将读取你粘贴的简历文字。':'支持PDF、DOCX，也可以粘贴简历文字。'}</p>{file?<Button variant="ghost" disabled={busy} onClick={()=>{setFile(null);setFileProblem(false);if(fileInput.current)fileInput.current.value='';}}>取消文件，使用文本</Button>:null}<details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer">文件要求与隐私说明</summary><p className="mt-3 text-xs leading-6 text-muted-foreground">文件不超过 5MB，PDF 不超过 20 页，文字不超过 20000 字符。不支持扫描件、加密文档或无法可靠读取的复杂排版。姓名和联系方式会在保存前移除；请继续核对解析结果。单段最多 3000 字符，过长请换行分段。编辑仅暂存在当前标签页20分钟，账号切换会清除。原文件不暂存，刷新后需重新选择。</p></details><Button className="mt-4" disabled={busy || (!file && !text.trim())} onClick={() => void parse()}>继续，选择面试方向</Button>{canRestartInput?<Button variant="outline" className="ml-3 mt-4" disabled={busy||(!file&&!text.trim())} onClick={()=>void parse(true)}>明确读取为新草稿</Button>:null}
 </div></details>
 {path==='resume'&&identityVerified&&owner&&recovery?<section className="mt-6 rounded border p-4"><h2 className="font-semibold">暂存编辑未覆盖当前档案</h2><p className="mt-2 text-sm">原档案已变化或删除。可把暂存编辑明确作为新输入，或丢弃它并使用当前档案。</p><details className="mt-3 text-sm"><summary>查看暂存编辑</summary>{recovery.fields?Object.values(recovery.fields).flat().map(entry=><p key={entry.id} className="mt-2 whitespace-pre-wrap">{entry.text} {entry.personalAction} {entry.result}</p>):null}</details><Button variant="outline" className="mt-3" disabled={busy||!recovery.fields} onClick={recoverAsNewInput}>作为新草稿输入</Button><Button variant="ghost" disabled={busy} onClick={()=>setRecovery(null)}>丢弃暂存编辑</Button></section>:null}
 {path==='resume' && identityVerified && owner && detail ? (
   <section className="ds-card product-panel mt-6">
     <h2 ref={reviewHeading} tabIndex={-1} className="text-lg font-semibold">简历已读取 · {dirty ? '有未保存修改' : detail.profile.status === 'confirmed' ? '已确认' : '草稿'}</h2>
     {readFileName ? <p className="mt-2 break-words text-sm text-muted-foreground">已读取文件：{readFileName}</p> : null}
     <p className="mt-2 text-sm leading-7 text-muted-foreground">先看摘要是否像你的真实经历；需要修改时再展开具体项目。</p>
     <BackgroundProfileReview
       fields={fields}
       sources={detail.sources}
       dirty={dirty}
       busy={busy}
       expanded={reviewExpanded}
       onToggle={()=>setReviewExpanded(value=>!value)}
       onEdit={edit}
       onDelete={deleteEntry}
       onAdd={addEntry}
       onSaveDraft={() => void save(false)}
       onConfirm={() => void save(true)}
       onDeleteProfile={() => void removeProfile()}
     />
 <h3 className="mt-6 text-lg font-semibold">你想面试什么岗位？</h3>
 <p className="mt-2 text-sm text-muted-foreground">有真实JD就上传或粘贴；暂时没有，填写意向岗位或行业也可以。</p>
 <FileUpload
   title="上传岗位 JD"
   hint="PDF / DOCX，最大 5MB；也可直接在下方粘贴岗位描述。"
   aria-label="上传岗位JD"
   accept=".pdf,.docx"
   disabled={busy}
   pending={jobFileReading}
   pendingLabel="正在读取岗位描述…"
   fileName={jobFileName}
   error={jobFileProblem}
   errorLabel={jd.trim()?"本次文件未读取；下方仍使用当前已有的岗位描述":"本次文件未读取，当前没有可用的岗位描述"}
   success={!!jobFileName && !jobFileReading && !jobFileProblem}
   successLabel="已读取到下方岗位描述，请核对内容"
   onChange={event=>{void readJobFile(event.target.files?.[0]);event.target.value='';}}
 />
 <label className="mt-4 block text-sm font-semibold">真实岗位JD（上传后可修改，也可直接粘贴）
   <textarea aria-label="岗位描述" value={jd} onChange={event=>{setJd(event.target.value);setJobFileName('');}} maxLength={8000} disabled={busy} className="mt-2 min-h-28 w-full rounded border bg-background p-3 font-normal" placeholder="粘贴真实岗位职责和能力要求；这些要求不会被当作你已有的经历。"/>
 </label>
 {!jd.trim()?<div className="mt-4 grid gap-4 sm:grid-cols-2">
   <label className="text-sm">意向岗位<input aria-label="意向岗位" maxLength={80} value={intentRole} onChange={event=>setIntentRole(event.target.value)} disabled={busy} placeholder="例如：产品助理" className="mt-2 w-full rounded-lg border bg-background p-3"/></label>
   <label className="text-sm">意向行业<input aria-label="意向行业" maxLength={80} value={intentIndustry} onChange={event=>setIntentIndustry(event.target.value)} disabled={busy} placeholder="例如：教育科技" className="mt-2 w-full rounded-lg border bg-background p-3"/></label>
 </div>:<p className="mt-2 text-xs leading-6 text-muted-foreground">当前以这份真实JD为主；意向岗位/行业不会与真实雇主要求混用。</p>}
 <p className="mt-4 text-xs leading-6 text-muted-foreground">至少填写真实JD、意向岗位或意向行业之一。开始即确认本次简历内容；岗位信息只用于提问方向，不代表已有经历。</p>
 <Button className="mt-4 h-auto min-h-11 w-full whitespace-normal" disabled={busy||(!jd.trim()&&!intentRole.trim()&&!intentIndustry.trim())} onClick={()=>void startPersonalized(true)}>{busy?'请稍候…':'确认简历和方向，开始面试'}</Button>
 </section>
 ) : null}
 {busy ? <p role="status" className="mt-5 text-sm">正在处理，请稍候…</p> : null}
</div></main>;
}
