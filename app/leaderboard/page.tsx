"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Check, LoaderCircle } from "lucide-react";
import { useAuthState } from "@/components/auth-state-provider";
import { Button } from "@/components/ui/button";
import { nicknameError, ProfileRequestError, profileRequest } from "@/lib/public-nickname";
import type { LeaderboardView } from "@/lib/server/leaderboard";
import { accountTrainingPages, TrainingRequestError } from "@/lib/training-client";
import { canResumeTraining, effectiveWeekday, leaderboardWeek } from "@/lib/weekly-training";

type Progress = { days: Set<number>; resumeId?: string };
const weekdays = ["一", "二", "三", "四", "五", "六", "日"];
const dateFormat = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", month: "long", day: "numeric" });

function loadError(failure: unknown, fallback: string) {
  if ((failure instanceof ProfileRequestError || failure instanceof TrainingRequestError) && failure.status === 401) {
    return "登录已失效，请重新登录。";
  }
  return failure instanceof TypeError || failure instanceof DOMException ? fallback
    : failure instanceof Error ? failure.message : fallback;
}

export default function LeaderboardPage() {
  const { status, user } = useAuthState();
  return status === "authenticated" && user ? <WeeklyBoard key={user.id} owner={user.id} /> : null;
}

function WeeklyBoard({ owner }: { owner: string }) {
  const { refresh } = useAuthState();
  const [board, setBoard] = useState<LeaderboardView | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState(false);
  const [boardError, setBoardError] = useState("");
  const [progressError, setProgressError] = useState("");
  const [actionMessage, setActionMessage] = useState<{ text: string; failed?: boolean }>();
  const [needsLogin, setNeedsLogin] = useState(false);
  const activeRequest = useRef<AbortController | null>(null);
  const participationRequest = useRef<AbortController | null>(null);
  const [displayTime, setDisplayTime] = useState(() => Date.now());
  useEffect(() => {
    const clock = window.setInterval(() => setDisplayTime(Date.now()), 60_000);
    return () => window.clearInterval(clock);
  }, []);

  const load = useCallback(async () => {
    activeRequest.current?.abort();
    const request = new AbortController();
    activeRequest.current = request;
    const { signal } = request;
    setBoard(null); setProgress(null); setLoading(true);
    setNeedsLogin(false); setBoardError(""); setProgressError("");
    let next: LeaderboardView;
    let week: ReturnType<typeof leaderboardWeek>;
    try {
      next = await profileRequest<LeaderboardView>("/api/leaderboard", undefined, signal);
      week = leaderboardWeek(next.weekStart, next.weekEndExclusive);
      if (signal.aborted) return;
      setBoard(next);
    } catch (failure) {
      if (signal.aborted) return;
      setBoardError(loadError(failure, "榜单暂时无法读取，请检查网络后重试。"));
      setNeedsLogin(failure instanceof ProfileRequestError && failure.status === 401);
      setLoading(false);
      return;
    }
    try {
      const days = new Set<number>();
      let resumeId: string | undefined;
      // History is ordered by creation time, so an older record may still have
      // completed this week. Read every page before reporting a complete total.
      for await (const records of accountTrainingPages(owner, signal)) {
        for (const record of records) {
          const day = effectiveWeekday(record, week);
          if (day !== null) days.add(day);
          if (!resumeId && canResumeTraining(record)) resumeId = record.session.id;
        }
        if (days.size === 7) break;
      }
      if (!signal.aborted) setProgress({ days, resumeId });
    } catch (failure) {
      if (signal.aborted) return;
      if (failure instanceof TrainingRequestError && failure.status === 401) {
        setBoard(null);
        setNeedsLogin(true);
        setBoardError("登录已失效，请重新登录。");
      } else setProgressError(loadError(failure, "个人进度暂时无法核实，请重新读取。"));
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, [owner]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    const onPageShow = (event: PageTransitionEvent) => { if (event.persisted) void load(); };
    window.addEventListener("pageshow", onPageShow);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", onPageShow);
      activeRequest.current?.abort();
      participationRequest.current?.abort();
    };
  }, [load]);

  async function setParticipation(join: boolean) {
    if (!board || participationRequest.current || (join && nicknameError(board.profile.displayName))) return;
    const request = new AbortController();
    participationRequest.current = request;
    setPending(true); setActionMessage(undefined);
    try {
      await profileRequest("/api/me", { leaderboardOptIn: join, expectedVersion: board.profile.version }, request.signal, owner);
      if (request.signal.aborted) return;
      setActionMessage({ text: join ? "已加入训练榜。" : "已退出训练榜。" });
      await load();
    } catch (failure) {
      if (request.signal.aborted) return;
      if (failure instanceof ProfileRequestError && failure.status === 401) {
        activeRequest.current?.abort();
        setBoard(null); setProgress(null); setLoading(false); setNeedsLogin(true);
        setBoardError("登录已失效，请重新登录。");
      } else setActionMessage({ text: loadError(failure, "未能确认设置已保存，请重新读取后再试。"), failed: true });
    } finally {
      participationRequest.current = null;
      if (!request.signal.aborted) setPending(false);
    }
  }

  const optedIn = board?.profile.leaderboardOptIn === true;
  const nickname = board && !nicknameError(board.profile.displayName) ? board.profile.displayName : null;
  const days = progress?.days.size;
  const inconsistent = Boolean(board?.me.rank != null && days !== undefined && days !== board.me.trainingDays);
  const rank = optedIn && !inconsistent ? board?.me.rank : null;

  return <main className="ds-v1 product-page weekly-page">
    <div className="product-container product-container--narrow">
      <header className="product-heading">
        <p className="text-sm font-semibold text-primary">个人成长</p>
        <h1>每周训练榜</h1>
        <p>按每周有效训练天数排名，记录你坚持练习的频率。评分高低不影响排名。</p>
      </header>
      {actionMessage ? <p role={actionMessage.failed ? "alert" : "status"} className="mt-4 text-sm">{actionMessage.text}</p> : null}
      {!board && loading ? <p role="status" className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle aria-hidden="true" className="size-4 animate-spin" />正在读取本周榜单…</p> : null}
      {boardError ? <section className="ds-card mt-6 p-5">
        <p role="alert" className="text-sm text-destructive">{boardError}</p>
        {needsLogin
          ? <Button className="mt-3" onClick={() => void refresh({ blocking: true })}>重新检查登录</Button>
          : <Button variant="outline" className="mt-3" onClick={() => void load()}>重新读取榜单</Button>}
      </section> : null}

      {board ? <>
        <section className="ds-card product-panel mt-6" aria-labelledby="progress-title">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 id="progress-title">我的本周进度</h2>
              <p className="mt-1 text-sm text-muted-foreground">{dateFormat.format(Date.parse(board.weekStart))}至{dateFormat.format(Date.parse(board.weekEndExclusive) - 1)} · 北京时间</p>
            </div>
            <span className="product-tag">{optedIn ? days === 0 ? "已加入 · 待首次有效训练" : "已加入" : "未加入榜单"}</span>
          </div>

          {progress ? <>
            <p className="mt-5 text-3xl font-semibold tabular-nums">{days} <span className="text-lg text-muted-foreground">/ 7 天</span></p>
            <ul aria-label="周一至周日的有效训练日期" className="mt-4 grid grid-cols-7 gap-1.5 sm:gap-2">
              {weekdays.map((day, index) => {
                const done = progress.days.has(index);
                const today = displayTime >= Date.parse(board.weekStart) + index * 86_400_000 && displayTime < Date.parse(board.weekStart) + (index + 1) * 86_400_000;
                return <li key={day} aria-label={"周" + day + (done ? "已达成" : "未达成")} aria-current={today ? "date" : undefined} data-complete={done} className="week-day">
                  <span aria-hidden="true">{today ? <span className="week-today">今天</span> : day}</span>{done ? <Check aria-hidden="true" className="size-3.5" /> : <span aria-hidden="true">·</span>}
                </li>;
              })}
            </ul>
            {days === 0 ? <p className="mt-4 text-sm leading-6 text-muted-foreground">
              {progress.resumeId ? "还有一项未完成的训练。完成练习、确认回答并成功评分后，对应日期才会计入。"
                : "本周暂无满足计入条件的训练。完成练习、确认回答并成功评分后，对应日期会显示为已达成。"}
            </p> : !optedIn ? <p className="mt-4 text-sm text-muted-foreground">个人进度仅自己可见。加入后，本周已经达标的日期也会计入排名。</p> : null}
            <div className="mt-4 flex flex-wrap gap-2">
              {days === 0 ? <Button asChild><Link href={progress.resumeId ? "/history?id=" + encodeURIComponent(progress.resumeId) : "/"}>{progress.resumeId ? "查看并继续训练" : "开始练习"}</Link></Button> : null}
              <Button asChild variant="ghost"><Link href="/history">查看训练历史</Link></Button>
            </div>
          </> : progressError ? <p role="alert" className="mt-4 text-sm text-destructive">{progressError} <Button variant="ghost" onClick={() => void load()}>重新读取</Button></p>
            : <p role="status" className="mt-4 text-sm text-muted-foreground">正在核对个人训练记录…</p>}
        </section>

        <section className="ds-card product-panel mt-5" aria-labelledby="rank-title">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h2 id="rank-title">本周排名</h2>
            <span className="text-sm text-muted-foreground">按有效训练天数排序</span>
          </div>
          {rank ? <p className="mt-2 text-sm font-medium text-primary">你的本周排名：第 {rank} 名</p>
            : <p className="mt-2 text-sm text-muted-foreground">{inconsistent ? "个人进度和排名刚发生变化，请重新读取。" : optedIn ? "暂无可展示的个人排名" : "你尚未加入排名"}</p>}
          {board.entries.length ? <ol className="mt-4 divide-y rounded-lg border">
            {board.entries.map((item, index) => <li key={index} className="grid grid-cols-[2.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 px-3 py-2.5 text-sm sm:px-4">
              <span className="font-semibold tabular-nums text-primary">#{item.rank}</span>
              <span className="break-words font-medium">{item.displayName}</span>
              <span className="text-right tabular-nums">{item.trainingDays} 天</span>
            </li>)}
          </ol> : <p className="product-empty mt-4">本周暂无满足条件的参与者。{optedIn ? "你的个人进度仍可在上方查看。" : "可在下方设置参与。"}</p>}
          {board.entries.length === 200 ? <p className="mt-3 text-xs text-muted-foreground">榜单最多展示 200 位参与者。</p> : null}
        </section>

        <details className="mt-5 border-b border-border pb-3 text-sm">
          <summary className="min-h-8 cursor-pointer font-semibold">哪些训练会计入排名？</summary>
          <ul className="list-disc space-y-2 pl-5 text-sm leading-6 text-muted-foreground">
            <li>即兴表达、概念解释、模拟面试、演讲和雅思口语都可计入。记录需在当前账号下完成、有已确认回答，并至少有一次成功评分。</li>
            <li>以完成时间归属日期，评分成功保存后才计入。统计周期为北京时间周一 00:00 至下周一 00:00，含起点。同一天多次达标只算一天。</li>
            <li>相同天数并列（例如 1、1、2 名）。加入时计入本周加入前已达标的训练；退出后停止公开，个人进度仍可查看。删除训练后，其对应日期会按剩余记录重新统计。</li>
          </ul>
        </details>

        <section className="ds-card product-panel mt-5" aria-labelledby="participation-title">
          <h2 id="participation-title">参与设置</h2>

          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {optedIn && !nickname ? "你的账号已选择参与。请先补充有效昵称；旧的默认或疑似联系方式昵称暂不公开、不参与排名。" : "榜单仅展示公开昵称、有效训练天数和名次。头像、题目、回答和账号标识不公开。保存有效昵称后，可自行选择是否加入。"}
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button asChild variant={nickname ? "ghost" : "outline"}><Link href="/account#nickname">{nickname ? "打开账号资料" : "前往账号补充昵称"}</Link></Button>
            {optedIn ? <Button variant="outline" disabled={pending} onClick={() => void setParticipation(false)}>退出训练榜</Button>
              : <Button disabled={pending || !nickname} onClick={() => void setParticipation(true)}>加入训练榜</Button>}
            <Button variant="ghost" disabled={loading || pending} onClick={() => { setActionMessage(undefined); void load(); }}>刷新榜单和进度</Button>
          </div>
        </section>
      </> : null}
    </div>
  </main>;
}
