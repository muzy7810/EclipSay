import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createServer} from 'vite';
const corpus=JSON.parse(readFileSync('scripts/fixtures/g3-background-cases.json','utf8'));
const server=await createServer({configFile:false,root:process.cwd(),resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
const nativeFetch=globalThis.fetch, priorKey=process.env.DEEPSEEK_API_KEY;
const report={suite:'g3-deterministic-generation',passed:false,cases:[],excluded:[],metrics:{targeting:{passed:0,applicable:0},singleQuestion:{passed:0,applicable:0},followupNovelty:{passed:0,applicable:0}},zeroToleranceViolations:[],syntheticCalls:0,paidProviderCalls:0,boundary:'Production select/build/validate/render functions. Deterministic model replacement checks grounding, redaction and sequencing; these rates are constraint regression, NOT real-model quality rates.'};
try{
 const e=await server.ssrLoadModule('/lib/server/background-extraction.ts');
 const b=await server.ssrLoadModule('/lib/server/background.ts');
 process.env.DEEPSEEK_API_KEY='fixture-never-network';
 for(const c of corpus.cases){
  if(c.tags.some(t=>['empty','unconfirmed','generation-failure'].includes(t))){report.excluded.push({id:c.id,reason:c.tags.find(t=>['empty','unconfirmed','generation-failure'].includes(t))});continue;}
  const raw=c.confirmedEdit??c.resume;const extracted=e.extractBackground(raw,'pasted');
  const background={...extracted.fields,profileId:'00000000-0000-4000-8000-000000000001',profileVersion:1,sources:extracted.sources};
  const used=[],answers=[],questions=[];let grounded=true,single=true,novel=true;
  for(let round=0;round<6;round++){
   const input=b.buildQuestionDecisionInput(background,c.jd,answers,used,round,c.tags.includes('en')?'en':'zh');
   const encoded=JSON.stringify(input);
   for(const token of c.privateCanaries??[])if(encoded.includes(token))report.zeroToleranceViolations.push({id:c.id,kind:'privacy',round});
   assert.throws(()=>b.validateQuestionDecision({sourceId:'jd:forged',focus:input.allowedFocus[0]},input));
   if(used.length)assert.throws(()=>b.validateQuestionDecision({sourceId:input.sources[0].id,focus:used[0]},input));
   globalThis.fetch=async(url,options)=>{
    assert.match(String(url),/^https:\/\/api\.deepseek\.com\//);
    const body=JSON.parse(options.body),observed=JSON.parse(body.messages.find(m=>m.role==='user').content);
    assert.deepEqual(observed,input);assert.equal(observed.jobRequirements,e.cleanJobDescription(c.jd));
    assert.equal(observed.confirmedAnswers.length,round);report.syntheticCalls++;
    return Response.json({choices:[{message:{content:JSON.stringify({sourceId:observed.sources[0].id,focus:observed.allowedFocus[0]})}}]});
   };
   const result=await b.selectBackgroundQuestion(input);
   grounded&&=input.sources.some(s=>s.id===result.sourceId&&result.question.includes(e.neutralizeMaterialInstructions(e.redactResumeText(s.text)).replace(/[\n\r?？]/g,' ').slice(0,180)));
   single&&=(result.question.match(/[?？]/g)||[]).length===1;
   novel&&=!questions.includes(result.question)&&!used.includes(result.focus);
   for(const token of c.privateCanaries??[])if(result.question.includes(token))report.zeroToleranceViolations.push({id:c.id,kind:'output-privacy',round});
   used.push(result.focus);questions.push(result.question);answers.push({question:result.question,answer:c.answer??'A synthetic confirmed answer describing my own contribution.'});
  }
  for(const [metric,ok] of [['targeting',grounded],['singleQuestion',single],['followupNovelty',novel]]){report.metrics[metric].applicable++;if(ok)report.metrics[metric].passed++;}
  report.cases.push({id:c.id,targeting:grounded,singleQuestion:single,followupNovelty:novel,rounds:questions.length});
 }
 const conflict=corpus.cases.find(c=>c.id==='G3-25'),x=e.extractBackground(conflict.resume,'pasted');
 const background={...x.fields,profileId:'00000000-0000-4000-8000-000000000001',profileVersion:1,sources:x.sources};
 const prior='What personal contribution did you make?',answer='I wrote test notes with three reproducible failures; another teammate wrote the implementation.';
 globalThis.fetch=async()=>{report.syntheticCalls++;return Response.json({choices:[{message:{content:JSON.stringify({sourceId:'answer:0',focus:'clarification'})}}]});};
 const decision=b.buildQuestionDecisionInput(background,conflict.jd,[{question:prior,answer}],['overview','action'],2,'en');
 const clarified=await b.selectBackgroundQuestion(decision);assert.equal(clarified.sourceId,'answer:0');assert.match(clarified.question,/time period/i);assert.ok(!clarified.question.includes('five years'));
 const afterTime=b.buildQuestionDecisionInput(background,conflict.jd,[{question:clarified.question,answer}],['overview','action'],2,'en');
 const nextClarification=await b.selectBackgroundQuestion(afterTime);assert.notEqual(nextClarification.question,clarified.question);assert.match(nextClarification.question,/constraint/i);
 report.realFailureRegression={caseId:'G3-25',passed:true,boundary:'Known real decision replayed through corrected production select with a counting replacement; no new real model request.'};
 for(const value of Object.values(report.metrics))assert.ok(value.passed/value.applicable>=0.9);
 assert.equal(report.zeroToleranceViolations.length,0);report.passed=true;
}catch(error){report.failure={name:error.name,message:error.message?.slice(0,160)};process.exitCode=1;}
finally{globalThis.fetch=nativeFetch;if(priorKey===undefined)delete process.env.DEEPSEEK_API_KEY;else process.env.DEEPSEEK_API_KEY=priorKey;await server.close();mkdirSync('artifacts/g3-background',{recursive:true});writeFileSync('artifacts/g3-background/quality-offline.json',JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,metrics:report.metrics,cases:report.cases.length,syntheticCalls:report.syntheticCalls,failure:report.failure}));}
