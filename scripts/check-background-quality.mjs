import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createServer} from 'vite';
const corpus=JSON.parse(readFileSync('scripts/fixtures/g3-background-cases.json','utf8'));
const server=await createServer({configFile:false,root:process.cwd(),resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
const nativeFetch=globalThis.fetch,priorKey=process.env.DEEPSEEK_API_KEY;
const report={suite:'g3-s2-deterministic-target-constraints',semanticMetricsEvaluated:false,passed:false,cases:[],excluded:[],metrics:{validEvidenceSelection:{passed:0,applicable:0},faithfulEvidencePresentation:{passed:0,applicable:0},singleTerminalQuestionMark:{passed:0,applicable:0},uniqueTargetAndLatestRootBinding:{passed:0,applicable:0}},zeroToleranceViolations:[],syntheticCalls:0,paidProviderCalls:0,boundary:'Actual production selector/build/validate/render/recovery with counting replacement; honest exhaustion allowed. No claim of real semantic quality or six-round usability.'};
try{
 const e=await server.ssrLoadModule('/lib/server/background-extraction.ts'),b=await server.ssrLoadModule('/lib/server/background.ts'),contract=await server.ssrLoadModule('/lib/background-contract.ts');process.env.DEEPSEEK_API_KEY='fixture-never-network';
 for(const c of corpus.cases){
  if(c.tags.some(t=>['empty','unconfirmed','generation-failure'].includes(t))){report.excluded.push({id:c.id,reason:c.tags.find(t=>['empty','unconfirmed','generation-failure'].includes(t))});continue;}
  const x=e.extractBackground(c.confirmedEdit??c.resume,'pasted'),background={...x.fields,profileId:'00000000-0000-4000-8000-000000000001',profileVersion:1,sources:x.sources};
  const answers=[],turns=[],history=[],targets=[];let planning,root,evidenceValid=true,faithful=true,single=true,binding=true,exhausted=false;
  for(let round=0;round<6;round++){
   const input=b.buildQuestionDecisionInput(background,c.jd,answers,[],round,c.tags.includes('en')?'en':'zh',planning);
   for(const token of c.privateCanaries??[])if(JSON.stringify(input).includes(token))report.zeroToleranceViolations.push({id:c.id,kind:'privacy',round});
   assert.throws(()=>b.validateQuestionDecision({sourceId:'jd:forged',focus:'overview',targetId:'overview_context'},input));
   globalThis.fetch=async(url,options)=>{assert.match(String(url),/^https:\/\/api\.deepseek\.com\//);const observed=JSON.parse(JSON.parse(options.body).messages.find(m=>m.role==='user').content);assert.equal(Object.hasOwn(observed,'reserveTargets'),false,'local reserve targets must not be sent to the model');const {reserveTargets: _localReserveTargets,...providerInput}=input;assert.deepEqual(observed,providerInput);report.syntheticCalls++;const t=observed.availableTargets[0];return Response.json({choices:[{message:{content:JSON.stringify({sourceId:t.sourceId,focus:t.focus,targetId:t.targetId})}}]});};
   const result=await b.selectBackgroundQuestion(input);if(result.kind==='material_exhausted'){assert.equal(input.availableTargets.length,0);exhausted=true;break;}
   root??=result.rootExperienceId;const selected=[...input.sources,...input.confirmedAnswers].find(s=>s.id===result.sourceId);evidenceValid&&=Boolean(selected);
   const full=e.neutralizeMaterialInstructions(e.redactResumeText(selected?.text??'')).replace(/[\n\r]/g,' ');const anchors=e.extractInterviewFactAnchors(full);faithful&&=anchors.some(anchor=>result.question.includes(anchor))&&!(full.length>24&&result.question.includes(full));
   single&&=(result.question.match(/[?？]/g)||[]).length===1;binding&&=!targets.includes(result.targetId)&&result.rootExperienceId===root&&(round===0?result.sourceId===root:result.sourceId===`answer:${round-1}`&&result.focus!=='overview');
   for(const token of c.privateCanaries??[])if(result.question.includes(token))report.zeroToleranceViolations.push({id:c.id,kind:'output-privacy',round});
   const answer=c.answer??'A synthetic confirmed answer describing my own contribution.';answers.push({question:result.question,answer});targets.push(result.targetId);turns.push({turn_index:round,question:result.question,confirmed_answer:answer,evidence_refs:round?[result.sourceId,root,contract.interviewTargetRef(result.targetId)]:[root,contract.interviewTargetRef(result.targetId)]});history.push({question:result.question,focus:result.focus,turn_index:round});planning=e.rebuildInterviewPlanState(background,turns,history);
  }
  const values={validEvidenceSelection:evidenceValid,faithfulEvidencePresentation:faithful,singleTerminalQuestionMark:single,uniqueTargetAndLatestRootBinding:binding};for(const [name,ok]of Object.entries(values)){report.metrics[name].applicable++;if(ok)report.metrics[name].passed++;}report.cases.push({id:c.id,...values,rounds:targets.length,exhausted,targets});
 }
 for(const metric of Object.values(report.metrics))assert.equal(metric.passed,metric.applicable);assert.equal(report.zeroToleranceViolations.length,0);report.passed=true;
}catch(error){report.failure={name:error.name,message:error.message};process.exitCode=1;}
finally{globalThis.fetch=nativeFetch;if(priorKey===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=priorKey;await server.close();mkdirSync('artifacts/g3-strict/s2-repair/offline',{recursive:true});writeFileSync('artifacts/g3-strict/s2-repair/offline/quality-constraints.json',JSON.stringify(report,null,2));mkdirSync('artifacts/g3-strict/offline',{recursive:true});writeFileSync('artifacts/g3-strict/offline/quality-target-constraints.json',JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,metrics:report.metrics,cases:report.cases.length,syntheticCalls:report.syntheticCalls,failure:report.failure}));}
