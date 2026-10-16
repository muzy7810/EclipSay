type RateLimitOptions = {
  scope: string;
  limit: number;
  windowMs?: number;
};

type RateLimitBucket = {
  count: number;
  resetAt: number;
};

const buckets = new Map<string, RateLimitBucket>();
const MAX_BUCKETS = 2048;
let lastCleanupAt = Date.now();

function requestIp(request: Request) {
  const cloudflareIp = request.headers.get("cf-connecting-ip")?.trim();
  if (cloudflareIp) return cloudflareIp.slice(0, 128);
  const forwardedIp = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwardedIp) return forwardedIp.slice(0, 128);
  return request.headers.get("x-real-ip")?.trim().slice(0, 128) || "unknown";
}

export function enforceRateLimit(request: Request, options: RateLimitOptions) {
  const now = Date.now();
  const windowMs = options.windowMs ?? 60_000;
  if (now - lastCleanupAt >= windowMs) {
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
    lastCleanupAt = now;
  }

  // This bounds each instance even if callers rotate spoofed IP headers.
  // A distributed quota still has to be enforced at the hosting edge.
  const globalKey = `${options.scope}:instance`;
  const previousGlobal = buckets.get(globalKey);
  const global = !previousGlobal || previousGlobal.resetAt <= now
    ? { count: 0, resetAt: now + windowMs } : previousGlobal;
  if (global.count >= 120 || buckets.size >= MAX_BUCKETS) {
    return Response.json({ error: "当前请求较多，请稍后重试。", retryable: false },
      { status: 429, headers: { "Retry-After": String(Math.max(1, Math.ceil((global.resetAt - now) / 1000))) } });
  }
  const key = `${options.scope}:client:${requestIp(request)}`;
  const current = buckets.get(key);
  const bucket = !current || current.resetAt <= now
    ? { count: 0, resetAt: now + windowMs }
    : current;

  if (bucket.count >= options.limit) {
    const retryAfterSeconds = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    return Response.json(
      { error: "请求过于频繁，请稍后再试。", retryable: false },
      { status: 429, headers: { "Retry-After": String(retryAfterSeconds) } },
    );
  }

  global.count += 1;
  buckets.set(globalKey, global);
  bucket.count += 1;
  buckets.set(key, bucket);
  return null;
}
