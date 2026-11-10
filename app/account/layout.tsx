import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "账号 | EclipSay",
  robots: { index: false, follow: false },
};

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
