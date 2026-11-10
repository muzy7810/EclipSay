"use client";

import { Button } from '@/components/ui/button';
import type { BackgroundEntry, BackgroundFields, BackgroundSource } from '@/lib/background-contract';
import { entryTitle, groupExperienceEntries, visibleEntryDetails } from '@/lib/background-profile';

type Group = keyof BackgroundFields;
type Item = { entry:BackgroundEntry; index:number };
type DisplayGroup = { id:string; title:string; items:Item[] };

const groups:Array<{id:Group;label:string;addLabel:string;empty:string}>=[
  {id:'education',label:'教育经历',addLabel:'添加教育经历',empty:'暂未识别到教育经历'},
  {id:'experiences',label:'项目与实践',addLabel:'添加项目或实践',empty:'暂未识别到项目或实践经历'},
  {id:'skills',label:'技能',addLabel:'添加技能',empty:'暂未识别到技能'},
];

const uniqueText=(values:string[])=>[...new Map(values.flatMap(value=>value.split(/\n+/).map(item=>item.trim()).filter(Boolean)).map(value=>[value.replace(/\s+/g,'').toLowerCase(),value])).values()];

function displayGroups(group:Group,entries:BackgroundEntry[]):DisplayGroup[] {
  const withIndex=entries.map((entry,index)=>({entry,index}));
  if(group!=='experiences')return withIndex.map(item=>({id:item.entry.id,title:entryTitle(item.entry),items:[item]}));
  return groupExperienceEntries(entries).map(item=>{
    const ids=new Set(item.entries.map(entry=>entry.id));
    return {...item,items:withIndex.filter(entry=>ids.has(entry.entry.id))};
  });
}

export function BackgroundProfileReview({
  fields,sources,dirty,busy,expanded,onToggle,onEdit,onDelete,onAdd,onSaveDraft,onConfirm,onDeleteProfile,
}:{
  fields:BackgroundFields;
  sources:BackgroundSource[];
  dirty:boolean;
  busy:boolean;
  expanded:boolean;
  onToggle:()=>void;
  onEdit:(group:Group,index:number,patch:Partial<BackgroundEntry>)=>void;
  onDelete:(group:Group,index:number)=>void;
  onAdd:(group:Group)=>void;
  onSaveDraft:()=>void;
  onConfirm:()=>void;
  onDeleteProfile:()=>void;
}) {
  const experienceGroups=groupExperienceEntries(fields.experiences).length;
  return <div className="mt-4 space-y-4">
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background/70 p-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">{expanded?'核对摘要':dirty?'有修改尚未保存':'已收起'}</p>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">{fields.education.length} 条教育 · {experienceGroups} 个项目/实践 · {fields.skills.length} 项技能</p>
      </div>
      <Button variant="outline" size="sm" onClick={onToggle}>{expanded?'收起简历摘要':'展开核对'}</Button>
    </div>
    {expanded?<>
      <div className="rounded-xl border border-border bg-background/70 p-4"><p className="text-sm leading-6 text-muted-foreground">同一项目下的标题和要点已放在一起。展开项目后再修改，原始来源仍可查看。</p></div>
      {groups.map(group=>{
      const displays=displayGroups(group.id,fields[group.id]);
      return <section key={group.id} className="rounded-xl border border-border p-4" aria-labelledby={`background-${group.id}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 id={`background-${group.id}`} className="font-semibold">{group.label}</h3><p className="mt-1 text-xs text-muted-foreground">{displays.length?`${displays.length} 组`:'可稍后补充'}</p></div>
          <Button variant="outline" size="sm" disabled={busy} onClick={()=>onAdd(group.id)}>{group.addLabel}</Button>
        </div>
        {displays.length?<div className="mt-4 space-y-3">{displays.map(display=>{
          const details=display.items.map(item=>visibleEntryDetails(item.entry));
          const text=uniqueText(display.items.map(item=>item.entry.text));
          const actions=uniqueText(details.map(item=>item.personalAction).filter(Boolean));
          const results=uniqueText(details.map(item=>item.result).filter(Boolean));
          const clarifications=uniqueText(details.flatMap(item=>item.clarifications));
          const sourceCount=display.items.reduce((sum,item)=>sum+item.entry.sourceIds.length,0);
          return <article key={display.id} className="rounded-lg border border-border bg-background p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0"><h4 className="break-words text-sm font-semibold leading-6">{display.title}</h4>{display.items.length>1||sourceCount>1?<p className="mt-1 text-xs text-muted-foreground">{display.items.length>1?`包含 ${display.items.length} 条经历信息`:`包含 ${sourceCount} 条原始来源`}</p>:null}</div>
              <span className="rounded-full bg-[var(--ds-primary-subtle)] px-2.5 py-1 text-xs text-primary">{display.items.length>1?'已分组':'原文'}</span>
            </div>
            <div className="mt-3 space-y-1.5 text-sm leading-7">{text.map((line,index)=><p key={`${display.id}-line-${index}`} className="whitespace-pre-wrap break-words">{line}</p>)}</div>
            {actions.length?<div className="mt-3 rounded-lg bg-[var(--ds-surface-subtle)] p-3"><p className="text-xs font-semibold text-muted-foreground">你的行动</p>{actions.map(action=><p key={action} className="mt-1 whitespace-pre-wrap text-sm leading-6">{action}</p>)}</div>:null}
            {results.length?<div className="mt-3 rounded-lg bg-[var(--ds-surface-subtle)] p-3"><p className="text-xs font-semibold text-muted-foreground">成果与依据</p>{results.map(result=><p key={result} className="mt-1 whitespace-pre-wrap text-sm leading-6">{result}</p>)}</div>:null}
            {clarifications.length?<div className="mt-3 rounded-lg bg-[var(--ds-warning-subtle)] p-3"><p className="text-xs font-semibold text-[var(--ds-warning)]">建议核对</p>{clarifications.map(note=><p key={note} className="mt-1 text-sm leading-6 text-[var(--ds-warning)]">{note}</p>)}</div>:null}
            <details className="mt-3 rounded-lg border border-border">
              <summary className="cursor-pointer px-3 py-2 text-sm font-medium">{display.items.length>1?'修改这个项目':'修改这项内容'}</summary>
              <div className="border-t border-border p-3">
                {group.id==='experiences'?<p className="mb-3 text-xs leading-5 text-muted-foreground">各来源条目分开编辑，不会因展示分组而合并或覆盖原数据。字段留空不会阻止保存。</p>:null}
                {display.items.map(item=><div key={item.entry.id} className={display.items.length>1?'border-b border-border py-4 first:pt-0 last:border-0 last:pb-0':''}>
                  {display.items.length>1?<p className="mb-2 text-xs font-semibold text-muted-foreground">来源条目 {item.index+1}</p>:null}
                  <label className="block text-sm">经历内容<textarea aria-label={`${group.label}内容${item.index+1}`} value={item.entry.text} onChange={event=>onEdit(group.id,item.index,{text:event.target.value})} disabled={busy} className="mt-2 min-h-24 w-full rounded-lg border bg-background p-3 leading-6"/></label>
                  {group.id==='experiences'?<div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm">你的行动（可选）<textarea aria-label={`个人行动${item.index+1}`} value={item.entry.personalAction} onChange={event=>onEdit(group.id,item.index,{personalAction:event.target.value})} disabled={busy} className="mt-2 min-h-20 w-full rounded-lg border bg-background p-3 leading-6"/></label>
                    <label className="block text-sm">成果与依据（可选）<textarea aria-label={`成果${item.index+1}`} value={item.entry.result} onChange={event=>onEdit(group.id,item.index,{result:event.target.value})} disabled={busy} className="mt-2 min-h-20 w-full rounded-lg border bg-background p-3 leading-6"/></label>
                  </div>:null}
                  <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer">查看原始来源（{item.entry.sourceIds.length}）</summary>{item.entry.sourceIds.map(id=><p key={id} className="mt-2 whitespace-pre-wrap leading-6">{sources.find(source=>source.id===id)?.text||'编辑后的来源将在保存时生成。'}</p>)}</details>
                  <Button variant="ghost" size="sm" disabled={busy} className="mt-3 text-[var(--ds-warning)]" onClick={()=>onDelete(group.id,item.index)}>删除这条来源</Button>
                </div>)}
              </div>
            </details>
          </article>;
        })}</div>:<p className="mt-4 rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">{group.empty}</p>}
      </section>;
      })}
      <div className="flex flex-wrap gap-3 rounded-xl border border-border p-4">
        <Button disabled={busy} onClick={onConfirm}>内容无误，确认档案</Button>
        <Button variant="outline" disabled={busy} onClick={onSaveDraft}>暂存修改</Button>
        <Button variant="ghost" disabled={busy} className="text-[var(--ds-warning)]" onClick={onDeleteProfile}>删除档案</Button>
      </div>
    </>:<p className="rounded-xl border border-border p-4 text-sm leading-6 text-muted-foreground">简历摘要已收起。个性化面试会继续使用已确认内容；需要修改时展开核对。</p>}
  </div>;
}
