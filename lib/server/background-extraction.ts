import { randomUUID } from 'node:crypto';
import { AuthError } from '@/lib/server/auth/cloudbase';
import type { BackgroundFields, BackgroundSource, BackgroundEntry, InterviewFocus } from '@/lib/background-contract';
export function backgroundError(status: number, code: string, message: string): never { throw new AuthError(status, code, message, false); }
// The document is untrusted data. Drop identifier-bearing lines and redact
// inline identifiers before storage, model input, or UI evidence presentation.
export function redactResumeText(input: string, context: 'resume' | 'job' = 'resume'): string {
    // A short job title is not a resume name header. Preserve known role/skill
    // vocabulary only in the job context; explicit identifiers are always removed.
    const jobVocabulary = /产品|助理|经理|岗位|运营|设计|工程|研究|数据|分析|开发|测试|营销|销售|客服|教师|实习|顾问|编辑|内容|算法|编程|运维|增长|商业|用户|管理|财务|会计|人事|招聘|法务|采购|物流|软件|安全|项目|Python|Java|SQL|Excel|Figma|(?:product|assistant|manager|intern|research|analyst|analysis|data|design|engineer|developer|marketing|sales|support|tester|QA|operations|programming|finance|accounting|recruiter)/i;
    const isJobLine = (line: string) => context === 'job' && jobVocabulary.test(line);
    const normalized = input.replace(/\r\n?/g, '\n')
        .replace(/^\s*(?:[\u4e00-\u9fff]{2,4}|[A-Z][a-z]+(?:[ -][A-Z][a-z]+){1,3})\s*[|｜;；](?=[^\n]*(?:\d{5}|@|电话|手机|phone|email))[^\n]*(?:\n|$)/i, '')
        .replace(/(?:^|[;；\n])\s*(?:姓名|名字|name|联系人)\s*[:：]\s*[^;；\n]+/gi, '')
        .replace(/(?:^|[;；\n])\s*(?:联系方式|联系地址|住址|家庭住址|身份证|出生日期|性别|年龄|籍贯|民族|政治面貌|婚姻|address|contact|wechat|linkedin|github)\s*[:：][^;；\n]+/gi, '');
    return normalized.split('\n')
        .filter(line => !/^\s*[\u4e00-\u9fff]{2,4}\s*$/.test(line) || /教育|经历|技能|成果|项目|实习|工作|竞赛|荣誉|证书|简介|实践|活动|学习|求职/.test(line) || isJobLine(line))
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
export function extractBackground(raw: string, sourceKind: 'uploaded' | 'pasted'): {
    fields: BackgroundFields;
    sources: BackgroundSource[];
} {
    const text = validateResumeText(raw);
    const fields: BackgroundFields = { education: [], experiences: [], skills: [] };
    const sources: BackgroundSource[] = [];
    let category: keyof BackgroundFields = 'experiences';
    const chunks = text.split(/\n+/).map(l => l.trim()).filter(line => Boolean(line) && hasBusinessContent(line));
    for (const chunk of chunks) {
        if (/^(?:教育背景|教育经历|教育|education|academic background)\s*[:：]?$/i.test(chunk)) {
            category = 'education';
            continue;
        }
        if (/^(?:技能|专业技能|个人技能|skills|technical skills|certifications)\s*[:：]?$/i.test(chunk)) {
            category = 'skills';
            continue;
        }
        if (/^(?:工作经历|项目经历|实习经历|实践经历|项目|经历|experience|work experience|projects?|internships?)\s*[:：]?$/i.test(chunk)) {
            category = 'experiences';
            continue;
        }
        const selected = /大学|学院|本科|硕士|学士|university|bachelor|master|degree/i.test(chunk) ? 'education' : category;
        const source = { id: randomUUID(), text: neutralizeMaterialInstructions(chunk).slice(0, 3000), source_kind: sourceKind };
        sources.push(source);
        const entry: BackgroundEntry = { id: randomUUID(), text: source.text, personalAction: '', result: '', sourceIds: [source.id], clarifications: [] };
        if (selected === 'experiences') {
            entry.personalAction = source.text.match(/(?:我(?:负责|设计|编写|制作|整理|维护|测试|组织|完成)|I (?:wrote|designed|implemented|built|tested|maintained|organized))[^。.!！\n]*/i)?.[0] || '';
            entry.result = source.text.match(/(?:结果(?:为|是|[:：])|成果(?:为|是|[:：])|result(?:ed)?(?: in|:)?)\s*[^。.!！\n]+/i)?.[0] || '';
            if (!entry.personalAction)
                entry.clarifications.push('请核对你个人负责的行动，区分团队贡献。');
            if (!entry.result)
                entry.clarifications.push('请补充可核对的成果；没有量化结果也可如实说明。');
        }
        fields[selected].push(entry);
        if (sources.length >= 100)
            backgroundError(422, 'RESUME_LAYOUT', '段落过于复杂，请整理成较少的教育、经历和技能段落后粘贴。');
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
    const quote = neutralizeMaterialInstructions(redactResumeText(text)).replace(/[\n\r?？]/g, ' ').slice(0, 180);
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
        return language === 'en' ? `Regarding your confirmed statement “${quote}”, ${selected.en}?` : `针对你确认的片段“${quote}”，${selected.zh}？`;
    }
    return language === 'en' ? `Regarding your confirmed statement “${quote}”, ${en[focus]}?` : `针对你确认的片段“${quote}”，${zh[focus]}？`;
}

export function cleanJobDescription(text: string): string { return neutralizeMaterialInstructions(redactResumeText(text, 'job')); }
