import type { Metadata } from "next";
import "./globals.css";
import { LanguageProvider } from "@/components/language-provider";
import { SiteShell } from "@/components/site-shell";

import { AccessGate } from "@/components/access-gate";
import { AuthStateProvider } from "@/components/auth-state-provider";

export const metadata: Metadata = {
  title: "EclipSay",
  description: "用 5 分钟训练即兴表达、概念解释和面试能力。",
  other: { "codex-preview": "development" },
  icons: { icon: "/favicon.svg", shortcut: "/favicon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body className="antialiased"><LanguageProvider><AuthStateProvider><SiteShell><AccessGate>{children}</AccessGate></SiteShell></AuthStateProvider></LanguageProvider></body></html>;
}
