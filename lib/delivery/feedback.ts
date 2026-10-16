import type { Language } from "../i18n";
import type { ObjectiveDeliveryMetrics } from "./metrics";

type SemanticAnalysis = {
  fillerWords: Array<{ word: string; count: number }>;
  repetitionCount: number;
};

// Unambiguous hesitation tokens do not need a model to confirm them.
const HESITATIONS = new Set(["嗯", "呃", "额", "um", "uh", "erm", "er"]);

export function verifiedDeliveryFeedback(metrics: ObjectiveDeliveryMetrics, analysis: SemanticAnalysis, language: Language) {
  const fillerWords = metrics.fluency.fillerCandidates.flatMap((candidate) => {
    const confirmed = analysis.fillerWords
      .filter((item) => item.word.toLowerCase() === candidate.expression.toLowerCase())
      .reduce((sum, item) => sum + item.count, 0);
    const count = HESITATIONS.has(candidate.expression) ? candidate.count : Math.min(confirmed, candidate.count);
    return count > 0 ? [{ word: candidate.expression, count }] : [];
  });
  const fillerCount = fillerWords.reduce((sum, item) => sum + item.count, 0);
  const repetitionCount = Math.min(analysis.repetitionCount, metrics.fluency.repetitionCandidateCount);
  const quotedFillers = fillerWords.map((item) => `“${item.word}”`).join(language === "en" ? ", " : "、");
  // Derive the visible narrative from the same verified values as the counters.
  // Do not reuse free-form model claims about unsupported words or audio events.
  const feedback = language === "en"
    ? [
        fillerCount ? `This answer contains ${fillerCount} filler expression(s): ${quotedFillers}.` : "No filler expressions were confirmed in this answer.",
        repetitionCount ? `${repetitionCount} immediate word repetition(s) were confirmed.` : "No immediate word repetitions were confirmed.",
      ].join(" ")
    : [
        fillerCount ? `本轮出现 ${fillerCount} 次填充表达，包括${quotedFillers}。` : "本轮未发现可确认的填充表达。",
        repetitionCount ? `另有 ${repetitionCount} 次相邻词语重复。` : "未发现可确认的相邻词语重复。",
      ].join("");
  return { fillerWords, fillerCount, repetitionCount, feedback };
}
