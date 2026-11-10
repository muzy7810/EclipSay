import Link from "next/link";

export default function NotFound() {
  return <main className="ds-v1 product-page flex min-h-[70vh] items-center justify-center px-5 py-12">
    <section className="ds-card product-panel w-full max-w-lg text-center">
      <p className="text-sm font-semibold text-primary">404</p>
      <h1 className="mt-2 text-2xl font-semibold">没有找到这个页面</h1>
      <p className="mt-3 text-sm leading-7 text-muted-foreground">链接可能已经失效，或者地址输入有误。</p>
      <Link href="/" className="mt-6 inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-sm font-semibold text-primary-foreground">返回训练首页</Link>
    </section>
  </main>;
}
