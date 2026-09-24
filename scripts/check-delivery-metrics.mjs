import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ configFile: false, root: process.cwd(), server: { middlewareMode: true, hmr: false } });
try {
  const { calculateDeliveryMetrics } = await server.ssrLoadModule("/lib/delivery/metrics.ts");
  const rawTranscript = "嗯，然后，然后我觉得这个方案可行。然后我们进入第二部分。";
  const metrics = calculateDeliveryMetrics([{
    rawTranscript,
    recordingDurationMs: 30_000,
    asrAudioDurationMs: 29_800,
    timing: {
      source: "word",
      segments: [
        { text: "嗯", startMs: 100, endMs: 300 },
        { text: "然后", startMs: 650, endMs: 900 },
        { text: "我觉得", startMs: 1900, endMs: 2500 },
        { text: "可行", startMs: 4500, endMs: 5000 },
      ],
    },
  }], "zh");

  assert.equal(metrics.metricsVersion, 1);
  assert.equal(metrics.recordingDurationMs, 30_000);
  assert.equal(metrics.speakingRate.unit, "chars_per_minute");
  assert.ok(metrics.effectiveUnitCount > 0);
  assert.ok(metrics.fluency.fillerCandidateCount >= 4);
  assert.equal(metrics.pauseAnalysis.status, "available");
  assert.equal(metrics.pauseAnalysis.source, "word");
  assert.equal(metrics.pauseAnalysis.pauseCount, 3);
  assert.equal(metrics.pauseAnalysis.significantPauseCount, 2);
  assert.equal(metrics.pauseAnalysis.longPauseCount, 1);
  assert.equal(metrics.pauseAnalysis.longestPauseMs, 2000);

  const unavailable = calculateDeliveryMetrics([{
    rawTranscript: "A concise English answer.",
    recordingDurationMs: 60_000,
    timing: { source: "none" },
  }], "en");
  assert.equal(unavailable.speakingRate.unit, "words_per_minute");
  assert.equal(unavailable.pauseAnalysis.status, "unavailable");
  assert.equal("pauseCount" in unavailable.pauseAnalysis, false);
  console.log("[delivery metrics] PASS");
} finally {
  await server.close();
}
