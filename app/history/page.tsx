"use client";
import { useRouter } from "next/navigation";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { createRetrySession, type PracticeSession } from "@/lib/practice-session";
import { createIeltsSession } from "@/lib/ielts/session";
import { accountTrainingPages, activateTraining, forgetDeletedTraining, pendingTrainingRetry, finishTrainingRetry, trainingOwner, trainingRequest, type TrainingCursor, type TrainingDetail, type TrainingSnapshot, type TrainingEvaluation } from "@/lib/training-client";

import { useAuthState } from "@/components/auth-state-provider";
import { GuestRecords } from "@/components/guest-records";

import { trainingState, uniqueTrainings } from "@/lib/training-state";
import { canResumeTraining, hasSuccessfulScore } from "@/lib/weekly-training";
import { interviewCompletionNotice, presentInterviewQuestion, publicInterviewEvidenceRefs } from "@/lib/background-contract";
const modes = [["", "全部模式"], ["impromptu", "即兴表达"], ["concept", "概念解释"], ["defense", "模拟面试"], ["speech", "演讲"], ["ielts", "雅思口语"]];
function title(detail: TrainingDetail) {
  const question=detail.snapshot.turns[0]?.question;
  if(!question)return "训练记录";
  return detail.snapshot.mode==="defense" ? presentInterviewQuestion(question).question : question;
}
function modeName(mode: string) { return modes.find(([id]) => id === mode)?.[1] || mode; }
function latestEvaluation(detail: TrainingDetail): TrainingEvaluation | undefined { return detail.evaluations.filter((item) => item.status === "succeeded").at(-1); }
function contentOf(detail: TrainingDetail) {
  const result = latestEvaluation(detail)?.result as { contentPerformance?: { totalScore?: number; summaryTitle?: string; mainProblem?: string; mainIssueEvidence?: string; nextStep?: string } } | null;
  return result?.contentPerformance;
}
function scoreOf(detail: TrainingDetail): string | null {
  const result = latestEvaluation(detail)?.result as { overallBand?: number | null; contentPerformance?: { totalScore?: number } } | null;
  if (detail.snapshot.mode === "ielts") return result?.overallBand == null ? null : `${result.overallBand} / 9`;
  return result?.contentPerformance?.totalScore == null ? null : `${result.contentPerformance.totalScore} / 100`;
}
function scoreLabel(detail: TrainingDetail) {
  const evaluation = detail.evaluations.at(-1);
  if (!evaluation) return "尚未评分";
  if (evaluation.status === "pending") return "评分处理中";
  if (evaluation.status === "failed") return evaluation.error_code === "EVALUATION_UNKNOWN" ? "评分结果待确认" : "评分失败，回答已保存";
  const result = evaluation.result as { overallBand?: number | null; contentPerformance?: { totalScore?: number } } | null;
  return detail.snapshot.mode === "ielts" ? `IELTS：${result?.overallBand ?? "综合分暂不可用"}${result?.overallBand == null ? "" : " / 9"}` : `内容评分：${result?.contentPerformance?.totalScore ?? "暂不可用"}`;
}
function completionNotice(detail:TrainingDetail):string|null {
  return detail.snapshot.mode==="defense" ? interviewCompletionNotice(detail.snapshot as PracticeSession,"zh") : null;
}
export default function HistoryPage() {
  const { status, user } = useAuthState();
  return <HistoryView key={user?.id ?? status} owner={user?.id} />;
}

function HistoryView({ owner }: { owner?: string }) {
  const router = useRouter();
  const retryPending = useRef(false);
  const importHeading = useRef<HTMLHeadingElement>(null);
  const localOnly = !owner;
  const detailRequest = useRef(0);
  const listRequest = useRef<AbortController | null>(null);
  useEffect(()=>()=>listRequest.current?.abort(),[]);
  const [items, setItems] = useState<TrainingDetail[]>([]);
  const [drafts, setDrafts] = useState<TrainingDetail[]>([]);
  const [draftError, setDraftError] = useState("");
  const [detail, setDetail] = useState<TrainingDetail | null>(null);
  const [mode, setMode] = useState("");
  const [cursor, setCursor] = useState<TrainingCursor | null>(null);
  const [busy, setBusy] = useState(!localOnly);
  const [error, setError] = useState("");
  const [guest, setGuest] = useState<TrainingSnapshot | null>(null);
  const [consent, setConsent] = useState(false);
  const [overviewItems, setOverviewItems] = useState<TrainingDetail[]>([]);
  const load = useCallback(async (next?: TrainingCursor) => {
    listRequest.current?.abort();const request=new AbortController();listRequest.current=request;
    setBusy(true); setError("");
    try {
      if (localOnly) return;
      const query = new URLSearchParams({ limit: "20", ...(mode ? { mode } : {}), ...(next || {}) });
      const result = await trainingRequest<{ items: TrainingDetail[]; nextCursor: TrainingCursor | null }>(`?${query}`, "GET", undefined, undefined, request.signal);
      if(request.signal.aborted)return;
      if(result.items.some(item=>item.session.owner_id!==owner)) throw new Error("账号已变化，请重新读取历史。");
      setItems((previous) => uniqueTrainings(next ? [...previous, ...result.items] : result.items)); setCursor(result.nextCursor);
    } catch (caught) { if(!request.signal.aborted)setError(caught instanceof Error ? caught.message : "读取失败，请重试。"); }
    finally { if(!request.signal.aborted)setBusy(false); }
  }, [localOnly, mode, owner]);
  const [overviewError, setOverviewError] = useState(false);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const loadOverview = useCallback(async (signal?: AbortSignal) => {
    if (!owner) return;
    setOverviewLoading(true); setOverviewError(false);
    try {
      const rows: TrainingDetail[] = [];
      for await (const page of accountTrainingPages(owner, signal)) rows.push(...page);
      if (!signal?.aborted) setOverviewItems(uniqueTrainings(rows));
    } catch {
      if (!signal?.aborted) { setOverviewItems([]); setOverviewError(true); }
    } finally {
      if (!signal?.aborted) setOverviewLoading(false);
    }
  }, [owner]);
  useEffect(() => {
    if(!owner) return;
    const controller=new AbortController();
    void (async()=>{try{const rows:TrainingDetail[]=[];for await(const page of accountTrainingPages(owner,controller.signal,"drafts"))rows.push(...page);if(!controller.signal.aborted)setDrafts(uniqueTrainings(rows));}catch{if(!controller.signal.aborted)setDraftError("草稿暂时无法读取，请刷新后重试。");}})();
    return()=>controller.abort();
  },[owner]);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => void loadOverview(controller.signal), 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [loadOverview]);
  useEffect(() => {
    if (localOnly) return;
    const timer = setTimeout(() => { void load();
      try {
        const raw = sessionStorage.getItem("speakup-session");
        const snapshot = raw ? JSON.parse(raw) as TrainingSnapshot : null;
        const bindings = JSON.parse(sessionStorage.getItem("eclipsay:training-bindings:v1") || "{}");
        if (snapshot && !bindings[snapshot.id] && snapshot.turns?.some((turn) => turn.answer?.trim())) setGuest(snapshot);
      } catch { /* No readable current guest record. */ }
    }, 0);
    return () => clearTimeout(timer);
  }, [load, localOnly]);

  useEffect(() => {
    if (localOnly) return;
    let active = true;
    function readDetail() {
      const request = ++detailRequest.current;
      const id = new URLSearchParams(location.search).get("id");
      setDetail(null);
      setError("");
      if (!id) return;
      void trainingRequest<TrainingDetail>(`/${encodeURIComponent(id)}`).then((result) => {
        if (active && request === detailRequest.current) setDetail(result);
      }).catch((failure: Error) => {
        if (active && request === detailRequest.current) setError(failure.message);
      });
    }
    const timer = setTimeout(readDetail, 0);
    window.addEventListener("popstate", readDetail);
    return () => { active = false; clearTimeout(timer); window.removeEventListener("popstate", readDetail); };
  }, [localOnly]);

  function open(item: TrainingDetail) {
    history.pushState(null, "", `/history?id=${encodeURIComponent(item.session.id)}`);
    const request = ++detailRequest.current;
    setBusy(true); setError("");
    void trainingRequest<TrainingDetail>(`/${encodeURIComponent(item.session.id)}`).then((latest) => {
      if (request === detailRequest.current) setDetail(latest);
    }).catch((failure: Error) => {
      if (request === detailRequest.current) setError(failure.message);
    }).finally(() => setBusy(false));
  }
  async function resume(item: TrainingDetail, feedback = false) {
    setBusy(true); setError("");
    try { await activateTraining(await trainingRequest<TrainingDetail>(`/${item.session.id}`)); router.push(item.snapshot.mode === "ielts" ? feedback ? "/ielts/result" : "/ielts/practice" : feedback ? "/feedback" : "/practice"); }
    catch (caught) { setError(caught instanceof Error ? caught.message : "记录不可读取。"); setBusy(false); }
  }
  async function remove(item: TrainingDetail) {
    if (!window.confirm("确定删除这次训练及其回答和评分？此操作无法恢复。")) return;
    setBusy(true); setError("");
    try {
      const confirmation = await trainingRequest<{ id?: string; deleted?: boolean }>(`/${item.session.id}`, "DELETE", { expectedVersion: item.session.version }, `delete:${item.session.id}`);
      if (confirmation.id !== item.session.id || confirmation.deleted !== true) throw new Error("暂时无法确认删除结果，请重新读取记录或重试。");
      if(owner)forgetDeletedTraining(item.session.id,owner);
      if (detail?.session.id === item.session.id) { detailRequest.current++; setDetail(null); history.replaceState(null, "", "/history"); }
      setItems((previous) => previous.filter((entry) => entry.session.id !== item.session.id));
      setOverviewItems((previous) => previous.filter((entry) => entry.session.id !== item.session.id));
      setDrafts(previous=>previous.filter(entry=>entry.session.id!==item.session.id));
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
      const created = await trainingRequest<TrainingDetail>("", "POST", { snapshot: next }, `retry:${next.id}`, undefined, owner);
      await activateTraining(created);
      finishTrainingRetry(owner, item.session.id);
      router.push(next.mode === "ielts" ? "/ielts/practice" : "/practice");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "重练创建失败。"); setBusy(false); retryPending.current = false; }
  }
  async function importGuest() {
    if (!guest || !consent || busy) return;
    setBusy(true); setError("");
    try {
      const imported = await trainingRequest<TrainingDetail>("/import", "POST", { snapshot: guest }, `import:${guest.id}`, undefined, owner);
      await activateTraining(imported);
      detailRequest.current++; setDetail(imported); history.pushState(null, "", `/history?id=${imported.session.id}`);
      setGuest(null); setConsent(false); await load(); await loadOverview();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "导入失败，请重试。"); }
    finally { setBusy(false); }
  }
  function selectGuestImport(snapshot: TrainingSnapshot) {
    setGuest(snapshot); setConsent(false); setError("");
    setTimeout(() => importHeading.current?.focus(), 0);
  }
  const completedOverview = overviewItems.filter((item) => ["completed","scored"].includes(trainingState(item)));
  const scoredCount = completedOverview.filter(hasSuccessfulScore).length;
  const nextTraining = overviewItems.find(canResumeTraining);
  const pendingCount = overviewItems.filter((item) => trainingState(item)==="in_progress").length;
  const comparable = new Map<string, TrainingDetail>();
  for (const item of completedOverview) {
    if (!comparable.has(item.snapshot.mode) && scoreOf(item)) comparable.set(item.snapshot.mode, item);
  }
  const latestAction = completedOverview.find((item) => Boolean(contentOf(item)?.nextStep));
  const detailContent = detail ? contentOf(detail) : undefined;
  if (localOnly) return <main className="ds-v1 product-page history-page"><div className="product-container product-container--standard">
    <header className="product-heading"><h1>游客训练记录</h1><p>记录仅保存在当前浏览器。登录后可自行选择导入的记录。</p></header>
    <div className="mt-4 flex flex-wrap gap-2"><Button asChild><Link href="/">开始练习</Link></Button><Button asChild variant="outline"><Link href="/account?next=%2Fhistory">登录账号</Link></Button></div>
    <GuestRecords onlyLocal />
  </div></main>;
  return <main className="ds-v1 product-page history-page"><div className="product-container product-container--standard">
    <header className="product-heading"><h1>{detail ? "训练详情" : "训练历史"}</h1><p>查看账号保存的练习、完成状态和评分。</p></header>
    {error ? <p role="alert" className="mt-5 rounded-lg border p-4 text-sm">{error} <Button variant="ghost" disabled={busy} onClick={() => window.location.reload()}>重新读取</Button></p> : null}
    {!detail ? <section className="ds-card product-panel mt-6" aria-labelledby="overview-title">
      <h2 id="overview-title">账号训练概览</h2>
      <details className="mt-2 text-sm text-muted-foreground"><summary>历史与统计说明</summary><p className="max-w-prose leading-6">至少确认一条非空回答才计入历史；已完成包含尚未评分的训练，已评分指其中成功评分的次数。<Link href="/leaderboard" className="text-primary underline">每周有效训练天数</Link>另按达标日期去重。</p></details>
      {overviewError ? <p role="alert" className="mt-4 text-sm text-destructive">暂时无法读取账号概览。 <Button variant="ghost" onClick={() => void loadOverview()}>重试</Button></p>
        : overviewLoading ? <p role="status" className="mt-4 text-sm text-muted-foreground">正在读取概览…</p> : overviewItems.length ? <>
        <dl className="mt-4 grid grid-cols-3 gap-2 sm:gap-3">
          {[["已完成", completedOverview.length], ["已评分", scoredCount], ["未完成", pendingCount]].map(([label, count]) => (
            <div key={label} className="history-metric rounded-lg px-3 py-2.5">
              <dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 font-semibold tabular-nums">{count}</dd>
            </div>
          ))}
        </dl>
        {nextTraining ? <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border p-3">
          <div className="min-w-0 flex-1 basis-48"><p className="text-xs text-muted-foreground">上次未完成的训练</p><p className="mt-1 truncate text-sm font-medium">{title(nextTraining)}</p></div>
          <Button variant="outline" disabled={busy} onClick={() => void resume(nextTraining)}>继续上次训练</Button>
        </div> : null}
        {comparable.size ? <div className="mt-5"><p className="text-xs font-semibold text-muted-foreground">各模式最新可比较评分</p><div className="mt-2 flex flex-wrap gap-2">{Array.from(comparable.entries()).map(([itemMode, item]) => <span key={itemMode} className="rounded-lg border px-3 py-2 text-sm">{modeName(itemMode)} · {scoreOf(item)}</span>)}</div><p className="mt-2 text-xs text-muted-foreground">百分制内容评分与 IELTS 分数分开展示，不跨模式平均。</p></div> : null}
        {latestAction && contentOf(latestAction) ? <div className="mt-5 rounded-lg border border-primary/15 bg-primary/5 p-4"><p className="text-xs font-semibold text-primary">下一步训练</p><p className="mt-2 text-base font-semibold leading-7">{contentOf(latestAction)?.mainProblem}</p><p className="mt-2 text-sm leading-6 text-muted-foreground">{contentOf(latestAction)?.nextStep}</p><Button disabled={busy} size="sm" className="mt-4" onClick={() => void retry(latestAction)}>按这条反馈重练</Button></div> : null}
      </> : <p className="product-empty mt-4">账号暂无训练记录。</p>}
    </section> : null}
    {!detail && (drafts.length>0 || draftError) ? <section className="ds-card product-panel mt-6"><h2>可恢复草稿与旧空记录</h2><p className="mt-2 text-sm text-muted-foreground">尚无有效回答，不计入历史、概览和排行榜。旧记录保留，由你选择继续或删除。</p>{draftError ? <p role="alert">{draftError}</p> : drafts.map(item=><article key={item.session.id} className="mt-3 border-t pt-3"><p>{title(item)}</p><div className="mt-2 flex flex-wrap gap-2">{canResumeTraining(item)?<Button variant="outline" disabled={busy} onClick={()=>void resume(item)}>继续草稿</Button>:null}<Button variant="ghost" disabled={busy} onClick={()=>open(item)}>查看</Button><Button variant="ghost" disabled={busy} onClick={()=>void remove(item)}>删除草稿</Button></div></article>)}</section> : null}
    <GuestRecords hideWhenEmpty busy={busy} onSelectImport={selectGuestImport} />
    {guest ? <section className="ds-card product-panel mt-6"><h2 ref={importHeading} tabIndex={-1} className="font-semibold">确认导入这条游客记录</h2><p className="mt-2 text-sm">{guest.turns[0]?.question}</p><p className="mt-2 text-sm text-muted-foreground">只导入题目和已确认回答；游客评分不作为服务端评分保存。本地原记录保留，重复导入不会创建副本。</p><details className="mt-3 text-sm"><summary>核对这条记录的回答</summary><ol className="mt-3 space-y-3">{guest.turns.filter(turn => turn.answer?.trim()).map((turn, index) => <li key={index}><p className="font-medium">{turn.question}</p><p className="mt-1 whitespace-pre-wrap">{turn.answer}</p></li>)}</ol></details><label className="mt-4 flex items-center gap-2 text-sm"><input type="checkbox" disabled={busy} checked={consent} onChange={(event) => setConsent(event.target.checked)} />我确认将这条记录保存到当前账号</label><Button disabled={!consent || busy} onClick={() => void importGuest()} className="mt-4">确认导入</Button></section> : null}
    {detail ? <section className="ds-card product-panel mt-6">
      <Button variant="ghost" onClick={() => { detailRequest.current++; setDetail(null); history.replaceState(null, "", "/history"); }}>返回列表</Button>
      <h2 className="mt-4 text-xl font-semibold">{title(detail)}</h2><p className="mt-3 text-sm">{modeName(detail.snapshot.mode)} · {detail.snapshot.trainingLanguage === "en" ? "英语" : "中文"} · {trainingState(detail)==="draft" ? "空回答草稿（不计入历史）" : detail.session.status === "completed" ? "训练已完成" : "训练未完成"}</p><p className="mt-2 text-sm">{new Date(detail.session.created_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })} · {scoreLabel(detail)}</p>
      {completionNotice(detail) ? <p role="status" className="mt-4 rounded-lg bg-[var(--ds-primary-subtle)] p-3 text-sm leading-6">{completionNotice(detail)}</p> : null}
      {detailContent ? <div className="mt-5 rounded-xl border border-primary/15 bg-primary/5 p-4"><p className="text-xs font-semibold text-primary">本次复盘</p><p className="mt-2 text-base font-semibold leading-7">{detailContent.mainProblem}</p>{detailContent.mainIssueEvidence ? <p className="mt-2 text-sm leading-6 text-muted-foreground">依据：{detailContent.mainIssueEvidence}</p> : null}<p className="mt-3 rounded-lg bg-background/70 p-3 text-sm leading-6">{detailContent.nextStep}</p></div> : null}
      {detail.session.background_snapshot?<details className="mt-5 rounded border p-4 text-sm"><summary>本次确认的背景与来源（版本 {detail.session.background_snapshot.profileVersion}）</summary><p className="mt-3 text-xs leading-6">此为当次快照，之后编辑或删除档案不会改变它；重练继承此快照。</p>{detail.session.background_snapshot.sources.map(source=><p key={source.id} className="mt-3 whitespace-pre-wrap leading-7">片段 {source.id.slice(0,8)}：{source.text}</p>)}{detail.session.job_description?<p className="mt-4 whitespace-pre-wrap border-t pt-3 leading-7">岗位要求（独立信息，非个人经历）：{detail.session.job_description}</p>:null}</details>:null}
      <ol className="mt-5 space-y-5">{detail.snapshot.turns.map((turn, index) => {const refs=publicInterviewEvidenceRefs('evidenceRefs' in turn?turn.evidenceRefs??[]:[]);return <li key={index} className="border-t pt-4"><h3 className="font-medium">{index + 1}. {turn.question}</h3>{refs.length?<p className="mt-2 text-xs text-muted-foreground">来源：{refs.map(ref=>ref.startsWith('answer:')?`已确认回答 ${Number(ref.slice(7))+1}`:ref.slice(0,8)).join('、')}</p>:null}<p className="mt-2 whitespace-pre-wrap text-sm leading-7">{turn.answer || "本题尚无已确认回答"}</p></li>;})}</ol>
      <div className="mt-6 flex flex-wrap gap-3">{detail.session.status === "completed" && trainingState(detail)!=="draft" ? <Button disabled={busy} onClick={() => void resume(detail, true)}>{hasSuccessfulScore(detail) ? "查看评分与反馈" : "查看评分状态"}</Button> : canResumeTraining(detail) ? <Button disabled={busy} onClick={() => void resume(detail)}>继续训练</Button> : null}<Button disabled={busy} variant="outline" onClick={() => void retry(detail)}>同题重练</Button><Button disabled={busy} variant="outline" onClick={() => void remove(detail)}>删除记录</Button></div>
    </section> : <><label className="mt-6 block text-sm">模式筛选<select value={mode} onChange={(event) => setMode(event.target.value)} className="ml-3 rounded border bg-background p-2">{modes.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><div className="mt-5 space-y-4">{items.map((item) => <article key={item.session.id} className="ds-card product-panel"><button onClick={() => void open(item)} disabled={busy} className="text-left text-base font-semibold hover:underline">{title(item)}</button><p className="mt-2 text-sm text-muted-foreground">{modeName(item.snapshot.mode)} · {item.snapshot.trainingLanguage === "zh" ? "中文" : "英语"} · {new Date(item.session.created_at).toLocaleString("zh-CN", { timeZone: "Asia/Shanghai" })}</p><div className="mt-2 flex flex-wrap gap-2"><span className="product-tag" data-positive={item.session.status === "completed"}>{item.session.status === "completed" ? "已完成" : "未完成"}</span><span className="product-tag" data-positive={hasSuccessfulScore(item)}>{scoreLabel(item)}</span></div><Button variant="ghost" onClick={() => void open(item)} disabled={busy} className="mt-3">查看详情</Button></article>)}</div>{!items.length && !cursor && !busy && !error ? <p className="product-empty mt-8">当前筛选下暂无训练记录。 <Link href="/" className="font-medium text-primary underline">开始练习</Link></p> : null}{cursor ? <Button variant="outline" disabled={busy} onClick={() => void load(cursor)} className="mt-5">加载更多</Button> : null}</>}
    {busy ? <p role="status" className="mt-5 text-sm">正在处理…</p> : null}
  </div></main>;
}
