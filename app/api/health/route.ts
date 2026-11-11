import { cloudbasePublishableKey } from "@/lib/server/cloudbase-publishable-key";
import { authSettings } from "@/lib/server/auth/http";

function authConfigured(): boolean {
  try {
    authSettings();
    return Boolean(cloudbasePublishableKey());
  } catch { return false; }
}

export const dynamic = "force-dynamic";

export function GET() {
  const configured = {
    auth: authConfigured(),
    model: Boolean(process.env.DEEPSEEK_API_KEY && process.env.DEEPSEEK_BASE_URL),
    asr: Boolean(process.env.TENCENT_ASR_APP_ID && process.env.TENCENT_ASR_SECRET_ID && process.env.TENCENT_ASR_SECRET_KEY),
  };
  const ready = Object.values(configured).every(Boolean);
  return Response.json({
    status: ready ? "ok" : "degraded",
    service: "eclipsay",
    checkedAt: new Date().toISOString(),
    configured,
  }, {
    status: ready ? 200 : 503,
    headers: { "Cache-Control": "no-store, max-age=0", "X-Content-Type-Options": "nosniff" },
  });
}
