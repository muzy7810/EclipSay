"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type MicrophoneState = "idle" | "requesting" | "granted" | "denied" | "unsupported" | "error";
export type RecorderState = "idle" | "recording" | "recorded";

function debugRecorder(message: string, details?: Record<string, unknown>) {
  if (process.env.NODE_ENV !== "production") {
    console.info(`[audio-recorder] ${message}`, details ?? {});
  }
}

function getSupportedMimeType() {
  const candidates = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export function useAudioRecorder() {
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
  }, [clearAudioUrl, releaseMicrophone]);

  const start = useCallback(async () => {
    const requestId = requestSequenceRef.current + 1;
    requestSequenceRef.current = requestId;
    setErrorMessage("");
    clearAudioUrl();
    setAudioBlob(null);
    chunksRef.current = [];

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setMicrophoneState("unsupported");
      setErrorMessage("当前浏览器不支持网页录音，请尝试使用最新版 Chrome 或 Edge。");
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
        setErrorMessage("录音出现问题，请重新尝试。");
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
        setErrorMessage("没有获得麦克风权限。请在浏览器地址栏中允许麦克风后重试。");
      } else if (name === "NotFoundError") {
        setMicrophoneState("error");
        setErrorMessage("没有检测到可用麦克风，请检查设备连接。");
      } else {
        setMicrophoneState("error");
        setErrorMessage("暂时无法启动麦克风，请检查浏览器权限后重试。");
      }
      setRecorderState("idle");
      return false;
    }
  }, [clearAudioUrl, releaseMicrophone]);

  const stop = useCallback(() => new Promise<Blob | null>((resolve) => {
    const recorder = recorderRef.current;
    if (!recorder || recorder.state === "inactive") {
      releaseMicrophone();
      resolve(audioBlob);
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
      resolve(blob);
    };
    const stopTimeout = window.setTimeout(() => {
      setMicrophoneState("error");
      setErrorMessage("录音未能正常结束，但你仍可以检查转写文字或重新录制。");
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
      setErrorMessage("这次没有生成可播放的录音，但你仍可以检查转写文字或重新录制。");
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
      setErrorMessage("录音未能正常结束，但你仍可以检查转写文字或重新录制。");
      setRecorderState("idle");
      finish(null);
    }
  }), [audioBlob, releaseMicrophone]);

  useEffect(() => () => {
    requestSequenceRef.current += 1;
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    releaseMicrophone();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
  }, [releaseMicrophone]);

  return { microphoneState, recorderState, audioBlob, audioUrl, errorMessage, start, stop, reset };
}
