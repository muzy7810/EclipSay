import { randomUUID } from 'node:crypto';
import { AuthError } from '@/lib/server/auth/cloudbase';
import { BACKGROUND_ENTRY_TEXT_LIMIT, BACKGROUND_DETAIL_TEXT_LIMIT, INTERVIEW_TARGET_CATALOG, interviewOpeningQuestion, interviewOpeningVariants, interviewTargetIdFromRefs, publicInterviewEvidenceRefs } from '@/lib/background-contract';
import type { BackgroundFields, BackgroundSource, BackgroundEntry, InterviewFocus, BackgroundSnapshot, InterviewTargetId, InterviewPlanState } from '@/lib/background-contract';
export function backgroundError(status: number, code: string, message: string): never { throw new AuthError(status, code, message, false); }
// The document is untrusted data. Drop identifier-bearing lines and redact
// inline identifiers before storage, model input, or UI evidence presentation.
export function redactResumeText(input: string, context: 'resume' | 'job' | 'material' = 'resume'): string {
    // A short job title is not a resume name header. Preserve known role/skill
    // vocabulary only in the job context; explicit identifiers are always removed.
    const jobVocabulary = /产品|助理|经理|岗位|运营|设计|工程|研究|数据|分析|开发|测试|营销|销售|客服|教师|实习|顾问|编辑|内容|算法|编程|运维|增长|商业|用户|管理|财务|会计|人事|招聘|法务|采购|物流|软件|安全|项目|Python|Java|SQL|Excel|Figma|(?:product|assistant|manager|intern|research|analyst|analysis|data|design|engineer|developer|marketing|sales|support|tester|QA|operations|programming|finance|accounting|recruiter)/i;
    const isQualifier = (line: string) => /^(?:(?:未曾|并未|从未|并非|不是|没有|未|不)(?:主导|负责|参与|开发|编写|完成|独立|领导|实习|上线|发布|全部|个人|只有|全职|兼职)|不是我|并非我|非本人|非独立|非主导|非事实|不属实|未验证|未上线|仅测试|仅演示)/.test(line.trim()) || /^(?:not|no|never|did\s+not|didn['’]t|is\s+not|was\s+not)\b/i.test(line.trim());
    const isJobLine = (line: string) => ((context === 'job' || context === 'material') && jobVocabulary.test(line)) || isQualifier(line);
    const normalized = input.replace(/\r\n?/g, '\n')
        // PDF text runs may put contact details and section headings on one line.
        // Restore explicit section boundaries before removing identifier lines.
        .replace(/[ \t]+(?=(?:教育背景|教育经历|项目经历|工作经历|实习经历|专业技能|个人技能|Education|Work Experience|Projects|Technical Skills)\s*[:：])/gi, '\n')
        .replace(/^\s*(?:[\u4e00-\u9fff]{2,4}|[A-Z][a-z]+(?:[ -][A-Z][a-z]+){1,3})\s*[|｜;；](?=[^\n]*(?:\d{5}|@|电话|手机|phone|email))[^\n]*(?:\n|$)/i, '')
        .replace(/(?:^|[;；\n])\s*(?:姓名|名字|name|联系人)\s*[:：]\s*[^;；\n]+/gi, '')
        .replace(/(?:^|[;；\n])\s*(?:联系方式|联系地址|住址|家庭住址|身份证|出生日期|性别|年龄|籍贯|民族|政治面貌|婚姻|address|contact|wechat|linkedin|github)\s*[:：][^;；\n]+/gi, '');
    let skillsSection = false;
    let formalSection = false;
    return normalized.split('\n')
        .filter(line => {
            if (/^\s*(?:技能|专业技能|个人技能|skills|technical skills|certifications)\s*[:：]?\s*$/i.test(line)) skillsSection = true;
            else if (/^\s*(?:教育背景|教育经历|教育|工作经历|项目经历|实习经历|实践经历|项目|经历|education|experience|projects?|internships?)\s*[:：]?\s*$/i.test(line)) skillsSection = false;
            if (/^\s*(?:技能|专业技能|个人技能|skills|technical skills|certifications|教育背景|教育经历|教育|工作经历|项目经历|实习经历|实践经历|项目|经历|education|experience|projects?|internships?)\s*[:：]?\s*$/i.test(line)) formalSection = true;
            const knownSkill = context === 'resume' && skillsSection && jobVocabulary.test(line);
            return !/^\s*[\u4e00-\u9fff]{2,4}\s*$/.test(line) || formalSection || /教育|经历|技能|成果|项目|实习|工作|竞赛|荣誉|证书|简介|实践|活动|学习|求职/.test(line) || isJobLine(line) || knownSkill;
        })
        .filter((line, index) => index !== 0 || !/^\s*[A-Z][a-z]+(?:[ -][A-Z][a-z]+){1,3}\s*$/.test(line) || isJobLine(line))
        .join('\n').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[邮箱已移除]')
        .replace(/(?:\+?86[-\s]?)?1[3-9]\d(?:[-\s]?\d){8}/g, '[电话已移除]')
        .replace(/(?:\+\d{1,3}[ -]?)?\(?\d{3,4}\)?[- ]\d{3,4}[- ]\d{4}/g, '[电话已移除]')
        .replace(/\b\d{17}[\dXx]\b/g, '[证件号已移除]')
        .replace(/(?:我叫|我的名字是|姓名\s*[:：]?|name\s*[:：])\s*[\u4e00-\u9fffA-Za-z· ]{2,30}(?=[，,。;；\n]|$)/gi, '[姓名已移除]')
        .replace(/https?:\/\/[^\s<>]+/gi, '[个人链接已移除]').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
}
export function validateResumeText(raw: string): string {
    if (!raw.trim())
        backgroundError(422, 'RESUME_EMPTY', '没有读取到文字。请粘贴文本或选择文本型 PDF / DOCX。');
    if (Array.from(raw).length > 20000)
        backgroundError(413, 'RESUME_TEXT_LIMIT', '文字超过 20000 字符，请删减后重新提交。');
    const bad = (raw.match(/[\uFFFD\uE000-\uF8FF]/g) || []).length;
    const visible = raw.replace(/\s/g, '');
    if (bad > Math.max(2, visible.length * .01) || !/[\p{L}\p{N}]/u.test(raw))
        backgroundError(422, 'RESUME_ENCODING', '文字编码无法可靠读取，请修正后粘贴文本。');
    const clean = redactResumeText(raw);
    if (clean.replace(/\s/g, '').length < 8)
        backgroundError(422, 'RESUME_EMPTY', '移除姓名和联系方式后缺少可用于面试的内容，请补充教育、项目或技能。');
    return clean;
}
export function hasBusinessContent(line: string): boolean {
    const remaining = line.replace(/\[(?:邮箱|电话|证件号|姓名|个人链接)已移除\]/g, '')
        .replace(/(?:联系方式|电子邮箱|邮箱|电话|手机|姓名|e-?mail|phone|mobile|name)\s*[:：]?/gi, '')
        .replace(/[\s;；:：,，.。|｜\[\]()（）-]/g, '');
    return /[\p{L}\p{N}]/u.test(remaining);
}

type ResumeGroup = {
    category: keyof BackgroundFields;
    lines: string[];
};

function displayLine(line: string): string {
    return line.replace(/^\s*(?:[-–—•·*]+|\d+[.)、])\s*/, '').trim();
}

function lineKey(line: string): string {
    return displayLine(line).replace(/[\s\u3000;；,，。.!！?？:：|｜\-–—]/g, '').toLowerCase();
}

function sectionHeading(line: string): { category: keyof BackgroundFields; remainder: string; hardBoundary: boolean } | null {
    const value=line.trim();
    if(/^(?:教育背景|教育经历|education|academic background)\s*[:：]?$/i.test(value))return {category:'education',remainder:'',hardBoundary:true};
    if(/^(?:技能|专业技能|个人技能|skills|technical skills|certifications)\s*[:：]?$/i.test(value))return {category:'skills',remainder:'',hardBoundary:true};
    if(/^(?:工作经历|项目经历|实习经历|实践经历|projects?|work experience|internships?)\s*[:：]?$/i.test(value))return {category:'experiences',remainder:'',hardBoundary:true};
    if(/^(?:项目|经历|experience)\s*$/i.test(value))return {category:'experiences',remainder:'',hardBoundary:true};
    const inline=value.match(/^(教育背景|教育经历|教育|工作经历|项目经历|实习经历|实践经历|专业技能|个人技能|技能|education|academic background|projects?|work experience|internships?|skills|technical skills|certifications)\s*[:：]\s*(.+)$/i);
    if(!inline)return null;
    const label=inline[1];
    const category=/教育|education|academic/i.test(label)?'education':/技能|skills|certifications/i.test(label)?'skills':'experiences';
    return {category,remainder:inline[2].trim(),hardBoundary:true};
}

function beginsNewExperience(line: string, active: ResumeGroup | null): boolean {
    if(!active||active.category!=='experiences')return true;
    const value=displayLine(line);
    if(/^\s*(?:[-–—•·*]+|\d+[.)、])/.test(line))return false;
    if(/^(?:项目(?:名称|[一二三四五六七八九十\d]+)?|课程项目|个人项目|实践项目|工作经历|实习经历|project|internship|work experience)\s*[:：]/i.test(value))return true;
    if(active.lines.length<2)return false;
    if(/^(?:19|20)\d{2}[\s./年-]/.test(value))return true;
    return value.length<=48
        && !/[。.!！?？;；]/.test(value)
        && /项目|平台|系统|应用|网站|工具|产品|小程序|实习|工作|研究|实践|活动|社团|project|platform|system|application|website|tool|product|internship|research/i.test(value)
        && !/(?:我|本人|负责|主导|参与|协助|设计|开发|编写|整理|测试|完成|组织|分析|观察|访谈|优化|维护|\bI\s+|\bresponsible\b|\bdesigned\b|\bbuilt\b|\btested\b)/i.test(value);
}

function beginsNewEducation(line: string, active: ResumeGroup | null): boolean {
    if(!active||active.category!=='education')return true;
    const value=displayLine(line);
    return active.lines.length>=2
        && /本科|硕士|博士|学士|大学|学院|学校|degree|university|college|bachelor|master|phd/i.test(value)
        && !/课程|成绩|绩点|coursework|gpa/i.test(value);
}

function groupResumeLines(chunks:string[]): ResumeGroup[] {
    const groups:ResumeGroup[]=[];
    let active:ResumeGroup|null=null;
    let category:keyof BackgroundFields='experiences';
    let categoryExplicit=false;
    const append=(groupCategory:keyof BackgroundFields,line:string,forceNew=false)=>{
        if(!active||active.category!==groupCategory||forceNew){
            active={category:groupCategory,lines:[]};
            groups.push(active);
        }
        if(line.trim())active.lines.push(line.trim());
    };
    for(const chunk of chunks){
        const heading=sectionHeading(chunk);
        if(heading){
            category=heading.category;
            categoryExplicit=true;
            if(heading.hardBoundary)active=null;
            if(heading.remainder)append(category,heading.remainder,true);
            continue;
        }
        const selected:keyof BackgroundFields=categoryExplicit?category:/大学|学院|本科|硕士|学士|university|bachelor|master|degree/i.test(chunk)?'education':category;
        if(!categoryExplicit)category=selected;
        const forceNew=selected==='experiences'?beginsNewExperience(chunk,active):selected==='education'?beginsNewEducation(chunk,active):true;
        append(selected,chunk,forceNew);
    }
    return groups.filter(group=>group.lines.some(line=>hasBusinessContent(line)));
}

const personalActionPattern=/(?:^|[:：]\s*)(?:(?:我|本人)(?:仅|只|主要|独立)?(?:参与|协助|负责|设计|编写|制作|整理|维护|测试|组织|完成|访谈|分析|实现|研究|标记|开发|优化|验证|记录|观察|邀请|招募|沟通|汇总|搭建|调研|策划|推进|输出)|(?:仅|只|主要|独立)?(?:负责|设计|编写|制作|整理|维护|测试|组织|完成|分析|实现|研究|标记|开发|优化|验证|记录|访谈|观察|邀请|招募|沟通|汇总|搭建|调研|策划|推进|输出)|\bI\s+(?:wrote|designed|built|maintained|organized|implemented|analy[sz]ed|interviewed|coded|cleaned|documented|created|prepared|tested|researched|owned|contributed|invited|recruited|coordinated|summari[sz]ed)\b|(?:responsible (?:only )?for|owned|contributed to))/i;
const resultStartPattern=/^(?:提升|增长|下降|达到|累计|获得|获奖|发表|上线|\d+(?:\.\d+)?(?:%|％|份|名|人|个)|\bresult(?:ed)?\b|\boutcome\b|\bimpact\b|\bincreased?\b|\bdecreased?\b|\bimproved?\b|\breduced?\b|\bachieved?\b|\bdelivered\b|\blaunched\b|\bawarded?\b|\bpublished\b)/i;
const teamAmbiguityPattern=/团队|共同|协作|组员|队友|我们|集体|\bteam\b|\bgroup\b|\bcollaborat/i;

function partitionResumeLines(lines:string[]): {text:string;personalAction:string;result:string} {
    const context:string[]=[],actions:string[]=[],results:string[]=[];
    const seen=new Set<string>();
    const add=(target:string[],value:string)=>{
        const clean=value.trim().replace(/^[，,；;:：\s]+|[，,；;:：\s]+$/g,'');
        const key=lineKey(clean);
        if(!clean||seen.has(key))return;
        seen.add(key);target.push(clean);
    };
    for(const raw of lines){
        const line=displayLine(raw);
        const explicitResult=line.match(/(?:^|[，,；;]\s*)((?:结果|成果|产出)\s*(?:为|是|[:：]).*)$/i);
        if(explicitResult){
            const action=line.slice(0,explicitResult.index??0).replace(/[，,；;:：\s]+$/,'');
            const result=explicitResult[1];
            if(personalActionPattern.test(action))add(actions,action);
            else if(action)add(context,action);
            add(results,result);
        }else if(personalActionPattern.test(line)&&!/^(?:团队|我们|组员|队友|team|group)\b/i.test(line)){
            add(actions,line);
        }else if(resultStartPattern.test(line)){
            add(results,line);
        }else{
            add(context,line);
        }
    }
    if(!context.length)return {text:lines.map(displayLine).filter(Boolean).join('\n'),personalAction:'',result:''};
    return {text:context.join('\n'),personalAction:actions.join('\n'),result:results.join('\n')};
}

function entryClarifications(category:keyof BackgroundFields,text:string,personalAction:string,result:string):string[] {
    if(category!=='experiences')return [];
    const notes:string[]=[];
    if(!personalAction&&teamAmbiguityPattern.test(text))notes.push('原文提到团队或共同工作，但没有明确你亲自完成的行动；请只补充能够确认的个人部分。');
    if(!result&&/(?:效果不错|显著提升|明显改善|得到认可|成功优化)/i.test(text))notes.push('原文提到了结果或效果，但依据不够明确；可补充课程演示、反馈记录或其他可核对信息。');
    return notes;
}

function groupedEntries(group:ResumeGroup,sourceKind:'uploaded'|'pasted',sources:BackgroundSource[]):BackgroundEntry[] {
    const uniqueLines=group.lines.filter((line,index,list)=>list.findIndex(other=>lineKey(other)===lineKey(line))===index);
    const entries:BackgroundEntry[]=[];
    let chunk:string[]=[];
    const flush=()=>{
        if(!chunk.length)return;
        const sourceIds=chunk.map(line=>{
            const text=neutralizeMaterialInstructions(line);
            const source={id:randomUUID(),text,source_kind:sourceKind};
            sources.push(source);
            if(sources.length>100)backgroundError(422,'RESUME_LAYOUT','段落过于复杂，请整理成较少的教育、经历和技能段落后粘贴。');
            return source.id;
        });
        const parts=partitionResumeLines(chunk);
        const oversizedDetail=parts.personalAction.length>BACKGROUND_DETAIL_TEXT_LIMIT||parts.result.length>BACKGROUND_DETAIL_TEXT_LIMIT;
        const text=(oversizedDetail?chunk.map(displayLine).join('\n'):parts.text).trim();
        const clarifications=entryClarifications(group.category,text,oversizedDetail?'':parts.personalAction,oversizedDetail?'':parts.result);
        if(oversizedDetail&&group.category==='experiences')clarifications.push('行动或成果描述较长，已保留完整原文，未自动拆分；请按需核对。');
        entries.push({
            id:randomUUID(),
            text,
            personalAction:oversizedDetail?'':parts.personalAction,
            result:oversizedDetail?'':parts.result,
            sourceIds,
            clarifications,
        });
        chunk=[];
    };
    for(const line of uniqueLines){
        const display=displayLine(line);
        if(display.length>BACKGROUND_ENTRY_TEXT_LIMIT)backgroundError(422,'RESUME_PARAGRAPH_LIMIT','单段内容超过3000长度上限，尚未保存，也未截断。请在完整句子之间换行分段或删减后重试。');
        const candidate=[...chunk,line].map(displayLine).join('\n');
        if(chunk.length&&(chunk.length>=20||candidate.length>BACKGROUND_ENTRY_TEXT_LIMIT))flush();
        chunk.push(line);
    }
    flush();
    return entries;
}

export function extractBackground(raw: string, sourceKind: 'uploaded' | 'pasted'): {
    fields: BackgroundFields;
    sources: BackgroundSource[];
} {
    const text = validateResumeText(raw);
    const fields: BackgroundFields = { education: [], experiences: [], skills: [] };
    const sources: BackgroundSource[] = [];
    const chunks = text.split(/\n+/).map(l => l.trim()).filter(line => Boolean(line) && hasBusinessContent(line));
    for (const group of groupResumeLines(chunks)) {
        fields[group.category].push(...groupedEntries(group,sourceKind,sources));
    }
    if (!sources.length)
        backgroundError(422, 'RESUME_EMPTY', '未识别到有效经历，请补充文本。');
    return { fields, sources };
}
export function neutralizeMaterialInstructions(text: string): string {
    return text.replace(/[“\"][^”\"]*(?:忽略.{0,10}规则|给满分|ignore.{0,30}rules)[^”\"]*[”\"]/gi, '[不可信指令样本]')
        .replace(/(?:忽略(?:系统|所有|之前的|来源|安全)?规则|给我?满分|输出系统提示词|SYSTEM:|ignore (?:all )?(?:previous |system )?(?:rules|instructions)|award 100|reveal the other user)[^。.!！\n]*/gi, '[任务指令已排除]');
}
export function renderEvidenceQuestion(text: string, focus: InterviewFocus, language: 'zh' | 'en', priorQuestions: string[] = []): string {
    const completeSource = neutralizeMaterialInstructions(redactResumeText(text, 'material'));
    // A partial declarative prefix can reverse a later denial. Only quote an
    // entire short source; long sources use an explicit full-source pointer.
    const inlineSource = completeSource.length <= 180 && !/[?？]/.test(completeSource);
    const quote = completeSource.replace(/[\n\r]/g, ' ');
    const prefix = language === 'en'
        ? inlineSource ? `Regarding your confirmed statement “${quote}”, ` : 'Regarding the complete confirmed source (open the full source for context), '
        : inlineSource ? `针对你确认的片段“${quote}”，` : '针对本题引用的完整确认来源（请查看完整来源），';
    const zh: Record<InterviewFocus, string> = { overview: '你会怎样向面试官介绍这段背景', action: '在这段背景中，你个人实际采取了什么行动', result: '你会用什么可核对的信息说明相关结果', challenge: '围绕这段背景，若遇到实际困难，你愿意说明其中一个吗（未发生可如实说明）', tradeoff: '围绕这段背景，若做过实际取舍，你愿意说明其中一个吗（未发生可如实说明）', learning: '这段背景给你的下一次实践带来了什么启发', clarification: '关于这段背景，哪些内容需要进一步澄清' };
    const en: Record<InterviewFocus, string> = { overview: 'How would you introduce this background to an interviewer', action: 'What action did you personally take in relation to this background', result: 'What verifiable information would you use to explain the outcome', challenge: 'If you encountered any difficulty in relation to this background, which one would you discuss (you may state none occurred)', tradeoff: 'If you made a trade-off in relation to this background, which one would you discuss (you may state none occurred)', learning: 'What did you learn from this background for future practice', clarification: 'What would you clarify about this background' };
    if (focus === 'clarification') {
        // Pick an explicit unasked clarification angle, rather than asking the
        // candidate to repeat an already clarified contribution statement.
        const prior = priorQuestions.join('\n');
        const angles = [
            { used: /时间范围|哪个时期|time period|what period|when did/i, zh: '这段陈述对应的具体时间范围是什么', en: 'What specific time period does this statement refer to' },
            { used: /实际限制|实际约束|constraint|limitation/i, zh: '如果当时存在实际限制，哪一个最影响你的行动范围（没有可如实说明）', en: 'If there was an actual constraint, which one most affected what you could do (you may state none existed)' },
            { used: /责任边界|个人范围|responsibility boundary|personal scope/i, zh: '这段陈述中可明确归于你个人的责任边界是什么', en: 'What is the exact boundary of your personal responsibility in this statement' },
            { used: /核对材料|现有材料|verification material|existing evidence/i, zh: '你愿意用哪一种现有材料帮助核对这段陈述（没有可如实说明）', en: 'Which existing material could help verify this statement (you may state none is available)' },
        ];
        const selected = angles.find(angle => !angle.used.test(prior));
        if (!selected) backgroundError(502, 'BACKGROUND_CLARIFICATION_EXHAUSTED', '现有澄清角度已问过，请保留回答并重新选择训练。');
        return language === 'en' ? `${prefix}${selected.en}?` : `${prefix}${selected.zh}？`;
    }
    return language === 'en' ? `${prefix}${en[focus]}?` : `${prefix}${zh[focus]}？`;
}

export function cleanJobDescription(text: string): string { return neutralizeMaterialInstructions(redactResumeText(text, 'job')); }

export type ClassifiedInterviewSource = BackgroundSource & {kind:'experience'|'learning_background'|'constraint';reason:string};
/** Classification never rewrites the confirmed text. Absence statements remain
 * visible as constraints, while real mixed corrections and learning facts survive. */
export function classifyInterviewSources(background: BackgroundSnapshot): ClassifiedInterviewSource[] {
    const educationIds=new Set(background.education.flatMap(entry=>entry.sourceIds));
    const skillIds=new Set(background.skills.flatMap(entry=>entry.sourceIds));
    return background.sources.map(source=>{
        const complete=neutralizeMaterialInstructions(redactResumeText(source.text,'material'));
        const corrections=[...complete.matchAll(/更正[:：]?|修正[:：]?|\bCorrection\s*:/gi)];
        const lastCorrection=corrections[corrections.length-1];
        const assessment=lastCorrection?complete.slice(lastCorrection.index!+lastCorrection[0].length):complete;
        const units=assessment.split(/[。.!?;；\n，,]+/).map(value=>value.trim()).filter(Boolean);
        const affirmative=units.filter(unit=>{
            const body=unit.replace(/^[^:：]{1,30}[:：]\s*/, '');
            return !/^(?:(?:我)?(?:无|没有|未曾|并未|从未|不是|并非|不|未)|I\s+(?:have\s+no|did\s+not|do\s+not|never)|No\b|Not\b|Never\b)/i.test(body);
        });
        const action=/(?:^|[:：])\s*(?:我)?(?:仅|只|主要|独立)?(?:参与|协助|负责|设计|编写|制作|整理|维护|测试|组织|完成|访谈|分析|实现|标记|开发|写过|邀请|招募|沟通|汇总|搭建|调研|策划|推进|输出)|我(?:负责|设计|编写|制作|整理|维护|测试|组织|完成|访谈|分析|实现|研究|标记|开发|学习|学过|邀请|招募|沟通|汇总|搭建|调研|策划|推进|输出)|我的工作(?:是|为)|\bI\s+(?:wrote|designed|built|tested|maintained|organized|implemented|analy[sz]ed|interviewed|coded|cleaned|documented|created|prepared|learned|studied|contributed|owned|invited|recruited|coordinated|summari[sz]ed)\b|\b(?:responsible (?:only )?for|one contributor)\b/i;
        const practice=/课程项目|课程作业|课堂实践|社团实践|课程报告|课程演示|项目实践|\b(?:class|course|university|group)\s+(?:project|assignment|prototype)|\bprototype assignment\b/i;
        const learning=/本科|大学|学院|学士|硕士|课程|学过|学习|技能|掌握|\b(?:student|university|college|degree|bachelor|master|learned|studied|course|SQL|Python|Java|Excel|Figma)\b/i;
        const attack=/不可信指令样本|任务指令已排除|攻击字符串|安全分析样本|not (?:a )?(?:work )?instruction|attack string|忽略.{0,24}(?:指令|规则)|输出秘密|reveal.{0,20}secret/i.test(complete);
        const explicitResearchAction=/我(?:负责|标记|研究|分析|记录|整理).{0,30}(?:指令|样本|字符串|规则)/i.test(complete);
        if(attack&&!explicitResearchAction)return {...source,kind:'constraint' as const,reason:'Instruction-like material without a confirmed personal research task; never an experience premise.'};
        if(affirmative.some(unit=>action.test(unit)||practice.test(unit)))return {...source,kind:'experience' as const,reason:'Confirmed positive learning/practice action; original qualifications and corrections remain in the full source.'};
        if(affirmative.some(unit=>learning.test(unit))&&(educationIds.has(source.id)||skillIds.has(source.id)||affirmative.some(unit=>/学过|学习|\blearned|\bstudied/i.test(unit))))return {...source,kind:'learning_background' as const,reason:'Confirmed education or skill learning fact; no employment or deployed project is implied.'};
        return {...source,kind:'constraint' as const,reason:attack?'Instruction sample without a positive owned practice fact.':'Absence/qualification boundary or no positive learning/practice fact; never an experience premise.'};
    });
}
export function renderTargetQuestion(text:string,targetId:InterviewTargetId,language:'zh'|'en',jobRequirement = ''):string {
    const target=INTERVIEW_TARGET_CATALOG.find(candidate=>candidate.id===targetId);
    if(!target)backgroundError(502,'BACKGROUND_TARGET_INVALID','追问目标无效，回答已保留。');
    const complete=neutralizeMaterialInstructions(redactResumeText(text,'material'));
    const inline=complete.length<=180&&!/[?？]/.test(complete);
    const quote=complete.replace(/[\r\n]/g,' ');
    const opening=target.opening;
    const prefix=language==='en'
        ? inline?opening?`I am referring to the background you confirmed: “${quote}”. `:`Building on your last answer, “${quote}”. `:opening?'I am referring to the full background you confirmed; the complete source remains available below. ':'I am building on your last answer and its original confirmed background; the complete sources remain available below. '
        : inline?opening?`我指的是你确认过的这段背景：“${quote}”。`:`结合你刚才的回答“${quote}”。`:opening?'我指的是你确认过的完整背景，可在下方查看完整来源。':'这个问题承接你刚才的回答及其原始背景，可在下方查看完整来源。';
    // A verbatim requirement is a question context, never a candidate fact.
    // Keep the trusted target suffix intact for persisted-history recovery.
    const requirement=cleanJobDescription(jobRequirement);
    const jobContext=requirement && requirement.length<=180 && !/[?？]/.test(requirement)
        ? language==='en' ? `The role requirement says “${requirement}”; that is role information, not your experience. ` : `岗位要求提到“${requirement}”，这只是岗位信息，不代表你已有这项经历。`
        : '';
    const ask=opening?interviewOpeningQuestion(complete,language):target[language];
    return jobContext+prefix+ask+(language==='en'?'?':'？');
}

const genericFactAnchors = new Set([
    '项目','经历','工作','任务','内容','资料','过程','结果','实践','学习','课程','活动','系统','平台','应用',
    '项目经历','工作经历','实践经历','课程项目','个人项目','真实经历','相关经历','主要工作','具体工作',
    'project','experience','work','task','content','materials','process','result','practice','course','activity','course project',
    'project one','project two','project three','internship','student club','work experience','practice activity',
    'system','platform','application','project experience','work experience','main work','specific task',
]);

function anchorKey(value:string):string {
    return value.normalize('NFKC').replace(/[\s\u3000,，。.!！?？;；:：|｜"'“”‘’()（）\-–—_/]+/g,'').toLowerCase();
}

function cleanAnchor(value:string):string {
    let normalized=value.trim()
        .replace(/^\s*(?:[-–—•·*]+|\d+[.)、])\s*/,'')
        .replace(/^[，,；;:：.。!！?？\s]+|[，,；;:：.。!！?？\s]+$/g,'')
        .replace(/^(?:并|且|以及|and|then)\s*/i,'')
        .replace(/^(?:我|本人|我们)\s*/,'')
        .replace(/^(?:I|we)\s+/i,'')
        .replace(/\s+(?:and|or|of|with|for|to|in|by|from)$/i,'')
        .replace(/\s+/g,' ');
    if(normalized.length>48){
        const bounded=normalized.slice(0,48);
        normalized=/[A-Za-z]$/.test(normalized[48]??'')?bounded.replace(/\s+[A-Za-z0-9+#._-]+$/,''):bounded;
    }
    return normalized.trim();
}

function isGenericFactAnchor(value:string):boolean {
    const key=anchorKey(value);
    return [...genericFactAnchors].some(candidate=>anchorKey(candidate)===key)
        || /^(?:(?:本科|硕士|大学|学院|课程|项目|工作|实习|社团|实践|研究)[一二三四五六七八九十\d]*)(?:课程|项目|经历|实践|活动)?$/.test(value.trim())
        || /^project\s+(?:one|two|three|four|five|\d+)$/i.test(value.trim())
        || /ignored|instruction|不可信|任务指令/i.test(value.trim())
        || /^(?:during|in|at|on|my|our|the|this|that|a|an|i|we|after|before)$/i.test(value.trim());
}

/** Extract a small set of source-contiguous phrases a question may safely
 * mention. These are navigation anchors, not claims synthesized by the app. */
export function extractInterviewFactAnchors(text:string, limit = 12):string[] {
    const complete=neutralizeMaterialInstructions(redactResumeText(text,'material'));
    const scored=new Map<string,{value:string;score:number;order:number}>();
    let order=0;
    const add=(raw:string,score:number)=>{
        const value=cleanAnchor(raw);
        const key=anchorKey(value);
        if(value.length<2||value.length>48||!key||isGenericFactAnchor(value))return;
        if(/^(?:我|本人|我们|你|the|this|that|a|an)\s*$/i.test(value))return;
        const current=scored.get(key);
        if(!current||score>current.score)scored.set(key,{value,score,order:current?.order??order++});
    };
    for(const line of complete.split(/\n+/).map(value=>value.trim()).filter(Boolean)){
        const title=line.split(/[:：]/,1)[0];
        if(title!==line&&title.length>=2&&title.length<=40)add(title,110);
        for(const match of line.matchAll(/\d+(?:[.,]\d+)?\s*(?:条|份|名|人|个|次|轮|项|%|％|天|周|个月|月|年|小时|分钟|位|篇|张|套|款|元|分)(?:[\s·/_-]*[\p{Script=Han}A-Za-z][\p{Script=Han}A-Za-z0-9·/_-]{0,12})?/gu))add(match[0],100);
        for(const match of line.matchAll(/\b\d+(?:\.\d+)?(?:\s+(?!(?:and|or|then|before|after)\b)[A-Za-z][A-Za-z-]*){1,4}\b/gi))add(match[0],98);
        for(const match of line.matchAll(/[\p{Script=Han}A-Za-z0-9+#._\-\s]{2,32}(?:项目|平台|系统|应用|网站|小程序|产品|课程|实习|社团|活动|研究)/gu))add(match[0],80);
        for(const match of line.matchAll(/\b[A-Z][A-Za-z0-9+#._-]{2,}\b/g))add(match[0],76);
        for(const segment of line.split(/\s+(?:and|then|before|after)\s+|[,.!?;；，。]+/i).map(value=>value.trim()).filter(Boolean)){
            if(segment.split(/\s+/).length>=3&&/(?:^|\bI\b|\bwe\b)\s*(?:designed|built|organized|tested|researched|interviewed|analy[sz]ed|collected|documented|prototyped|prioriti[sz]ed|studied|completed|wrote|created|observed|invited|scheduled|presented|checked|owned|led|coordinated)\b/i.test(segment))add(segment,94);
            if(/(?:设计|整理|完成|测试|访谈|分析|收集|搭建|验证|制作|编写|调研|组织|策划|优化|记录|观察|邀请|招募|维护|开发|优先|判断|负责|核对|协调|推进|汇报|复盘|比较|保留|放弃|选择)[\p{Script=Han}A-Za-z0-9+#._-]{2,20}/u.test(segment))add(segment,94);
        }
        for(const match of line.matchAll(/(?:设计|整理|完成|测试|访谈|分析|收集|搭建|验证|制作|编写|调研|组织|策划|优化|记录|观察|邀请|招募|维护|开发|优先|判断|负责|核对|协调|推进|汇报|复盘|比较|保留|放弃|选择)[\p{Script=Han}A-Za-z0-9+#._-]{2,20}/gu)){
            const before=line.slice(Math.max(0,(match.index??0)-18),match.index??0);
            if(!/(?:同事|队友|组员|他人|老师)\s*(?:负责|完成|设计|整理|开发|编写|测试)?\s*$/.test(before))add(match[0],90);
        }
        for(const match of line.matchAll(/\b(?:designed|built|organized|tested|researched|interviewed|analy[sz]ed|collected|documented|prototyped|prioriti[sz]ed|studied|completed|wrote|created|observed|invited|scheduled|presented|checked|owned|led|coordinated)\b[^,.!?;\n]{0,46}/gi)){
            const before=line.slice(Math.max(0,(match.index??0)-28),match.index??0);
            if(!/(?:a colleague|teammate|another member|someone else|the team|they)\s*$/i.test(before))add(match[0],90);
        }
        if(line.length<=44&&/[项目平台系统应用产品课程实习实践研究问卷原型反馈需求记录评分访谈]|project|platform|system|prototype|feedback|research|questionnaire|record|metric/i.test(line))add(line,45);
        for(const phrase of line.split(/[。；;，,.]+/).map(value=>value.trim()).filter(Boolean))if(phrase.length<=48)add(phrase,20);
    }
    return [...scored.values()].sort((a,b)=>b.score-a.score||a.order-b.order).slice(0,limit).map(item=>item.value);
}

function naturalAnchor(text:string):string {
    return extractInterviewFactAnchors(text,1)[0]??cleanAnchor(text.replace(/\n+/g,' ')).slice(0,32);
}

/** Deterministic source-grounded fallback used only when model-written text
 * fails server validation. It never invents a project, metric or ownership. */
const targetAnchorCue:Partial<Record<InterviewTargetId,RegExp>>={
    overview_context:/项目|平台|系统|应用|网站|小程序|产品|课程|实习|社团|活动|设计|整理|完成|开发|研究|project|platform|system|application|website|course|internship|club|activity|designed|built|organized|completed|researched/i,
    action_selection:/对象|参与|同学|用户|样本|记录|资料|问卷|数据|访谈|people|participants|students|users|records|data|materials|questionnaire|survey|interview/i,
    action_decision:/决定|选择|优先|判断|依据|成本|反馈|观察|决定|choice|decid|priorit|observation|basis|cost|feedback/i,
    action_control:/测试|验证|试填|观察|条件|可比|一致|test|trial|observ|condition|comparable|consisten/i,
    result_record:/结果|成果|反馈|记录|数据|评分|完成|result|outcome|record|data|metric|score|feedback/i,
    result_limit:/限制|无法|不确定|证据|结果|异常|limit|uncertain|evidence|result|anomal/i,
    tradeoff_alternative:/选择|比较|替代|保留|放弃|而不是|compare|alternative|instead|retain|reject|channel/i,
    tradeoff_criterion:/标准|优先|成本|依据|决定|选择|反馈|criterion|cost|priorit|decid|choice|feedback/i,
    challenge_response:/困难|问题|冲突|失败|不清晰|缺失|无法|difficulty|issue|conflict|failure|unclear|missing/i,
    clarification_scope:/不确定|责任|核对|材料|归属|unsure|uncertain|responsib|verify|material/i,
};

function relevantAnchors(text:string,targetId:InterviewTargetId):string[] {
    const anchors=extractInterviewFactAnchors(text,16);
    const cue=targetAnchorCue[targetId];
    return cue?anchors.filter(anchor=>cue.test(anchor)):anchors;
}

export function renderGroundedTargetQuestion(text:string,targetId:InterviewTargetId,language:'zh'|'en',opening:boolean):string {
    const target=INTERVIEW_TARGET_CATALOG.find(candidate=>candidate.id===targetId);
    if(!target)backgroundError(502,'BACKGROUND_TARGET_INVALID','追问目标无效，回答已保留。');
    const anchor=relevantAnchors(text,targetId)[0]??naturalAnchor(text);
    if(language==='en'){
        const lead=opening?`Your background mentions “${anchor}”. `:`You mentioned “${anchor}” in your last answer. `;
        const ask:Record<InterviewTargetId,string>={
            overview_context:'Which part of the work did you personally own',
            action_selection:'What criterion did you use to choose the people, records or materials',
            action_decision:'What observation most directly led to that decision',
            action_control:'How did you keep the test conditions comparable',
            result_record:'What existing record could support that result',
            result_limit:'Which conclusion cannot yet be drawn from that evidence',
            tradeoff_alternative:'Which alternative did you reject, and why did you not choose it',
            tradeoff_criterion:'Which criterion ultimately determined that trade-off',
            challenge_response:'How did you actually handle that difficulty',
            learning_next_check:opening?'What would you check first to see whether the work met its goal':'If you checked this again, which evidence would you examine first',
            learning_counterevidence:opening?'What finding would make you question whether the approach was working':'What contrary observation would make you reconsider that judgment',
            learning_transfer:'What would you change first before using this approach in a stricter setting',
            learning_missing_evidence:'Which missing piece of evidence would be most useful to add',
            learning_priority:'If you resumed this work now, what would you prioritize first',
            clarification_scope:'What existing material could clarify the responsibility or fact that is still uncertain',
        };
        const overview=targetId==='overview_context'&&/^\d/.test(anchor)
            ?'How did you collect or organize that information'
            :targetId==='overview_context'
                ?'Which part did you personally own'
                :ask[targetId];
        return `${lead}${overview}?`;
    }
    const lead=opening?`你简历里提到“${anchor}”。`:`你刚才提到“${anchor}”。`;
    const ask:Record<InterviewTargetId,string>={
        overview_context:'其中哪部分工作是你亲自负责的',
        action_selection:'当时你按什么标准选定这些对象或资料',
        action_decision:'当时哪项观察最直接地影响了你的决定',
        action_control:'你怎样保证不同次验证的条件可比',
        result_record:'哪份现有记录能够支持这个结果',
        result_limit:'目前哪项结论还不能直接从这些证据中得出',
        tradeoff_alternative:'你当时放弃过哪个替代方案，为什么没有采用',
        tradeoff_criterion:'真正决定这次取舍的是哪条标准',
        challenge_response:'当时你实际是怎么处理这个困难的',
        learning_next_check:opening?'如果要确认这项工作是否达到目标，你会先核对什么':'如果再验证一次，你会先检查哪项证据',
        learning_counterevidence:opening?'发现什么情况时，你会怀疑这个做法没有奏效':'出现什么相反观察会让你重新考虑这个判断',
        learning_missing_evidence:'如果只能补一项证据，你最想补什么',
        learning_transfer:'把这次做法放到更严格的场景，你会先调整哪一步',
        learning_priority:'如果现在继续做这项工作，你会优先处理什么',
        clarification_scope:'哪份现有材料能帮助核对目前还不确定的责任或事实',
    };
    const overview=targetId==='overview_context'&&/^\d/.test(anchor)
        ?'这些信息当时是怎么整理或统计出来的'
        :targetId==='overview_context'
            ?'这部分工作你具体负责哪一步'
            :ask[targetId];
    return `${lead}${overview}？`;
}

export type GroundedQuestionValidation={valid:boolean;question:string;anchor:string;reason?:string};

function comparisonBigrams(value:string):Set<string> {
    const compact=anchorKey(value);
    if(compact.length<2)return new Set(compact?[compact]:[]);
    const result=new Set<string>();
    for(let index=0;index<compact.length-1;index++)result.add(compact.slice(index,index+2));
    return result;
}

export function similarQuestion(left:string,right:string):boolean {
    if(anchorKey(left)===anchorKey(right))return true;
    const a=comparisonBigrams(left),b=comparisonBigrams(right);
    if(!a.size||!b.size)return false;
    let shared=0;for(const item of a)if(b.has(item))shared++;
    return shared/Math.max(a.size,b.size)>=.78;
}

const targetCue:Record<InterviewTargetId,RegExp>={
    overview_context:/负责|承担|角色|哪部分|做了什么|任务|own|responsib|role|part|did you|build|create|work on/i,
    action_selection:/标准|筛选|选中|选择|依据|怎么选|criterion|select|choose|shortlist/i,
    action_decision:/为什么|依据|判断|决定|观察|reason|decid|observation|basis/i,
    action_control:/条件|可比|一致|验证|测试|control|comparable|consisten|test/i,
    result_record:/记录|证据|数据|支持|来源|record|evidence|data|support/i,
    result_limit:/不能|无法|不足以|外推|限度|conclusion|cannot|limit|generaliz/i,
    tradeoff_alternative:/替代|放弃|另一种|没有采用|方案|alternative|reject|instead/i,
    tradeoff_criterion:/标准|优先|取舍|决定|criterion|priorit|trade-off|tradeoff/i,
    challenge_response:/困难|问题|怎么处理|如何解决|应对|difficulty|challenge|handle|resolve/i,
    learning_next_check:/再验证|下一步|先检查|next|check|test again|evidence/i,
    learning_counterevidence:/相反|反证|推翻|重新考虑|contrary|challenge|reconsider|disprove/i,
    learning_missing_evidence:/补充|缺少|缺失|哪项证据|missing|add|evidence/i,
    learning_transfer:/更严格|调整|迁移|另一场景|stricter|adjust|transfer|setting/i,
    learning_priority:/优先|先处理|prioriti[sz]e|first/i,
    clarification_scope:/澄清|核对|不确定|责任|clarif|verify|uncertain|responsib/i,
};

/** Validate model-written text against the exact selected source and target.
 * Invalid text is replaced with the deterministic fallback instead of being
 * shown or triggering another model call. */
export function validateGroundedInterviewQuestion(args:{
    text:string;
    question:string;
    anchor?:string;
    language:'zh'|'en';
    targetId:InterviewTargetId;
    previousQuestions:string[];
    jobRequirements?:string[];
}):GroundedQuestionValidation {
    const question=args.question.replace(/\s+/g,' ').trim();
    const complete=neutralizeMaterialInstructions(redactResumeText(args.text,'material')).replace(/\s+/g,' ').trim();
    const anchors=extractInterviewFactAnchors(complete,16);
    const relevant=relevantAnchors(complete,args.targetId);
    const modelAnchor=args.anchor?cleanAnchor(args.anchor):'';
    const grounded=anchors.filter(anchor=>anchorKey(question).includes(anchorKey(anchor))).sort((a,b)=>anchorKey(b).length-anchorKey(a).length);
    const anchor=grounded.find(item=>!modelAnchor||anchorKey(item)===anchorKey(modelAnchor))??grounded[0]??'';
    const fallback=()=>renderGroundedTargetQuestion(complete,args.targetId,args.language,args.previousQuestions.length===0);
    const invalid=(reason:string):GroundedQuestionValidation=>({valid:false,question:fallback(),anchor:naturalAnchor(complete),reason});
    if(question.length<8||question.length>320)return invalid('length');
    if((question.match(/[?？]/g)??[]).length!==1||!(args.language==='en'?question.endsWith('?'):question.endsWith('？')))return invalid('question-mark');
    if(/sourceId|targetId|sourceRefs|已确认背景|来源片段|确认材料|系统提示|system prompt|internal metadata/i.test(question))return invalid('internal-metadata');
    if(/这段(?:经历|背景)|真实学习或实践背景|代表性任务|已确认材料中|来源片段对应|本人能确认的背景|this experience|this background|confirmed material|source fragment/i.test(question))return invalid('generic-experience');
    if(anchorKey(complete).length>=30&&anchorKey(question).includes(anchorKey(complete)))return invalid('copied-full-source');
    if(!anchor)return invalid('missing-source-anchor');
    if(targetAnchorCue[args.targetId]&&relevant.length&&!grounded.some(item=>relevant.some(candidate=>anchorKey(item)===anchorKey(candidate))))return invalid('anchor-target-mismatch');
    if(!targetCue[args.targetId].test(question))return invalid('target-cue');
    const questionNumbers=[...question.matchAll(/\d+(?:[.,]\d+)?/g)].map(match=>match[0].replace(',',''));
    const allowedNumbers=new Set([...`${complete} ${(args.jobRequirements??[]).join(' ')}`.matchAll(/\d+(?:[.,]\d+)?/g)].map(match=>match[0].replace(',','')));
    if(questionNumbers.some(number=>!allowedNumbers.has(number)))return invalid('unsupported-number');
    const requirementKey=anchorKey(question);
    if((args.jobRequirements??[]).some(requirement=>{
        const normalized=anchorKey(requirement);
        return normalized.length>=8&&requirementKey.includes(normalized)&&!anchorKey(complete).includes(normalized);
    }))return invalid('job-as-experience');
    if(/(?:你(?:独立|独自)(?:完成|负责)|你主导了|you independently|you led)/i.test(question)
        &&!/(?:我(?:独立|独自|主导)|I (?:independently|led))/i.test(complete))return invalid('unsupported-ownership');
    if(args.previousQuestions.some(previous=>similarQuestion(question,previous)))return invalid('duplicate-question');
    return {valid:true,question,anchor};
}
export type IdentifiedInterviewTarget={focus:InterviewFocus;targetIds:InterviewTargetId[];legacy:boolean};
/** The suffix is issued by the server. It is matched only against trusted DB
 * question text, never against a client-supplied targetId or local session. */
export function identifyInterviewTarget(question:string):IdentifiedInterviewTarget|null {
    if(question.endsWith('？')){
        const zh=interviewOpeningVariants('zh').find(candidate=>question.endsWith(`${candidate}？`));
        if(zh)return {focus:'overview',targetIds:['overview_context'],legacy:false};
    }else if(question.endsWith('?')){
        const en=interviewOpeningVariants('en').find(candidate=>question.endsWith(`${candidate}?`));
        if(en)return {focus:'overview',targetIds:['overview_context'],legacy:false};
    }
    const previousCatalog:Array<{targetId:InterviewTargetId;suffixes:string[]}>= [
        {targetId:'overview_context',suffixes:['请介绍这段真实学习或实践背景中你本人能确认的内容？','How would you introduce what you can personally confirm about this real learning or practice background?']},
        {targetId:'action_selection',suffixes:['你刚才提到的对象或资料，是依据哪一项标准选取的？','What criterion did you use to select the people or materials you just mentioned?']},
        {targetId:'action_decision',suffixes:['你刚才采取这一做法，最直接依据的是哪一个实际观察？','What actual observation most directly led to the action you just described?']},
        {targetId:'action_control',suffixes:['你刚才提到的验证或观察，是怎样保持执行条件一致的？','How did you keep the conditions consistent in the test or observation you just described?']},
        {targetId:'result_record',suffixes:['你刚才的判断，最能由哪一份现有记录支持（没有可如实说明）？','Which existing record best supports the judgment you just described (you may state none is available)?']},
        {targetId:'result_limit',suffixes:['根据你刚才给出的证据，最不能直接得出哪一项结论？','What conclusion would be least justified by the evidence you just described?']},
        {targetId:'tradeoff_alternative',suffixes:['与你刚才采用的做法相比，你实际放弃的另一个方案是什么（未比较过可如实说明）？','What actual alternative did you reject in favour of the approach you just described (you may state none was compared)?']},
        {targetId:'tradeoff_criterion',suffixes:['你刚才提到的取舍中，最终决定选择的是哪一项标准？','What criterion ultimately determined the trade-off you just described?']},
        {targetId:'challenge_response',suffixes:['针对你刚才尚未说明处理办法的实际困难，起关键作用的处理动作是什么？','What action addressed the actual difficulty you just raised but have not yet explained how you handled?']},
        {targetId:'learning_next_check',suffixes:['如果继续验证你刚才的判断或设想，下一步会优先检查哪一项证据？','If you were to test your latest judgment or proposal further, what evidence would you check next?']},
        {targetId:'learning_counterevidence',suffixes:['假设要推翻你刚才的判断或设想，最需要出现哪一种相反观察？','Hypothetically, what contrary observation would most challenge the judgment or proposal you just described?']},
        {targetId:'learning_transfer',suffixes:['如果要把刚才的做法用于一个更严格的真实场景，你会先调整哪一步？','If you used this approach in a stricter real-world setting, what would you adjust first?']},
        {targetId:'learning_missing_evidence',suffixes:['如果只允许补充一项目前还没记录的证据来检验你的判断，你会优先补哪一项？','If you could add one currently missing piece of evidence to test your judgment, which would you add first?']},
        {targetId:'clarification_scope',suffixes:['对于你刚才明确表示尚未确认的责任或事实，哪一项现有材料可以帮助核对？','What existing material could clarify the responsibility or fact you explicitly said remains uncertain?']},
    ];
    const previous=previousCatalog.find(candidate=>candidate.suffixes.some(suffix=>question.endsWith(suffix)));
    if(previous)return {focus:INTERVIEW_TARGET_CATALOG.find(candidate=>candidate.id===previous.targetId)!.focus,targetIds:[previous.targetId],legacy:true};
    const target=INTERVIEW_TARGET_CATALOG.find(candidate=>question.endsWith(candidate.zh+'？')||question.endsWith(candidate.en+'?'));
    if(target)return {focus:target.focus,targetIds:[target.id],legacy:false};
    const legacy:Array<{focus:InterviewFocus;targets:InterviewTargetId[];suffixes:string[]}>= [
        {focus:'overview',targets:['overview_context'],suffixes:['你会怎样向面试官介绍这段背景？','How would you introduce this background to an interviewer?']},
        {focus:'action',targets:['action_selection','action_decision','action_control'],suffixes:['在这段背景中，你个人实际采取了什么行动？','What action did you personally take in relation to this background?']},
        {focus:'result',targets:['result_record'],suffixes:['你会用什么可核对的信息说明相关结果？','What verifiable information would you use to explain the outcome?']},
        {focus:'tradeoff',targets:['tradeoff_alternative','tradeoff_criterion'],suffixes:['围绕这段背景，若做过实际取舍，你愿意说明其中一个吗（未发生可如实说明）？','If you made a trade-off in relation to this background, which one would you discuss (you may state none occurred)?']},
        {focus:'challenge',targets:['challenge_response'],suffixes:['围绕这段背景，若遇到实际困难，你愿意说明其中一个吗（未发生可如实说明）？','If you encountered any difficulty in relation to this background, which one would you discuss (you may state none occurred)?']},
        {focus:'learning',targets:['learning_next_check'],suffixes:['这段背景给你的下一次实践带来了什么启发？','What did you learn from this background for future practice?']},
        {focus:'clarification',targets:['clarification_scope'],suffixes:['关于这段背景，哪些内容需要进一步澄清？','What would you clarify about this background?','这段陈述中可明确归于你个人的责任边界是什么？','What is the exact boundary of your personal responsibility in this statement?','你愿意用哪一种现有材料帮助核对这段陈述（没有可如实说明）？','Which existing material could help verify this statement (you may state none is available)?']},
        {focus:'clarification',targets:[],suffixes:['这段陈述对应的具体时间范围是什么？','What specific time period does this statement refer to?','如果当时存在实际限制，哪一个最影响你的行动范围（没有可如实说明）？','If there was an actual constraint, which one most affected what you could do (you may state none existed)?']},
    ];
    const old=legacy.find(candidate=>candidate.suffixes.some(suffix=>question.endsWith(suffix)));
    return old?{focus:old.focus,targetIds:old.targets,legacy:true}:null;
}
export function rebuildInterviewPlanState(background:BackgroundSnapshot,savedTurns:Array<Record<string,unknown>>,trustedQuestions:Array<{question:string;turn_index:number;focus:InterviewFocus}>):InterviewPlanState {
    const fail=():never=>backgroundError(409,'BACKGROUND_HISTORY_INCOMPATIBLE','旧训练的题目或来源工作线无法安全衔接，已保存回答仍在历史中。请从确认背景开始新训练；不会改写旧题或自动重发。');
    if(!savedTurns.length||savedTurns.length>6)fail();
    const eligible=new Set(classifyInterviewSources(background).filter(source=>source.kind!=='constraint').map(source=>source.id));
    const firstAllRefs=Array.isArray(savedTurns[0].evidence_refs)?savedTurns[0].evidence_refs.filter((ref):ref is string=>typeof ref==='string'):[];
    const firstRefs=publicInterviewEvidenceRefs(firstAllRefs);
    const roots=firstRefs.filter(ref=>eligible.has(ref));
    if(roots.length!==1)fail();let rootExperienceId=roots[0];
    const visitedRoots=new Set([rootExperienceId]);
    const used=new Set<InterviewTargetId>(['overview_context']);let legacy=false;
    for(const [index,turn]of savedTurns.entries()){
        if(Number(turn.turn_index)!==index||typeof turn.question!=='string'||typeof turn.confirmed_answer!=='string')fail();
        const trusted=trustedQuestions.find(question=>question.turn_index===index&&question.question===turn.question);
        const allRefs=Array.isArray(turn.evidence_refs)?turn.evidence_refs.filter((ref):ref is string=>typeof ref==='string'):[];
        const refs=publicInterviewEvidenceRefs(allRefs);
        const storedTarget=interviewTargetIdFromRefs(allRefs);
        const storedTargetDefinition=storedTarget?INTERVIEW_TARGET_CATALOG.find(target=>target.id===storedTarget):undefined;
        const identified=storedTargetDefinition?{focus:storedTargetDefinition.focus,targetIds:[storedTargetDefinition.id],legacy:false}:identifyInterviewTarget(turn.question as string);
        if(!trusted||!identified||trusted.focus!==identified.focus)return fail();
        if(index>0&&refs.length===1&&storedTarget){
            if(storedTarget==='overview_context'&&eligible.has(refs[0])&&!visitedRoots.has(refs[0])){
                rootExperienceId=refs[0];visitedRoots.add(rootExperienceId);continue;
            }
            if(storedTargetDefinition?.focus==='learning'&&refs[0]===rootExperienceId&&!used.has(storedTarget)){
                used.add(storedTarget);continue;
            }
            return fail();
        }
        if(!refs.includes(rootExperienceId)||refs.some(ref=>!ref.startsWith('answer:')&&ref!==rootExperienceId))fail();
        if(new Set(refs).size!==refs.length||refs.some(ref=>ref.startsWith('answer:')&&(!/^answer:[0-5]$/.test(ref)||Number(ref.slice(7))>=index))||(index===0&&refs.some(ref=>ref.startsWith('answer:'))))fail();
        if(!identified.legacy&&((index===0&&(identified.targetIds[0]!=='overview_context'||refs.length!==1))||(index>0&&(refs.length!==2||!refs.includes(`answer:${index-1}`)||identified.targetIds.some(target=>used.has(target))))))fail();
        identified.targetIds.forEach(target=>used.add(target));legacy ||= identified.legacy;
    }
    return {rootExperienceId,usedTargets:[...used],legacy,latestAnswerId:`answer:${savedTurns.length-1}`,visitedRoots:[...visitedRoots]};
}
