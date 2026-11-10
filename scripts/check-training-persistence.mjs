import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {mkdirSync,writeFileSync} from 'node:fs';
const checks=[];const pass=name=>checks.push({name,passed:true});
const storage=new Map();globalThis.sessionStorage={getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)};
const nativeFetch=globalThis.fetch;const server=await createServer({configFile:false,root:process.cwd(),resolve:{alias:{'@':process.cwd()}},optimizeDeps:{noDiscovery:true},server:{middlewareMode:true,hmr:false,watch:{ignored:['**/artifacts/**','**/.next*/**']}}});
const report={suite:'g2-training-persistence',passed:false,checks,paidProviderCalls:0,boundary:'Deterministic client/request and input-validation tests. No real identity/database, recording or model calls; those are covered separately.'};
try{
 const c=await server.ssrLoadModule('/lib/training-client.ts');let calls=[],owner='owner-a',fail=false;
 const snapshot={id:'00000000-0000-4000-8000-000000000001',mode:'impromptu',modeName:'即兴表达',trainingLanguage:'en',language:'en',difficulty:'普通',stage:'preparing',round:0,followUpCount:0,turns:[{question:'A synthetic question?'}],startedAt:new Date().toISOString()};
 let detail={session:{id:'00000000-0000-4000-8000-000000000002',owner_id:'owner-a',version:1,mode:'impromptu',status:'in_progress',created_at:new Date().toISOString()},snapshot:{...snapshot,id:'00000000-0000-4000-8000-000000000002'},turns:[],evaluations:[]};
 globalThis.fetch=async(url,options={})=>{
  calls.push({url,method:options.method??'GET',headers:options.headers,body:options.body});
  if(url==='/api/me')return owner?Response.json({data:{id:owner,displayName:'Synthetic owner'}}):Response.json({}, {status:401});
  if(fail&&options.method==='PUT')throw new TypeError('Synthetic network outcome unknown');
  if(url==='/api/training-sessions'&&options.method==='POST')return Response.json({data:detail});
  if(url==='/api/training-sessions/'+snapshot.id)return Response.json({error:{message:'Missing'}},{status:404});
  if(options.method==='PUT'){const b=JSON.parse(options.body);detail={...detail,session:{...detail.session,version:2},snapshot:b.snapshot,turns:[b.snapshot.turns[0]]};}
  if(url.endsWith('/evaluation')&&options.method==='POST')throw new Error('A blocked evaluation must never dispatch');
  return Response.json({data:detail});
 };
 const opened=await c.openTraining(snapshot);assert.equal(opened.id,detail.session.id);assert.equal(calls.filter(x=>x.method==='POST').length,1);pass('Unbound authenticated initial training creates after a genuine missing lookup');
 const answered={...opened,turns:[{...opened.turns[0],answer:'A confirmed answer.'}]};fail=true;
 await assert.rejects(c.saveTrainingAnswer(answered,0));let writes=calls.filter(x=>x.method==='PUT');assert.equal(writes.length,1);const originalKey=writes[0].headers['Idempotency-Key'];const serialized=writes[0].body;
 fail=false;await c.saveTrainingAnswer(answered,0);writes=calls.filter(x=>x.method==='PUT');assert.equal(writes.length,2);assert.equal(writes[1].headers['Idempotency-Key'],originalKey);assert.equal(writes[1].body,serialized);pass('Unknown save outcome preserves original request body/key for explicit retry');
 await c.saveTrainingAnswer(answered,0);assert.equal(calls.filter(x=>x.method==='PUT').length,2);pass('Confirmed response suppresses duplicate confirmation in the same browser');
 const count=calls.length;owner='owner-b';await assert.rejects(c.openTraining(answered),/另一个账号/);await assert.rejects(c.saveTrainingAnswer(answered,0),/登录状态已变化/);assert.equal(calls.slice(count).filter(x=>x.url!=='/api/me').length,0);pass('Account switch blocks local training and does not read or mutate previous owner data');
 owner=null;await assert.rejects(c.openTraining(answered),/登录原账号/);const guest={...snapshot,id:'guest-current',turns:[{question:'Guest question',answer:'Guest answer'}]};assert.deepEqual(await c.openTraining(guest),guest);pass('Logged-out bound training fails closed; a current guest record remains local');
 owner='owner-a';calls=[];await assert.rejects(c.openTraining({...guest,id:snapshot.id}),/主动确认导入/);assert.equal(calls.filter(x=>x.method==='POST').length,0);pass('Logging in never automatically imports a guest answered record');
 detail={...detail,evaluations:[{status:'failed',result:null,error_code:'EVALUATION_UNKNOWN'}]};calls=[];await assert.rejects(c.savedTrainingScore(answered,true),/勿重复评分/);assert.equal(calls.filter(x=>x.method==='POST').length,0);pass('Unknown paid outcome blocks even an explicit score retry');
 detail={...detail,evaluations:[{status:'pending',result:null}]};await assert.rejects(c.savedTrainingScore(answered,true),/处理中/);assert.equal(calls.filter(x=>x.method==='POST').length,0);pass('Pending evaluation is queried without launching another model call');
 detail={...detail,evaluations:[{status:'failed',result:null,error_code:'QUOTA_PREVIEW_BUDGET'}]};await assert.rejects(c.savedTrainingScore(answered,true),e=>e instanceof c.SavedScoreBlockedError&&/没有发起评分/.test(e.message));assert.equal(calls.filter(x=>x.method==='POST').length,0);pass('Preview budget rejection is explained without dispatching another score');
 detail={...detail,evaluations:[{status:'succeeded',result:{score:60}}]};assert.deepEqual(await c.savedTrainingScore(answered),{stored:true,result:{score:60}});assert.equal(calls.filter(x=>x.method==='POST').length,0);pass('Succeeded evaluation reads the complete stored result');
 const sourceId=detail.session.id;let creations=0;
 const makeRetry=()=>({...snapshot,id:crypto.randomUUID(),retryOfSessionId:sourceId});
 const pending=c.pendingTrainingRetry('owner-a',sourceId,()=>{creations++;return makeRetry();});
 const beforeRetry=calls.length;let loseResponse=true;
 const baseFetch=globalThis.fetch;
 globalThis.fetch=async(url,options={})=>{if(url==='/api/training-sessions'&&options.method==='POST'){calls.push({url,method:options.method,headers:options.headers,body:options.body});if(loseResponse)throw new TypeError('Synthetic committed response lost');return Response.json({data:detail});}return baseFetch(url,options);};
 await assert.rejects(c.trainingRequest('', 'POST', {snapshot:pending}, 'retry:'+pending.id));
 const resumed=c.pendingTrainingRetry('owner-a',sourceId,()=>{creations++;return makeRetry();});assert.deepEqual(resumed,pending);loseResponse=false;
 await c.trainingRequest('', 'POST', {snapshot:resumed}, 'retry:'+resumed.id);
 const retries=calls.slice(beforeRetry).filter(x=>x.method==='POST');assert.equal(retries.length,2);assert.equal(retries[0].body,retries[1].body);assert.equal(retries[0].headers['Idempotency-Key'],retries[1].headers['Idempotency-Key']);assert.equal(creations,1);
 c.finishTrainingRetry('owner-a',sourceId);const fresh=c.pendingTrainingRetry('owner-a',sourceId,makeRetry);assert.notEqual(fresh.id,pending.id);pass('Retry creation retains snapshot and key after a lost response; only successful completion allows a new retry');
 // Import an archived record even when another guest practice is current.
 storage.set('speakup-session', JSON.stringify({...guest,id:'newer-current'}));
 const archived={...snapshot,turns:[{question:'Archived question',answer:'Archived confirmed answer'}]};
 calls=[];owner='owner-a';let loseImport=true;
 const fetchBeforeImport=globalThis.fetch;
 globalThis.fetch=async(url,options={})=>{if(url==='/api/training-sessions/import'){calls.push({url,method:options.method,headers:options.headers,body:options.body});if(loseImport)throw new TypeError('Synthetic import response lost');return Response.json({data:detail});}return fetchBeforeImport(url,options);};
 await assert.rejects(c.trainingRequest('/import','POST',{snapshot:archived},'import:'+archived.id));loseImport=false;
 await c.trainingRequest('/import','POST',{snapshot:archived},'import:'+archived.id);
 const imports=calls.filter(x=>x.url==='/api/training-sessions/import');assert.equal(imports.length,2);assert.equal(imports[0].body,imports[1].body);assert.equal(imports[0].headers['Idempotency-Key'],imports[1].headers['Idempotency-Key']);assert.equal(JSON.parse(imports[1].body).snapshot.id,archived.id);assert.equal(JSON.parse(storage.get('speakup-session')).id,'newer-current');
 owner='owner-b';await c.trainingRequest('/import','POST',{snapshot:archived},'import:'+archived.id);
 assert.notEqual(calls.filter(x=>x.url==='/api/training-sessions/import').at(-1).headers['Idempotency-Key'],imports[0].headers['Idempotency-Key']);
 const importCount=calls.filter(x=>x.url==='/api/training-sessions/import').length;await assert.rejects(c.trainingRequest('/import','POST',{snapshot:archived},'import:'+archived.id,undefined,'owner-a'),/账号已变化/);assert.equal(calls.filter(x=>x.url==='/api/training-sessions/import').length,importCount);assert.equal(imports[0].headers['X-EclipSay-Owner'],'owner-a');pass('Archived import uses selected answers, keeps stable account-scoped key after lost response and never imports local scores');
 report.passed=true;
}catch(e){report.failure={name:e.name,location:e.stack?.split('\n').find(l=>l.includes('check-training-persistence.mjs:')),message:'Persistence assertion failed; inspect local test without printing materials'};process.exitCode=1;}
finally{globalThis.fetch=nativeFetch;await server.close();delete globalThis.sessionStorage;mkdirSync('artifacts/g2-training',{recursive:true});writeFileSync('artifacts/g2-training/foundation.json',JSON.stringify(report,null,2));console.log(JSON.stringify({passed:report.passed,checks:checks.length,failure:report.failure}));}
