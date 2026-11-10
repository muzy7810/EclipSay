import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,rmSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {initializeTargetBudget,reserve,inspectTargetBudget} from './fixtures/g3-target-budget.mjs';
const base=path.resolve('artifacts/g3-strict/s2-repair/offline');mkdirSync(base,{recursive:true});const directory=mkdtempSync(path.join(base,'budget-selftest-'));
const report={suite:'g3-target-budget-offline',passed:false,checks:[],actualSupplierCalls:0,boundary:'Temporary test-only ledger; the real repair budget stays pending with zero slots. Original 9 and strict 26+2 ledgers are never opened for mutation.'};
const request={requestId:'D1-Q0',kind:'question',requestSha256:'a'.repeat(64)};
try{
 initializeTargetBudget(directory,{testOnly:true});
 assert.throws(()=>reserve(request,directory),/explicit user approval/);assert.equal(inspectTargetBudget(directory).totals.text,0);report.checks.push('Pending user authorization refuses reservation without consuming a slot');
 const authPath=path.join(directory,'authorization.json'),auth=JSON.parse(readFileSync(authPath,'utf8'));auth.authorization='USER_EXPLICITLY_APPROVED';writeFileSync(authPath,JSON.stringify(auth));
 assert.throws(()=>reserve(request,directory),/candidate confirmed by A/);report.checks.push('User approval alone does not bypass frozen candidate gate');
 const file='scripts/fixtures/g3-strict-dialogues.json',sha=createHash('sha256').update(readFileSync(file)).digest('hex');writeFileSync(path.join(directory,'candidate-lock.json'),JSON.stringify({status:'CONFIRMED_BY_A',commit:'a'.repeat(40),sourceHashes:{[file]:sha}}));
 reserve(request,directory).finish('unknown');assert.throws(()=>reserve(request,directory),/ALREADY_RESERVED/);assert.equal(inspectTargetBudget(directory).totals.text,1);report.checks.push('Unknown outcome occupies an immutable slot and cannot auto-replay');
 for(let d=1;d<=4;d++)for(let q=0;q<6;q++){if(d===1&&q===0)continue;reserve({requestId:`D${d}-Q${q}`,kind:'question',requestSha256:'b'.repeat(64)},directory).finish(q%2?'failed':'succeeded',200);}
 for(const id of ['F1','F2'])reserve({requestId:id,kind:'feedback',requestSha256:'c'.repeat(64)},directory).finish('succeeded',200);
 assert.equal(inspectTargetBudget(directory).totals.text,26);for(const id of ['D5-Q0','D1-Q6','F3'])assert.throws(()=>reserve({...request,requestId:id,kind:id.startsWith('F')?'feedback':'question'},directory));report.checks.push('Fixed 24 question plus 2 feedback slots cannot exceed 26 attempts including failures');
 for(const kind of ['asr','soe'])assert.throws(()=>reserve({...request,requestId:kind.toUpperCase()+'1',kind,audioDurationSeconds:1},directory));report.checks.push('ASR and SOE forbidden in repair budget');
 initializeTargetBudget(directory,{testOnly:true});assert.equal(inspectTargetBudget(directory).totals.text,26);const candidate=JSON.parse(readFileSync(path.join(directory,'candidate-lock.json'),'utf8'));candidate.commit='b'.repeat(40);writeFileSync(path.join(directory,'candidate-lock.json'),JSON.stringify(candidate));assert.throws(()=>reserve(request,directory),/another candidate/);report.checks.push('Reinitialization does not reset consumed slots; candidate cannot silently change');
 report.passed=true;
}catch(error){report.failure={name:error.name,message:error.message};process.exitCode=1;}
finally{const resolved=path.resolve(directory);assert.ok(resolved.startsWith(base+path.sep));rmSync(resolved,{recursive:true,force:true});writeFileSync(path.join(base,'budget-selftest.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
