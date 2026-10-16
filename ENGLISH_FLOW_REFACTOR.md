# English training flow: audit and incremental refactor

Date: 2026-10-15

## Architecture decision

Ordinary Chinese and English practice already share `/practice`, mode/session configuration, `useAudioRecorder`, `useSpeechTranscription`, follow-up API and scoring API. Preserve that architecture rather than create another English controller. Training language selects question pools, prompts and the ASR engine. Chinese feedback for English answers is an existing explicit product policy in the scoring endpoint and remains unchanged.

IELTS keeps its own turn orchestration and pronunciation analysis. Its audio conversion and SOE request protocol are unchanged; its ASR now uses the ordinary transcription hook with `preparedWav: true, enablePoc: false`. This reuses cancellation, response parsing and bounded ASR retries without reconverting audio or issuing a duplicate experimental pronunciation request.

## Preserved product rules

- Impromptu/concept: one answer, no follow-up. Concept preparation is untimed research.
- Interview: five follow-ups. Speech: task-specific follow-up cap and optional early completion.
- IELTS Part 1: prepare 10s, answer at most 30s; Part 2: 60s/120s; Part 3: 10s/60s.
- Full mock: two Part 1 topics (six questions), one Part 2 card, three associated Part 3 questions. Original topic selection and cue hints unchanged.
- Existing scoring criteria, prompts, independent pronunciation scoring, four-band aggregation and result UI are unchanged by this refactor.

## Fixes

- Shared `PracticeOperationScope` and lifecycle hook: one operation per owner, abort signal, timeout, late-result invalidation and unmount cleanup.
- Recording: reject duplicate permission/start requests; reuse an in-flight stop promise; release late permission streams; invalidate stop callbacks on reset/unmount; avoid publishing stale audio after timeout/reset; react to ended microphone tracks.
- Ordinary practice: serialize question replacement/recording/analysis/follow-up; pause preparation while replacing a question; prevent duplicate confirmation; handle recording interruption; reset duration, warnings and transcript between turns; retain review content if saving fails.
- Transcription: check cancellation again after retry backoff, before another network request; return parsed observations to the caller; suppress stale background PoC storage writes; provide English failure text for English training.
- IELTS: reuse ASR retry/cancellation; protect sequential ASR/SOE analysis with a scope; clear prior analysis before retry; reject duplicate stops/confirmation; remove old SOE data when the current attempt has none; extract pure advancement and existing timing configuration.
- Result requests: cancellation and duplicate-request protection; a cache write failure no longer hides an otherwise valid score.
- Session restoration: reject inconsistent turn/index records; respect completed speech sessions that ended before the optional Q&A cap. Previously hydration could restore the cap and prevent entry to feedback.
- Entry/restart: bounded question requests, stale-result protection and recoverable storage failure handling.

## Verification

- `check-training-lifecycle.mjs`: 30 groups passed. Uses browser API doubles and executes actual practice-page handlers in a lightweight hook harness. Covers both languages/four ordinary modes, configured follow-up counts, duplicate stops/confirmation, transcript association, and IELTS ten-question progression with exactly ten ASR/SOE pairs. Also checks permission cancellation, stale stop callbacks, cancellation during conversion/backoff and operation timeout/remount.
- Live `check-training-live.mjs`: all four English modes reached valid scoring responses across the original run and a retry. Concept/impromptu issued no follow-ups, interview issued five, sampled speech issued one. The initial impromptu scoring request returned HTTP 502; its separate retry passed. Reports retain both outcomes in `artifacts/english-flow-live.json` and `artifacts/english-flow-live-retry.json`.
- A separate 22.115-second WAV generated using the installed Windows English voice completed real `/api/transcription` → `/api/soe-poc` → `/api/ielts/score` calls, all HTTP 200. The pronunciation and overall scores were available. Original SOE JSON and the chain report are in `artifacts/english-flow-synthetic-soe.json` and `artifacts/english-flow-synthetic-chain.json`. This is synthetic speech, not a real microphone recording.
- Existing single-turn, retry-session, scoring-validation, question sampling, framework library, question-type and delivery-metrics checks were run. Outdated assertions that required concept difficulty pools, noun-phrase impromptu titles, concept follow-ups or inconsistent interview round fixtures were updated to the already adopted product rules; question content was not changed.
- TypeScript and build passed. Changed flow files lint with zero errors (existing internal-navigation warnings remain). Full-project lint is not clean: generated runtime output and the unrelated `probe-eclipsay-local.cjs` CommonJS import remain outside this task.

## Remaining manual acceptance

A real user microphone recording was accepted in the browser on 2026-10-15: IELTS Part 2, one cue card (family gathering), review duration 01:07. The page displayed a coherent English transcript and “回答已分析，可以确认答案。” Clicking “完成并查看评分” reached `/ielts/result`, showed the pending state, and completed with FC 5.5, LR 5.5, GRA 5.0, Pronunciation 6.0 and overall 5.5. No loading state remained. Screenshot: `artifacts/english-flow-real-ielts-result.jpg`. This verifies this single real IELTS browser path; it does not prove all scenarios or scoring accuracy.

Observed feedback issues were recorded without changing scoring: the grammar correction for “I like my brother” was awkward and based on potentially ambiguous recognition; the pronunciation explanation remains generic and contains “Band 6”. These are feedback quality/presentation follow-ups, outside this flow refactor.

A real English impromptu browser session was accepted on 2026-10-15: 24-second answer to “What is a small habit that has made your daily life noticeably better?” English transcription was visible before confirmation; one confirmation navigated directly to feedback without a follow-up. The result was 52/100 (18/25, 13/25, 8/25, 13/25), with 138 words/minute. Expanding the answer review showed the same question and full transcript as the recording review. Chinese feedback for English practice matches the existing policy. Screenshot: `artifacts/english-flow-real-impromptu-result.jpg`.

Additional observations, not changed in this acceptance pass: the filler counter is 0 although narrative feedback mentions one “Um”; narrative feedback alleges an “is” repetition not apparent in the displayed transcript. The English recording review exposes a Tencent Cloud implementation explanation, and single-turn feedback loading says it analyzes all follow-ups. These are recorded for a separate consistency/copy fix, not treated as flow failures.

Real English multi-turn interview/speech acceptance, OS permission denial/device disconnection, browser background timing, mobile Safari/Chrome, and a complete real-audio IELTS mock remain unverified. The automated results above must not be presented as full browser/provider acceptance.

No dependency added, no production deployment, no API credentials changed.

## Files changed in this refactor

- `app/page.tsx`, `app/practice/page.tsx`, `app/feedback/page.tsx`
- `app/ielts/practice/page.tsx`, `app/ielts/result/page.tsx`
- `hooks/use-audio-recorder.ts`, `hooks/use-speech-transcription.ts`, new `hooks/use-practice-operation.ts`
- `lib/practice-session.ts`, `lib/ielts/session.ts`, new `lib/practice-operation.ts`, new `lib/ielts/flow.ts`
- New `scripts/check-training-lifecycle.mjs`, `scripts/check-training-live.mjs`
- Updated legacy test entry/fixtures: `scripts/check-english-api-flow.mjs`, `scripts/check-english-flow.ts`, `scripts/check-phase1-single-turn.mjs`, `scripts/check-stage2-questions.mjs`, `scripts/check-question-types.mjs`
- `CURRENT_STATUS.md`, this report. Other pre-existing working-tree changes were preserved.
