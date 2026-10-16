import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ configFile: false, root: process.cwd(), server: { middlewareMode: true, hmr: false } });
try {
  const { calculateDeliveryMetrics } = await server.ssrLoadModule("/lib/delivery/metrics.ts");
  const { verifiedDeliveryFeedback } = await server.ssrLoadModule("/lib/delivery/feedback.ts");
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
  const realTranscript = "I think it must be.Um.Drinking a lot of water every day because for a normal human being you must drink a lot of water and if you drink a lot of water, your body will be full of water.And this is good for your body and for your mind.So.Drink more water.";
  const real = calculateDeliveryMetrics([{ rawTranscript: realTranscript, recordingDurationMs: 24_000 }], "en");
  assert.deepEqual(real.fluency.fillerCandidates.map(({expression,count})=>({expression,count})), [{expression:"um",count:1}]);
  assert.equal(real.fluency.repetitionCandidateCount, 0, "this is must not produce an is repetition");
  const repaired = verifiedDeliveryFeedback(real, {fillerWords:[], repetitionCount:1, feedback:'一次 is 重复'}, "zh");
  assert.equal(repaired.fillerCount,1);
  assert.equal(repaired.repetitionCount,0);
  assert.match(repaired.feedback,/1 次填充/);
  assert.ok(!repaired.feedback.includes('is'));
  assert.equal(repaired.fillerCount,repaired.fillerWords.reduce((sum,item)=>sum+item.count,0));
  const words = calculateDeliveryMetrics([{rawTranscript:"Summer umbrella other herb. UM, um. Uh. I I I think this is good. is island. Then then we go.",recordingDurationMs:20_000}],"en");
  assert.equal(words.fluency.fillerCandidateCount,3,"whole-word and case-insensitive fillers only");
  assert.deepEqual(words.fluency.repetitionCandidates,[{text:'um',count:1},{text:'i',count:2},{text:'then',count:1}]);
  const confirmed = verifiedDeliveryFeedback(words,{fillerWords:[{word:'UM',count:20},{word:'invented',count:99}],repetitionCount:99},"zh");
  assert.equal(confirmed.fillerCount,3);
  assert.equal(confirmed.repetitionCount,4);
  const functional = verifiedDeliveryFeedback(metrics,{fillerWords:[],repetitionCount:0},"zh");
  assert.deepEqual(functional.fillerWords,[{word:'嗯',count:1}],"do not force functional Chinese connectives into filler counts");
  console.log("[delivery metrics] PASS");
} finally {
  await server.close();
}
