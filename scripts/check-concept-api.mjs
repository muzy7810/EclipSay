const baseUrl = process.env.CONCEPT_TEST_URL || "http://localhost:5173";
const groups = [
  ["zh", "简单"], ["zh", "普通"], ["zh", "困难"],
  ["en", "简单"], ["en", "普通"], ["en", "困难"],
];

for (const [language, difficulty] of groups) {
  const recent = [];
  for (let index = 0; index < 10; index += 1) {
    const response = await fetch(`${baseUrl}/api/question`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "concept", language, difficulty, excludeConcepts: recent }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(`${language}/${difficulty} API failed: ${result.error || response.status}`);
    if (result.language !== language || result.difficulty !== difficulty) throw new Error(`${language}/${difficulty} metadata mismatch`);
    if (result.generationSource !== "local-pool") throw new Error(`${language}/${difficulty} unexpected source: ${result.generationSource}`);
    if (typeof result.question !== "string" || /[?？]/.test(result.question)) throw new Error(`${language}/${difficulty} did not return a short term`);
    if (recent.includes(result.question)) throw new Error(`${language}/${difficulty} repeated: ${result.question}`);
    recent.push(result.question);
  }
  console.log(`[route ${language}/${difficulty}] ${recent.join(" | ")}`);
}

console.log("[concept API] PASS: 60 real route requests");
