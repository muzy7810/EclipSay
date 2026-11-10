import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Keep the disposable browser fixture separate from a user's live preview.
  distDir: process.env.ECLIPSAY_G3_BROWSER_REPLACEMENT === '1' ? '.next-g3-browser' : '.next',
  experimental: {
    serverActions: {
      bodySizeLimit: "4mb",
    },
  },
};

export default nextConfig;
