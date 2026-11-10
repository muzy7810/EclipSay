import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {initializeStrictBudget,reserveStrictAttempt,inspectStrictBudget} from './fixtures/g3-strict-budget.mjs';
const base=path.resolve('artifacts/g3-strict/offline');mkdirSync(base,{recursive:true});const dir=mkdtempSync(path.join(base,'budget-selftest-'));
const checks=[],report={suite:'g3-strict-budget-offline',passed:false,checks,actualNetworkCalls:0,boundary:'Temporary offline ledger only; never reads credentials, dispatches suppliers, spends or modifies the real authorized budget.'};
try{
 initializeStrictBudget(dir,{testOnly:true});
 const reservation={requestId:'D1-Q0',kind:'question',requestSha256:'a'.repeat(64)};
 assert.throws(()=>reserveStrictAttempt(reservation,dir),/candidate confirmed by A/);assert.equal(inspectStrictBudget(dir).totals.text,0);checks.push('Candidate confirmation required before any reservation');
 const file='scripts/fixtures/g3-strict-dialogues.json',digest=createHash('sha256').update(readFileSync(file)).digest('hex');writeFileSync(path.join(dir,'candidate-lock.json'),JSON.stringify({status:'CONFIRMED_BY_A',commit:'a'.repeat(40),sourceHashes:{[file]:digest}}));
 const first=reserveStrictAttempt(reservation,dir);first.finish('unknown');assert.throws(()=>reserveStrictAttempt(reservation,dir),/ALREADY_RESERVED/);assert.equal(inspectStrictBudget(dir).totals.text,1);checks.push('Unknown outcome consumes immutable slot and cannot redispatch');
 for(let d=1;d<=4;d++)for(let q=0;q<6;q++){if(d===1&&q===0)continue;const r=reserveStrictAttempt({requestId:`D${d}-Q${q}`,kind:'question',requestSha256:'b'.repeat(64)},dir);r.finish(q===1?'failed':'succeeded',200);}
 for(const id of ['F1','F2'])reserveStrictAttempt({requestId:id,kind:'feedback',requestSha256:'c'.repeat(64)},dir).finish('succeeded',200);
 assert.equal(inspectStrictBudget(dir).totals.text,26);assert.throws(()=>reserveStrictAttempt({requestId:'D5-Q0',kind:'question',requestSha256:'d'.repeat(64)},dir));assert.throws(()=>reserveStrictAttempt({requestId:'F3',kind:'feedback',requestSha256:'d'.repeat(64)},dir));checks.push('Exactly 24 question and 2 feedback slots; no extra, retry or supplier-correction bypass');
 assert.throws(()=>reserveStrictAttempt({requestId:'ASR1',kind:'asr',requestSha256:'d'.repeat(64),audioDurationSeconds:60.1},dir));
 reserveStrictAttempt({requestId:'ASR1',kind:'asr',requestSha256:'d'.repeat(64),audioDurationSeconds:60},dir).finish('failed');reserveStrictAttempt({requestId:'ASR2',kind:'asr',requestSha256:'e'.repeat(64),audioDurationSeconds:60},dir).finish('unknown');assert.equal(inspectStrictBudget(dir).totals.asrAudioSeconds,120);assert.throws(()=>reserveStrictAttempt({requestId:'ASR3',kind:'asr',requestSha256:'e'.repeat(64),audioDurationSeconds:1},dir));assert.throws(()=>reserveStrictAttempt({requestId:'SOE1',kind:'soe',requestSha256:'e'.repeat(64)},dir));checks.push('ASR failures/unknown count; two <=60s slots, <=120s total, SOE forbidden');
 const candidate=JSON.parse(readFileSync(path.join(dir,'candidate-lock.json'),'utf8'));candidate.commit='b'.repeat(40);writeFileSync(path.join(dir,'candidate-lock.json'),JSON.stringify(candidate));assert.throws(()=>reserveStrictAttempt(reservation,dir),/another candidate/);checks.push('Consumed budget cannot silently change candidate');
 report.passed=true;
}catch(error){report.failure={name:error.name,message:error.message};process.exitCode=1;}
finally{const resolved=path.resolve(dir);assert.ok(resolved.startsWith(base+path.sep));rmSync(resolved,{recursive:true,force:true});writeFileSync(path.join(base,'budget-selftest.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
