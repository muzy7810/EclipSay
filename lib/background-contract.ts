import { z } from 'zod';
import type { PracticeSession } from './practice-session';
export const BACKGROUND_ENTRY_TEXT_LIMIT = 3000;
export const BACKGROUND_DETAIL_TEXT_LIMIT = 2000;
/** Keep every answer accepted by the UI safely inside the ordinary scoring
 * envelope (6 questions x 1,000 characters + 6 answers x 2,000 characters). */
export const INTERVIEW_ANSWER_TEXT_LIMIT = 2000;
export const INTERVIEW_ANSWER_TOTAL_LIMIT = 12000;
export const BACKGROUND_ANSWER_TEXT_LIMIT = INTERVIEW_ANSWER_TEXT_LIMIT;
export const BACKGROUND_ANSWER_TOTAL_LIMIT = INTERVIEW_ANSWER_TOTAL_LIMIT;
export const backgroundEntrySchema = z.object({ id: z.string().uuid(), text: z.string().trim().min(1).max(BACKGROUND_ENTRY_TEXT_LIMIT), personalAction: z.string().max(BACKGROUND_DETAIL_TEXT_LIMIT).default(''), result: z.string().max(BACKGROUND_DETAIL_TEXT_LIMIT).default(''), sourceIds: z.array(z.string().uuid()).min(1).max(20), clarifications: z.array(z.string().max(300)).max(10).default([]) }).strict();
export type BackgroundEntry = z.infer<typeof backgroundEntrySchema>;
export const backgroundFieldsSchema = z.object({ education: z.array(backgroundEntrySchema).max(50), experiences: z.array(backgroundEntrySchema).max(50), skills: z.array(backgroundEntrySchema).max(50) }).strict();
export type BackgroundFields = z.infer<typeof backgroundFieldsSchema>;
export type BackgroundSource = {
    id: string;
    text: string;
    source_kind: 'uploaded' | 'pasted' | 'user_edited';
};
export type BackgroundProfile = BackgroundFields & {
    id: string;
    version: number;
    status: 'draft' | 'confirmed';
    created_at: string;
    updated_at: string;
};
export type BackgroundDetail = {
    profile: BackgroundProfile;
    sources: BackgroundSource[];
};
export type BackgroundSnapshot = BackgroundFields & {
    profileId: string;
    profileVersion: number;
    sources: BackgroundSource[];
};
export const INTERVIEW_FOCUS = ['overview', 'action', 'result', 'challenge', 'tradeoff', 'learning', 'clarification'] as const;
export type InterviewFocus = typeof INTERVIEW_FOCUS[number];
export type InterviewQuestion = {
    id: string;
    question: string;
    sourceRefs: string[];
    focus: InterviewFocus;
    turnIndex: number;
    targetId?: InterviewTargetId;
};

/** Internal routing metadata stored with a generated question. It preserves
 * exact target recovery when natural questions no longer end in a template. */
export const INTERVIEW_TARGET_REF_PREFIX = 'question-target:';
export function interviewTargetRef(targetId: InterviewTargetId): string {
    return `${INTERVIEW_TARGET_REF_PREFIX}${targetId}`;
}
export function interviewTargetIdFromRefs(refs: readonly string[]): InterviewTargetId | null {
    const marker = refs.find(ref => ref.startsWith(INTERVIEW_TARGET_REF_PREFIX));
    const targetId = marker?.slice(INTERVIEW_TARGET_REF_PREFIX.length);
    return INTERVIEW_TARGET_CATALOG.some(target => target.id === targetId) ? targetId as InterviewTargetId : null;
}
export function publicInterviewEvidenceRefs(refs: readonly string[]): string[] {
    return refs.filter(ref => !ref.startsWith(INTERVIEW_TARGET_REF_PREFIX));
}

/** Content identity, not file metadata: equal name/size/mtime can contain
 * different material. Only the digest, never the file bytes, is persisted. */
export async function backgroundPayloadFingerprint(path: string, method: string, body?: unknown): Promise<string> {
    async function sha256(bytes: Uint8Array): Promise<string> {
        const copy = new Uint8Array(bytes);
        return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', copy)), value => value.toString(16).padStart(2, '0')).join('');
    }
    let payload: unknown;
    if (body instanceof FormData) {
        const parts: Array<Record<string, string | number>> = [];
        for (const [field, value] of body.entries()) {
            if (value instanceof File) {
                parts.push({field, name: value.name, type: value.type, size: value.size, digest: await sha256(new Uint8Array(await value.arrayBuffer()))});
            } else parts.push({field, value});
        }
        payload = parts;
    } else payload = body ?? null;
    return sha256(new TextEncoder().encode(JSON.stringify({path, method, payload})));
}

/** Finite information goals. Models choose one tuple, never write question text. */
export const INTERVIEW_TARGET_CATALOG = [
    {id:'overview_context',focus:'overview',opening:true,goal:'A truthful task and the candidate personal responsibility, once at the opening.',zh:'能介绍一下你在这段经历中主要做了什么，以及其中一项比较有代表性的任务吗',en:'Could you walk me through what you did in this experience and one task that best represents your work'},
    {id:'action_selection',focus:'action',opening:false,goal:'The criterion used to select people, records or materials just mentioned; not a repeat of the activity list.',zh:'你当时选了这些访谈对象或资料，主要依据哪一条标准',en:'What criterion did you use when choosing the people or materials you just mentioned'},
    {id:'action_decision',focus:'action',opening:false,goal:'One concrete observation behind the action just described, unless its reason has already been supplied.',zh:'做这个决定时，你最直接的依据是什么',en:'What did you observe that most directly led to that decision'},
    {id:'action_control',focus:'action',opening:false,goal:'How the described test or observation kept its execution conditions consistent.',zh:'验证时，你怎样确保不同次测试的条件可比',en:'How did you keep the conditions comparable across the tests'},
    {id:'result_record',focus:'result',opening:false,goal:'An existing record that can support the stated judgment; no invented metrics.',zh:'你手头有哪些现成记录能支持刚才提到的结果；如果没有，也可以直接说明',en:'What existing record, if any, supports the result you mentioned, and what should I understand if there is none'},
    {id:'result_limit',focus:'result',opening:false,goal:'A conclusion that cannot be inferred from the evidence just described.',zh:'从你目前掌握的证据看，哪项结论还不能直接下',en:'Based on the evidence you have, what conclusion cannot yet be drawn'},
    {id:'tradeoff_alternative',focus:'tradeoff',opening:false,goal:'A real alternative that was rejected, not a hypothetical decision presented as fact.',zh:'你当时还考虑过哪些别的做法，最后为什么没有采用；如果未比较过也可以如实说',en:'Which other approach did you consider, and why did you not choose it; if you did not compare alternatives, say so'},
    {id:'tradeoff_criterion',focus:'tradeoff',opening:false,goal:'One criterion that determined a described actual trade-off, unless already explained.',zh:'这次取舍里，真正决定选择的是哪条标准',en:'Which criterion ultimately determined that trade-off'},
    {id:'challenge_response',focus:'challenge',opening:false,goal:'The handling of an actual difficulty just raised whose handling has not been explained.',zh:'刚才提到这个困难时，你实际是怎么处理的',en:'How did you actually handle the difficulty you just mentioned'},
    {id:'learning_next_check',focus:'learning',opening:false,goal:'Explicitly hypothetical: one next check of the latest judgment, not a claim that more research occurred.',zh:'如果再验证一次，你会优先看哪一项证据',en:'If you tested this again, which piece of evidence would you check first'},
    {id:'learning_counterevidence',focus:'learning',opening:false,goal:'Explicitly hypothetical: an observation that would challenge the latest judgment.',zh:'什么相反的结果会让你重新考虑刚才的判断',en:'What contrary result would make you reconsider that judgment'},
    {id:'learning_transfer',focus:'learning',opening:false,goal:'Explicitly hypothetical: one adjustment needed before reusing the described approach in a stricter real-world setting.',zh:'把这次做法搬到更严格的实际场景，你会先改哪一步',en:'If you applied this approach in a stricter real-world setting, what would you change first'},
    {id:'learning_missing_evidence',focus:'learning',opening:false,goal:'Explicitly hypothetical: one currently missing evidence item that would most directly test the latest judgment.',zh:'如果只能补一项证据，你最想补什么来检验这个判断',en:'If you could add only one piece of evidence to test that judgment, what would you add'},
    {id:'learning_priority',focus:'learning',opening:false,goal:'One hypothetical priority when resuming the confirmed work.',zh:'如果现在继续做这项工作，你会优先处理什么',en:'If you resumed this work now, what would you prioritize first'},
    {id:'clarification_scope',focus:'clarification',opening:false,goal:'Only an explicitly unresolved responsibility or fact uncertainty; never an already corrected statement or a missing date by default.',zh:'关于你刚才提到、目前还没确认的责任或事实，哪份材料能帮你核对',en:'What material could help clarify the responsibility or fact that is still unconfirmed'},
] as const satisfies ReadonlyArray<{id:string;focus:InterviewFocus;opening:boolean;goal:string;zh:string;en:string}>;
export type InterviewTargetId = typeof INTERVIEW_TARGET_CATALOG[number]['id'];

export type CareerIntent = { role:string; industry:string };
export type InterviewCompletionReason = 'material_exhausted';

const openingQuestionVariants = {
    project: {
        zh:'能介绍一下这个项目里你主要负责什么，以及其中一项比较有代表性的任务吗',
        en:'Could you walk me through your main responsibilities in this project and one task that best represents your work',
    },
    learning: {
        zh:'能介绍一下这段学习经历里你主要学了什么，以及哪项任务或成果最能体现你的理解吗',
        en:'Could you tell me what you mainly studied and which task or result best demonstrates your understanding',
    },
} as const;

export function interviewOpeningQuestion(text:string,language:'zh'|'en'):string {
    const practice=/项目|实习|工作|社团|实践|课程作业|project|intern|work|club|practice|assignment/i.test(text);
    const learning=/本科|大学|学院|硕士|学士|课程|学习|学过|技能|degree|university|college|course|learned|studied|skill/i.test(text);
    const variant=practice?openingQuestionVariants.project:learning?openingQuestionVariants.learning:null;
    return variant?variant[language]:INTERVIEW_TARGET_CATALOG[0][language];
}
export function interviewOpeningVariants(language:'zh'|'en'):string[] {
    return [INTERVIEW_TARGET_CATALOG[0][language],openingQuestionVariants.project[language],openingQuestionVariants.learning[language]];
}

export function interviewAnswerLimitIssue(answers:Array<{answer?:string}>,currentAnswer:string,language:'zh'|'en'):string|null {
    const current=currentAnswer.trim().length;
    if(current>INTERVIEW_ANSWER_TEXT_LIMIT){
        return language==='en'
            ? `This answer is ${current.toLocaleString()} characters. The limit is ${INTERVIEW_ANSWER_TEXT_LIMIT.toLocaleString()} per answer so the full interview can be scored. Shorten it before confirming; nothing has been cut or saved.`
            : `本轮回答为 ${current.toLocaleString()} 字，单轮上限为 ${INTERVIEW_ANSWER_TEXT_LIMIT.toLocaleString()} 字，以保证整场面试可以评分。请先精简；系统没有截断或保存这段回答。`;
    }
    const total=answers.reduce((sum,answer)=>sum+(answer.answer?.trim().length??0),0)+current;
    if(total>INTERVIEW_ANSWER_TOTAL_LIMIT){
        return language==='en'
            ? `The confirmed answers would total ${total.toLocaleString()} characters. The limit is ${INTERVIEW_ANSWER_TOTAL_LIMIT.toLocaleString()} for one interview. Shorten this answer before confirming; existing answers have not been changed.`
            : `加上本轮后，已确认回答将达到 ${total.toLocaleString()} 字，整场上限为 ${INTERVIEW_ANSWER_TOTAL_LIMIT.toLocaleString()} 字。请先精简本轮；已有回答没有被截断或删除。`;
    }
    return null;
}

export function completedInterviewRounds(session:Pick<PracticeSession,'turns'>):number {
    return session.turns.filter(turn=>Boolean(turn.answer?.trim())).length;
}

export function plannedInterviewRounds(session:Pick<PracticeSession,'followUpCount'|'plannedFollowUpCount'>):number {
    return (session.plannedFollowUpCount??session.followUpCount)+1;
}

export function materialExhaustedInterview(session:PracticeSession):PracticeSession {
    const completed=completedInterviewRounds(session);
    if(completed<1)throw new Error('At least one confirmed answer is required before an interview can end early.');
    const planned=plannedInterviewRounds(session);
    if(completed>=planned)return {...session,stage:'complete'};
    return {
        ...session,
        stage:'complete',
        followUpCount:completed-1,
        plannedFollowUpCount:planned-1,
        completionReason:'material_exhausted',
    };
}

export function interviewCompletionNotice(session:PracticeSession,language:'zh'|'en'):string|null {
    if(session.completionReason!=='material_exhausted')return null;
    const completed=completedInterviewRounds(session);
    const planned=plannedInterviewRounds(session);
    return language==='en'
        ? `The interview ended after ${completed} of ${planned} rounds because the confirmed material had no further suitable, unanswered questions. Feedback is based on all ${completed} completed rounds.`
        : `已完成 ${completed} / ${planned} 轮，当前确认材料中暂时没有更多适合追问的问题。反馈基于实际完成的 ${completed} 轮完整问答。`;
}

export function canScoreCompletedInterview(session:PracticeSession):boolean {
    return session.stage==='complete'
        && session.turns.length>0
        && session.turns.every(turn=>Boolean(turn.answer?.trim()))
        && (session.completionReason==='material_exhausted'
            ? completedInterviewRounds(session)===session.turns.length
            : session.turns.length===session.followUpCount+1);
}

/** Display the actual ask first while retaining the full stored evidence context. */
export function presentInterviewQuestion(question:string):{question:string;context:string} {
    const hasLegacyContext=(prefix:string)=>/我指的是|针对你确认|结合你刚才的回答|岗位要求提到|I am referring|Regarding|Building on|role requirement/i.test(prefix);
    for(const suffix of interviewOpeningVariants('zh').map(value=>value+'？').concat(interviewOpeningVariants('en').map(value=>value+'?'))){
        const prefix=question.endsWith(suffix)?question.slice(0,-suffix.length).replace(/[，,。\s]+$/,''):'';
        if(prefix&&hasLegacyContext(prefix))return {question:suffix,context:prefix};
    }
    for(const target of INTERVIEW_TARGET_CATALOG){
        for(const suffix of [target.zh+'？',target.en+'?']){
            const prefix=question.endsWith(suffix)?question.slice(0,-suffix.length).replace(/[，,\s]+$/,''):'';
            if(prefix&&hasLegacyContext(prefix))return {question:suffix,context:prefix};
        }
    }
    const terminal=question.match(/([^。！？!?\n]+[？?])$/)?.[1]?.trim();
    const legacyPrefix=terminal?question.slice(0,-terminal.length):'';
    if(terminal&&terminal.length>=6&&hasLegacyContext(legacyPrefix)){
        return {question:terminal,context:legacyPrefix.replace(/[，,\s]+$/,'')};
    }
    return {question,context:''};
}
export type InterviewTargetCandidate = {
    sourceId:string;rootExperienceId:string;focus:InterviewFocus;targetId:InterviewTargetId;goal:string;question:string;
};
export type InterviewPlanState = {rootExperienceId:string;usedTargets:InterviewTargetId[];legacy:boolean;latestAnswerId:string;visitedRoots?:string[]};
