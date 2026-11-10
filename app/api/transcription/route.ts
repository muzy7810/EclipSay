import { enforceRateLimit } from "@/lib/api-rate-limit";
import { readFormRequest } from "@/lib/api-request";
import { executePaidResponse } from "@/lib/server/quota/request";

type TencentSentenceResult = {
  Response?: {
    RequestId?: string;
    Result?: string;
    AudioDuration?: number;
    WordList?: Array<{ Word?: string; StartTime?: number; EndTime?: number }>;
    Error?: { Code?: string; Message?: string };
  };
};

class TencentApiFailure extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryable: boolean,
    readonly code?: string,
  ) {
    super(message);
  }
}

const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const PROVIDER_TIMEOUT_MS = 45_000;

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  const stride = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += stride) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + stride, bytes.length)));
  }
  return btoa(binary);
}

function bytesToHex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha256(value: string) {
  return bytesToHex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

async function hmacSha256(key: Uint8Array, value: string) {
  const cryptoKey = await crypto.subtle.importKey("raw", new Uint8Array(key), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, new TextEncoder().encode(value)));
}

function writeText(view: DataView, offset: number, value: string) {
  for (let index = 0; index < value.length; index += 1) view.setUint8(offset + index, value.charCodeAt(index));
}

function createPcmWav(pcm: Uint8Array, sampleRate: number, channels: number, bitsPerSample: number) {
  const buffer = new ArrayBuffer(44 + pcm.length);
  const view = new DataView(buffer);
  const blockAlign = channels * (bitsPerSample / 8);
  writeText(view, 0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  writeText(view, 8, "WAVE");
  writeText(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeText(view, 36, "data");
  view.setUint32(40, pcm.length, true);
  new Uint8Array(buffer, 44).set(pcm);
  return new Uint8Array(buffer);
}

function splitWav(audioBuffer: ArrayBuffer, secondsPerChunk = 50) {
  const bytes = new Uint8Array(audioBuffer);
  const view = new DataView(audioBuffer);
  if (bytes.length < 44 || String.fromCharCode(...bytes.subarray(0, 4)) !== "RIFF"
    || String.fromCharCode(...bytes.subarray(8, 12)) !== "WAVE") {
    throw new TencentApiFailure("录音文件格式不正确，请重新录制。", 422, false, "InvalidWav");
  }

  let sampleRate = 16_000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataLength = 0;
  let hasFormat = false;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const chunkId = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const chunkLength = view.getUint32(offset + 4, true);
    const contentStart = offset + 8;
    if (contentStart + chunkLength > bytes.length) {
      throw new TencentApiFailure("录音文件不完整，请重新录制。", 422, false, "TruncatedWav");
    }
    if (chunkId === "fmt " && chunkLength >= 16) {
      hasFormat = true;
      if (view.getUint16(contentStart, true) !== 1) {
        throw new TencentApiFailure("录音文件格式不正确，请重新录制。", 422, false, "UnsupportedWav");
      }
      channels = view.getUint16(contentStart + 2, true);
      sampleRate = view.getUint32(contentStart + 4, true);
      bitsPerSample = view.getUint16(contentStart + 14, true);
    }
    if (chunkId === "data") {
      dataStart = contentStart;
      dataLength = Math.min(chunkLength, bytes.length - contentStart);
      break;
    }
    offset = contentStart + chunkLength + (chunkLength % 2);
  }
  if (!hasFormat || dataStart < 0 || !dataLength || dataLength % 2 !== 0 || sampleRate !== 16_000 || channels !== 1 || bitsPerSample !== 16) {
    throw new TencentApiFailure("录音文件格式不正确，请重新录制。", 422, false, "UnsupportedWav");
  }

  const bytesPerSecond = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const maxPcmBytes = Math.floor((bytesPerSecond * secondsPerChunk) / blockAlign) * blockAlign;
  const pcm = bytes.subarray(dataStart, dataStart + dataLength);
  const chunks: Array<{ wav: Uint8Array; startMs: number }> = [];
  for (let offset = 0; offset < pcm.length; offset += maxPcmBytes) {
    chunks.push({
      wav: createPcmWav(pcm.subarray(offset, Math.min(offset + maxPcmBytes, pcm.length)), sampleRate, channels, bitsPerSample),
      startMs: Math.round((offset / bytesPerSecond) * 1000),
    });
  }
  return chunks;
}

async function recognizeSentenceChunk(
  wav: Uint8Array,
  engine: string,
  secretId: string,
  secretKey: string,
  signal: AbortSignal,
) {
  const host = "asr.ap-guangzhou.tencentcloudapi.com";
  const service = "asr";
  const timestamp = Math.floor(Date.now() / 1000);
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const contentType = "application/json; charset=utf-8";
  const body = JSON.stringify({
    ProjectId: 0,
    SubServiceType: 2,
    EngSerViceType: engine,
    SourceType: 1,
    VoiceFormat: "wav",
    Data: bytesToBase64(wav),
    DataLen: wav.length,
    FilterDirty: 0,
    FilterModal: 0,
    FilterPunc: 0,
    ConvertNumMode: 1,
    WordInfo: 1,
  });
  const signedHeaders = "content-type;host";
  const canonicalHeaders = `content-type:${contentType}\nhost:${host}\n`;
  const canonicalRequest = `POST\n/\n\n${canonicalHeaders}\n${signedHeaders}\n${await sha256(body)}`;
  const credentialScope = `${date}/${service}/tc3_request`;
  const stringToSign = `TC3-HMAC-SHA256\n${timestamp}\n${credentialScope}\n${await sha256(canonicalRequest)}`;
  const secretDate = await hmacSha256(new TextEncoder().encode(`TC3${secretKey}`), date);
  const secretService = await hmacSha256(secretDate, service);
  const secretSigning = await hmacSha256(secretService, "tc3_request");
  const signature = bytesToHex((await hmacSha256(secretSigning, stringToSign)).buffer);
  const authorization = `TC3-HMAC-SHA256 Credential=${secretId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const response = await fetch(`https://${host}`, {
    method: "POST",
    redirect: "error", cache: "no-store",
    headers: {
      Authorization: authorization,
      "Content-Type": contentType,
      Host: host,
      "X-TC-Action": "SentenceRecognition",
      "X-TC-Region": "ap-guangzhou",
      "X-TC-Timestamp": String(timestamp),
      "X-TC-Version": "2019-06-14",
    },
    body,
    signal,
  });
  const payload = await response.json().catch(() => ({})) as TencentSentenceResult;
  const providerError = payload.Response?.Error;
  if (!response.ok || providerError) {
    const code = providerError?.Code || `HTTP_${response.status}`;
    const retryable = response.status >= 500 || /Internal|Unavailable|LimitExceeded|RequestLimit/i.test(code);
    throw new TencentApiFailure(
      providerError?.Message || "语音识别标准接口调用失败。",
      response.status >= 400 ? response.status : 502,
      retryable,
      code,
    );
  }
  return {
    transcript: payload.Response?.Result?.trim() || "",
    requestId: payload.Response?.RequestId,
    audioDurationMs: payload.Response?.AudioDuration || 0,
    timingSegments: (payload.Response?.WordList ?? []).flatMap((word) => (
      typeof word.Word === "string"
      && typeof word.StartTime === "number"
      && typeof word.EndTime === "number"
        ? [{ text: word.Word, startMs: word.StartTime, endMs: word.EndTime }]
        : []
    )),
  };
}

async function recognizeWithSentenceApi(
  chunks: Array<{ wav: Uint8Array; startMs: number }>,
  engine: string,
  secretId: string,
  secretKey: string,
  signal: AbortSignal,
) {
  const results = await Promise.all(chunks.map(async (chunk) => ({
    ...(await recognizeSentenceChunk(chunk.wav, engine, secretId, secretKey, signal)),
    startMs: chunk.startMs,
  })));
  return {
    transcript: results.map((result) => result.transcript).filter(Boolean).join("\n").trim(),
    requestId: results.map((result) => result.requestId).filter(Boolean).join(","),
    audioDurationMs: results.reduce((total, result) => total + result.audioDurationMs, 0),
    chunkCount: chunks.length,
    timing: {
      source: "word" as const,
      segments: results.flatMap((result) => result.timingSegments.map((segment) => ({
        ...segment,
        startMs: segment.startMs + result.startMs,
        endMs: segment.endMs + result.startMs,
      }))),
    },
  };
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: "transcription", limit: 6 });
  if (limited) return limited;
  const incoming = await readFormRequest(request, MAX_AUDIO_BYTES + 65_536);
  if (incoming.error) return incoming.error;
  const form = incoming.data!;
  const audio = form.get("audio");
  const language = (form.get("trainingLanguage") ?? form.get("language")) === "en" ? "en" : "zh";
  if (!(audio instanceof File) || audio.size === 0) return Response.json({ error: "录音文件为空，请重新录制。", retryable: false }, { status: 400 });
  if (audio.size > MAX_AUDIO_BYTES) return Response.json({ error: "录音文件过大，请将单次回答控制在10分钟以内。", retryable: false }, { status: 413 });
  if (audio.type && !["audio/wav", "audio/wave", "audio/x-wav"].includes(audio.type)) return Response.json({ error: "录音格式不正确，请重新录制。", retryable: false }, { status: 415 });
  const secretId = process.env.TENCENT_ASR_SECRET_ID, secretKey = process.env.TENCENT_ASR_SECRET_KEY;
  if (!secretId || !secretKey) return Response.json({ error: "语音识别服务尚未完成配置。", retryable: false }, { status: 503 });
  const engine = language === "en" ? "16k_en" : process.env.TENCENT_ASR_ENGINE || "16k_zh";
  const audioBuffer = await audio.arrayBuffer();
  let chunks: Array<{ wav: Uint8Array; startMs: number }>;
  try { chunks = splitWav(audioBuffer); }
  catch { return Response.json({ error: "录音文件格式不正确，请重新录制。", retryable: false }, { status: 422 }); }
  const durationSeconds = chunks.reduce((sum, chunk) => sum + (chunk.wav.length - 44) / 32000, 0);
  if (durationSeconds > 600) return Response.json({ error: "单次回答请控制在10分钟以内。", retryable: false }, { status: 413 });
  const audioHash = bytesToHex(await crypto.subtle.digest("SHA-256", audioBuffer));
  // Choose one backend before reserving. A Flash/network failure must never
  // create an automatic second paid attempt against SentenceRecognition.
  return executePaidResponse(request, { kind: "asr", units: chunks.length, input: { audioHash, engine, language } }, async () => {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);
    const started = Date.now();
    try {
      const result = await recognizeWithSentenceApi(chunks, engine, secretId, secretKey, AbortSignal.any([controller.signal, request.signal]));
      if (!result.transcript) return Response.json({ error: "没有识别到清晰语音，你可以手动输入。", retryable: false }, { status: 422 });
      return Response.json({ transcript: result.transcript, requestId: result.requestId, audioDurationMs: result.audioDurationMs,
        timing: result.timing.segments.length ? result.timing : { source: "none" },
        soePocEnabled: process.env.TENCENT_SOE_POC_ENABLED === "1" && language === "en",
      }, { headers: { "Server-Timing": `sentence;dur=${Date.now() - started}` } });
    } catch {
      controller.abort();
      // The shared executor records an unknown result and retains the full
      // reserved batch. Client retry cannot start another provider call.
      return Response.json({ error: "本次语音识别结果暂时无法确认，请勿重复提交。", retryable: false }, { status: 502 });
    } finally { clearTimeout(timeout); }
  });
}
