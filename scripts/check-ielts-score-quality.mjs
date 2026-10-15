import fs from "node:fs";
import path from "node:path";

const source = fs.readFileSync("app/api/ielts/score/route.ts", "utf8");
const prompt = source.match(/const SYSTEM_PROMPT = `([\s\S]*?)`;/)?.[1];
if (!prompt) throw new Error("Cannot read IELTS scoring prompt");
if (!process.env.DEEPSEEK_API_KEY) throw new Error("DEEPSEEK_API_KEY is missing");

const soe = (accuracy, fluency, duration) => ({ durationSeconds: duration, pronAccuracy: accuracy, pronFluency: fluency, suggestedScore: accuracy, lowAccuracyWords: [] });
const cases = [
  { id: "short", expected: "insufficient evidence; no confident high band", part: 1, question: "Do you enjoy reading?", answer: "Yes, I do. I read sometimes.", rawTranscript: "Yes, I do. I read sometimes.", soe: [soe(75, 0.86, 7)] },
  { id: "low", expected: "low language quality", part: 2, question: "Describe a journey you remember well.", answer: "I go to city last year. With friend. We take train. Train late. I not like it. But food good. We go shopping and come home.", rawTranscript: "I go to city last year. With friend. We take train. Train late. I not like it. But food good. We go shopping and come home.", soe: [soe(58, 0.56, 34)] },
  { id: "mid", expected: "middle range with specific strengths and weaknesses", part: 2, question: "Describe a journey you remember well.", answer: "Last summer I travelled to Hangzhou with two friends. We took an early train, but it was delayed, so we arrived after lunch. We still visited the lake and tried some local food. The best part was walking by the water at sunset because it felt peaceful. If I went again, I would stay for another day and explore the smaller streets.", rawTranscript: "Last summer I travelled to Hangzhou with two friends. We took an early train, but it was delayed, so we arrived after lunch. We still visited the lake and tried some local food. The best part was walking by the water at sunset because it felt peaceful. If I went again, I would stay for another day and explore the smaller streets.", soe: [soe(72, 0.78, 50)] },
  { id: "strong", expected: "higher language quality than mid", part: 3, question: "How has tourism changed the way people experience historic places?", answer: "Tourism has made historic places more accessible, but it can also change what visitors pay attention to. When a site becomes popular on social media, people may focus on taking the same photograph rather than understanding its history. That said, ticket revenue can fund restoration and local jobs. I think the best approach is to limit overcrowding and offer short, engaging explanations, so visitors can enjoy the place without treating it as a backdrop.", rawTranscript: "Tourism has made historic places more accessible, but it can also change what visitors pay attention to. When a site becomes popular on social media, people may focus on taking the same photograph rather than understanding its history. That said, ticket revenue can fund restoration and local jobs. I think the best approach is to limit overcrowding and offer short, engaging explanations, so visitors can enjoy the place without treating it as a backdrop.", soe: [soe(82, 0.9, 54)] },
  { id: "asr_error", expected: "do not blame user for raw ASR errors", part: 2, question: "Describe a place you visited.", answer: "I visited a small museum with my sister last spring. The exhibition showed how people lived in our city a hundred years ago. I especially liked the old photographs because they made the streets feel familiar and different at the same time. We stayed for almost two hours, and I would like to go back when the next exhibition opens.", rawTranscript: "I visited a small museum with my sister last spring. The exhibition showed how people live in our city 100 years ago. I especially liked the old photograph because they made the street feel familiar and different at the same time. We stay for almost two hours, and I would like to go back when the next exhibition opens.", soe: [soe(74, 0.82, 46)] },
  { id: "off_topic", expected: "penalize task relevance but not invent audio features", part: 3, question: "Should governments invest more in public transport?", answer: "I like cooking at home. My favourite food is noodles, and I usually eat them with my family on weekends. We sometimes watch a film after dinner. It is a nice way to relax.", rawTranscript: "I like cooking at home. My favourite food is noodles, and I usually eat them with my family on weekends. We sometimes watch a film after dinner. It is a nice way to relax.", soe: [soe(84, 0.91, 27)] },
];

const output = { generatedAt: new Date().toISOString(), note: "Synthetic text and SOE fixtures; no human-rated or actual audio evidence", model: process.env.DEEPSEEK_MODEL || "deepseek-flash", results: [] };
const runs = Number(process.argv[2] || 2);
const label = process.env.SCORE_TEST_LABEL || "baseline";
for (const item of cases) {
  for (let attempt = 1; attempt <= runs; attempt++) {
    const evidence = [{ part: item.part, question: item.question, answer: item.answer, asrTranscript: item.rawTranscript, soe: item.soe }];
    const response = await fetch(`${process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com"}/chat/completions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.DEEPSEEK_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: process.env.DEEPSEEK_MODEL || "deepseek-flash", messages: [{ role: "system", content: prompt }, { role: "user", content: JSON.stringify({ instruction: "Score this IELTS Speaking practice. Return only the required JSON.", evidence }) }], response_format: { type: "json_object" }, thinking: { type: "disabled" }, temperature: 0.1, max_tokens: 1400, stream: false }),
      signal: AbortSignal.timeout(45_000),
    });
    let score = null;
    let error = null;
    if (response.ok) {
      try { score = JSON.parse((await response.json()).choices?.[0]?.message?.content || "null"); }
      catch (cause) { error = String(cause); }
    } else { error = `HTTP ${response.status}: ${(await response.text()).slice(0, 300)}`; }
    const bands = score && [score.fluencyCoherence?.band, score.lexicalResource?.band, score.grammaticalRangeAccuracy?.band, score.pronunciation?.band];
    const overall = bands?.every((value) => typeof value === "number") ? Math.round((bands.reduce((sum, value) => sum + value, 0) / 4) * 2) / 2 : null;
    output.results.push({ id: item.id, expected: item.expected, attempt, overall, score, error });
    console.log(JSON.stringify({ id: item.id, attempt, overall, bands, error: error ? error.slice(0, 120) : null }));
    fs.mkdirSync("artifacts/ielts-score-quality", { recursive: true });
    fs.writeFileSync(path.join("artifacts/ielts-score-quality", `${label}-${runs}x.json`), JSON.stringify(output, null, 2));
  }
}
