"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getUi, type Language } from "@/lib/i18n";
import { convertAudioBlobToWav, supportsAudioConversion } from "@/lib/audio-to-wav";
import type { DeliveryObservation } from "@/lib/practice-session";

type TranscriptionResponse = {
  transcript?: string;
  error?: string;
  retryable?: boolean;
  requestId?: string;
  audioDurationMs?: number;
  timing?: DeliveryObservation["timing"];
  soePocEnabled?: boolean;
};

export type TranscriptionResult = {
  rawTranscript: string;
  asrAudioDurationMs?: number;
  timing: NonNullable<DeliveryObservation["timing"]>;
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

export function useSpeechTranscription(trainingLanguage: Language = "zh") {
  const activeControllerRef = useRef<AbortController | null>(null);
  const sessionIdRef = useRef(0);
  const audioOperationKeys = useRef(new WeakMap<Blob, string>());
  const [isSupported, setIsSupported] = useState(true);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [transcriptionResult, setTranscriptionResult] = useState<TranscriptionResult | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const text = useMemo(() => getUi(trainingLanguage).practice, [trainingLanguage]);

  const cancelCurrentSession = useCallback(() => {
    sessionIdRef.current += 1;
    activeControllerRef.current?.abort();
    activeControllerRef.current = null;
  }, []);

  const reset = useCallback(() => {
    cancelCurrentSession();
    setTranscript("");
    setTranscriptionResult(null);
    setErrorMessage("");
    setStatusMessage("");
    setIsTranscribing(false);
  }, [cancelCurrentSession]);

  const transcribe = useCallback(async (audio: Blob, recordingDurationMs?: number, options?: { preparedWav?: boolean; enablePoc?: boolean }) => {
    cancelCurrentSession();
    const sessionId = sessionIdRef.current;
    setTranscript("");
    setTranscriptionResult(null);
    setErrorMessage("");
    setStatusMessage(text.transcribeStart);
    setIsTranscribing(true);

    if (!audio.size) {
      setErrorMessage(text.noRecording);
      setStatusMessage("");
      setIsTranscribing(false);
      return false;
    }

    if (!supportsAudioConversion()) {
      setIsSupported(false);
      setErrorMessage(text.transcriptionUnsupported);
      setStatusMessage("");
      setIsTranscribing(false);
      return false;
    }

    let wav: Blob;
    const conversionStartedAt = performance.now();
    try {
      debugTranscription("audio conversion started", {
        recordingDurationMs,
        originalSizeBytes: audio.size,
        originalMimeType: audio.type || "unknown",
      });
      wav = options?.preparedWav ? audio : await convertAudioBlobToWav(audio);
      debugTranscription("audio conversion completed", {
        elapsedMs: Math.round(performance.now() - conversionStartedAt),
        convertedSizeBytes: wav.size,
        convertedMimeType: wav.type,
      });
    } catch (error) {
      debugTranscription("audio conversion failed", {
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      });
      if (sessionId !== sessionIdRef.current) return false;
      setErrorMessage(text.transcriptionConversionFailed);
      setStatusMessage("");
      setIsTranscribing(false);
      return false;
    }

    let idempotencyKey = audioOperationKeys.current.get(audio);
    if (!idempotencyKey) { idempotencyKey = crypto.randomUUID();audioOperationKeys.current.set(audio, idempotencyKey); }
    for (let attempt = 0; attempt <= MAX_AUTOMATIC_RETRIES; attempt += 1) {
      if (sessionId !== sessionIdRef.current) return false;
      if (attempt > 0) {
        setStatusMessage(text.retryingStatus(attempt, MAX_AUTOMATIC_RETRIES));
        await wait(RETRY_DELAYS_MS[attempt - 1] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
        if (sessionId !== sessionIdRef.current) return false;
      } else {
        setStatusMessage(text.recognizing);
      }

      const controller = new AbortController();
      activeControllerRef.current = controller;
      const timeout = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
      const requestStartedAt = Date.now();
      try {
        const formData = new FormData();
        formData.append("audio", wav, "answer.wav");
        formData.append("trainingLanguage", trainingLanguage === "en" ? "en" : "zh");
        if (recordingDurationMs !== undefined) formData.append("recordingDurationMs", String(recordingDurationMs));
        debugTranscription("request started", {
          attempt: attempt + 1,
          recordingDurationMs,
          audioSizeBytes: wav.size,
          mimeType: wav.type,
          startedAt: new Date(requestStartedAt).toISOString(),
        });
        const response = await fetch("/api/transcription", { method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body: formData, signal: controller.signal });
        const result = await response.json().catch(() => ({ error: text.transcriptionFailed })) as TranscriptionResponse;
        debugTranscription("request completed", {
          attempt: attempt + 1,
          elapsedMs: Date.now() - requestStartedAt,
          httpStatus: response.status,
          requestId: result.requestId,
          error: result.error,
        });
        if (!response.ok || !result.transcript?.trim()) {
          const error = new Error(trainingLanguage === "en" ? text.transcriptionFailed : result.error || text.transcriptionFailed) as Error & { retryable?: boolean };
          error.retryable = result.retryable === true;
          throw error;
        }
        if (sessionId !== sessionIdRef.current) return false;
        setTranscript(result.transcript.trim());
        const observation: TranscriptionResult = {
          rawTranscript: result.transcript.trim(),
          ...(typeof result.audioDurationMs === "number" ? { asrAudioDurationMs: result.audioDurationMs } : {}),
          timing: result.timing?.source ? result.timing : { source: "none" },
        };
        setTranscriptionResult(observation);
        setErrorMessage("");
        setStatusMessage("");
        setIsTranscribing(false);
        activeControllerRef.current = null;
        // Ordinary English training does not consume pronunciation results.
        // Keep the old experiment explicitly opt-in; IELTS owns its parallel call.
        if (options?.enablePoc === true && result.soePocEnabled && trainingLanguage === "en" && wav.size <= 44 + 16_000 * 2 * 60) {
          const soeForm = new FormData();
          soeForm.append("audio", wav, "answer.wav");
          activeControllerRef.current = controller;
          const soeTimeout = window.setTimeout(() => controller.abort(), 90_000);
          void fetch("/api/soe-poc", { method: "POST", headers: { "Idempotency-Key": `${idempotencyKey}:soe` }, body: soeForm, signal: controller.signal })
            .then(async (soeResponse) => {
              const raw = await soeResponse.json() as { error?: string };
              if (!soeResponse.ok) throw new Error(raw.error || `SOE-N HTTP ${soeResponse.status}`);
              if (sessionId !== sessionIdRef.current) return;
              sessionStorage.setItem("eclipsay:soe-poc:last", JSON.stringify(raw));
              if (process.env.NODE_ENV !== "production") console.info("soe_poc_raw_json", JSON.stringify(raw));
            })
            .catch((soeError) => { if (!controller.signal.aborted) console.warn("soe_poc_failed", soeError); })
            .finally(() => {
              window.clearTimeout(soeTimeout);
              if (activeControllerRef.current === controller) activeControllerRef.current = null;
            });
        }
        return observation;
      } catch (error) {
        const isTimeout = error instanceof DOMException && error.name === "AbortError";
        // A lost network response may already have incurred a supplier charge.
        // Only explicit server pre-execution/in-progress replies are retriable.
        const retryable = error instanceof Error && Boolean((error as Error & { retryable?: boolean }).retryable);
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
          ? text.transcriptionFailed
          : error instanceof Error && error.message
            ? error.message
            : text.transcriptionFailed;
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
  }, [cancelCurrentSession, text, trainingLanguage]);

  const updateTranscript = useCallback((value: string) => setTranscript(value), []);

  useEffect(() => () => cancelCurrentSession(), [cancelCurrentSession]);

  return { isSupported, isTranscribing, transcript, transcriptionResult, errorMessage, statusMessage, setTranscript: updateTranscript, transcribe, reset };
}
