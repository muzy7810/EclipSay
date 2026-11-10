import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  resolve: { alias: { "@": process.cwd() } },
  server: { middlewareMode: true, hmr: false },
});

try {
  const { createRetrySession, createSession } = await server.ssrLoadModule("/lib/practice-session.ts");

  for (const mode of ["impromptu", "concept", "defense", "speech"]) {
    const source = createSession(mode, undefined, "zh");
    const original = source.turns[0];
    const retry = createRetrySession(source);

    assert.notEqual(retry.id, source.id);
    assert.equal(retry.mode, source.mode);
    assert.equal(retry.language, source.language);
    assert.equal(retry.difficulty, source.difficulty);
    assert.equal(retry.followUpCount, source.followUpCount);
    assert.equal(retry.stage, "preparing");
    assert.equal(retry.retryOfSessionId, source.id);
    assert.equal(retry.round, 0);
    assert.equal(retry.turns.length, 1);
    assert.equal(retry.turns[0].question, original.question);
    assert.equal(retry.turns[0].answer, undefined);
    assert.equal(retry.turns[0].recommendedFrameworkId, original.recommendedFrameworkId);
    assert.deepEqual(retry.turns[0].frameworkSnapshot, original.frameworkSnapshot);
  }

  console.log("[phase4 retry] PASS");
} finally {
  await server.close();
}
