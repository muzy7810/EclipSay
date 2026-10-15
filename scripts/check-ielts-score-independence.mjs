import { readFile, writeFile } from "node:fs/promises";

const runName = process.argv[2] || "baseline";
const raw = JSON.parse(await readFile(new URL("../artifacts/soe-n/real-recording-48s-raw-2026-09-26.json", import.meta.url), "utf8"));
const source = raw.result;
const words = source.Words.map((item) => ({ word: item.Word, pronAccuracy: item.PronAccuracy, pronFluency: item.PronFluency }));
const realSoe = { durationSeconds: raw.durationSeconds, segments: [{ durationSeconds: raw.durationSeconds,
  pronAccuracy: source.PronAccuracy, pronFluency: source.PronFluency, suggestedScore: source.SuggestedScore, words }] };
const question = "Describe a message or advertisement that changed your view of a product.";
const relevant = "Last year, I saw a short video about a reusable water bottle while shopping online. At first, I thought it was just another expensive bottle. The video showed how the filter worked and compared the cost of buying bottled water every week. I checked a few independent reviews before ordering one. After using it for two months, I found that I carried water more often and bought fewer plastic bottles. The message changed my mind because it explained a practical benefit rather than simply claiming the product was good.";
const offTopic = "Okay, okay, okay. This is part two and this is a model answer, I think. Oh my god, I do not remember the question. This recording is for testing and you can use it to finish the task. I know there are some points, but I am talking about the recording now. Bye bye. Okay, I will say it again. This is part two, this is my model answer. Oh my god. I cannot remember what the product was. Okay, that is all.";
const alteredSoe = (accuracy, fluency) => ({ durationSeconds: raw.durationSeconds, segments: [{
  durationSeconds: raw.durationSeconds, pronAccuracy: accuracy, pronFluency: fluency, suggestedScore: accuracy,
  words: words.map((item) => ({ ...item, pronAccuracy: accuracy, pronFluency: fluency })),
}] });
const cases = [
  { name: "A_relevant_real_audio_evidence", answer: relevant, soe: realSoe },
  { name: "A_offtopic_same_real_audio_evidence", answer: offTopic, soe: realSoe },
  { name: "B_strong_synthetic_audio_evidence", answer: relevant, soe: alteredSoe(90, 0.96) },
  { name: "B_weak_synthetic_audio_evidence", answer: relevant, soe: alteredSoe(25, 0.55) },
];
const results = [];
for (const item of cases) {
  const response = await fetch("http://[::1]:5173/api/ielts/score", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ turns: [{ part: 2, question, answer: item.answer, rawTranscript: item.answer, soe: item.soe }] }) });
  const body = await response.json().catch(() => ({}));
  const scores = Object.fromEntries(["fluencyCoherence", "lexicalResource", "grammaticalRangeAccuracy", "pronunciation"]
    .map((key) => [key, body[key]?.band ?? null]));
  const reasons = Object.fromEntries(["fluencyCoherence", "lexicalResource", "grammaticalRangeAccuracy", "pronunciation"]
    .map((key) => [key, body[key]?.reason ?? null]));
  results.push({ name: item.name, status: response.status, scores, reasons, nextStep: body.nextStep ?? null, error: body.error ?? null });
  console.log(JSON.stringify({ name: item.name, status: response.status, scores, error: body.error ?? null }));
}
const path = new URL(`../artifacts/ielts-score-quality/independence-${runName}-2026-09-27.json`, import.meta.url);
await writeFile(path, JSON.stringify({ realSoeSource: "real-recording-48s-raw-2026-09-26.json", syntheticEvidenceInTestB: true, results }, null, 2) + "\n");
if (results.some((item) => item.status !== 200)) process.exitCode = 1;
