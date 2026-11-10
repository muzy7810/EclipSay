"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

export default function ErrorPage({ error, retry }: { error: Error & { digest?: string }; retry: () => void }) {
  useEffect(() => {
    console.error("eclipsay_render_error", { digest: error.digest || null });
  }, [error]);

  return <main className="ds-v1 product-page flex min-h-[70vh] items-center justify-center px-5 py-12">
    <section className="ds-card product-panel w-full max-w-lg text-center">
      <p className="text-sm font-semibold text-primary">页面暂时无法显示</p>
      <h1 className="mt-2 text-2xl font-semibold">刚才的操作没有完成</h1>
      <p className="mt-3 text-sm leading-7 text-muted-foreground">已确认的回答通常仍保存在历史记录中。可以先重试；如果问题持续，请打开使用帮助，不要重复提交可能计费的评分请求。</p>
      {error.digest ? <p className="mt-3 break-all text-xs text-muted-foreground">问题编号：{error.digest}</p> : null}
      <div className="mt-6 flex flex-wrap justify-center gap-3">
        <Button type="button" onClick={() => retry()}>重新尝试</Button>
        <Button asChild variant="outline"><Link href="/history">查看训练历史</Link></Button>
        <Button asChild variant="ghost"><Link href="/help">使用帮助</Link></Button>
      </div>
    </section>
  </main>;
}
