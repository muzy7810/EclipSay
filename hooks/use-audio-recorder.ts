"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type MicrophoneState = "idle" | "requesting" | "granted" | "denied" | "unsupported" | "error";
export type RecorderState = "idle" | "recording" | "recorded";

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
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const mimeType = getSupportedMimeType();
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
      };
      recorder.onerror = () => {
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
      finish(null);
    }, 2500);

    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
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
    } catch {
      setMicrophoneState("error");
      setErrorMessage("录音未能正常结束，但你仍可以检查转写文字或重新录制。");
      setRecorderState("idle");
      finish(null);
    }
  }), [audioBlob, releaseMicrophone]);

  useEffect(() => () => {
    if (recorderRef.current?.state === "recording") recorderRef.current.stop();
    releaseMicrophone();
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
  }, [releaseMicrophone]);

  return { microphoneState, recorderState, audioBlob, audioUrl, errorMessage, start, stop, reset };
}
