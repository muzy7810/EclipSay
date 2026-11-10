const paths = new Set(['/', '/interview', '/practice', '/feedback', '/history', '/leaderboard', '/ielts/setup', '/ielts/practice', '/ielts/result', '/account/data', '/help', '/privacy', '/terms']);
export function isProductPath(path: string): boolean { return paths.has(path) || path === "/account"; }
export function safeReturnPath(value: string | null): string {
  try {
    const url = new URL(value || '/', 'https://eclipsay.invalid');
    return url.origin === 'https://eclipsay.invalid' && paths.has(url.pathname) ? url.pathname + url.search : '/';
  } catch { return '/'; }
}
export function mayEnterTraining(owner: string | null, guestChoice: string | null): boolean {
  return Boolean(owner) || guestChoice === 'yes';
}
export type InterviewTargetingContext = {
  jobDescription: string;
  careerIntent: { role: string; industry: string };
  careerIntentText: string;
};
export function interviewContextParts(jd: string, role: string, industry: string): InterviewTargetingContext {
  const description = jd.trim();
  const intentRole=role.trim(), intentIndustry=industry.trim();
  if (description.length > 8000 || intentRole.length > 80 || intentIndustry.length > 80) throw new Error('岗位信息过长，请精简后重试。');
  if (!description && !intentRole && !intentIndustry) throw new Error('请提供岗位JD，或填写一个意向岗位／行业。');
  const careerIntentText=[
    intentRole?`意向岗位：${intentRole}`:'',
    intentIndustry?`意向行业：${intentIndustry}`:'',
  ].filter(Boolean).join('；')+(intentRole||intentIndustry?'。仅为求职方向，不代表已有经历或具体雇主要求。':'');
  return {jobDescription:description,careerIntent:{role:intentRole,industry:intentIndustry},careerIntentText};
}
export function interviewContext(jd: string, role: string, industry: string): string {
  const context=interviewContextParts(jd,role,industry);
  return context.jobDescription||context.careerIntentText;
}
export function jobFileFailureMessage(jd:string,fileName:string):string {
  return jd.trim()
    ? `本次文件未读取；仍使用下方${fileName?`已读取的“${fileName}”`:"已有的"}岗位描述。`
    : "本次文件未读取；当前没有可用的岗位描述，请重试或手动填写。";
}
