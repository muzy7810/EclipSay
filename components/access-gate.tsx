"use client";
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Link from 'next/link';
import { isProductPath } from '@/lib/entry-flow';
import { useAuthState } from '@/components/auth-state-provider';

// This gate controls entry and guest consent. API authorization remains server-side.
const publicPaths = new Set(['/account', '/account/data', '/help', '/privacy', '/terms']);
const authenticatedOnlyPaths = new Set(['/leaderboard']);

export function AccessGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const { status, error, refresh } = useAuthState();
  const isPublic = publicPaths.has(pathname) || !isProductPath(pathname);
  const requiresAccount = authenticatedOnlyPaths.has(pathname);
  const allowed = status === "authenticated" || (status === "guest" && !requiresAccount);

  useEffect(() => {
    if (isPublic || status === "checking" || (status === "unavailable" && pathname !== "/") || allowed) return;
    const target = pathname + location.search;
    router.replace(target === "/" ? "/account" : `/account?next=${encodeURIComponent(target)}`);
  }, [allowed, isPublic, pathname, status, router]);

  if (isPublic || allowed) return children;
  return <main className="ds-v1 account-page flex min-h-screen items-center justify-center px-5 py-10">
    <div role="status" className="account-card w-full max-w-md p-7 text-center">
      {status === "unavailable" ? <>
        <h1 className="text-xl font-semibold">暂时无法确认登录状态</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{error || "账号服务暂时不可用，请稍后重试。"}</p>
        <button type="button" onClick={() => void refresh({ blocking: true })} className="mt-5 min-h-11 rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground">重新检查</button>
        <Link href="/account" className="mt-4 block min-h-11 text-sm text-primary">打开账号页</Link>
      </> : <>
        <h1 className="text-xl font-semibold">正在确认访问身份</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">正在恢复账号或游客状态，请稍候。</p>
      </>}
    </div>
  </main>;
}
