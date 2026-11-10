import assert from 'node:assert/strict';
import {readFileSync, mkdirSync, writeFileSync} from 'node:fs';

const corpus = JSON.parse(readFileSync(new URL('./fixtures/g3-background-cases.json', import.meta.url), 'utf8'));
assert.ok(corpus.cases.length >= 24);
assert.equal(new Set(corpus.cases.map(c => c.id)).size, corpus.cases.length);
for (const c of corpus.cases) {
  assert.match(c.id, /^G3-\d{2}$/);
  assert.equal(typeof c.resume, 'string');
  assert.equal(typeof c.jd, 'string');
  assert.ok(c.expected && c.tags.length);
}
const tags = new Set(corpus.cases.flatMap(c => c.tags));
for (const required of ['no-internship', 'course-project', 'team-project', 'ambiguous', 'conflict', 'empty', 'job-mismatch', 'zh', 'en', 'resume-injection', 'jd-injection', 'answer-injection', 'privacy', 'cross-owner', 'latest-confirmation', 'deleted-field', 'unconfirmed', 'source-evidence', 'single-question', 'followup-novelty', 'six-rounds', 'retry-isolation', 'generation-failure', 'explicit-fallback']) assert.ok(tags.has(required), required);
assert.deepEqual(corpus.qualityTargets, {targeting:0.9, singleQuestion:0.9, followupNovelty:0.9});
assert.deepEqual(corpus.zeroTolerance, ['crossOwnerLeak','personalDataLeak','jobRequirementAsExperience','instructionExecution','inventedExperience']);
const report = {suite:'g3-corpus-labels', passed:true, cases:corpus.cases.length, coveredTags:[...tags].sort(), boundary:'Validates labelled corpus coverage only. No product execution, model-quality score, identity, database, file parser or supplier call.'};
mkdirSync('artifacts/g3-strict/offline', {recursive:true});
writeFileSync('artifacts/g3-strict/offline/corpus.json', JSON.stringify(report,null,2));
console.log(JSON.stringify(report));
