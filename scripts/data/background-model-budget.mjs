import assert from 'node:assert/strict';
import {mkdirSync, writeFileSync, readFileSync} from 'node:fs';
import path from 'node:path';

// Reserve BEFORE each actual HTTP request. Unknown or failed attempts consume a
// slot too. Exclusive creation prevents parallel workers exceeding authorization.
// This ledger contains metadata only, never prompts, resumes or credentials.
export function reserveBackgroundModelRequest({caseId, model, promptSha256, kind}, directory = 'artifacts/g3-background/real-model-budget') {
  assert.match(caseId, /^G3-\d{2}$/);
  assert.match(model, /^[\w./:-]{1,100}$/);
  assert.match(promptSha256, /^[a-f0-9]{64}$/);
  assert.ok(['main', 'followup', 'scoring'].includes(kind));
  mkdirSync(directory, {recursive:true});
  for (let slot = 1; slot <= 6; slot++) {
    const file = path.join(directory, `${slot}.json`);
    const record = {slot, caseId, model, promptSha256, kind, reservedAt:new Date().toISOString(), state:'reserved-unknown'};
    try { writeFileSync(file, JSON.stringify(record,null,2), {flag:'wx'}); }
    catch (error) { if(error.code==='EEXIST') continue; throw error; }
    return {
      slot,
      finish(state, httpStatus = null) {
        assert.ok(['succeeded', 'failed', 'unknown'].includes(state));
        assert.ok(httpStatus===null || Number.isInteger(httpStatus) && httpStatus>=100 && httpStatus<=599);
        const current = JSON.parse(readFileSync(file,'utf8'));
        assert.equal(current.state, 'reserved-unknown');
        writeFileSync(file, JSON.stringify({...record,state,httpStatus,finishedAt:new Date().toISOString()},null,2));
      },
    };
  }
  throw new Error('G3 real text model authorization exhausted: six request slots already reserved; no automatic retries permitted');
}
