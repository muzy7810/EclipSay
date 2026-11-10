"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { readGuestDrafts, readGuestHistory, removeGuestRecord, restoreGuestRecord, type GuestRecord } from '@/lib/guest-history';
import { guestCompleted } from '@/lib/training-state';
import { validateEvaluationResult } from '@/lib/scoring/schema';
import { ieltsScoreSchema } from '@/lib/ielts/score-result';
import type { TrainingSnapshot } from '@/lib/training-client';

function state(row:GuestRecord) {
  if(!guestCompleted(row.snapshot))return "未完成";
  try {if(row.snapshot.mode==="ielts")ieltsScoreSchema.parse(row.result);else validateEvaluationResult(row.result,row.snapshot.mode);return "已评分";}catch{return "已完成，尚无有效评分";}
}
export function GuestRecords({ onlyLocal = false, hideWhenEmpty = false, onSelectImport, busy = false, onChange }: { onlyLocal?: boolean; hideWhenEmpty?: boolean; onSelectImport?: (snapshot: TrainingSnapshot) => void; busy?: boolean; onChange?: () => void }) {
  const router = useRouter();
  const [rows, setRows] = useState<GuestRecord[]>([]);
  const [drafts,setDrafts]=useState<GuestRecord[]>([]);
  const [selected, setSelected] = useState<GuestRecord | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { const timer = setTimeout(() => {setRows(readGuestHistory());setDrafts(readGuestDrafts(localStorage,sessionStorage));}, 0); return () => clearTimeout(timer); }, []);
  function resume(row: GuestRecord) {
    try {
      router.push(restoreGuestRecord(row));
    } catch { setError('无法恢复本地记录，请检查浏览器是否允许保存数据。'); }
  }
  if (hideWhenEmpty && rows.length === 0 && drafts.length === 0 && !error) return null;
  return <section className="ds-card product-panel mt-6"><h2 className="text-lg font-semibold">{onlyLocal ? '我的本地练习' : '此浏览器的游客记录'}</h2><p className="mt-2 text-sm leading-6 text-muted-foreground">题目、已确认回答和已生成的反馈保存在此浏览器，最多保留最近50次；清除浏览器数据后无法恢复，录音不长期保存。</p>{error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}{!rows.length ? <p className="product-empty mt-4">当前浏览器还没有游客练习记录。</p> : rows.map(row => <article className="mt-4 rounded-xl border bg-card p-4" key={row.snapshot.id}><button aria-expanded={selected?.snapshot.id === row.snapshot.id} className="text-left font-medium text-primary hover:underline" onClick={() => setSelected(selected?.snapshot.id === row.snapshot.id ? null : row)}>{row.snapshot.turns[0]?.question || '练习记录'}</button><p className="mt-2 text-xs text-muted-foreground">{new Date(row.updatedAt).toLocaleString('zh-CN')} · {state(row)} · {row.snapshot.turns.filter(t => t.answer?.trim()).length} 条已确认回答</p>{selected?.snapshot.id === row.snapshot.id ? <ol className="mt-4 space-y-3">{row.snapshot.turns.map((turn, index) => <li key={index}><p className="text-sm font-medium">{turn.question}</p><p className="mt-1 whitespace-pre-wrap text-sm">{turn.answer || '尚未回答'}</p></li>)}</ol> : null}<div className="mt-3 flex flex-wrap gap-2">{onlyLocal ? <Button variant="outline" onClick={() => resume(row)}>{guestCompleted(row.snapshot) ? '查看评分与反馈' : '继续练习'}</Button> : null}{onSelectImport && row.snapshot.turns.some(turn => turn.answer?.trim()) ? <Button variant="outline" disabled={busy} onClick={() => onSelectImport(row.snapshot)}>选择导入账号</Button> : null}<Button variant="ghost" disabled={busy} onClick={() => { try { if(!window.confirm("确定删除这条本地记录？此操作无法恢复。"))return; removeGuestRecord(row.snapshot.id); setRows(readGuestHistory()); setSelected(null); onChange?.(); } catch { setError('本地记录删除失败。'); } }}>删除本地记录</Button></div></article>)}{drafts.length ? <details className="mt-5 border-t pt-4"><summary>可恢复草稿与旧空记录（{drafts.length}）</summary><p className="mt-2 text-sm text-muted-foreground">未确认有效回答，不计入正式历史。当前草稿保留在本标签页；旧空记录保留在此浏览器。</p>{drafts.map(row=><article className="mt-3" key={row.snapshot.id}><p className="text-sm">{row.snapshot.turns[0]?.question || '空草稿'}</p><div className="mt-2 flex flex-wrap gap-2">{onlyLocal ? <Button variant="outline" onClick={()=>resume(row)}>继续草稿</Button>:null}<Button variant="ghost" disabled={busy} onClick={()=>{if(!window.confirm('确定删除这个空草稿？'))return;try{removeGuestRecord(row.snapshot.id);setDrafts(readGuestDrafts(localStorage,sessionStorage));onChange?.();}catch{setError('草稿删除失败，请重试。');}}}>删除草稿</Button></div></article>)}</details>:null}</section>;
}
