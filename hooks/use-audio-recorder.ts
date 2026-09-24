"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getUi, type Language } from "@/lib/i18n";

export type MicrophoneState = "idle" | "requesting" | "granted" | "denied" | "unsupported" | "error";
export type RecorderState = "idle" | "recording" | "recorded";
export type RecordedAudio = { blob: Blob; durationMs: number };

function debugRecorder(message: string, details?: Record<string, unknown>) {
  if (process.env.NODE_ENV !== "production") {
    console.info(`[audio-recorder] ${message}`, details ?? {});
  }
}

function getSupportedMimeType() {
  const candidates = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function useAudioRecorder(language: Language = "zh") {
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const [microphoneState, setMicrophoneState] = useState<MicrophoneState>("idle");
  const [recorderState, setRecorderState] = useState<RecorderState>("idle");
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const audioUrlRef = useRef("");
  const recordingStartedAtRef = useRef(0);
  const requestSequenceRef = useRef(0);
  const [errorMessage, setErrorMessage] = useState("");
  const text = useMemo(() => getUi(language).practice, [language]);

  const clearAudioUrl = useCallback(() => {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    audioUrlRef.current = "";
    setAudioUrl("");
  }, []);

  const releaseMicrophone = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const reset = useCallback(() => {
    requestSequenceRef.current += 1;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    releaseMicrophone();
    recorderRef.current = null;
    chunksRef.current = [];
    clearAudioUrl();
    setAudioBlob(null);
    setRecorderState("idle");
    setErrorMessage("");
  }, [clearAudioUrl, releaseMicrophone, text]);

  const start = useCallback(async () => {
    const requestId = requestSequenceRef.current + 1;
    requestSequenceRef.current = requestId;
    setErrorMessage("");
    clearAudioUrl();
    setAudioBlob(null);
    chunksRef.current = [];

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicrophoneState("unsupported");
      setErrorMessage(text.micUnsupported);
      return false;
    }

    setMicrophoneState("requesting");
    const requestStartedAt = Date.now();
    debugRecorder("microphone request started", { startedAt: new Date(requestStartedAt).toISOString() });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (requestSequenceRef.current !== requestId) {
        stream.getTracks().forEach((track) => track.stop());
        debugRecorder("discarded stale microphone request", { requestId });
        return false;
      }
      streamRef.current = stream;
      const mimeType = getSupportedMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      const chunks: Blob[] = [];
      chunksRef.current = chunks;
      recorderRef.current = recorder;
      recordingStartedAtRef.current = Date.now();
      debugRecorder("recording started", {
        requestDurationMs: recordingStartedAtRef.current - requestStartedAt,
        mimeType: recorder.mimeType || mimeType || "browser-default",
      });
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.onerror = (event) => {
        if (recorderRef.current !== recorder) return;
        debugRecorder("MediaRecorder error", {
          durationMs: Date.now() - recordingStartedAtRef.current,
          error: "error" in event ? String(event.error) : "unknown",
        });
        setMicrophoneState("error");
        setErrorMessage(text.recorderError);
        setRecorderState("idle");
        releaseMicrophone();
      };
      recorder.start(250);
      setMicrophoneState("granted");
      setRecorderState("recording");
      return true;
    } catch (error) {
      if (requestSequenceRef.current !== requestId) return false;
      debugRecorder("microphone request failed", {
        durationMs: Date.now() - requestStartedAt,
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      });
      releaseMicrophone();
      const name = error instanceof DOMException ? error.name : "";
      if (name === "NotAllowedError" || name === "SecurityError") {
        setMicrophoneState("denied");
        setErrorMessage(text.micDenied);
      } else if (name === "NotFoundError") {
        setMicrophoneState("error");
        setErrorMessage(text.micNotFound);
      } else {
        setMicrophoneState("error");
        setErrorMessage(text.micError);
      }
      setRecorderState("idle");
      return false;
    }
  }, [clearAudioUrl, releaseMicrophone, text]);

  const stop = useCallback(() => new Promise<RecordedAudio | null>((resolve) => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      releaseMicrophone();
      resolve(audioBlob ? { blob: audioBlob, durationMs: 0 } : null);
      return;
    }

    const stopRequestedAt = Date.now();
    const durationMs = recordingStartedAtRef.current ? stopRequestedAt - recordingStartedAtRef.current : 0;
    debugRecorder("stop requested", {
      durationMs,
      chunks: chunksRef.current.length,
      mimeType: recorder.mimeType || "audio/webm",
    });

    let settled = false;
    const finish = (blob: Blob | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(stopTimeout);
      releaseMicrophone();
      resolve(blob ? { blob, durationMs } : null);
    };
    const stopTimeout = window.setTimeout(() => {
      setMicrophoneState("error");
      setErrorMessage(text.stopError);
      setRecorderState("idle");
      const partialBlob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      debugRecorder("stop timed out", {
        durationMs,
        stopWaitMs: Date.now() - stopRequestedAt,
        sizeBytes: partialBlob.size,
        mimeType: partialBlob.type,
      });
      if (partialBlob.size > 0) {
        const url = URL.createObjectURL(partialBlob);
        audioUrlRef.current = url;
        setAudioBlob(partialBlob);
        setAudioUrl(url);
        setRecorderState("recorded");
        finish(partialBlob);
        return;
      }
      finish(null);
    }, 10000);

    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
      debugRecorder("recording finalized", {
        durationMs,
        stopWaitMs: Date.now() - stopRequestedAt,
        sizeBytes: blob.size,
        mimeType: blob.type,
      });
      if (blob.size > 0) {
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;
        setAudioBlob(blob);
        setAudioUrl(url);
        setRecorderState("recorded");
        finish(blob);
        return;
      }
      setMicrophoneState("error");
      setErrorMessage(text.stopError);
      setRecorderState("idle");
      finish(null);
    };
    try {
      recorder.stop();
    } catch (error) {
      debugRecorder("stop failed", {
        durationMs,
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      });
      setMicrophoneState("error");
      setErrorMessage(text.stopError);
      setRecorderState("idle");
      finish(null);
    }
  }), [audioBlob, releaseMicrophone, text]);

  useEffect(() => () => {
    requestSequenceRef.current += 1;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    releaseMicrophone();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
  }, [releaseMicrophone]);

  return { microphoneState, recorderState, audioBlob, audioUrl, errorMessage, start, stop, reset };
}
