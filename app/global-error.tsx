"use client";

import Link from "next/link";

export default function GlobalError({ retry }: { error: Error & { digest?: string }; retry: () => void }) {
  return <html lang="zh-CN"><body style={{ margin: 0, minHeight: "100vh", display: "grid", placeItems: "center", background: "#f7f5fb", color: "#24212c", fontFamily: "system-ui, sans-serif" }}>
    <main style={{ maxWidth: 560, margin: 24, padding: 28, borderRadius: 18, background: "white", border: "1px solid #ded8ea", textAlign: "center" }}>
      <h1 style={{ margin: 0, fontSize: 26 }}>EclipSay 暂时无法打开</h1>
      <p style={{ margin: "14px 0 0", lineHeight: 1.8 }}>请重新尝试。已经保存的回答和历史记录不会因为这次界面错误自动删除。</p>
      <button type="button" onClick={() => retry()} style={{ marginTop: 22, minHeight: 44, padding: "0 18px", border: 0, borderRadius: 10, background: "#5645d4", color: "white", fontWeight: 600, cursor: "pointer" }}>重新尝试</button>
      <p><Link href="/">返回训练首页</Link></p>
    </main>
  </body></html>;
}
