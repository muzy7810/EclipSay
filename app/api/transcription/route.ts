import { enforceRateLimit } from "@/lib/api-rate-limit";
import { readFormRequest } from "@/lib/api-request";
import type { DeliveryTimingSegment } from "@/lib/practice-session";

type TencentWord = { word?: string; start_time?: number; end_time?: number };
type TencentSentence = {
  text?: string;
  start_time?: number;
  end_time?: number;
  word_list?: TencentWord[];
};

type TencentFlashResult = {
  code?: number;
  message?: string;
  request_id?: string;
  audio_duration?: number;
  flash_result?: Array<{ text?: string; sentence_list?: TencentSentence[] }>;
};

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
  if (bytes.length < 44 || String.fromCharCode(...bytes.subarray(0, 4)) !== "RIFF") {
    throw new TencentApiFailure("录音文件格式不正确，请重新录制。", 422, false, "InvalidWav");
  }

  let sampleRate = 16_000;
  let channels = 1;
  let bitsPerSample = 16;
  let dataStart = -1;
  let dataLength = 0;
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const chunkId = String.fromCharCode(...bytes.subarray(offset, offset + 4));
    const chunkLength = view.getUint32(offset + 4, true);
    const contentStart = offset + 8;
    if (contentStart + chunkLength > bytes.length) {
      throw new TencentApiFailure("录音文件不完整，请重新录制。", 422, false, "TruncatedWav");
    }
    if (chunkId === "fmt " && chunkLength >= 16) {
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
  if (dataStart < 0 || !dataLength || dataLength % 2 !== 0 || sampleRate !== 16_000 || channels !== 1 || bitsPerSample !== 16) {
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
  audioBuffer: ArrayBuffer,
  engine: string,
  secretId: string,
  secretKey: string,
  signal: AbortSignal,
) {
  const chunks = splitWav(audioBuffer);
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

function normalizeFlashTiming(payload: TencentFlashResult) {
  const sentences = payload.flash_result?.flatMap((result) => result.sentence_list ?? []) ?? [];
  const words: DeliveryTimingSegment[] = sentences.flatMap((sentence) => (sentence.word_list ?? []).flatMap((word) => (
    typeof word.word === "string" && typeof word.start_time === "number" && typeof word.end_time === "number"
      ? [{ text: word.word, startMs: word.start_time, endMs: word.end_time }]
      : []
  )));
  if (words.length) return { source: "word" as const, segments: words };
  const sentenceSegments: DeliveryTimingSegment[] = sentences.flatMap((sentence) => (
    typeof sentence.text === "string" && typeof sentence.start_time === "number" && typeof sentence.end_time === "number"
      ? [{ text: sentence.text, startMs: sentence.start_time, endMs: sentence.end_time }]
      : []
  ));
  if (sentenceSegments.length) return { source: "sentence" as const, segments: sentenceSegments };
  return { source: "none" as const };
}

async function createSignature(source: string, secretKey: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secretKey),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  return bytesToBase64(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(source))));
}

function providerFailure(payload: TencentFlashResult) {
  const code = payload.code ?? -1;
  if (code === 4002) return { status: 502, error: "语音识别凭证验证失败，请联系管理员检查配置。", retryable: false };
  if (code === 4003) return { status: 503, error: "腾讯云语音识别服务尚未开通。", retryable: false };
  if (code === 4004 || code === 4005) return { status: 402, error: "语音识别额度不足或账户欠费，请充值后重试。", retryable: false };
  if (code === 4006) return { status: 429, error: "语音识别请求过多，请稍后重试。", retryable: true };
  if (code === 4007) return { status: 422, error: "腾讯云无法解析录音格式，请重新录制。", retryable: false };
  if (code === 4011) return { status: 413, error: "录音文件超过服务限制，请缩短单次回答后重试。", retryable: false };
  if (code === 4008 || code === 4009 || code === 5001 || code === 5002 || code === 5003) {
    return { status: 503, error: "语音识别服务暂时不可用。", retryable: true };
  }
  return { status: 502, error: "语音识别没有成功，请稍后重试。", retryable: false };
}

export async function POST(request: Request) {
  const limited = enforceRateLimit(request, { scope: "transcription", limit: 6 });
  if (limited) return limited;

  const requestStartedAt = Date.now();
  const incoming = await readFormRequest(request, MAX_AUDIO_BYTES + 65_536);
  if (incoming.error) return incoming.error;
  const form = incoming.data!;

  const audio = form.get("audio");
  const languageValue = form.get("trainingLanguage") ?? form.get("language");
  const language = languageValue === "en" ? "en" : "zh";
  const durationValue = form.get("recordingDurationMs");
  const recordingDurationMs = typeof durationValue === "string" && Number.isFinite(Number(durationValue))
    ? Number(durationValue)
    : null;
  if (!(audio instanceof File) || audio.size === 0) {
    return Response.json({ error: "录音文件为空，请重新录制。", retryable: false }, { status: 400 });
  }
  if (audio.size > MAX_AUDIO_BYTES) {
    return Response.json({ error: "录音文件过大，请将单次回答控制在约 10 分钟以内。", retryable: false }, { status: 413 });
  }
  if (audio.type && audio.type !== "audio/wav" && audio.type !== "audio/wave" && audio.type !== "audio/x-wav") {
    return Response.json({ error: "录音格式不正确，请重新录制。", retryable: false }, { status: 415 });
  }

  const appId = process.env.TENCENT_ASR_APP_ID;
  const secretId = process.env.TENCENT_ASR_SECRET_ID;
  const secretKey = process.env.TENCENT_ASR_SECRET_KEY;
  if (!appId || !secretId || !secretKey) {
    return Response.json({ error: "语音识别服务尚未完成配置。", retryable: false }, { status: 503 });
  }

  const engine = language === "en" ? "16k_en" : process.env.TENCENT_ASR_ENGINE || "16k_zh";
  const parameters = new URLSearchParams({
    convert_num_mode: "1",
    engine_type: engine,
    filter_dirty: "0",
    filter_modal: "0",
    filter_punc: "0",
    first_channel_only: "1",
    secretid: secretId,
    speaker_diarization: "0",
    timestamp: String(Math.floor(Date.now() / 1000)),
    voice_format: "wav",
    word_info: "1",
  });
  parameters.sort();
  const requestPath = `asr.cloud.tencent.com/asr/flash/v1/${appId}?${parameters.toString()}`;
  const signature = await createSignature(`POST${requestPath}`, secretKey);
  const audioBuffer = await audio.arrayBuffer();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);

  console.info("tencent_asr_request_started", {
    language,
    engine,
    recordingDurationMs,
    sizeBytes: audio.size,
    mimeType: audio.type || "unknown",
    startedAt: new Date(requestStartedAt).toISOString(),
  });

  try {
    const response = await fetch(`https://${requestPath}`, {
      method: "POST",
      headers: {
        Authorization: signature,
        "Content-Type": "application/octet-stream",
        "Content-Length": String(audio.size),
      },
      body: audioBuffer,
      signal: AbortSignal.any([controller.signal, request.signal]),
    });
    const responseText = await response.text();
    let payload: TencentFlashResult = {};
    try {
      payload = JSON.parse(responseText) as TencentFlashResult;
    } catch {
      payload = {};
    }
    console.info("tencent_asr_request_finished", {
      durationMs: Date.now() - requestStartedAt,
      httpStatus: response.status,
      providerCode: payload.code ?? "unknown",
      requestId: payload.request_id ?? "unavailable",
      providerMessage: payload.message?.slice(0, 240) ?? "",
      audioDurationMs: payload.audio_duration ?? null,
      responseContentType: response.headers.get("content-type"),
      responseServer: response.headers.get("server"),
      nonJsonResponsePreview: payload.code === undefined ? responseText.slice(0, 160) : "",
    });

    if (response.status === 404 && payload.code === undefined) {
      const flashMs = Date.now() - requestStartedAt;
      console.info("tencent_asr_fallback_started", { provider: "sentence-recognition", reason: "flash-http-404" });
      const fallback = await recognizeWithSentenceApi(
        audioBuffer,
        engine,
        secretId,
        secretKey,
        AbortSignal.any([controller.signal, request.signal]),
      );
      console.info("tencent_asr_fallback_finished", {
        provider: "sentence-recognition",
        chunkCount: fallback.chunkCount,
        requestId: fallback.requestId || "unavailable",
        audioDurationMs: fallback.audioDurationMs,
      });
      if (!fallback.transcript) {
        return Response.json({ error: "没有识别到清晰语音，你可以重试或手动输入。", retryable: false }, { status: 422 });
      }
      return Response.json({
        transcript: fallback.transcript,
        requestId: fallback.requestId,
        audioDurationMs: fallback.audioDurationMs,
        timing: fallback.timing.segments.length ? fallback.timing : { source: "none" },
        soePocEnabled: process.env.TENCENT_SOE_POC_ENABLED === "1" && language === "en",
      }, { headers: { "Server-Timing": `flash;dur=${flashMs}, sentence;dur=${Date.now() - requestStartedAt - flashMs}` } });
    }

    if (!response.ok || payload.code !== 0) {
      const failure = providerFailure(payload);
      if (response.status >= 500 && payload.code === undefined) failure.retryable = true;
      return Response.json({ error: failure.error, retryable: failure.retryable, code: payload.code }, { status: failure.status });
    }

    const transcript = payload.flash_result?.map((result) => result.text?.trim()).filter(Boolean).join("\n").trim();
    if (!transcript) {
      return Response.json({ error: "没有识别到清晰语音，你可以重试或手动输入。", retryable: false }, { status: 422 });
    }
    return Response.json({
      transcript,
      requestId: payload.request_id,
      audioDurationMs: payload.audio_duration,
      timing: normalizeFlashTiming(payload),
      soePocEnabled: process.env.TENCENT_SOE_POC_ENABLED === "1" && language === "en",
    }, { headers: { "Server-Timing": `recognition;dur=${Date.now() - requestStartedAt}` } });
  } catch (error) {
    if (error instanceof TencentApiFailure) {
      console.error("tencent_asr_fallback_failed", {
        durationMs: Date.now() - requestStartedAt,
        code: error.code || "unknown",
        status: error.status,
        retryable: error.retryable,
        message: error.message.slice(0, 240),
      });
      return Response.json({
        error: error.status === 422 ? "录音文件无法读取，请重新录制。" : "这次没有成功识别回答，请稍后重试。",
        retryable: error.retryable,
        code: error.code,
      }, { status: error.status });
    }
    const timedOut = error instanceof Error && error.name === "AbortError";
    console.error("tencent_asr_transport_failed", {
      durationMs: Date.now() - requestStartedAt,
      error: error instanceof Error ? error.message : "Unknown transport error",
      timedOut,
    });
    return Response.json({
      error: timedOut ? "语音识别请求超时。" : "语音识别网络请求失败。",
      retryable: true,
    }, { status: timedOut ? 504 : 502 });
  } finally {
    clearTimeout(timeout);
  }
}
