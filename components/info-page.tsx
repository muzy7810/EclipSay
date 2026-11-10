import type { ReactNode } from "react";
import Link from "next/link";

type InfoPageKey = "help" | "privacy" | "terms";
type InfoSection = { id: string; title: string; children: ReactNode };

const links: Array<{ key: InfoPageKey; href: string; label: string }> = [
  { key: "help", href: "/help", label: "使用帮助" },
  { key: "privacy", href: "/privacy", label: "隐私说明" },
  { key: "terms", href: "/terms", label: "使用条款" },
];

export function InfoPage({
  current,
  eyebrow,
  title,
  description,
  meta,
  sections,
}: {
  current: InfoPageKey;
  eyebrow: string;
  title: string;
  description: string;
  meta?: string;
  sections: InfoSection[];
}) {
  return <main className="ds-v1 info-page product-page">
    <div className="product-container">
      <div className="info-layout mx-auto grid gap-8 lg:grid-cols-[13rem_minmax(0,44rem)] lg:items-start lg:gap-14">
        <aside className="info-sidebar">
          <p className="section-kicker">EclipSay 信息</p>
          <nav aria-label="站点信息" className="mt-4 flex flex-wrap gap-x-5 gap-y-1 lg:grid">
            {links.map((link) => <Link key={link.key} href={link.href} aria-current={current === link.key ? "page" : undefined} className="inline-flex min-h-10 items-center text-sm text-muted-foreground hover:text-foreground">{link.label}</Link>)}
            <Link href="/account/data" className="inline-flex min-h-10 items-center text-sm text-muted-foreground hover:text-foreground">我的数据</Link>
          </nav>
        </aside>

        <article className="info-article min-w-0">
          <header>
            <p className="text-sm font-semibold text-primary">{eyebrow}</p>
            <h1 className="mt-2 text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{title}</h1>
            <p className="mt-4 text-sm leading-7 text-muted-foreground sm:text-base">{description}</p>
            {meta ? <p className="mt-3 text-xs text-muted-foreground">{meta}</p> : null}
          </header>

          <nav aria-label="本页目录" className="info-toc mt-7">
            {sections.map((section, index) => <a key={section.id} href={`#${section.id}`}><span>{String(index + 1).padStart(2, "0")}</span>{section.title}</a>)}
          </nav>

          <div className="info-sections mt-8">
            {sections.map((section) => <section key={section.id} id={section.id} className="scroll-mt-6">
              <h2>{section.title}</h2>
              <div className="info-section-body">{section.children}</div>
            </section>)}
          </div>

          <footer className="info-end-nav mt-10">
            <Link href="/account/data">查看我的数据</Link>
            <Link href={current === "help" ? "/privacy" : "/help"}>{current === "help" ? "隐私说明" : "使用帮助"}</Link>
          </footer>
        </article>
      </div>
    </div>
  </main>;
}
