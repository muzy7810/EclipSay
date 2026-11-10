export const dynamic = "force-dynamic";

export function GET() {
  const configured = {
    auth: Boolean(process.env.CLOUDBASE_ENV_ID && process.env.CLOUDBASE_PUBLISHABLE_KEY && process.env.ECLIPSAY_AUTH_COOKIE_SECRET),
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
