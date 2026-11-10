import Link from "next/link";

export function SiteFooter() {
  return <footer className="ds-v1 site-footer text-sm text-muted-foreground">
    <div className="page-shell flex flex-wrap items-center justify-between gap-4">
      <p>EclipSay · 表达训练与面试练习</p>
      <nav aria-label="网站信息" className="flex flex-wrap gap-x-5 gap-y-2">
        <Link href="/help" className="inline-flex min-h-11 items-center hover:text-foreground">使用帮助</Link>
        <Link href="/privacy" className="inline-flex min-h-11 items-center hover:text-foreground">隐私说明</Link>
        <Link href="/terms" className="inline-flex min-h-11 items-center hover:text-foreground">使用条款</Link>
        <Link href="/account/data" className="inline-flex min-h-11 items-center hover:text-foreground">我的数据</Link>
      </nav>
    </div>
  </footer>;
}
