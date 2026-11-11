"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuthState } from "@/components/auth-state-provider";
import { SiteFooter } from "@/components/site-footer";

export function SiteShell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { status } = useAuthState();
  const training = path === "/" || /^\/(practice|interview|feedback|ielts)(\/|$)/.test(path);
  const focused = path === "/practice" || path === "/ielts/practice";
  const account = path === "/account" || path === "/account/data";
  const signingIn = (path === "/account" && status !== "authenticated") || (path === "/" && status !== "authenticated" && status !== "guest");
  const items = [
    ...(!signingIn ? [{ href: "/", label: "训练首页", active: training }] : []),
    ...(status === "authenticated" || status === "guest" ? [{ href: "/history", label: "训练历史", active: path === "/history" }] : []),
    ...(status === "authenticated" ? [{ href: "/leaderboard", label: "每周训练榜", active: path === "/leaderboard" }] : []),
    { href: "/account", label: status === "authenticated" ? "账号中心" : "登录 / 注册", active: account },
  ];
  return <div className="site-shell">
    {!focused && <a href="#main-content" className="skip-link">跳到主要内容</a>}
    <header className="ds-v1 site-header">
      <div className="page-shell site-header-inner">
        {focused || signingIn ? <span className="site-brand" translate="no"><span className="brand-mark" aria-hidden="true">E</span><span>EclipSay</span></span> : <Link href="/" className="site-brand" aria-label="EclipSay 训练首页" translate="no">
          <span className="brand-mark" aria-hidden="true">E</span><span>EclipSay</span>
        </Link>}
        {!focused && <nav aria-label="主导航" className="site-nav">
          {items.map(({ href, label, active }) => <Link key={href} href={href} data-active={active}
            aria-current={active ? path === href ? "page" : "location" : undefined}>{label}</Link>)}
        </nav>}
      </div>
    </header>
    <div id="main-content" tabIndex={-1} className="site-content">{children}</div>
    {!focused && <SiteFooter />}
  </div>;
}
