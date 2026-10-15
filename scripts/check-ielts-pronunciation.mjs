import { readFile, writeFile } from "node:fs/promises";

const base = "http://[::1]:5173";
const raw = JSON.parse(await readFile(new URL("../artifacts/soe-n/real-recording-48s-raw-2026-09-26.json", import.meta.url), "utf8"));
const source = raw.result;
const recognized = source.Words.map((item) => item.Word).filter(Boolean).join(" ");
const segment = {
  durationSeconds: raw.durationSeconds,
  pronAccuracy: source.PronAccuracy,
  pronFluency: source.PronFluency,
  suggestedScore: source.SuggestedScore,
  words: source.Words.map((item) => ({ word: item.Word, pronAccuracy: item.PronAccuracy, pronFluency: item.PronFluency })),
};
const full = {
  part: 2,
  question: "Describe a time when speaking English was difficult for you.",
  answer: recognized,
  rawTranscript: recognized,
  soe: { durationSeconds: raw.durationSeconds, segments: [segment] },
};
const cases = [
  ["A_real_48s_result", full, "numeric"],
  ["B_extremely_short_scenario", { ...full, answer: "Yes.", rawTranscript: "Yes.", soe: { durationSeconds: 0.7, segments: [{ ...segment, durationSeconds: 0.7, words: segment.words.slice(0, 1) }] } }, "unavailable"],
  ["C_missing_soe_scenario", { ...full, soe: null }, "unavailable"],
  ["D_overall_only_scenario", { ...full, soe: { durationSeconds: raw.durationSeconds, segments: [{ ...segment, pronFluency: null, suggestedScore: null, words: [] }] } }, "numeric"],
];

const results = [];
for (const [name, turn, expected] of cases) {
  const response = await fetch(`${base}/api/ielts/score`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ turns: [turn] }),
  });
  const body = await response.json().catch(() => ({}));
  const actual = body.pronunciation?.band === null ? "unavailable" : typeof body.pronunciation?.band === "number" ? "numeric" : "error";
  const cardReasons = [body.fluencyCoherence?.reason, body.lexicalResource?.reason, body.grammaticalRangeAccuracy?.reason, body.pronunciation?.reason].filter(Boolean);
  const adviceInCard = cardReasons.some((reason) => /建议|下次|下一次|可以尝试|建议练习|练习时/.test(reason));
  const unsupportedInCard = /停顿|语速|节奏|重音|语调|连读|音素|听者(?:需要|付出)|SOE|ASR|PronAccuracy|PronFluency|准确度(?:信号|数据)|评测(?:结果|信号)|发音评估/.test([body.fluencyCoherence?.reason, body.pronunciation?.reason].filter(Boolean).join(" "));
  const item = {
    name, expected, actual, status: response.status,
    pronunciationBand: body.pronunciation?.band ?? null,
    overallBand: body.overallBand ?? null,
    cardReasons, adviceInCard, unsupportedInCard,
    error: body.error,
  };
  results.push(item);
  console.log(JSON.stringify({ name, status: item.status, expected, actual, pronunciationBand: item.pronunciationBand, overallBand: item.overallBand, adviceInCard, unsupportedInCard, error: item.error }));
}

const invalidAudio = new FormData();
invalidAudio.append("audio", new File([new Uint8Array()], "empty.wav", { type: "audio/wav" }));
const invalidResponse = await fetch(`${base}/api/soe-poc`, { method: "POST", body: invalidAudio });
results.push({ name: "C_invalid_audio", status: invalidResponse.status, expected: 422, actual: invalidResponse.status });
console.log(JSON.stringify({ name: "C_invalid_audio", status: invalidResponse.status }));

await writeFile(new URL("../artifacts/ielts-score-quality/pronunciation-cases-2026-09-27.json", import.meta.url), JSON.stringify(results, null, 2) + "\n");
if (results.some((item) => item.status !== (item.name === "C_invalid_audio" ? 422 : 200) || item.actual !== item.expected || item.adviceInCard || item.unsupportedInCard)) process.exitCode = 1;
