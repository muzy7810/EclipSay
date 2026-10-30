"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { createRetrySession } from "@/lib/practice-session";
import { createIeltsSession } from "@/lib/ielts/session";
import { activateTraining, pendingTrainingRetry, finishTrainingRetry, trainingOwner, trainingRequest, type TrainingDetail, type TrainingSnapshot } from "@/lib/training-client";

type Cursor = { beforeCreatedAt: string; beforeId: string };
const modes = [["", "全部模式"], ["impromptu", "即兴表达"], ["concept", "概念解释"], ["defense", "答辩面试"], ["speech", "演讲"], ["ielts", "雅思口语"]];
function title(detail: TrainingDetail) { return detail.snapshot.turns[0]?.question || "训练记录"; }
function modeName(mode: string) { return modes.find(([id]) => id === mode)?.[1] || mode; }
function scoreLabel(detail: TrainingDetail) {
  const evaluation = detail.evaluations.at(-1);
  if (!evaluation) return "尚未评分";
  if (evaluation.status === "pending") return "评分处理中";
  if (evaluation.status === "failed") return evaluation.error_code === "EVALUATION_UNKNOWN" ? "评分结果待确认，勿重复调用" : "评分未完成，回答已保存";
  const result = evaluation.result as { overallBand?: number | null; contentPerformance?: { totalScore?: number } } | null;
  return detail.snapshot.mode === "ielts" ? `IELTS：${result?.overallBand ?? "综合分暂不可用"}${result?.overallBand == null ? "" : " / 9"}` : `内容评分：${result?.contentPerformance?.totalScore ?? "暂不可用"}`;
}
export default function HistoryPage() {
  const retryPending = useRef(false);
  const [items, setItems] = useState<TrainingDetail[]>([]);
  const [detail, setDetail] = useState<TrainingDetail | null>(null);
  const [mode, setMode] = useState("");
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [guest, setGuest] = useState<TrainingSnapshot | null>(null);
  const [consent, setConsent] = useState(false);
  const load = useCallback(async (next?: Cursor) => {
    setBusy(true); setError("");
    try {
      if (!(await trainingOwner())) throw new Error("请先前往账号页面登录，再查看训练历史。");
      const query = new URLSearchParams({ limit: "20", ...(mode ? { mode } : {}), ...(next || {}) });
      const result = await trainingRequest<{ items: TrainingDetail[]; nextCursor: Cursor | null }>(`?${query}`);
      setItems((previous) => next ? [...previous, ...result.items] : result.items); setCursor(result.nextCursor);
    } catch (caught) { setError(caught instanceof Error ? caught.message : "读取失败，请重试。"); }
    finally { setBusy(false); }
  }, [mode]);
  useEffect(() => {
    const timer = setTimeout(() => { void load();
      try {
        const raw = sessionStorage.getItem("speakup-session");
        const snapshot = raw ? JSON.parse(raw) as TrainingSnapshot : null;
        const bindings = JSON.parse(sessionStorage.getItem("eclipsay:training-bindings:v1") || "{}");
        if (snapshot && !bindings[snapshot.id] && snapshot.turns?.some((turn) => turn.answer?.trim())) setGuest(snapshot);
      } catch { /* No readable current guest record. */ }
      const id = new URLSearchParams(location.search).get("id");
      if (id) void trainingRequest<TrainingDetail>(`/${encodeURIComponent(id)}`).then(setDetail).catch((caught) => setError(caught.message));
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);
  async function open(item: TrainingDetail) {
    setBusy(true); setError("");
    try { const latest = await trainingRequest<TrainingDetail>(`/${item.session.id}`); setDetail(latest); history.replaceState(null, "", `/history?id=${item.session.id}`); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "记录不可读取。"); }
    finally { setBusy(false); }
  }
  async function resume(item: TrainingDetail, feedback = false) {
    setBusy(true); setError("");
    try { await activateTraining(await trainingRequest<TrainingDetail>(`/${item.session.id}`)); location.assign(item.snapshot.mode === "ielts" ? feedback ? "/ielts/result" : "/ielts/practice" : feedback ? "/feedback" : "/practice"); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "记录不可读取。"); setBusy(false); }
  }
  async function remove(item: TrainingDetail) {
    if (!window.confirm("确定删除这次训练及其回答和评分？此操作无法恢复。")) return;
    setBusy(true); setError("");
    try {
      await trainingRequest(`/${item.session.id}`, "DELETE", { expectedVersion: item.session.version }, `delete:${item.session.id}`);
      if (detail?.session.id === item.session.id) { setDetail(null); history.replaceState(null, "", "/history"); }
      setItems((previous) => previous.filter((entry) => entry.session.id !== item.session.id));
    } catch (caught) { setError(caught instanceof Error ? caught.message : "删除未完成，请重新读取记录后重试。"); }
    finally { setBusy(false); }
  }
  async function retry(item: TrainingDetail) {
    if (retryPending.current) return;
    retryPending.current = true;
    setBusy(true); setError("");
    try {
      const owner = await trainingOwner();
      if (!owner) throw new Error("请先登录再重练。");
      const next = pendingTrainingRetry(owner, item.session.id, () => {
      const snapshot = item.snapshot;
      if (snapshot.mode === "ielts") {
        const fresh = createIeltsSession(snapshot.scope);
        return { ...fresh, turns: snapshot.turns.map((turn) => ({ ...turn, answer: undefined, deliveryObservation: undefined, soe: undefined })), questionSet: snapshot.questionSet,
          currentPart: snapshot.turns[0].part, phase: snapshot.turns[0].part === 2 ? "part2_preparation" : snapshot.turns[0].part === 3 ? "part3_question" : "part1_question", retryOfSessionId: item.session.id };
      }
      return createRetrySession({ ...snapshot, id: item.session.id });
      });
      const created = await trainingRequest<TrainingDetail>("", "POST", { snapshot: next }, `retry:${next.id}`);
      await activateTraining(created);
      finishTrainingRetry(owner, item.session.id);
      location.assign(next.mode === "ielts" ? "/ielts/practice" : "/practice");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "重练创建失败。"); setBusy(false); retryPending.current = false; }
  }
  async function importGuest() {
    if (!guest || !consent || busy) return;
    setBusy(true); setError("");
    try {
      const imported = await trainingRequest<TrainingDetail>("/import", "POST", { snapshot: guest }, `import:${guest.id}`);
      await activateTraining(imported);
      setGuest(null); setConsent(false); await load();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "导入失败，请重试。"); }
    finally { setBusy(false); }
  }
  return <main className="ds-v1 min-h-screen px-5 py-8"><div className="mx-auto max-w-4xl">
    <nav className="flex gap-5 text-sm"><Link href="/">返回首页</Link><Link href="/account">账号</Link></nav>
    <h1 className="mt-7 text-2xl font-semibold">训练历史</h1>
    <p className="mt-3 text-sm text-muted-foreground">仅显示当前账号保存的记录。未保存的音频无法恢复，评分与训练完成状态分别记录。</p>
    {error ? <p role="alert" className="mt-5 rounded-lg border p-4 text-sm">{error}</p> : null}
    {guest ? <section className="mt-6 rounded-xl border p-5"><h2 className="font-semibold">导入当前可读取的游客记录</h2><p className="mt-2 text-sm">{guest.turns[0]?.question}</p><p className="mt-2 text-sm text-muted-foreground">只导入题目和已确认回答；游客评分不作为服务端评分保存。已丢失的其他历史无法导入。</p><label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />我确认将这条记录保存到当前账号</label><Button disabled={!consent || busy} onClick={() => void importGuest()} className="mt-4">确认导入</Button></section> : null}
    {detail ? <section className="mt-6 rounded-xl border p-5">
      <Button variant="ghost" onClick={() => { setDetail(null); history.replaceState(null, "", "/history"); }}>返回列表</Button>
      <h2 className="mt-4 text-xl font-semibold">{title(detail)}</h2><p className="mt-3 text-sm">{modeName(detail.snapshot.mode)} · {detail.snapshot.trainingLanguage} · {detail.session.status === "completed" ? "训练已完成" : "训练未完成"}</p><p className="mt-2 text-sm">{new Date(detail.session.created_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} · {scoreLabel(detail)}</p>
      {detail.session.background_snapshot?<details className="mt-5 rounded border p-4 text-sm"><summary>本次确认的背景与来源（版本 {detail.session.background_snapshot.profileVersion}）</summary><p className="mt-3 text-xs leading-6">此为当次快照，之后编辑或删除档案不会改变它；重练继承此快照。</p>{detail.session.background_snapshot.sources.map(source=><p key={source.id} className="mt-3 whitespace-pre-wrap leading-7">片段 {source.id.slice(0,8)}：{source.text}</p>)}{detail.session.job_description?<p className="mt-4 whitespace-pre-wrap border-t pt-3 leading-7">岗位要求（独立信息，非个人经历）：{detail.session.job_description}</p>:null}</details>:null}
      <ol className="mt-5 space-y-5">{detail.snapshot.turns.map((turn, index) => <li key={index} className="border-t pt-4"><h3 className="font-medium">{index + 1}. {turn.question}</h3>{'evidenceRefs' in turn&&turn.evidenceRefs?.length?<p className="mt-2 text-xs text-muted-foreground">来源：{turn.evidenceRefs.map(ref=>ref.startsWith('answer:')?`已确认回答 ${Number(ref.slice(7))+1}`:ref.slice(0,8)).join('、')}</p>:null}<p className="mt-2 whitespace-pre-wrap text-sm leading-7">{turn.answer || "本题尚无已确认回答"}</p></li>)}</ol>
      <div className="mt-6 flex flex-wrap gap-3">{detail.session.status === "completed" ? <Button disabled={busy} onClick={() => void resume(detail, true)}>查看评分与反馈</Button> : <Button disabled={busy} onClick={() => void resume(detail)}>继续训练</Button>}<Button disabled={busy} variant="outline" onClick={() => void retry(detail)}>同题重练</Button><Button disabled={busy} variant="outline" onClick={() => void remove(detail)}>删除记录</Button></div>
    </section> : <><label className="mt-6 block text-sm">模式筛选<select value={mode} onChange={(event) => setMode(event.target.value)} className="ml-3 rounded border bg-background p-2">{modes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><div className="mt-5 space-y-4">{items.map((item) => <article key={item.session.id} className="rounded-xl border p-5"><button onClick={() => void open(item)} disabled={busy} className="text-left text-base font-semibold hover:underline">{title(item)}</button><p className="mt-2 text-sm">{modeName(item.snapshot.mode)} · {item.snapshot.trainingLanguage} · {item.session.status === "completed" ? "已完成" : "未完成"} · {new Date(item.session.created_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}</p><p className="mt-2 text-sm text-muted-foreground">{scoreLabel(item)}</p><Button variant="ghost" onClick={() => void open(item)} disabled={busy} className="mt-3">查看详情</Button></article>)}</div>{!items.length && !busy ? <p className="mt-8 text-sm text-muted-foreground">当前筛选下暂无训练记录。</p> : null}{cursor ? <Button variant="outline" disabled={busy} onClick={() => void load(cursor)} className="mt-5">加载更多</Button> : null}</>}
    {busy ? <p role="status" className="mt-5 text-sm">正在处理…</p> : null}
  </div></main>;
}
