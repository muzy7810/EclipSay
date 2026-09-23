import { createServer } from "vite";
const server = await createServer({ configFile: false, root: process.cwd(), server: { middlewareMode: true } });
try {
  const { createSession, loadSession } = await server.ssrLoadModule("/lib/practice-session.ts");
  const impromptu = createSession("impromptu", undefined, "zh");
  const concept = createSession("concept", undefined, "zh");
  const defense = createSession("defense", undefined, "zh");
  if (impromptu.followUpCount !== 0) throw new Error("impromptu followUpCount must be 0");
  if (concept.followUpCount !== 0) throw new Error("concept followUpCount must be 0");
  if (defense.followUpCount !== 5) throw new Error("defense followUpCount must remain 5");

  const values = new Map();
  globalThis.window = { sessionStorage: { getItem: (key) => values.get(key) ?? null } };
  values.set("speakup-session", JSON.stringify({ id: "old-basic", mode: "impromptu", modeName: "Impromptu Speaking", language: "en", difficulty: "普通", stage: "preparing", round: 1, followUpCount: 2, turns: [{ question: "Q1", answer: "A1" }, { question: "Q2" }], startedAt: new Date().toISOString() }));
  if (loadSession() !== null) throw new Error("old multi-turn basic session must not resume");
  values.set("speakup-session", JSON.stringify({ id: "new-basic", mode: "concept", modeName: "Concept Explanation", language: "en", difficulty: "普通", stage: "preparing", round: 0, followUpCount: 2, turns: [{ question: "Opportunity Cost" }], startedAt: new Date().toISOString() }));
  const normalized = loadSession();
  if (!normalized || normalized.followUpCount !== 0) throw new Error("legacy basic session followUpCount was not normalized");
  values.set("speakup-session", JSON.stringify({ id: "defense", mode: "defense", modeName: "Mock Interview", language: "en", difficulty: "普通", stage: "preparing", round: 2, followUpCount: 5, turns: [{ question: "Q1", answer: "A1" }], startedAt: new Date().toISOString() }));
  const interview = loadSession();
  if (!interview || interview.followUpCount !== 5) throw new Error("defense session changed");
  console.log(JSON.stringify({ impromptu: impromptu.followUpCount, concept: concept.followUpCount, defense: defense.followUpCount, legacyBasicReset: true, defensePreserved: true }));
  console.log("[phase1 check] PASS");
} finally {
  await server.close();
}