"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { convertAudioBlobToWav, supportsAudioConversion } from "@/lib/audio-to-wav";

type TranscriptionResponse = {
  transcript?: string;
  error?: string;
  retryable?: boolean;
  requestId?: string;
};

const MAX_AUTOMATIC_RETRIES = 2;
const RETRY_DELAYS_MS = [700, 1500];
const REQUEST_TIMEOUT_MS = 55_000;

function debugTranscription(message: string, details?: Record<string, unknown>) {
  if (process.env.NODE_ENV !== "production") {
    console.info(`[speech-transcription] ${message}`, details ?? {});
  }
}

function wait(delayMs: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, delayMs));
}

export function useSpeechTranscription() {
  const activeControllerRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef(0);
  const [isSupported, setIsSupported] = useState(true);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  const cancelCurrentSession = useCallback(() => {
    sessionIdRef.current += 1;
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
  }, []);

  const reset = useCallback(() => {
    cancelCurrentSession();
    setTranscript("");
    setErrorMessage("");
    setStatusMessage("");
    setIsTranscribing(false);
  }, [cancelCurrentSession]);

  const transcribe = useCallback(async (audio: Blob, recordingDurationMs?: number) => {
    cancelCurrentSession();
    const sessionId = sessionIdRef.current;
    setTranscript("");
    setErrorMessage("");
    setStatusMessage("正在处理录音…");
    setIsTranscribing(true);

    if (!audio.size) {
      setErrorMessage("录音文件生成失败，请重新录制。");
      setStatusMessage("");
      setIsTranscribing(false);
      return false;
    }

    if (!supportsAudioConversion()) {
      setIsSupported(false);
      setErrorMessage("当前浏览器无法处理这段录音。录音已保留，你可以试听或重新录制。");
      setStatusMessage("");
      setIsTranscribing(false);
      return false;
    }

    let wav: Blob;
    try {
      debugTranscription("audio conversion started", {
        recordingDurationMs,
        originalSizeBytes: audio.size,
        originalMimeType: audio.type || "unknown",
      });
      wav = await convertAudioBlobToWav(audio);
      debugTranscription("audio conversion completed", {
        convertedSizeBytes: wav.size,
        convertedMimeType: wav.type,
      });
    } catch (error) {
      debugTranscription("audio conversion failed", {
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      });
      if (sessionId !== sessionIdRef.current) return false;
      setErrorMessage("录音文件处理失败，请重新录制。原录音仍然保留，可以继续试听。");
      setStatusMessage("");
      setIsTranscribing(false);
      return false;
    }

    for (let attempt = 0; attempt <= MAX_AUTOMATIC_RETRIES; attempt += 1) {
      if (sessionId !== sessionIdRef.current) return false;
      if (attempt > 0) {
        setStatusMessage(`语音识别请求失败，正在重新识别…（${attempt}/${MAX_AUTOMATIC_RETRIES}）`);
        await wait(RETRY_DELAYS_MS[attempt - 1] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
      } else {
        setStatusMessage("正在识别语音…");
      }

      const controller = new AbortController();
      activeControllerRef.current = controller;
      const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const requestStartedAt = Date.now();
      try {
        const formData = new FormData();
        formData.append("audio", wav, "answer.wav");
        if (recordingDurationMs !== undefined) formData.append("recordingDurationMs", String(recordingDurationMs));
        debugTranscription("request started", {
          attempt: attempt + 1,
          recordingDurationMs,
          audioSizeBytes: wav.size,
          mimeType: wav.type,
          startedAt: new Date(requestStartedAt).toISOString(),
        });
        const response = await fetch("/api/transcription", { method: "POST", body: formData, signal: controller.signal });
        const result = await response.json().catch(() => ({ error: "语音识别服务返回了无法解析的结果。" })) as TranscriptionResponse;
        debugTranscription("request completed", {
          attempt: attempt + 1,
          elapsedMs: Date.now() - requestStartedAt,
          httpStatus: response.status,
          requestId: result.requestId,
          error: result.error,
        });
        if (!response.ok || !result.transcript?.trim()) {
          const error = new Error(result.error || "语音识别没有返回文字。") as Error & { retryable?: boolean };
          error.retryable = Boolean(result.retryable) || response.status >= 500;
          throw error;
        }
        if (sessionId !== sessionIdRef.current) return false;
        setTranscript(result.transcript.trim());
        setErrorMessage("");
        setStatusMessage("");
        setIsTranscribing(false);
        activeControllerRef.current = null;
        return true;
      } catch (error) {
        const isTimeout = error instanceof DOMException && error.name === "AbortError";
        const retryable = isTimeout || error instanceof TypeError || !(error instanceof Error) || Boolean((error as Error & { retryable?: boolean }).retryable);
        const detail = isTimeout ? "request timeout" : error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        debugTranscription("request failed", {
          attempt: attempt + 1,
          elapsedMs: Date.now() - requestStartedAt,
          retryable,
          error: detail,
        });
        if (sessionId !== sessionIdRef.current) return false;
        if (retryable && attempt < MAX_AUTOMATIC_RETRIES) continue;
        const friendlyError = isTimeout
          ? "语音识别请求超时，自动重试后仍未恢复。录音已保留，你可以稍后重新识别。"
          : error instanceof Error && error.message
            ? error.message
            : "语音识别服务暂时不可用。录音已保留，你可以稍后重新识别。";
        setErrorMessage(friendlyError);
        setStatusMessage("");
        setIsTranscribing(false);
        activeControllerRef.current = null;
        return false;
      } finally {
        window.clearTimeout(timeout);
      }
    }

    setStatusMessage("");
    setIsTranscribing(false);
    return false;
  }, [cancelCurrentSession]);

  const updateTranscript = useCallback((value: string) => setTranscript(value), []);

  useEffect(() => () => cancelCurrentSession(), [cancelCurrentSession]);

  return { isSupported, isTranscribing, transcript, errorMessage, statusMessage, setTranscript: updateTranscript, transcribe, reset };
}
