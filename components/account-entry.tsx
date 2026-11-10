"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { UserRound } from "lucide-react";
import { useRouter } from "next/navigation";
import { useAuthState } from "@/components/auth-state-provider";

export function AccountEntry() {
  const router = useRouter();
  const { status, signOut } = useAuthState();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const signedIn = status === "authenticated";
  const guest = status === "guest";

  async function logout() {
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError("");
    try {
      await signOut({ guestOnly: !signedIn });
      router.replace("/account");
      router.refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "退出未完成，请重试。");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-end gap-3">
      <Link href="/account" className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
        <UserRound aria-hidden="true" className="size-4" />{guest ? "游客" : "账号"}
      </Link>
      {signedIn || guest ? <button type="button" onClick={() => void logout()} disabled={pending} className="min-h-11 rounded-lg px-2 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50">{pending ? "正在退出…" : signedIn ? "退出登录" : "退出游客"}</button> : null}
      {error ? <span role="alert" className="text-sm text-destructive">{error}</span> : null}
    </div>
  );
}
