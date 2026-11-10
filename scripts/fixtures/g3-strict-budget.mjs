import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
export const STRICT_BUDGET_DIRECTORY='artifacts/g3-strict/budget-20261030';
const sha=value=>createHash('sha256').update(value).digest('hex');
const allowed=(id,kind)=>kind==='question'?/^D[1-4]-Q[0-5]$/.test(id):kind==='feedback'?/^F[12]$/.test(id):kind==='asr'?/^ASR[12]$/.test(id):false;
export function initializeStrictBudget(directory=STRICT_BUDGET_DIRECTORY,{testOnly=false}={}){
 mkdirSync(directory,{recursive:true});mkdirSync(path.join(directory,'slots'),{recursive:true});
 const file=path.join(directory,'authorization.json');
 const value={version:1,authorizationId:testOnly?'OFFLINE_SELF_TEST_ONLY':'G3_STRICT_USER_AUTHORIZED_20261030',scope:'local candidate',maxQuestionRequests:24,maxFeedbackRequests:2,maxTextRequests:26,maxAsrRequests:2,maxAsrAudioSeconds:120,maxEachAsrAudioSeconds:60,maxSoeRequests:0,originalNineMayNotBeReset:true,automaticRetry:false,supplierSwitch:false,testOnly};
 try{writeFileSync(file,JSON.stringify(value,null,2),{flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),value,'A frozen budget cannot be reset or changed');}
 const gate=path.join(directory,'candidate-lock.json');if(!existsSync(gate))writeFileSync(gate,JSON.stringify({status:'WAITING_FOR_A_CANDIDATE_CONFIRMATION',commit:null,sourceHashes:null},null,2),{flag:'wx'});
 return value;
}
export function inspectStrictBudget(directory=STRICT_BUDGET_DIRECTORY){
 const authorization=JSON.parse(readFileSync(path.join(directory,'authorization.json'),'utf8'));
 const files=readdirSync(path.join(directory,'slots')).filter(file=>file.endsWith('.json'));
 const receipts=files.map(file=>JSON.parse(readFileSync(path.join(directory,'slots',file),'utf8')));
 for(const r of receipts)assert.ok(allowed(r.requestId,r.kind),'Unrecognized durable reservation');
 const count=kind=>receipts.filter(r=>r.kind===kind).length;
 const totals={question:count('question'),feedback:count('feedback'),text:count('question')+count('feedback'),asr:count('asr'),asrAudioSeconds:receipts.filter(r=>r.kind==='asr').reduce((sum,r)=>sum+r.audioDurationSeconds,0)};
 assert.ok(totals.question<=24&&totals.feedback<=2&&totals.text<=26&&totals.asr<=2&&totals.asrAudioSeconds<=120);
 return {authorization,totals,receipts};
}
export function reserveStrictAttempt({requestId,kind,requestSha256,audioDurationSeconds=0},directory=STRICT_BUDGET_DIRECTORY){
 assert.ok(allowed(requestId,kind),'Only the fixed 4x6 + two-feedback + two-ASR plan is authorized');assert.match(requestSha256,/^[a-f0-9]{64}$/);
 const current=inspectStrictBudget(directory);assert.equal(current.authorization.maxTextRequests,26);assert.equal(current.authorization.maxAsrRequests,2);
 const candidate=JSON.parse(readFileSync(path.join(directory,'candidate-lock.json'),'utf8'));assert.equal(candidate.status,'CONFIRMED_BY_A','Budget approved, but execution must wait for a frozen candidate confirmed by A');
 assert.match(candidate.commit,/^[a-f0-9]{40}$/);assert.ok(candidate.sourceHashes&&Object.keys(candidate.sourceHashes).length>0);
 for(const [file,expected] of Object.entries(candidate.sourceHashes))assert.equal(sha(readFileSync(file)),expected,'Frozen candidate source/dependencies changed');
 if(kind==='asr')assert.ok(Number.isFinite(audioDurationSeconds)&&audioDurationSeconds>0&&audioDurationSeconds<=60,'Each preallocated ASR slot is <=60s; two slots total <=120s');else assert.equal(audioDurationSeconds,0);
 const candidateSha256=sha(JSON.stringify(candidate));for(const receipt of current.receipts)assert.equal(receipt.candidateSha256,candidateSha256,'A consumed budget cannot be reused with another candidate');
 const receipt={requestId,kind,requestSha256,audioDurationSeconds,candidateSha256,reservedAt:new Date().toISOString(),state:'reserved-unknown'};
 const target=path.join(directory,'slots',requestId+'.json');
 try{writeFileSync(target,JSON.stringify(receipt,null,2),{flag:'wx'});}catch(error){if(error.code==='EEXIST')throw new Error('STRICT_ATTEMPT_ALREADY_RESERVED: never redispatch a succeeded/failed/unknown request');throw error;}
 // Fixed exclusive IDs cap cross-process concurrency without a mutable counter.
 inspectStrictBudget(directory);
 return {requestId,finish(state,httpStatus=null){assert.ok(['succeeded','failed','unknown'].includes(state));assert.ok(httpStatus===null||Number.isInteger(httpStatus)&&httpStatus>=100&&httpStatus<=599);const original=JSON.parse(readFileSync(target,'utf8'));assert.equal(original.state,'reserved-unknown');writeFileSync(target,JSON.stringify({...receipt,state,httpStatus,finishedAt:new Date().toISOString()},null,2));}};
}
