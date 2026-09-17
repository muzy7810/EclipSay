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

type RecognitionErrorEventLike = Event & { error: string };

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
  const finalTextRef = useRef("");
  const interimTextRef = useRef("");
  const listeningRef = useRef(false);
  const [isSupported, setIsSupported] = useState(false);
  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => setIsSupported(Boolean(getRecognitionConstructor())), []);

  const reset = useCallback(() => {
    recognitionRef.current?.abort();
    recognitionRef.current = null;
    finalTextRef.current = "";
    interimTextRef.current = "";
    listeningRef.current = false;
    setTranscript("");
    setInterimTranscript("");
    setErrorMessage("");
    setIsListening(false);
  }, []);

  const start = useCallback(() => {
    const Recognition = getRecognitionConstructor();
    if (!Recognition) {
      setIsSupported(false);
      setErrorMessage("当前浏览器不支持自动语音转文字，但仍可以录音和试听。");
      return false;
    }

    recognitionRef.current?.abort();
    finalTextRef.current = "";
    interimTextRef.current = "";
    setTranscript("");
    setInterimTranscript("");
    setErrorMessage("");

    const recognition = new Recognition();
    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = "zh-CN";
    recognition.onresult = (event) => {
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
      if (event.error === "aborted" || event.error === "no-speech") return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setErrorMessage("语音识别权限未开启，请检查浏览器的麦克风权限。");
      } else if (event.error === "network") {
        setErrorMessage("语音识别服务暂时无法连接，你仍可以试听录音或重新录制。");
      } else {
        setErrorMessage("这次没有成功识别文字，你可以重新录制或手动补充。");
      }
    };
    recognition.onend = () => {
      listeningRef.current = false;
      setIsListening(false);
    };
    recognitionRef.current = recognition;

    try {
      recognition.start();
      listeningRef.current = true;
      setIsSupported(true);
      setIsListening(true);
      return true;
    } catch {
      setErrorMessage("语音识别没有成功启动，请重新录制一次。");
      setIsListening(false);
      return false;
    }
  }, []);

  const stop = useCallback(() => new Promise<void>((resolve) => {
    const recognition = recognitionRef.current;
    const finish = () => {
      const completedText = finalTextRef.current.trim() || interimTextRef.current.trim();
      if (completedText) {
        finalTextRef.current = completedText;
        setTranscript(completedText);
      }
      interimTextRef.current = "";
      setInterimTranscript("");
      listeningRef.current = false;
      setIsListening(false);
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
      window.setTimeout(settleOnce, 1200);
    } catch {
      settleOnce();
    }
  }), []);

  const updateTranscript = useCallback((value: string) => {
    finalTextRef.current = value;
    setTranscript(value);
  }, []);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  return {
    isSupported,
    isListening,
    transcript,
    interimTranscript,
    errorMessage,
    setTranscript: updateTranscript,
    start,
    stop,
    reset,
  };
}
