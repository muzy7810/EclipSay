import assert from 'node:assert/strict';
import { fork,execFileSync } from 'node:child_process';
import { randomBytes,randomUUID,createHmac } from 'node:crypto';
import { readFileSync,mkdirSync,writeFileSync } from 'node:fs';
import { createServer as httpServer } from 'node:http';
import path from 'node:path';
import { createServer } from 'vite';
import {root,envId,cloudCli,cloudSql,scalar,sqlLiteral as q} from './data/cloud.mjs';
import {baselineEnvironment,assertIsolatedCheckout} from './baseline/environment.mjs';
import {terminateOwnedProcess} from './baseline/processes.mjs';
import {migrationSource,migrationState,trainingMigrationId,trainingBindingMigrationId} from './data/migrations.mjs';
assert.equal(process.argv.length,2);assertIsolatedCheckout(root);
const dir=path.join(root,'artifacts/g2-training');mkdirSync(dir,{recursive:true});
const report={suite:'g2-training-live',generatedAt:new Date().toISOString(),commit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),passed:false,checks:[],paidProviderCalls:0,emailsSent:0,builds:0,boundary:'Actual route handlers in two independent Node processes, genuine user JWTs and shared stored sessions, fixed test CloudBase PG17. Model upstream is a loopback counting replacement; no real supplier calls. Browser acceptance is separate.'};
const settings=JSON.parse(readFileSync(path.join(root,'artifacts/local-env/auth.json'),'utf8'));
const origin='http://127.0.0.1:31996',users=[],workers=[],counts=new Map(),prompts=new Map();
const runtime={CLOUDBASE_ENV_ID:envId,CLOUDBASE_PUBLISHABLE_KEY:settings.CLOUDBASE_PUBLISHABLE_KEY,ECLIPSAY_AUTH_COOKIE_SECRET:settings.ECLIPSAY_AUTH_COOKIE_SECRET,ECLIPSAY_APP_ORIGIN:origin};
let step='preflight',server,counterUrl;
const countServer=httpServer(async(req,res)=>{let text='';for await(const chunk of req)text+=chunk;const {label,prompt}=JSON.parse(text);counts.set(label,(counts.get(label)??0)+1);prompts.set(label,JSON.stringify(prompt));await new Promise(r=>setTimeout(r,label==='delete-race'?600:60));res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});
const pass=name=>{report.checks.push({name,passed:true});console.log('[g2-live] PASS '+name);};
async function worker(){
 const child=fork(path.join(root,'scripts/data/training-worker.mjs'),[],{cwd:root,env:{...baselineEnvironment(),...runtime,ECLIPSAY_TRAINING_TEST_WORKER:'1'},silent:true,windowsHide:true});
 const pending=new Map();let next=0,logs='';const stop=()=>terminateOwnedProcess(child);
 const ready=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Worker readiness timeout')),20000);child.on('message',m=>{if(m.ready){clearTimeout(timer);resolve();}if(pending.has(m.id)){const e=pending.get(m.id);pending.delete(m.id);clearTimeout(e.timer);e.resolve(m);}});child.once('error',()=>{clearTimeout(timer);reject(new Error('Worker spawn failed'));});});
 for(const stream of [child.stdout,child.stderr])stream.on('data',c=>{logs=(logs+c).slice(-64000);});
 const value={child,stop,logs:()=>logs,call:p=>new Promise((resolve,reject)=>{const id=String(++next),timer=setTimeout(()=>{pending.delete(id);reject(new Error('Route timeout; write may be committed'));},150000);pending.set(id,{resolve,timer});child.send({id,...p});})};workers.push(value);await ready;return value.call;
}
const req=(call,user,path,method='GET',body,params={},extra={})=>call({path,method,params,...(body===undefined?{}:{body}),counterUrl,headers:{Origin:origin,...(body===undefined?{}:{'Content-Type':'application/json'}),...(user?{Cookie:user.cookie}:{}),'Idempotency-Key':randomUUID(),...extra.headers},...Object.fromEntries(Object.entries(extra).filter(([k])=>k!=='headers'))});
const ok=result=>{assert.equal(result.status,200,JSON.stringify({status:result.status,error:result.data?.error,code:result.code}));return result.data.data;};
const makeSnapshot=(mode='impromptu')=>({id:randomUUID(),mode,modeName:mode,trainingLanguage:'en',language:'en',difficulty:'普通',stage:'preparing',round:0,followUpCount:mode==='defense'?5:0,turns:[{question:'Tell me about learning something new.',source:'bank'}],startedAt:new Date().toISOString()});
let one,two;
async function create(user,snapshot=makeSnapshot(),action=''){return ok(await req(one,user,action,'POST',{snapshot}));}
async function answer(user,detail,snapshot,index=0,call=one,key=randomUUID()){return ok(await req(call,user,'/[id]/turns/[index]','PUT',{snapshot,expectedVersion:detail.session.version},{id:detail.session.id,index:String(index)},{headers:{'Idempotency-Key':key}}));}
async function completed(user,snapshot=makeSnapshot()){
 let d=await create(user,snapshot);snapshot={...d.snapshot,turns:d.snapshot.turns.map(t=>({...t,answer:'I learned to cook using a video and tested the recipe twice.'})),stage:'complete'};
 d=await answer(user,d,snapshot);d=ok(await req(one,user,'/[id]/complete','POST',{snapshot,expectedVersion:d.session.version},{id:d.session.id}));return d;
}
try{
 assert.equal(settings.CLOUDBASE_ENV_ID,envId);assert.equal(migrationState(trainingMigrationId)?.sha256,migrationSource(trainingMigrationId).sha256);assert.equal(migrationState(trainingBindingMigrationId)?.sha256,migrationSource(trainingBindingMigrationId).sha256);pass('A10 immutable 006/007 sources match deployed ledger');
 Object.assign(process.env,runtime);server=await createServer({configFile:false,root,resolve:{alias:{'@':root}},server:{middlewareMode:true,hmr:false}});
 const provider=await server.ssrLoadModule('/lib/server/auth/cloudbase.ts'),store=await server.ssrLoadModule('/lib/server/auth/session-store.ts'),data=await server.ssrLoadModule('/lib/server/data/client.ts');
 await new Promise(r=>countServer.listen(0,'127.0.0.1',r));counterUrl=`http://127.0.0.1:${countServer.address().port}/count`;
 for(let n=0;n<2;n++){
  const username='g2train'+randomBytes(8).toString('hex'),password=randomBytes(12).toString('hex')+'Aa9!',made=cloudCli(['user','create',username,'--password',password,'--type','externalUser','--nickname','G2 synthetic','--description','eclipsay-g2-disposable']);
  const uid=made.Data?.Uid??made.Uid;assert.ok(uid);const entry={uid,username,password};users.push(entry);const deviceId=randomUUID(),tokens=await provider.signInWithPassword({username,password,deviceId}),user=await provider.getCurrentUser(tokens.accessToken,deviceId);
  entry.identity={user,accessToken:tokens.accessToken};entry.cookie=(await store.createStoredSession(tokens,deviceId,await store.authenticationEpoch())).header.split(';',1)[0];await data.ensureCurrentProfile(entry.identity);
 }
 one=await worker();two=await worker();assert.notEqual(workers[0].child.pid,workers[1].child.pid);report.workerProcesses=2;const[a,b]=users;pass('A06 two genuine disposable identities and independent route workers');
 step='A04 concurrent create same key replays one session; altered request conflicts';
 const snap=makeSnapshot(),key=randomUUID(),input={snapshot:snap};const race=await Promise.all([req(one,a,'','POST',input,{}, {headers:{'Idempotency-Key':key}}),req(two,a,'','POST',input,{}, {headers:{'Idempotency-Key':key}})]);assert.equal(ok(race[0]).session.id,ok(race[1]).session.id);
 assert.equal((await req(two,a,'','POST',{snapshot:{...snap,modeName:'changed'}},{},{headers:{'Idempotency-Key':key}})).status,409);let d=ok(race[0]);assert.equal(d.session.version,1);pass(step);
 step='A06 foreign/nonexistent reads writes deletes and retry associations return 404';
 for(const id of[d.session.id,randomUUID()]){assert.equal((await req(two,b,'/[id]','GET',undefined,{id})).status,404);assert.equal((await req(two,b,'/[id]','DELETE',{expectedVersion:1},{id})).status,404);assert.equal((await req(two,b,'/[id]/turns/[index]','PUT',{snapshot:snap,expectedVersion:1},{id,index:'0'})).status,404);}
 assert.equal((await req(one,b,'','POST',{snapshot:{...snap,retryOfSessionId:d.session.id}})).status,404);
 assert.equal((await req(one,null,'','POST',input,{}, {headers:{'x-user-id':a.uid,Authorization:`Bearer ${a.identity.accessToken}`}})).status,401);
 assert.equal((await req(one,a,'','POST',{...input,ownerId:b.uid})).status,400);
 assert.equal((await req(one,a,'','POST',input,{}, {headers:{Origin:'https://attacker.invalid'}})).status,403);pass(step);
 step='A04 A05 confirmed answers commit once, preserve transcript and reject stale/different writes';
 const answered={...d.snapshot,stage:'complete',turns:[{...d.snapshot.turns[0],answer:'I learned to cook using a video and tested the recipe twice.',deliveryObservation:{rawTranscript:'I learned to cook using a video and tested the recipe twice.',recordingDurationMs:12000,timing:{source:'none'}}}]},answerKey=randomUUID();
 const ar=await Promise.all([req(one,a,'/[id]/turns/[index]','PUT',{snapshot:answered,expectedVersion:1},{id:d.session.id,index:'0'},{headers:{'Idempotency-Key':answerKey}}),req(two,a,'/[id]/turns/[index]','PUT',{snapshot:answered,expectedVersion:1},{id:d.session.id,index:'0'},{headers:{'Idempotency-Key':answerKey}})]);d=ok(ar[0]);assert.equal(ok(ar[1]).session.version,2);assert.equal(d.turns.length,1);assert.equal(d.snapshot.turns[0].answer,answered.turns[0].answer);
 assert.equal((await req(two,a,'/[id]/turns/[index]','PUT',{snapshot:answered,expectedVersion:1},{id:d.session.id,index:'0'})).status,409);
 assert.equal((await req(two,a,'/[id]/complete','POST',{snapshot:answered,expectedVersion:1},{id:d.session.id})).status,409);pass(step);
 step='A02 shared-session relogin reads saved answer and partial training only saved turns';
 const deviceId=randomUUID();
 // Mint a new genuine session using the provider-confirmed identity path.
 const freshTokens=await provider.signInWithPassword({username:a.username,password:a.password,deviceId});const relog=(await store.createStoredSession(freshTokens,deviceId,await store.authenticationEpoch())).header.split(';',1)[0];
 assert.equal(ok(await req(two,{...a,cookie:relog},'/[id]','GET',undefined,{id:d.session.id})).snapshot.turns[0].answer,answered.turns[0].answer);
 d=ok(await req(one,a,'/[id]/complete','POST',{snapshot:answered,expectedVersion:d.session.version},{id:d.session.id}));assert.equal(d.session.status,'completed');assert.equal(d.evaluations.length,0);pass(step);
 step='A03 saved-only evaluation and cross-process same-key execution count exactly one';
 const evalKey=randomUUID(),evalBody={expectedVersion:d.session.version},ep={id:d.session.id};
 const er=await Promise.all([req(one,a,'/[id]/evaluation','POST',evalBody,ep,{label:'saved-score',headers:{'Idempotency-Key':evalKey}}),req(two,a,'/[id]/evaluation','POST',evalBody,ep,{label:'saved-score',headers:{'Idempotency-Key':evalKey}})]);report.scoreRaceStatuses=er.map(r=>({status:r.status,code:r.data?.error?.code??r.code}));assert.ok(er.every(r=>[200,202].includes(r.status)));assert.equal(counts.get('saved-score'),1);
 d=ok(await req(two,a,'/[id]','GET',undefined,ep));assert.equal(d.evaluations.at(-1).status,'succeeded');assert.ok(prompts.get('saved-score').includes('tested the recipe twice'));
 assert.equal((await req(one,a,'/[id]/evaluation','POST',{...evalBody,turns:[{answer:'FORGED MATERIAL'}]},ep)).status,400);
 ok(await req(one,a,'/[id]/evaluation','POST',evalBody,ep,{label:'saved-score',headers:{'Idempotency-Key':evalKey}}));assert.equal(counts.get('saved-score'),1);pass(step);
 step='A03 unknown paid result never repeats with same or new key and retains answer';
 let unknown=await completed(a);const up={id:unknown.session.id},ub={expectedVersion:unknown.session.version};
 unknown=ok(await req(one,a,'/[id]/evaluation','POST',ub,up,{label:'unknown-score',provider:'unknown'}));assert.equal(unknown.evaluations.at(-1).status,'failed');assert.equal(unknown.evaluations.at(-1).error_code,'EVALUATION_UNKNOWN');
 ok(await req(two,a,'/[id]/evaluation','POST',ub,up,{label:'unknown-score'}));assert.equal(counts.get('unknown-score'),1);assert.ok(unknown.snapshot.turns[0].answer);pass(step);
 step='A03 configured failure allows explicit retry and stale pending converges without replay';
 let unavailable=await completed(a);const np={id:unavailable.session.id},nb={expectedVersion:unavailable.session.version};unavailable=ok(await req(one,a,'/[id]/evaluation','POST',nb,np,{provider:'unconfigured',label:'configured-retry'}));assert.equal(unavailable.evaluations.at(-1).error_code,'EVALUATION_NOT_CONFIGURED');assert.equal(counts.has('configured-retry'),false);unavailable=ok(await req(two,a,'/[id]/evaluation','POST',nb,np,{label:'configured-retry'}));assert.equal(unavailable.evaluations.at(-1).status,'succeeded');assert.equal(counts.get('configured-retry'),1);
 const stale=await completed(a),training=await server.ssrLoadModule('/lib/server/training.ts'),claim=await training.startEvaluation(a.identity,stale.session.id,randomUUID(),stale.session.version);assert.equal(claim.execute,true);cloudSql(`UPDATE eclipsay_data.evaluations SET created_at=clock_timestamp()-interval '4 minutes' WHERE owner_id=${q(a.uid)} AND id=${q(claim.evaluation.id)}`);const recovered=ok(await req(two,a,'/[id]','GET',undefined,{id:stale.session.id}));assert.equal(recovered.evaluations.at(-1).error_code,'EVALUATION_UNKNOWN');ok(await req(one,a,'/[id]/evaluation','POST',{expectedVersion:stale.session.version},{id:stale.session.id},{label:'stale-never-called'}));assert.equal(counts.has('stale-never-called'),false);pass(step);
 step='A08 retry creates distinct owned session with source relation and leaves old score intact';
 const retry=await create(a,{...snap,retryOfSessionId:d.session.id});assert.notEqual(retry.session.id,d.session.id);assert.equal(retry.session.retry_of_session_id,d.session.id);assert.equal(retry.evaluations.length,0);assert.equal(ok(await req(one,a,'/[id]','GET',undefined,ep)).evaluations.at(-1).status,'succeeded');pass(step);
 step='A09 explicit import deduplicates different keys, strips fake scoring and honors deletion tombstones';
 const importedSnapshot={...answered,id:randomUUID(),result:{totalScore:100},turns:answered.turns.map(t=>({...t,soe:{durationSeconds:12,segments:[{pronAccuracy:100}]}}))};let imported=await create(a,importedSnapshot,'/import'),again=await create(a,importedSnapshot,'/import');assert.equal(imported.session.id,again.session.id);assert.equal(imported.evaluations.length,0);assert.ok(!JSON.stringify(imported.snapshot).includes('pronAccuracy'));assert.ok(!imported.snapshot.turns[0].deliveryObservation);
 assert.equal(ok(await req(one,a,'/[id]','DELETE',{expectedVersion:imported.session.version},{id:imported.session.id})).deleted,true);assert.equal((await req(two,a,'/import','POST',{snapshot:importedSnapshot})).status,404);pass(step);
 step='A01 five-mode history visibility, mode filtering, pagination, nullable absent scores';
 for(const mode of['concept','defense','speech']){
  let m=await create(a,makeSnapshot(mode)),state=m.snapshot;
  const count=mode==='defense'?6:1;
  for(let i=0;i<count;i++){
   if(i>0)state={...state,round:i,turns:[...state.turns,{question:`Synthetic follow-up ${i}`,source:'fallback'}]};
   state={...state,turns:state.turns.map((t,n)=>n===i?{...t,answer:`Confirmed ${mode} answer ${i}`}:t)};m=await answer(a,m,state,i);
  }
  state={...state,stage:'complete'};m=ok(await req(one,a,'/[id]/complete','POST',{snapshot:state,expectedVersion:m.session.version},{id:m.session.id}));assert.equal(m.session.status,'completed');assert.equal(m.turns.length,count);assert.equal(m.evaluations.length,0);
 }
 let speech=await create(a,{...makeSnapshot('speech'),followUpCount:3});let speechState={...speech.snapshot,turns:[{...speech.snapshot.turns[0],answer:'A complete speech with no audience follow-up.'}]};speech=await answer(a,speech,speechState);speechState={...speechState,stage:'complete',followUpCount:0};speech=ok(await req(one,a,'/[id]/complete','POST',{snapshot:speechState,expectedVersion:speech.session.version},{id:speech.session.id}));assert.equal(speech.session.status,'completed');

 const {createIeltsSession}=await server.ssrLoadModule('/lib/ielts/session.ts');let ielts=await create(a,createIeltsSession('part2'));
 // The API pages owned snapshot rows before projecting history or drafts.
 const page=ok(await req(one,a,'','GET',undefined,{}, {query:'?limit=2'}));assert.ok(page.items.length<=2);assert.ok(page.nextCursor);const next=ok(await req(two,a,'','GET',undefined,{}, {query:'?limit=2&beforeCreatedAt='+encodeURIComponent(page.nextCursor.beforeCreatedAt)+'&beforeId='+page.nextCursor.beforeId}));assert.ok(next.items.every(i=>!page.items.some(p=>p.session.id===i.session.id)));
 const all=ok(await req(one,a,'','GET',undefined,{}, {query:'?limit=50'}));for(const mode of['impromptu','concept','defense','speech'])assert.ok(all.items.some(i=>i.session.mode===mode));assert.ok(!all.items.some(i=>i.session.id===ielts.session.id));
 const filtered=ok(await req(one,a,'','GET',undefined,{}, {query:'?scope=drafts&mode=ielts'}));assert.deepEqual(filtered.items.map(i=>i.session.id),[ielts.session.id]);assert.equal(ielts.evaluations.length,0);pass(step);
 step='A03 IELTS uses saved confirmed text and rejects client pronunciation claims';
 let is={...ielts.snapshot,phase:'complete',currentQuestionIndex:ielts.snapshot.turns.length,turns:ielts.snapshot.turns.map(t=>({...t,answer:'I learned to cook using a video and tested the recipe twice.',soe:{durationSeconds:12,segments:[{pronAccuracy:100,pronFluency:100,suggestedScore:100}]}}))};
 for(let i=0;i<is.turns.length;i++)ielts=await answer(a,ielts,is,i);
 ielts=ok(await req(one,a,'/[id]/complete','POST',{snapshot:is,expectedVersion:ielts.session.version},{id:ielts.session.id}));ielts=ok(await req(one,a,'/[id]/evaluation','POST',{expectedVersion:ielts.session.version},{id:ielts.session.id},{label:'ielts-text'}));assert.equal(ielts.evaluations.at(-1).status,'succeeded');const ir=ielts.evaluations.at(-1).result;assert.equal(ir.pronunciation.band,null);assert.equal(ir.overallBand,null);assert.equal(counts.get('ielts-text'),1);pass(step);
 step='A07 delete racing evaluation cannot resurrect material or leave linked results/events';
 let deleting=await completed(a);const deleteId=deleting.session.id,dp={id:deleteId};const evaluating=req(one,a,'/[id]/evaluation','POST',{expectedVersion:deleting.session.version},dp,{label:'delete-race'});
 for(let n=0;n<100&&!counts.has('delete-race');n++)await new Promise(r=>setTimeout(r,30));assert.equal(counts.get('delete-race'),1);
 ok(await req(two,a,'/[id]','DELETE',{expectedVersion:deleting.session.version},dp));const finished=await evaluating;assert.equal(finished.status,404);assert.equal((await req(two,a,'/[id]','GET',undefined,dp)).status,404);assert.equal(scalar(`SELECT ((SELECT count(*) FROM eclipsay_data.turns WHERE session_id=${q(deleteId)})+(SELECT count(*) FROM eclipsay_data.evaluations WHERE session_id=${q(deleteId)})+(SELECT count(*) FROM eclipsay_data.product_events WHERE session_id=${q(deleteId)}))::text`),'0');pass(step);
 report.syntheticUpstreamCalls=[...counts.values()].reduce((a,b)=>a+b,0);report.passed=true;
}catch(error){report.failure={step,message:'G2 live assertion failed; credentials, materials and raw database diagnostics withheld.',name:error.name,location:error.stack?.split('\n').find(l=>l.includes('check-training-persistence-live.mjs:'))?.trim(),...(typeof error.actual==='number'?{actual:error.actual}:{}),...(typeof error.expected==='number'?{expected:error.expected}:{}),...(typeof error.code==='string'?{code:error.code}:{})};process.exitCode=1;console.log(JSON.stringify(report.failure));}
finally{
 for(const w of workers)try{await w.stop();}catch{report.cleanupFailure=true;report.passed=false;process.exitCode=1;}
 for(const entry of users)try{
  const actorHash=createHmac('sha256',Buffer.from(settings.ECLIPSAY_AUTH_COOKIE_SECRET,'hex')).update('eclipsay-quota-actor-v1:user:'+entry.uid).digest('hex');
  cloudSql(`BEGIN; SELECT 1 FROM eclipsay_quota_private.gate WHERE singleton FOR UPDATE; DO $cleanup$ DECLARE r record; n integer; BEGIN FOR r IN SELECT kind,quota_day,sum(units)::integer AS units FROM eclipsay_quota_private.operations WHERE actor_hash=${q(actorHash)} AND state<>'released' GROUP BY kind,quota_day LOOP UPDATE eclipsay_quota_private.buckets SET used=used-r.units WHERE kind=r.kind AND quota_day=r.quota_day AND scope='global' AND used>=r.units; GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Owned quota cleanup mismatch'; END IF; END LOOP; END $cleanup$; DELETE FROM eclipsay_quota_private.operations WHERE actor_hash=${q(actorHash)}; DELETE FROM eclipsay_quota_private.buckets WHERE scope='user' AND actor_hash=${q(actorHash)}; DELETE FROM eclipsay_data.profiles WHERE owner_id=${q(entry.uid)}; DELETE FROM eclipsay_auth_private.sessions WHERE owner_id=${q(entry.uid)}; COMMIT;`);cloudCli(['user','delete',entry.uid]);
 }catch{report.cleanupFailure=true;report.passed=false;process.exitCode=1;}
 if(server)await server.close();await new Promise(r=>countServer.close(r));report.finishedAt=new Date().toISOString();report.cleanedUsers=users.length;writeFileSync(path.join(dir,'live.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({suite:report.suite,passed:report.passed,checks:report.checks.length,failure:report.failure,cleanedUsers:report.cleanedUsers}));
}
