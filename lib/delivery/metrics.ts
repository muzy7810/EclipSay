import type { Language } from "../i18n";
import type { DeliveryObservation, DeliveryTimingSegment } from "../practice-session";
import { DELIVERY_METRICS_VERSION, FILLER_EXPRESSIONS, PAUSE_THRESHOLDS_MS, SPEAKING_RATE_CONFIG } from "./config";

export interface FillerCandidate {
  expression: string;
  count: number;
  contexts: string[];
}

export interface RepetitionCandidate {
  text: string;
  count: number;
}

export interface ObjectiveDeliveryMetrics {
  metricsVersion: typeof DELIVERY_METRICS_VERSION;
  recordingDurationMs: number;
  effectiveUnitCount: number;
  speakingRate: {
    value: number;
    unit: "chars_per_minute" | "words_per_minute";
    level: "slow" | "normal" | "fast";
  };
  fluency: {
    fillerCandidates: FillerCandidate[];
    fillerCandidateCount: number;
    repetitionCandidates: RepetitionCandidate[];
    repetitionCandidateCount: number;
  };
  pauseAnalysis: {
    status: "available" | "unavailable";
    source?: "word" | "sentence";
    pauseCount?: number;
    significantPauseCount?: number;
    longPauseCount?: number;
    averagePauseMs?: number;
    longestPauseMs?: number;
    totalPauseMs?: number;
  };
}

function effectiveUnitCount(text: string, language: Language) {
  if (language === "en") return text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g)?.length ?? 0;
  const chinese = text.match(/[\u3400-\u9fff]/g)?.length ?? 0;
  const nonChineseWords = text.match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g)?.length ?? 0;
  return chinese + nonChineseWords;
}

function findFillerCandidates(text: string): FillerCandidate[] {
  return FILLER_EXPRESSIONS.flatMap((expression) => {
    const contexts: string[] = [];
    const pattern = /^[a-z]+$/.test(expression)
      ? new RegExp(`(?<![A-Za-z])${expression}(?![A-Za-z])`, "gi")
      : new RegExp(expression, "g");
    for (const match of text.matchAll(pattern)) {
      const index = match.index;
      contexts.push(text.slice(Math.max(0, index - 14), Math.min(text.length, index + expression.length + 14)));
    }
    return contexts.length ? [{ expression, count: contexts.length, contexts: contexts.slice(0, 4) }] : [];
  });
}

function findRepetitionCandidates(text: string): RepetitionCandidate[] {
  const normalized = text.replace(/[，。！？、,.!?;；：:\s]+/g, " ").trim();
  if (!normalized) return [];
  // English matches must span whole words: "this is" is not "is is".
  const matches = [...normalized.matchAll(/(?<![A-Za-z])([A-Za-z]+)\s+(?=\1(?![A-Za-z]))|([\u3400-\u9fff]{1,6})\s+(?=\2)/gi)];
  const counts = new Map<string, number>();
  for (const match of matches) {
    const word = (match[1] ?? match[2]).toLowerCase();
    counts.set(word, (counts.get(word) ?? 0) + 1);
  }
  return [...counts].map(([value, count]) => ({ text: value, count }));
}

function analyzePauses(observations: DeliveryObservation[]): ObjectiveDeliveryMetrics["pauseAnalysis"] {
  const available = observations.filter((item) => item.timing && item.timing.source !== "none" && item.timing.segments?.length);
  if (!available.length) return { status: "unavailable" };
  const pauses: number[] = [];
  for (const observation of available) {
    const segments = [...(observation.timing?.segments ?? [])]
      .filter((segment) => validSegment(segment))
      .sort((a, b) => a.startMs - b.startMs);
    for (let index = 1; index < segments.length; index += 1) {
      const pauseMs = Math.max(0, segments[index].startMs - segments[index - 1].endMs);
      if (pauseMs >= PAUSE_THRESHOLDS_MS.natural) pauses.push(pauseMs);
    }
  }
  const totalPauseMs = pauses.reduce((sum, value) => sum + value, 0);
  const source = available.every((item) => item.timing?.source === "word") ? "word" : "sentence";
  return {
    status: "available",
    source,
    pauseCount: pauses.length,
    significantPauseCount: pauses.filter((value) => value >= PAUSE_THRESHOLDS_MS.noticeable).length,
    longPauseCount: pauses.filter((value) => value >= PAUSE_THRESHOLDS_MS.long).length,
    averagePauseMs: pauses.length ? Math.round(totalPauseMs / pauses.length) : 0,
    longestPauseMs: pauses.length ? Math.max(...pauses) : 0,
    totalPauseMs,
  };
}

function validSegment(segment: DeliveryTimingSegment) {
  return Number.isFinite(segment.startMs) && Number.isFinite(segment.endMs) && segment.startMs >= 0 && segment.endMs >= segment.startMs;
}

export function calculateDeliveryMetrics(observations: DeliveryObservation[], language: Language): ObjectiveDeliveryMetrics {
  const valid = observations.filter((item) => item.rawTranscript.trim() && item.recordingDurationMs > 0);
  const text = valid.map((item) => item.rawTranscript).join("\n");
  const recordingDurationMs = Math.round(valid.reduce((sum, item) => sum + item.recordingDurationMs, 0));
  const unitCount = effectiveUnitCount(text, language);
  const rate = recordingDurationMs > 0 ? Math.round(unitCount / (recordingDurationMs / 60_000)) : 0;
  const config = SPEAKING_RATE_CONFIG[language === "en" ? "en" : "zh"];
  const level = rate < config.slowBelow ? "slow" : rate > config.fastAbove ? "fast" : "normal";
  const fillerCandidates = findFillerCandidates(text);
  const repetitionCandidates = findRepetitionCandidates(text);
  return {
    metricsVersion: DELIVERY_METRICS_VERSION,
    recordingDurationMs,
    effectiveUnitCount: unitCount,
    speakingRate: { value: rate, unit: config.unit, level },
    fluency: {
      fillerCandidates,
      fillerCandidateCount: fillerCandidates.reduce((sum, item) => sum + item.count, 0),
      repetitionCandidates,
      repetitionCandidateCount: repetitionCandidates.reduce((sum, item) => sum + item.count, 0),
    },
    pauseAnalysis: analyzePauses(valid),
  };
}
