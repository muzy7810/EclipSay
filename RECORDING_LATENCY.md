# Recording latency correction — 2026-10-15

## Finding

IELTS used conversion → ASR → pronunciation → reveal transcript. Free-speaking pronunciation does not depend on recognized text. The evaluation route also processed up to three segments sequentially. Users therefore waited for pronunciation while believing transcription was still running.

## Live measurements

Synthetic English PCM, local HTTP requests (not a new microphone recording):

| Audio | Before: transcript visible / all analysis | After: ASR returned / all analysis |
| --- | --- | --- |
| 22.115s | 8.304s / 8.304s | 0.797s / 6.783s |
| 120s | 34.905s / 34.905s | 1.994s / 14.844s |

The old frontend hid the transcript until both services finished; before values reflect that code path. Measurements exclude browser decoding/painting and recorder stop. The 120s fixture repeats the same synthetic source. Each is one sample, subject to provider/network variation. Both APIs returned HTTP 200. Reports: artifacts/recording-latency-before.json, recording-latency-before-120.json, recording-latency-after-22.115.json, recording-latency-after-120.json.

## Changes

- app/ielts/practice/page.tsx: convert once; start ASR and evaluation together; show editable transcript and audio review on ASR completion. Keep confirmation/re-recording blocked until evaluation settles, preserving pronunciation results and avoiding cross-turn races. Failed ASR aborts its parallel evaluation fetch. Existing unavailable-pronunciation fallback remains. Add conversion/transcript-ready/total timing logs, without answer text.
- app/api/soe-poc/route.ts: preserve existing balanced splitting below 58s, settings and raw results; run at most three segments concurrently and return source order. Cancellation or a segment failure closes remaining sockets. Add per-segment logs and Server-Timing.
- app/api/transcription/route.ts: add Server-Timing to successful responses; provider/engine selection unchanged.
- hooks/use-speech-transcription.ts: respect explicit retryable:false on 5xx; do not repeat terminal configuration/credential errors. Add conversion timing in development logs.

No audio truncation, omitted segments, scoring change, credential change or infrastructure addition. Ordinary modes already reveal transcripts without awaiting background evaluation; they benefit from the shared retry fix and logs.

## Verification

- Actual provider requests: 22.115s and 120s before/after as above.
- check-soe-parallel.mjs: simulated sockets verify simultaneous jobs, full 120s coverage, source-ordered output despite reversed completion, and cancellation cleanup.
- check-training-lifecycle.mjs: latest run 32 groups passed, including early transcript display with pending evaluation, blocked premature confirmation, ten-question association and terminal error handling. An earlier run failed in an unrelated randomized speech fixture; rerun passed.
- TypeScript, changed-file lint and build passed. No fresh real-microphone browser recording was performed for this optimization.

## Remaining latency

Pronunciation inference itself still takes seconds. Transcript review now overlaps that wait; confirmation still waits for complete analysis. Consistently near-instant completion after stop would require streaming during recording with capture/reconnect/fallback handling, a separate pipeline migration. No streaming protocol change was introduced here.

Official references:

- https://cloud.tencent.com/document/product/1774/107414 — recommends streaming for latency-sensitive use.
- https://cloud.tencent.cn/document/product/1774/107497 — recording mode and default concurrency.
