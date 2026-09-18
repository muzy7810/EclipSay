const baseUrl = process.env.ENGLISH_FLOW_TEST_URL || "http://localhost:5173";

async function post(path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(`${path} failed: ${payload.error || response.status}`);
  return payload;
}

const generated = await post("/api/question", { mode: "concept", language: "en", difficulty: "普通" });
const turns = [{
  question: generated.question,
  answer: "This concept describes how a choice or system works, and I would explain it using a familiar real-world example.",
}];
const originalMainTurn = JSON.stringify(turns[0]);

for (let round = 0; round < 2; round += 1) {
  const followUp = await post("/api/follow-up", { mode: "concept", language: "en", difficulty: "普通", turns });
  if (/\p{Script=Han}/u.test(followUp.question)) throw new Error(`English follow-up contains Chinese: ${followUp.question}`);
  turns.push({
    question: followUp.question,
    answer: round === 0
      ? "A practical example can show both the basic mechanism and the conditions under which it changes."
      : "The boundary matters because a similar concept may look the same while relying on a different cause.",
  });
}

const scoring = await post("/api/scoring", {
  mode: "concept",
  difficulty: "普通",
  feedbackLanguage: "en",
  turns,
});
const result = scoring.result;
const chineseFeedback = [
  result.summaryTitle,
  result.summary,
  result.strength,
  result.mainProblem,
  result.nextStep,
  ...result.dimensions.flatMap((item) => [item.name, item.diagnosis, item.evidence]),
].filter(Boolean);
if (!chineseFeedback.every((value) => /\p{Script=Han}/u.test(value))) {
  throw new Error("One or more AI feedback fields are not Chinese.");
}
if (JSON.stringify(turns[0]) !== originalMainTurn) throw new Error("The original English main turn was modified.");

console.log(`[English question] ${turns[0].question}`);
console.log(`[English follow-up 1] ${turns[1].question}`);
console.log(`[English follow-up 2] ${turns[2].question}`);
console.log(`[Chinese feedback] ${result.summaryTitle}: ${result.summary}`);
console.log("[English API flow] PASS");
