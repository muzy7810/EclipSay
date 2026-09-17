"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type RecognitionResultLike = {
  isFinal: boolean;
  0?: { transcript: string };
};

type RecognitionEventLike = Event & {
  resultIndex: number;
  results: { length: number; [index: number]: RecognitionResultLike };
};

type RecognitionErrorEventLike = Event & { error: string; message?: string };

type RecognitionLike = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: RecognitionEventLike) => void) | null;
  onerror: ((event: RecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type RecognitionConstructor = new () => RecognitionLike;

type RecognitionSession = {
  cancelled: boolean;
  stopRequested: boolean;
  retryTimer: number | null;
  consecutiveRetries: number;
  startedAt: number;
};

const MAX_AUTOMATIC_RETRIES = 2;
const RETRY_DELAYS_MS = [500, 1200];

function debugRecognition(message: string, details?: Record<string, unknown>) {
  if (process.env.NODE_ENV !== "production") {
    console.info(`[speech-recognition] ${message}`, details ?? {});
  }
}

function getRecognitionConstructor() {
  if (typeof window === "undefined") return undefined;
  const speechWindow = window as typeof window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
}

export function useSpeechTranscription() {
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const sessionRef = useRef<RecognitionSession | null>(null);
  const finalTextRef = useRef("");
  const interimTextRef = useRef("");
  const listeningRef = useRef(false);
  const [isSupported, setIsSupported] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [statusMessage, setStatusMessage] = useState("");

  useEffect(() => setIsSupported(Boolean(getRecognitionConstructor())), []);

  const cancelCurrentSession = useCallback(() => {
    const session = sessionRef.current;
    if (session) {
      session.cancelled = true;
      if (session.retryTimer !== null) window.clearTimeout(session.retryTimer);
    }
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    sessionRef.current = null;
    listeningRef.current = false;
  }, []);

  const reset = useCallback(() => {
    cancelCurrentSession();
    finalTextRef.current = "";
    interimTextRef.current = "";
    setTranscript("");
    setInterimTranscript("");
    setErrorMessage("");
    setStatusMessage("");
    setIsListening(false);
  }, [cancelCurrentSession]);

  const start = useCallback(() => {
    const Recognition = getRecognitionConstructor();
    if (!Recognition) {
      setIsSupported(false);
      setErrorMessage("当前浏览器不支持自动语音转文字，但仍可以录音和试听。");
      return false;
    }

    cancelCurrentSession();
    finalTextRef.current = "";
    interimTextRef.current = "";
    setTranscript("");
    setInterimTranscript("");
    setErrorMessage("");
    setStatusMessage("");

    const session: RecognitionSession = {
      cancelled: false,
      stopRequested: false,
      retryTimer: null,
      consecutiveRetries: 0,
      startedAt: Date.now(),
    };
    sessionRef.current = session;

    const runRecognition = (isRetry: boolean) => {
      if (session.cancelled || session.stopRequested) return;

      const recognition = new Recognition();
      const attemptStartedAt = Date.now();
      let restartScheduled = false;
      let terminalError = false;

      const scheduleRestart = (delayMs: number) => {
        if (restartScheduled || terminalError || session.cancelled || session.stopRequested) return;
        restartScheduled = true;
        session.retryTimer = window.setTimeout(() => {
          session.retryTimer = null;
          runRecognition(true);
        }, delayMs);
      };

      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = "zh-CN";
      recognition.onresult = (event) => {
        session.consecutiveRetries = 0;
        setStatusMessage("");
        setErrorMessage("");
        let interim = "";
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          const phrase = result[0]?.transcript ?? "";
          if (result.isFinal) {
            finalTextRef.current += phrase;
            setTranscript(finalTextRef.current.trim());
          } else {
            interim += phrase;
          }
        }
        interimTextRef.current = interim.trim();
        setInterimTranscript(interim.trim());
      };
      recognition.onerror = (event) => {
        debugRecognition("recognition error", {
          error: event.error,
          detail: event.message || "",
          elapsedMs: Date.now() - attemptStartedAt,
          recordingElapsedMs: Date.now() - session.startedAt,
          httpStatus: "unavailable: browser-managed speech service",
        });

        if (event.error === "aborted" || event.error === "no-speech") return;

        if (event.error === "not-allowed" || event.error === "service-not-allowed") {
          terminalError = true;
          setStatusMessage("");
          setErrorMessage("语音识别权限未开启，请检查浏览器的麦克风权限。录音仍会保留。");
          return;
        }
        if (event.error === "audio-capture") {
          terminalError = true;
          setStatusMessage("");
          setErrorMessage("语音识别没有获取到音频输入，但录音仍会保留，请检查麦克风设备。");
          return;
        }

        if (session.consecutiveRetries < MAX_AUTOMATIC_RETRIES) {
          const retryIndex = session.consecutiveRetries;
          session.consecutiveRetries += 1;
          setErrorMessage("");
          setStatusMessage(`语音识别请求失败，正在重试…（${session.consecutiveRetries}/${MAX_AUTOMATIC_RETRIES}）`);
          scheduleRestart(RETRY_DELAYS_MS[retryIndex] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
          return;
        }

        terminalError = true;
        setStatusMessage("");
        setErrorMessage(event.error === "network"
          ? "网络异常，自动重试后仍未恢复。录音已保留，你可以试听、重新录制或手动补充文字。"
          : "语音识别服务暂时不可用。录音已保留，你可以试听、重新录制或手动补充文字。");
      };
      recognition.onend = () => {
        listeningRef.current = false;
        setIsListening(false);
        debugRecognition("recognition request ended", {
          requestDurationMs: Date.now() - attemptStartedAt,
          recordingElapsedMs: Date.now() - session.startedAt,
          retry: isRetry,
          terminalError,
          stopRequested: session.stopRequested,
        });
        if (!terminalError && !restartScheduled && !session.cancelled && !session.stopRequested) {
          // Browser speech sessions may end during a long answer even in continuous mode.
          // Reconnect without discarding the transcript accumulated so far.
          scheduleRestart(200);
        }
      };
      recognitionRef.current = recognition;

      try {
        debugRecognition("recognition request started", {
          startedAt: new Date(attemptStartedAt).toISOString(),
          retry: isRetry,
          retryNumber: session.consecutiveRetries,
          transport: "browser-managed",
        });
        recognition.start();
        listeningRef.current = true;
        setIsSupported(true);
        setIsListening(true);
      } catch (error) {
        debugRecognition("recognition start failed", {
          error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
          recordingElapsedMs: Date.now() - session.startedAt,
        });
        if (session.consecutiveRetries < MAX_AUTOMATIC_RETRIES) {
          const retryIndex = session.consecutiveRetries;
          session.consecutiveRetries += 1;
          setStatusMessage(`语音识别没有成功启动，正在重试…（${session.consecutiveRetries}/${MAX_AUTOMATIC_RETRIES}）`);
          scheduleRestart(RETRY_DELAYS_MS[retryIndex] ?? RETRY_DELAYS_MS[RETRY_DELAYS_MS.length - 1]);
        } else {
          terminalError = true;
          setStatusMessage("");
          setErrorMessage("语音识别服务暂时不可用。录音已保留，你可以试听、重新录制或手动补充文字。");
        }
      }
    };

    runRecognition(false);
    return true;
  }, [cancelCurrentSession]);

  const stop = useCallback(() => new Promise<void>((resolve) => {
    const session = sessionRef.current;
    const recognition = recognitionRef.current;
    if (session) {
      session.stopRequested = true;
      if (session.retryTimer !== null) {
        window.clearTimeout(session.retryTimer);
        session.retryTimer = null;
      }
    }

    const finish = () => {
      const completedText = `${finalTextRef.current.trim()} ${interimTextRef.current.trim()}`.trim();
      if (completedText) {
        finalTextRef.current = completedText;
        setTranscript(completedText);
      }
      interimTextRef.current = "";
      setInterimTranscript("");
      setStatusMessage("");
      listeningRef.current = false;
      setIsListening(false);
      if (session) session.cancelled = true;
      recognitionRef.current = null;
      sessionRef.current = null;
      resolve();
    };

    if (!recognition || !listeningRef.current) {
      finish();
      return;
    }

    let settled = false;
    const settleOnce = () => {
      if (settled) return;
      settled = true;
      finish();
    };
    const previousOnEnd = recognition.onend;
    recognition.onend = () => {
      previousOnEnd?.();
      settleOnce();
    };
    try {
      recognition.stop();
      window.setTimeout(settleOnce, 1500);
    } catch (error) {
      debugRecognition("recognition stop failed", {
        error: error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      });
      settleOnce();
    }
  }), []);

  const updateTranscript = useCallback((value: string) => {
    finalTextRef.current = value;
    setTranscript(value);
  }, []);

  useEffect(() => () => cancelCurrentSession(), [cancelCurrentSession]);

  return {
    isSupported,
    isListening,
    transcript,
    interimTranscript,
    errorMessage,
    statusMessage,
    setTranscript: updateTranscript,
    start,
    stop,
    reset,
  };
}
