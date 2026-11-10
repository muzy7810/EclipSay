import type { BackgroundEntry, BackgroundFields, BackgroundSource } from './background-contract';

function compact(value:string):string {
    return value.replace(/\s+/g,' ').trim();
}

function comparisonKey(value:string):string {
    return compact(value).replace(/[\s\u3000，,。.!！?？;；:：|｜\-–—]/g,'').toLowerCase();
}

function excerpt(value:string,limit=34):string {
    const text=compact(value);
    return text.length>limit?`${text.slice(0,limit)}…`:text;
}

export function entryTitle(entry:BackgroundEntry):string {
    const first=entry.text.split(/\n+/).map(compact).find(Boolean)
        ??entry.personalAction.split(/\n+/).map(compact).find(Boolean)
        ??entry.result.split(/\n+/).map(compact).find(Boolean)
        ??'未填写标题';
    return excerpt(first.replace(/^(?:项目(?:名称|经历)?|课程项目|个人项目|实践项目|工作经历|实习经历|教育|技能)\s*[:：]\s*/i,''),42);
}

export function profileDisplayName(fields:BackgroundFields):string {
    if(fields.experiences[0])return `项目/实践 · ${entryTitle(fields.experiences[0])}`;
    if(fields.education[0])return `教育 · ${entryTitle(fields.education[0])}`;
    if(fields.skills[0])return `技能 · ${entryTitle(fields.skills[0])}`;
    return '未填写背景';
}

export function visibleEntryDetails(entry:BackgroundEntry):{personalAction:string;result:string;clarifications:string[]} {
    const text=comparisonKey(entry.text);
    const unique=(value:string)=>{
        const key=comparisonKey(value);
        return key&&!text.includes(key)?value:'';
    };
    const clarifications=[...new Map(entry.clarifications.map(item=>[comparisonKey(item),item])).values()]
        .filter(item=>item&&!/^(?:请核对你个人负责的行动|请补充可核对的成果|个人行动较长|成果描述较长)/.test(item));
    return {
        personalAction:unique(entry.personalAction),
        result:unique(entry.result),
        clarifications,
    };
}

export type ExperienceDisplayGroup = {
  id:string;
  title:string;
  entries:BackgroundEntry[];
};

export function groupExperienceEntries(entries:BackgroundEntry[]):ExperienceDisplayGroup[] {
  const groups:ExperienceDisplayGroup[]=[];
  let current:ExperienceDisplayGroup|null=null;
  for(const entry of entries){
    const first=entry.text.split(/\n+/).map(compact).find(Boolean)??entryTitle(entry);
    const bullet=/^\s*(?:[-–—•·*]+|\d+[.)、])/.test(first);
    const titleLike=/(?:项目|平台|系统|应用|网站|工具|产品|小程序|实习|工作|研究|实践|活动|社团|经历|project|platform|system|application|website|tool|product|internship|research)/i.test(first)
      || /\b(?:19|20)\d{2}[./-]|(?:19|20)\d{2}\s*年|｜|\|/.test(first);
    if(!current||(!bullet&&titleLike)){
      current={id:entry.id,title:entryTitle(entry),entries:[]};
      groups.push(current);
    }
    current.entries.push(entry);
  }
  return groups;
}

export function reconcileEntrySources(
  previous:BackgroundEntry|undefined,
  next:Pick<BackgroundEntry,'text'|'personalAction'|'result'>,
  existingSources:BackgroundSource[],
  replacement:BackgroundSource,
):{sourceIds:string[];sources:BackgroundSource[]} {
  const byId=new Map(existingSources.map(source=>[source.id,source]));
  const reusable=(previous?.sourceIds??[]).flatMap(id=>byId.get(id)?[byId.get(id)!]:[]);
  const unchanged=Boolean(previous&&reusable.length&&previous.text===next.text&&previous.personalAction===next.personalAction&&previous.result===next.result);
  return unchanged
    ? {sourceIds:reusable.map(source=>source.id),sources:reusable}
    : {sourceIds:[replacement.id],sources:[replacement]};
}
