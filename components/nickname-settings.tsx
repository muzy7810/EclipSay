"use client";

import { useAuthState } from "@/components/auth-state-provider";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { nicknameError, profileRequest, type PublicProfile } from "@/lib/public-nickname";

export function NicknameSettings({ onContinue }: { onContinue?: () => void }) {
  const { user, markAuthenticated } = useAuthState();
  const [profile, setProfile] = useState<PublicProfile | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const request = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    request.current = controller;
    void profileRequest<PublicProfile>("/api/me", undefined, controller.signal).then((current) => {
      if (controller.signal.aborted) return;
      setProfile(current);
      setName(nicknameError(current.displayName) ? "" : current.displayName);
    }).catch((failure: Error) => { if (!controller.signal.aborted) setError(failure.message); });
    return () => controller.abort();
  }, [attempt]);

  useEffect(()=>{const update=(event:Event)=>{const change=(event as CustomEvent).detail;if(change?.owner===user?.id)setProfile(current=>current&&current.version===change.previousVersion?{...current,version:change.version}:current);};window.addEventListener("eclipsay-avatar-change",update);return()=>window.removeEventListener("eclipsay-avatar-change",update);},[user?.id]);
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profile || busy.current) return;
    const invalid = nicknameError(name);
    setError(invalid); setNotice("");
    if (invalid) return;
    busy.current = true;
    setPending(true);
    const signal = request.current?.signal;
    try {
      const updated = await profileRequest<PublicProfile>("/api/me", { displayName: name.trim(), expectedVersion: profile.version }, signal, user?.id);
      if (signal?.aborted) return;
      setProfile(updated); setName(updated.displayName); setNotice("公开昵称已保存。");
      if(user) markAuthenticated({...user,displayName:updated.displayName});
      onContinue?.();
    } catch (failure) {
      if (!signal?.aborted) setError(failure instanceof Error ? failure.message : "昵称未保存，请重试。");
    } finally {
      busy.current = false;
      if (!signal?.aborted) setPending(false);
    }
  }

  return <section id="nickname" className="ds-card product-panel scroll-mt-5" aria-labelledby="nickname-title">
    <h2 id="nickname-title" className="text-xl font-semibold">{onContinue ? "给自己取一个昵称" : "公开昵称"}</h2>
    <p id="nickname-hint" className="mt-2 text-sm leading-6 text-muted-foreground">昵称是你的训练身份。只有主动加入训练榜，昵称和有效训练天数才会公开。</p>
    {profile && !onContinue ? <p className="mt-2 text-sm text-muted-foreground">训练榜：{profile.leaderboardOptIn ? "已加入" : "未加入"} · <Link href="/leaderboard" className="text-primary underline">管理参与状态</Link></p> : null}
    {!profile && !error ? <p role="status" className="mt-3 text-sm">正在读取昵称…</p> : null}
    {profile ? <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={save}>
      <div className="min-w-0 flex-1 basis-48">
        <label htmlFor="public-nickname" className="mb-1 block text-sm font-medium">昵称</label>
        <Input id="public-nickname" aria-describedby="nickname-hint" autoComplete="off" className="h-11" value={name} onChange={(event) => setName(event.target.value)} disabled={pending} placeholder="输入公开昵称" />
      </div>
      <Button variant={onContinue ? "default" : "outline"} className="min-h-11" disabled={pending || !name.trim() || name.trim() === profile.displayName}>{pending ? "正在保存…" : onContinue ? "保存并继续" : "保存昵称"}</Button>
    </form> : null}
    {error ? <div className="mt-3 flex flex-wrap items-center gap-3">
      <p role="alert" className="text-sm text-destructive">{error}</p>
      <Button variant="ghost" disabled={pending} onClick={() => { setError(""); setProfile(null); setAttempt(attempt + 1); }}>重新读取昵称</Button>
    </div> : null}
    {notice ? <p role="status" className="product-notice product-notice--success mt-3">{notice}</p> : null}
    {onContinue ? <Button variant="ghost" disabled={pending} className="mt-3" onClick={onContinue}>暂时跳过，继续训练</Button> : null}
  </section>;
}
