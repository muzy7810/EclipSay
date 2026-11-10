import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "我的数据 | EclipSay",
  robots: { index: false, follow: false },
};

export default function AccountDataLayout({ children }: { children: React.ReactNode }) {
  return children;
}
