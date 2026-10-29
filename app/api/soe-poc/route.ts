import { enforceRateLimit } from "@/lib/api-rate-limit";
import { readFormRequest } from "@/lib/api-request";
import { executePaidResponse } from "@/lib/server/quota/request";

// Each SOE-N request stays below 60 seconds; IELTS Part 2 may need several requests.
const MAX_SECONDS = 120;
const SEGMENT_SECONDS = 58;
const TIMEOUT_MS = 75_000;

function readWav(bytes: Uint8Array) {
  if (bytes.length < 44 || new TextDecoder().decode(bytes.subarray(0, 4)) !== "RIFF"
    || new TextDecoder().decode(bytes.subarray(8, 12)) !== "WAVE") return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sampleRate = 0;
  let channels = 0;
  let bits = 0;
  let dataBytes = 0;
  let dataStart = 0;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const type = new TextDecoder().decode(bytes.subarray(offset, offset + 4));
    const size = view.getUint32(offset + 4, true);
    if (offset + 8 + size > bytes.length) return null;
    if (type === "fmt " && size >= 16) {
      if (view.getUint16(offset + 8, true) !== 1) return null;
      channels = view.getUint16(offset + 10, true);
      sampleRate = view.getUint32(offset + 12, true);
      bits = view.getUint16(offset + 22, true);
    }
    if (type === "data") { dataBytes = size; dataStart = offset + 8; }
    offset += 8 + size + (size % 2);
  }
  if (sampleRate !== 16_000 || channels !== 1 || bits !== 16 || !dataBytes) return null;
  return { duration: dataBytes / (sampleRate * channels * bits / 8), pcm: bytes.subarray(dataStart, dataStart + dataBytes) };
}

function asWav(pcm: Uint8Array) {
  const wav = new Uint8Array(44 + pcm.length);
  const view = new DataView(wav.buffer);
  const label = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) wav[offset + index] = value.charCodeAt(index);
  };
  label(0, "RIFF"); view.setUint32(4, 36 + pcm.length, true); label(8, "WAVE");
  label(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true);
  view.setUint16(22, 1, true); view.setUint32(24, 16_000, true);
  view.setUint32(28, 32_000, true); view.setUint16(32, 2, true);
  view.setUint16(34, 16, true); label(36, "data"); view.setUint32(40, pcm.length, true);
  wav.set(pcm, 44);
  return wav;
}

async function signedUrl(appId: string, secretId: string, secretKey: string, voiceId: string) {
  const now = Math.floor(Date.now() / 1000);
  const params: Record<string, string> = {
    eval_mode: "3", expired: String(now + 300), nonce: String(Math.floor(Math.random() * 1_000_000_000) + 1),
    rec_mode: "1", ref_text: "", score_coeff: "4.0", secretid: secretId,
    server_engine_type: "16k_en", timestamp: String(now), voice_format: "1", voice_id: voiceId,
  };
  const query = Object.entries(params).sort(([a], [b]) => a.localeCompare(b));
  const path = `soe.cloud.tencent.com/soe/api/${appId}?${query.map(([key, value]) => `${key}=${value}`).join("&")}`;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secretKey), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const signature = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(path)))));
  const encoded = new URLSearchParams([...query, ["signature", signature]]);
  return `wss://soe.cloud.tencent.com/soe/api/${appId}?${encoded.toString()}`;
}

class SoeProviderError extends Error {
  constructor(readonly response: unknown) {
    super("SOE-N provider rejected the request");
  }
}

function evaluate(url: string, audio: Uint8Array, signal: AbortSignal) {
  return new Promise<unknown[]>((resolve, reject) => {
    signal.throwIfAborted();
    const socket = new WebSocket(url);
    const messages: unknown[] = [];
    let finished = false;
    let sentAudio = false;
    const timer = setTimeout(() => fail("SOE-N timed out"), TIMEOUT_MS);
    const onAbort = () => fail("SOE-N cancelled");
    const cleanup = () => { clearTimeout(timer); signal.removeEventListener("abort", onAbort); };
    const fail = (reason: string) => {
      if (finished) return;
      finished = true;
      cleanup();
      socket.close();
      reject(new Error(reason));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    socket.addEventListener("message", (event) => {
      if (finished) return;
      try {
        const message = JSON.parse(String(event.data)) as { code?: number; final?: number };
        messages.push(message);
        if (message.code !== undefined && message.code !== 0) {
          finished = true;
          cleanup();
          socket.close();
          reject(new SoeProviderError(message));
          return;
        }
        if (!sentAudio) {
          sentAudio = true;
          socket.send(audio);
          socket.send(JSON.stringify({ type: "end" }));
          return;
        }
        if (message.final === 1) {
          finished = true;
          cleanup();
          socket.close();
          resolve(messages);
        }
      } catch {
        fail("Invalid SOE-N response");
      }
    });
    socket.addEventListener("error", () => fail("SOE-N connection failed"));
    socket.addEventListener("close", () => {
      if (!finished) fail("SOE-N closed before final result");
    });
  });
}

export async function POST(request: Request) {
  if (process.env.TENCENT_SOE_POC_ENABLED !== "1") {
    return Response.json({ error: "SOE-N PoC is disabled" }, { status: 503 });
  }
  const limited = enforceRateLimit(request, { scope: "soe-poc", limit: 6 });
  if (limited) return limited;
  const appId = process.env.TENCENT_SOE_APP_ID || process.env.TENCENT_ASR_APP_ID;
  const secretId = process.env.TENCENT_SOE_SECRET_ID || process.env.TENCENT_ASR_SECRET_ID;
  const secretKey = process.env.TENCENT_SOE_SECRET_KEY || process.env.TENCENT_ASR_SECRET_KEY;
  if (!appId || !secretId || !secretKey) return Response.json({ error: "SOE-N credentials are missing" }, { status: 503 });

  const incoming = await readFormRequest(request, 44 + 16_000 * 2 * MAX_SECONDS + 65_536);
  if (incoming.error) return incoming.error;
  const file = incoming.data!.get("audio");
  if (!(file instanceof File)) return Response.json({ error: "WAV audio is required" }, { status: 400 });
  if (file.size > 44 + 16_000 * 2 * MAX_SECONDS) return Response.json({ error: "IELTS recording supports up to 120 seconds" }, { status: 413 });
  const audio = new Uint8Array(await file.arrayBuffer());
  const parsed = readWav(audio);
  if (parsed === null || parsed.duration > MAX_SECONDS) return Response.json({ error: "Expected 16 kHz mono PCM WAV, up to 120 seconds" }, { status: 422 });

  const segmentCount = Math.ceil(parsed.duration / SEGMENT_SECONDS);
  const segmentBytes = Math.ceil(parsed.pcm.length / segmentCount / 2) * 2;
  const jobs: Array<{ offset: number; pcm: Uint8Array }> = [];
  for (let offset = 0; offset < parsed.pcm.length; offset += segmentBytes) {
    jobs.push({ offset, pcm: parsed.pcm.subarray(offset, Math.min(offset + segmentBytes, parsed.pcm.length)) });
  }
  const audioHash = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", audio)), (value) => value.toString(16).padStart(2, "0")).join("");
  return executePaidResponse(request, { kind: "soe", units: jobs.length, input: { audioHash } }, async () => {

  const voiceId = crypto.randomUUID();
  const startedAt = performance.now();
  const batchController = new AbortController();
  const signal = AbortSignal.any([request.signal, batchController.signal]);
  try {
    // Keep each request below 60 seconds and avoid a near-empty final segment.
    // At most three bounded segments for a 120s answer. Preserve source order.
    const segments = await Promise.all(jobs.map(async ({ offset, pcm }, index) => {
      const segmentStartedAt = performance.now();
      const segmentId = `${voiceId}-${index + 1}`;
      const wav = parsed.pcm.length <= segmentBytes ? audio : asWav(pcm);
      let rawMessages: unknown[];
      try {
        rawMessages = await evaluate(await signedUrl(appId, secretId, secretKey, segmentId), wav, signal);
      } catch (error) {
        console.error("ielts_soe_segment_failed", {
          segment: index + 1,
          offsetSeconds: offset / 32_000,
          durationSeconds: pcm.length / 32_000,
          error: error instanceof Error ? error.message : String(error),
        });
        throw error;
      }
      const final = [...rawMessages].reverse().find((item) => Boolean((item as { result?: unknown }).result)) as { result?: unknown } | undefined;
      if (!final?.result) throw new Error("SOE-N returned no evaluation result");
      console.info("ielts_soe_segment_timing", { segment: index + 1, elapsedMs: Math.round(performance.now() - segmentStartedAt) });
      return { offsetSeconds: offset / 32_000, durationSeconds: pcm.length / 32_000, rawMessages, result: final.result };
    }));
    return Response.json({ voiceId, durationSeconds: parsed.duration, segments, rawMessages: segments.length === 1 ? segments[0].rawMessages : undefined, result: segments.length === 1 ? segments[0].result : null }, { headers: { "Server-Timing": `evaluation;dur=${Math.round(performance.now() - startedAt)}` } });
  } catch (error) {
    batchController.abort();
    if (error instanceof SoeProviderError) {
      return Response.json({ error: error.message, providerResponse: error.response, voiceId }, { status: 502 });
    }
    return Response.json({ error: error instanceof Error ? error.message : "SOE-N request failed", voiceId }, { status: 502 });
  }
  });
}
