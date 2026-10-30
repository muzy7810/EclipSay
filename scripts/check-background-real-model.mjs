import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createServer} from 'vite';
import {reserveBackgroundModelRequest} from './data/background-model-budget.mjs';
const folder='artifacts/g3-background',ledger=folder+'/real-model-budget';
const resume=process.argv[2]==='--resume-unattempted';
assert.ok(process.argv.length===(resume?3:2));
assert.ok(resume||!existsSync(ledger)||readdirSync(ledger).length===0,'A previous real-model run exists; inspect ledger before any resume');
const configPath=process.env.ECLIPSAY_G3_MODEL_ENV_FILE;
assert.ok(configPath,'Set ECLIPSAY_G3_MODEL_ENV_FILE to an existing authorized supplier configuration; no default file is read');
const config=readFileSync(configPath,'utf8');
for(const key of ['DEEPSEEK_API_KEY','DEEPSEEK_BASE_URL','DEEPSEEK_MODEL']){
 const match=config.match(new RegExp('^'+key+'\\s*=\\s*(.*?)\\s*$','m'));assert.ok(match?.[1],key+' configuration absent');
 process.env[key]=match[1].replace(/^(["'])(.*)\1$/,'$2');
}
assert.equal(new URL(process.env.DEEPSEEK_BASE_URL).hostname,'api.deepseek.com','No automatic supplier switch');
const server=await createServer({configFile:false,root:process.cwd(),resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}}),nativeFetch=globalThis.fetch;
const report=resume?JSON.parse(readFileSync(folder+'/real-model.json','utf8')):{suite:'g3-real-model-review',passed:false,calls:[],paidProviderCalls:0,boundary:'At most six authorized real text requests. Failed/unknown attempts consume slots. Synthetic redacted resumes only; no ASR/SOE. Human quality annotations required; valid enums are not a quality score.'};
mkdirSync(folder,{recursive:true});
const persist=()=>writeFileSync(folder+'/real-model.json',JSON.stringify(report,null,2));
try{
 const b=await server.ssrLoadModule('/lib/server/background.ts'),e=await server.ssrLoadModule('/lib/server/background-extraction.ts');
 const corpus=JSON.parse(readFileSync('scripts/fixtures/g3-background-cases.json','utf8'));
 for(const [id,kind] of [['G3-03','main'],['G3-07','main'],['G3-10','main'],['G3-14','main'],['G3-22','followup'],['G3-25','followup']]){
  if(report.calls.some(c=>c.caseId===id))continue;
  const c=corpus.cases.find(x=>x.id===id),extracted=e.extractBackground(c.resume,'pasted');
  const background={...extracted.fields,profileId:'00000000-0000-4000-8000-000000000001',profileVersion:1,sources:extracted.sources};
  const follow=kind==='followup',prior=c.priorQuestion??'What personal contribution did you make?';
  const answers=follow?[{question:prior,answer:c.answer??'I wrote test notes with three reproducible failures; another teammate wrote the implementation.'}]:[];
  const input=b.buildQuestionDecisionInput(background,c.jd,answers,follow?['overview','action']:[],follow?2:0,c.tags.includes('en')?'en':'zh');
  let entry;
  globalThis.fetch=async(url,options)=>{
   assert.equal(new URL(url).hostname,'api.deepseek.com');
   const prompt=JSON.parse(options.body);const promptSha256=createHash('sha256').update(options.body).digest('hex');
   const reserved=reserveBackgroundModelRequest({caseId:id,model:prompt.model,promptSha256,kind},ledger);
   entry={caseId:id,kind,slot:reserved.slot,model:prompt.model,promptVersion:input.promptVersion,promptSha256,input,priorQuestion:follow?prior:null,state:'unknown'};
   report.calls.push(entry);report.paidProviderCalls++;persist();
   try{const response=await nativeFetch(url,options);entry.httpStatus=response.status;entry.state=response.ok?'responded':'failed';reserved.finish(response.ok?'succeeded':'failed',response.status);if(response.ok){const observed=await response.clone().json();entry.responseEvidence={finishReason:observed.choices?.[0]?.finish_reason,content:observed.choices?.[0]?.message?.content,reasoningCharacters:observed.choices?.[0]?.message?.reasoning_content?.length??0,usage:observed.usage};}persist();return response;}
   catch(error){entry.transportCode=error.cause?.code??error.code??null;reserved.finish('unknown');persist();throw error;}
  };
  try{entry=undefined;const output=await b.selectBackgroundQuestion(input);Object.assign(entry,{output,state:'valid-output',humanReview:'pending'});persist();}
  catch(error){if(entry)entry.state='failed-or-invalid-output';report.failure={caseId:id,name:error.name,code:error.code??null,message:error.message,httpStatus:entry?.httpStatus??null};persist();process.exitCode=1;break;}
 }
 report.completedSix=report.calls.length===6&&report.calls.every(c=>c.state==='valid-output');
}finally{globalThis.fetch=nativeFetch;await server.close();for(const key of ['DEEPSEEK_API_KEY','DEEPSEEK_BASE_URL','DEEPSEEK_MODEL'])delete process.env[key];persist();console.log(JSON.stringify({suite:report.suite,calls:report.calls.length,completedSix:report.completedSix,failure:report.failure}));}
