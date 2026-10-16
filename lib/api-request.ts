/** Limits apply while reading, including requests without Content-Length. */
class BodyError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export function rejectCrossSiteRequest(request: Request) {
  const origin = request.headers.get("origin");
  let sameOrigin = !origin;
  if (origin) {
    try {
      const source = new URL(origin);
      const target = new URL(request.url);
      const host = request.headers.get("host");
      // Next can construct Request.url from its internal listening address.
      // Compare the browser Origin with the HTTP authority, not that address.
      // Never trust client-supplied Forwarded/X-Forwarded-Host as an override.
      const validHost = host !== null && host.length > 0 && !/[\s,/@\\?#]/.test(host);
      const authority = validHost ? new URL(`${source.protocol}//${host}`) : target;
      sameOrigin = (source.protocol === "http:" || source.protocol === "https:")
        && origin === source.origin
        && (host === null || validHost)
        && source.host === authority.host
        // HTTPS may terminate at the proxy before an internal HTTP hop.
        && (source.protocol === target.protocol || (source.protocol === "https:" && target.protocol === "http:"));
    } catch { sameOrigin = false; }
  }
  if (request.headers.get("sec-fetch-site") === "cross-site" || !sameOrigin) {
    return Response.json({ error: "请从本站页面重新发起请求。", retryable: false }, { status: 403 });
  }
  return null;
}

async function readBytes(request: Request, maxBytes: number) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) throw new BodyError(413, "提交内容过大，请缩短后重试。");
  if (!request.body) throw new BodyError(400, "提交内容为空。");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  let expired = false;
  const timer = setTimeout(() => { expired = true; void reader.cancel().catch(() => undefined); }, 60_000);
  try {
    while (true) {
      request.signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (expired) throw new BodyError(408, "上传超时，请检查网络后重试。");
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        throw new BodyError(413, "提交内容过大，请缩短后重试。");
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    return bytes;
  } finally { clearTimeout(timer); reader.releaseLock(); }
}

function bodyFailure(error: unknown) {
  return Response.json({ error: error instanceof BodyError ? error.message : "提交内容无法读取，请重试。", retryable: false },
    { status: error instanceof BodyError ? error.status : 400 });
}

export async function readJsonRequest(request: Request, maxBytes = 524_288) {
  const rejected = rejectCrossSiteRequest(request);
  if (rejected) return { data: null, error: rejected };
  try {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new BodyError(415, "提交格式不正确。");
    const value: unknown = JSON.parse(new TextDecoder().decode(await readBytes(request, maxBytes)));
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new BodyError(400, "提交内容格式不正确。");
    return { data: value as Record<string, unknown>, error: null };
  } catch (error) { return { data: null, error: bodyFailure(error) }; }
}

export async function readFormRequest(request: Request, maxBytes: number) {
  const rejected = rejectCrossSiteRequest(request);
  if (rejected) return { data: null, error: rejected };
  try {
    const contentType = request.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().startsWith("multipart/form-data;")) throw new BodyError(415, "录音上传格式不正确。");
    const bytes = await readBytes(request, maxBytes);
    const data = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData();
    return { data, error: null };
  } catch (error) { return { data: null, error: bodyFailure(error) }; }
}
