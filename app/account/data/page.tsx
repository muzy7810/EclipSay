"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Cloud, Download, HardDrive, LoaderCircle, LogIn, ShieldCheck, Trash2, UserRound } from "lucide-react";
import { useAuthState } from "@/components/auth-state-provider";
import { GuestRecords } from "@/components/guest-records";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { clearAccountSensitiveBrowserState } from "@/lib/auth-client";
import { clearGuestLocalData, GUEST_HISTORY_KEY, readGuestHistory, type GuestRecord } from "@/lib/guest-history";

type PurgeResult = {
  profileMatched: boolean;
  trainingProfilesDeleted: number;
  trainingSessionsDeleted: number;
  turnsDeleted: number;
  evaluationsDeleted: number;
  credentialsDeleted: false;
};

async function errorMessage(response: Response): Promise<string> {
  const payload = await response.json().catch(() => ({})) as { error?: { message?: string } };
  return payload.error?.message || "操作没有完成，请稍后重试。";
}

export default function AccountDataPage() {
  const { status, user, error: authError, refresh } = useAuthState();
  const [busy, setBusy] = useState<"download" | "purge" | "local" | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [eraseText, setEraseText] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [purged, setPurged] = useState<PurgeResult | null>(null);
  const [guestRows, setGuestRows] = useState<GuestRecord[]>([]);
  const [guestViewVersion, setGuestViewVersion] = useState(0);

  const syncGuestRows = useCallback(() => {
    setGuestRows(readGuestHistory());
    setGuestViewVersion((current) => current + 1);
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(syncGuestRows, 0);
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === GUEST_HISTORY_KEY) syncGuestRows();
    };
    const onPageShow = () => syncGuestRows();
    window.addEventListener("storage", onStorage);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.clearTimeout(initial);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [syncGuestRows]);

  async function authenticatedRequest(path: string, init: RequestInit = {}) {
    let response = await fetch(path, { ...init, cache: "no-store", redirect: "error" });
    if (response.status !== 401) return response;
    await refresh({ blocking: true });
    response = await fetch(path, { ...init, cache: "no-store", redirect: "error" });
    return response;
  }

  async function download() {
    if (status !== "authenticated") return;
    setBusy("download");
    setError("");
    setNotice("");
    try {
      const response = await authenticatedRequest("/api/me/data");
      if (!response.ok) throw new Error(await errorMessage(response));
      const blob = await response.blob();
      const href = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = href;
      anchor.download = `eclipsay-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 1000);
      setNotice("数据导出已开始下载。文件包含题目、回答、档案、评分和训练事件。");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "数据导出没有完成，请重试。");
    } finally {
      setBusy(null);
    }
  }

  async function purge() {
    if (!confirmed || eraseText.trim() !== "删除") {
      setError("请先勾选确认，并输入“删除”。");
      return;
    }
    if (!window.confirm("确定永久清除当前账号的全部学习数据？该操作无法恢复，但登录账号会保留。")) return;
    setBusy("purge");
    setError("");
    setNotice("");
    try {
      const response = await authenticatedRequest("/api/me/data", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmation: "DELETE_MY_LEARNING_DATA" }),
      });
      if (!response.ok) throw new Error(await errorMessage(response));
      const payload = await response.json() as { data: PurgeResult };
      setPurged(payload.data);
      setConfirmed(false);
      setEraseText("");
      const cacheCleared = clearAccountSensitiveBrowserState();
      setNotice(cacheCleared
        ? "账号学习数据已清除，登录账号仍保留。"
        : "账号学习数据已清除，但浏览器临时状态未能完全清除，请检查站点存储权限。");
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "学习数据没有清除，请重试。");
    } finally {
      setBusy(null);
    }
  }

  async function clearLocal() {
    if (!window.confirm("确定清除当前浏览器中的游客记录、临时训练和本地评分缓存？此操作无法恢复。")) return;
    setBusy("local");
    setError("");
    setNotice("");
    try {
      clearGuestLocalData();
      syncGuestRows();
      await refresh({ blocking: false });
      setNotice("当前浏览器中的 EclipSay 游客数据已清除。");
    } catch {
      setError("浏览器存储无法清除，请检查浏览器站点权限。");
    } finally {
      setBusy(null);
    }
  }

  const identityLabel = status === "authenticated" ? "已登录账号" : status === "guest" ? "游客" : status === "anonymous" ? "未登录" : status === "checking" ? "身份检查中" : "账号服务不可用";
  const identityDescription = status === "authenticated"
    ? `当前账号：${user?.displayName || "EclipSay用户"}。下方账号数据区只读取此账号的云端学习记录。`
    : status === "guest"
      ? "你正在使用游客体验。游客记录只保存在当前浏览器，不会自动同步到账号。"
      : status === "anonymous"
        ? "你尚未登录，也不是当前标签页中的游客。可以查看此浏览器已有记录，或登录后管理账号数据。"
        : status === "checking"
          ? "正在恢复或验证现有登录状态，确认前不会展示账号数据操作。"
          : "暂时无法确认当前身份。为防止误操作，账号数据功能已暂停。";

  return <main className="ds-v1 account-data-page product-page">
    <div className="product-container product-container--standard">
      <Link href="/account" className="inline-flex min-h-11 items-center gap-2 text-sm text-primary"><ArrowLeft className="size-4" />返回账号中心</Link>
      <header className="product-heading mt-3 max-w-3xl">
        <div className="flex items-center gap-2 text-primary"><ShieldCheck aria-hidden="true" className="size-5" /><span className="text-sm font-semibold">数据与隐私</span></div>
        <h1>我的数据</h1>
        <p className="mt-3 text-sm leading-7 text-muted-foreground sm:text-base">账号数据与游客数据分别管理。这里只执行你明确确认的下载、查看和清除操作。</p>
      </header>

      <section className="account-data-identity mt-7" aria-labelledby="identity-title">
        <div className="flex min-w-0 items-start gap-3">
          <span className="account-data-icon">{status === "authenticated" ? <Cloud aria-hidden="true" className="size-5" /> : <UserRound aria-hidden="true" className="size-5" />}</span>
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 id="identity-title" className="text-base font-semibold">当前身份</h2><span className="rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground">{identityLabel}</span></div><p className="mt-2 text-sm leading-6 text-muted-foreground">{identityDescription}</p></div>
        </div>
        {status === "anonymous" || status === "guest" ? <Button asChild className="mt-4 w-full sm:w-auto"><Link href="/account?next=%2Faccount%2Fdata"><LogIn className="size-4" />{status === "guest" ? "登录并管理账号" : "登录账号"}</Link></Button> : null}
        {status === "unavailable" ? <div className="mt-4"><p role="alert" className="text-sm text-destructive">{authError || "暂时无法确认账号状态。"}</p><Button type="button" variant="outline" className="mt-3" onClick={() => void refresh({ blocking: true })}>重新检查身份</Button></div> : null}
        {status === "checking" ? <p role="status" className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />正在确认账号状态…</p> : null}
      </section>

      {error ? <p role="alert" className="mt-5 rounded-xl bg-[var(--ds-error-subtle)] p-4 text-sm leading-6 text-[var(--ds-error)]">{error}</p> : null}
      {notice ? <p role="status" className="mt-5 rounded-xl bg-[var(--ds-success-subtle)] p-4 text-sm leading-6 text-[var(--ds-success)]">{notice}</p> : null}

      {status === "authenticated" ? <>
        <section className="account-data-section mt-6" aria-labelledby="download-title">
          <div className="account-data-section-heading"><span className="account-data-icon"><Download aria-hidden="true" className="size-5" /></span><div><h2 id="download-title" className="text-lg font-semibold">下载账号数据</h2><p>导出当前账号的档案、来源、训练、回答、评分和活动事件。</p></div></div>
          <p className="mt-3 text-sm leading-7 text-muted-foreground">导出文件不包含密码、令牌或服务器访问凭据。下载开始后，请妥善保管本地文件。</p>
          <Button className="mt-4" disabled={busy !== null} onClick={() => void download()}>{busy === "download" ? <LoaderCircle className="size-4 animate-spin" /> : <Download className="size-4" />}下载我的数据</Button>
        </section>


      </> : null}

      <section className="mt-8" aria-labelledby="guest-data-title">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><div className="flex items-center gap-2 text-primary"><HardDrive aria-hidden="true" className="size-5" /><span className="text-sm font-semibold">此浏览器</span></div><h2 id="guest-data-title" className="mt-2 text-xl font-semibold">游客本地数据</h2></div><span className="rounded-full bg-[var(--ds-surface-subtle)] px-3 py-1.5 text-xs text-muted-foreground">{guestRows.length} 条记录</span></div>
        <p className="mt-2 max-w-3xl text-sm leading-7 text-muted-foreground">这些是保存在当前浏览器中的游客练习，不属于账号云端数据，也不会自动上传。换浏览器或清除站点数据后无法恢复。</p>
        <GuestRecords key={guestViewVersion} onlyLocal busy={busy !== null} onChange={syncGuestRows} />
        <div className="mt-4 flex flex-wrap gap-3"><Button type="button" variant="outline" disabled={busy !== null} onClick={() => void clearLocal()}>{busy === "local" ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}清除本机游客数据</Button></div>
      </section>
      {status === "authenticated" ? (
        <section className="account-data-section account-data-danger mt-6" aria-labelledby="purge-title">
          <div className="account-data-section-heading"><span className="account-data-icon"><Trash2 aria-hidden="true" className="size-5" /></span><div><h2 id="purge-title" className="text-lg font-semibold">永久清除账号学习数据</h2><p>仅删除此账号的云端学习数据，登录身份会保留。</p></div></div>
          <p className="mt-3 text-sm leading-7 text-muted-foreground">这会删除简历档案、训练会话、回答、评分、榜单参与状态和活动事件；已经下载的旧文件不会从你的设备中删除。</p>
          <label className="mt-4 flex items-start gap-2 text-sm leading-6"><input type="checkbox" checked={confirmed} disabled={busy !== null} onChange={(event) => setConfirmed(event.target.checked)} className="mt-1 size-4" />我理解此操作无法恢复，并确认清除当前账号的全部学习数据。</label>
          <label htmlFor="erase-confirmation" className="mt-4 block text-sm font-medium">输入“删除”继续</label>
          <Input id="erase-confirmation" value={eraseText} onChange={(event) => setEraseText(event.target.value)} disabled={busy !== null} maxLength={8} className="mt-2 max-w-xs" autoComplete="off" />
          <Button type="button" variant="outline" className="mt-4 border-destructive/30 text-destructive" disabled={busy !== null || !confirmed || eraseText.trim() !== "删除"} onClick={() => void purge()}>{busy === "purge" ? <LoaderCircle className="size-4 animate-spin" /> : <Trash2 className="size-4" />}清除账号学习数据</Button>
          {purged ? <p className="mt-4 rounded-lg bg-[var(--ds-surface-subtle)] p-3 text-xs leading-6 text-muted-foreground">已删除 {purged.trainingProfilesDeleted} 份档案、{purged.trainingSessionsDeleted} 次训练、{purged.turnsDeleted} 条回答和 {purged.evaluationsDeleted} 份评分。登录身份未删除。</p> : null}
        </section>
      ) : null}
    </div>
  </main>;
}
