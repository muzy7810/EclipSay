import { env } from "cloudflare:workers";

type TencentFlashResult = {
  code?: number;
  message?: string;
  request_id?: string;
  audio_duration?: number;
  flash_result?: Array<{ text?: string }>;
};

const MAX_AUDIO_BYTES = 20 * 1024 * 1024;
const PROVIDER_TIMEOUT_MS = 45_000;

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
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
  const requestStartedAt = Date.now();
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ error: "无法读取上传的录音文件。", retryable: false }, { status: 400 });
  }

  const audio = form.get("audio");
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

  const appId = env.TENCENT_ASR_APP_ID;
  const secretId = env.TENCENT_ASR_SECRET_ID;
  const secretKey = env.TENCENT_ASR_SECRET_KEY;
  if (!appId || !secretId || !secretKey) {
    return Response.json({ error: "语音识别服务尚未完成配置。", retryable: false }, { status: 503 });
  }

  const parameters = new URLSearchParams({
    convert_num_mode: "1",
    engine_type: env.TENCENT_ASR_ENGINE || "16k_zh",
    filter_dirty: "0",
    filter_modal: "0",
    filter_punc: "0",
    first_channel_only: "1",
    secretid: secretId,
    speaker_diarization: "0",
    timestamp: String(Math.floor(Date.now() / 1000)),
    voice_format: "wav",
    word_info: "0",
  });
  parameters.sort();
  const requestPath = `asr.cloud.tencent.com/asr/flash/v1/${appId}?${parameters.toString()}`;
  const signature = await createSignature(`POST${requestPath}`, secretKey);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), PROVIDER_TIMEOUT_MS);

  console.info("tencent_asr_request_started", {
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
      body: await audio.arrayBuffer(),
      signal: controller.signal,
    });
    const payload = await response.json().catch(() => ({})) as TencentFlashResult;
    console.info("tencent_asr_request_finished", {
      durationMs: Date.now() - requestStartedAt,
      httpStatus: response.status,
      providerCode: payload.code ?? "unknown",
      requestId: payload.request_id ?? "unavailable",
      providerMessage: payload.message?.slice(0, 240) ?? "",
      audioDurationMs: payload.audio_duration ?? null,
    });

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
    });
  } catch (error) {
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
