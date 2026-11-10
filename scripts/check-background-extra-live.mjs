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
import {migrationSource,migrationState,backgroundMigrationId} from './data/migrations.mjs';
assert.equal(process.argv.length,2);assertIsolatedCheckout(root);
const dir=path.join(root,'artifacts/g3-strict');mkdirSync(dir,{recursive:true});
const report={suite:'g3-extra-live',generatedAt:new Date().toISOString(),commit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),passed:false,checks:[],paidProviderCalls:0,emailsSent:0,builds:0,boundary:'Actual route handlers in two independent Node processes, genuine user JWTs and shared stored sessions, fixed test CloudBase PG17. Model upstream is a loopback counting replacement; no real supplier calls. Browser acceptance is separate.'};
const settings=JSON.parse(readFileSync(path.join(root,'artifacts/local-env/auth.json'),'utf8'));
const origin='http://127.0.0.1:31996',users=[],workers=[],counts=new Map(),prompts=new Map();
const runtime={CLOUDBASE_ENV_ID:envId,CLOUDBASE_PUBLISHABLE_KEY:settings.CLOUDBASE_PUBLISHABLE_KEY,ECLIPSAY_AUTH_COOKIE_SECRET:settings.ECLIPSAY_AUTH_COOKIE_SECRET,ECLIPSAY_APP_ORIGIN:origin};
let step='preflight',server,counterUrl;
const countServer=httpServer(async(req,res)=>{let text='';for await(const chunk of req)text+=chunk;const {label,prompt}=JSON.parse(text);counts.set(label,(counts.get(label)??0)+1);prompts.set(label,JSON.stringify(prompt));await new Promise(r=>setTimeout(r,label==='delete-race'?600:60));res.writeHead(200,{'Content-Type':'application/json'});res.end('{}');});
const pass=name=>{report.checks.push({name,passed:true});console.log('[g3-live] PASS '+name);};
async function worker(){
 const child=fork(path.join(root,'scripts/data/background-worker.mjs'),[],{cwd:root,env:{...baselineEnvironment(),...runtime,ECLIPSAY_BACKGROUND_TEST_WORKER:'1'},silent:true,windowsHide:true});
 const pending=new Map();let next=0,logs='';const stop=()=>terminateOwnedProcess(child);
 const ready=new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Worker readiness timeout')),20000);child.on('message',m=>{if(m.ready){clearTimeout(timer);resolve();}if(pending.has(m.id)){const e=pending.get(m.id);pending.delete(m.id);clearTimeout(e.timer);e.resolve(m);}});child.once('error',()=>{clearTimeout(timer);reject(new Error('Worker spawn failed'));});});
 for(const stream of [child.stdout,child.stderr])stream.on('data',c=>{logs=(logs+c).slice(-64000);});
 const value={child,stop,logs:()=>logs,call:p=>new Promise((resolve,reject)=>{const id=String(++next),timer=setTimeout(()=>{pending.delete(id);reject(new Error('Route timeout; write may be committed'));},150000);pending.set(id,{resolve,timer});child.send({id,...p});})};workers.push(value);await ready;return value.call;
}
const ok=result=>{assert.equal(result.status,200,JSON.stringify({status:result.status,error:result.data?.error,code:result.code}));return result.data.data;};
const callRoute=(call,user,route,method='GET',body,params={},key=randomUUID(),extra={})=>call({route,method,params,counterUrl,...extra,...(body===undefined?{}:{body}),headers:{Origin:origin,...(body===undefined?{}:{'Content-Type':'application/json'}),...(user?{Cookie:user.cookie}:{}),'Idempotency-Key':key,...extra.headers}});
try{
 assert.equal(migrationState(backgroundMigrationId)?.sha256,migrationSource(backgroundMigrationId).sha256);pass('008 frozen source matches deployed immutable ledger');
 Object.assign(process.env,runtime);server=await createServer({configFile:false,root,resolve:{alias:{'@':root}},server:{middlewareMode:true,hmr:false}});
 const provider=await server.ssrLoadModule('/lib/server/auth/cloudbase.ts'),store=await server.ssrLoadModule('/lib/server/auth/session-store.ts'),data=await server.ssrLoadModule('/lib/server/data/client.ts');
 await new Promise(r=>countServer.listen(0,'127.0.0.1',r));counterUrl=`http://127.0.0.1:${countServer.address().port}/count`;
 for(let n=0;n<2;n++){
  const username='g3train'+randomBytes(8).toString('hex'),password=randomBytes(12).toString('hex')+'Aa9!';const made=cloudCli(['user','create',username,'--password',password,'--type','externalUser','--nickname','G3 training synthetic','--description','eclipsay-g3-training-disposable']);const uid=made.Data?.Uid??made.Uid;assert.ok(uid);const entry={uid};users.push(entry);const deviceId=randomUUID(),tokens=await provider.signInWithPassword({username,password,deviceId});entry.cookie=(await store.createStoredSession(tokens,deviceId,await store.authenticationEpoch())).header;await data.ensureCurrentProfile({user:await provider.getCurrentUser(tokens.accessToken,deviceId),accessToken:tokens.accessToken});
 }
 const one=await worker(),two=await worker(),[a,b]=users;pass('Two genuine disposable identities and independent route processes');
 const profiles='/api/training-profiles',parse=profiles+'/parse',profile=profiles+'/[id]',question=profile+'/question',sessions='/api/training-sessions',session=sessions+'/[id]';
 let d=ok(await callRoute(one,a,parse,'POST',{text:'项目经历\n我参与团队课程问卷项目，个人负责设计问题。成果为课程演示。'}));
 const fields=Object.fromEntries(['education','experiences','skills'].map(k=>[k,d.profile[k]]));
 d=ok(await callRoute(one,a,profile,'PUT',{expectedVersion:d.profile.version,confirm:true,fields},{id:d.profile.id}));const pid=d.profile.id;
 const first=ok(await callRoute(one,a,question,'POST',{expectedVersion:d.profile.version,jobDescription:'产品助理',language:'zh'},{id:pid},randomUUID(),{label:'initial'}));
 let snapshot={id:randomUUID(),mode:'defense',modeName:'面试',trainingLanguage:'zh',language:'zh',difficulty:'普通',stage:'preparing',round:0,followUpCount:5,turns:[{question:first.question,questionId:first.id,source:'confirmed_background'}],startedAt:new Date().toISOString()};
 const creation={snapshot,confirmedProfileId:pid,profileVersion:d.profile.version,jobDescription:'产品助理'};
 assert.equal((await callRoute(two,b,sessions,'POST',creation)).status,404);
 let training=ok(await callRoute(one,a,sessions,'POST',creation));const originalBackground=training.session.background_snapshot;
 step='confirmed revision affects new questions but not historical snapshot or subsequent followups';
 const revised=structuredClone(fields);revised.experiences[0].text='REVISION_NEW_ONLY_662：我独立编写新的课堂查询。';
 d=ok(await callRoute(one,a,profile,'PUT',{expectedVersion:d.profile.version,confirm:true,fields:revised},{id:pid}));
 const latest=ok(await callRoute(one,a,question,'POST',{expectedVersion:d.profile.version,jobDescription:'产品助理',language:'zh'},{id:pid},randomUUID(),{label:'revised'}));assert.ok(latest.question.includes('REVISION_NEW_ONLY_662'));
 for(let round=0;round<6;round++){
  if(round){const next=ok(await callRoute(one,a,session+'/question','POST',{expectedVersion:training.session.version},{id:training.session.id},randomUUID(),{label:'old-follow-'+round}));assert.ok(!next.question.includes('REVISION_NEW_ONLY_662'));snapshot={...training.snapshot,round,turns:[...training.snapshot.turns,{question:next.question,questionId:next.id,source:'confirmed_background'}]};}else snapshot=training.snapshot;
  snapshot={...snapshot,turns:snapshot.turns.map((t,index)=>index===round?{...t,answer:round===0?'全部由我独立完成。手机13800138000，邮箱score-fixture@example.invalid。':'我说明自己的问卷设计行动和课程试用结果。'}:t)};
  training=ok(await callRoute(one,a,session+'/turns/[index]','PUT',{snapshot,expectedVersion:training.session.version},{id:training.session.id,index:String(round)}));
 }
 assert.deepEqual(training.session.background_snapshot,originalBackground);snapshot={...training.snapshot,stage:'complete'};training=ok(await callRoute(one,a,session+'/complete','POST',{snapshot,expectedVersion:training.session.version},{id:training.session.id}));pass(step);
 step='actual scoring saves schema-valid consistency observations without altering four dimensions';
 const scoreKey=randomUUID();training=ok(await callRoute(one,a,session+'/evaluation','POST',{expectedVersion:training.session.version},{id:training.session.id},scoreKey,{label:'background-score'}));
 const evaluation=training.evaluations.at(-1);assert.equal(evaluation.status,'succeeded');const result=evaluation.result;
 const schema=await server.ssrLoadModule('/lib/scoring/schema.ts');assert.ok(schema.evaluationResultSchema.safeParse(result).success);
 assert.equal(result.contentPerformance.totalScore,60);assert.equal(result.contentPerformance.dimensions.length,4);assert.ok(result.contentPerformance.dimensions.every(x=>x.score===15&&x.maxScore===25));
 assert.equal(result.backgroundConsistency.version,1);assert.equal(result.backgroundConsistency.observations.length,6);assert.equal(result.backgroundConsistency.observations[0].status,'needs_clarification');
 const captured=prompts.get('background-score');assert.ok(!captured.includes('13800138000'));assert.ok(!captured.includes('score-fixture@example.invalid'));assert.ok(!JSON.stringify(result.backgroundConsistency).includes('13800138000'));assert.ok(!result.backgroundConsistency.boundary.includes('撒谎成立'));pass(step);
 step='saved evaluation cache, foreign authorization and repeated scoring dispatch';
 const repeat=ok(await callRoute(two,a,session+'/evaluation','POST',{expectedVersion:training.session.version},{id:training.session.id},scoreKey,{label:'background-score'}));
 const newKey=ok(await callRoute(one,a,session+'/evaluation','POST',{expectedVersion:training.session.version},{id:training.session.id},randomUUID(),{label:'background-score'}));assert.deepEqual(repeat.evaluations.at(-1).result,result);assert.deepEqual(newKey.evaluations.at(-1).result,result);assert.equal(counts.get('background-score'),1);assert.equal((await callRoute(two,b,session+'/evaluation','POST',{expectedVersion:training.session.version},{id:training.session.id})).status,404);pass(step);
 step='unknown personalized generation is not redispatched on original-key retry';
 const unknownKey=randomUUID(),unknownBody={expectedVersion:d.profile.version,jobDescription:'产品助理',language:'zh'};
 assert.notEqual((await callRoute(one,a,question,'POST',unknownBody,{id:pid},unknownKey,{label:'unknown-question',provider:'unknown'})).status,200);
 assert.notEqual((await callRoute(two,a,question,'POST',unknownBody,{id:pid},unknownKey,{label:'unknown-question',provider:'success'})).status,200);assert.equal(counts.get('unknown-question'),1);pass(step);
 step='related-history deletion clears session, generated material and cached response payloads';
 ok(await callRoute(one,a,profile,'DELETE',{expectedVersion:d.profile.version,deleteRelatedHistory:true},{id:pid}));assert.equal((await callRoute(two,a,session,'GET',undefined,{id:training.session.id})).status,404);
 assert.equal(scalar(`SELECT count(*)::text FROM eclipsay_data.generated_questions WHERE owner_id=${q(a.uid)}`),'0');assert.equal(scalar(`SELECT count(*)::text FROM eclipsay_data.evaluations WHERE owner_id=${q(a.uid)}`),'0');
 assert.equal(scalar(`SELECT count(*)::text FROM eclipsay_data.training_mutations WHERE owner_id=${q(a.uid)} AND response::text LIKE '%REVISION_NEW_ONLY_662%'`),'0');pass(step);
 step='long source pointer preserves full material in actual owned history detail';
 const longText='我参与团队课程项目。'+'补充说明。'.repeat(40)+'尾部事实：我未编写代码。';
 let longProfile=ok(await callRoute(one,a,parse,'POST',{text:'项目经历\n'+longText}));const longFields=Object.fromEntries(['education','experiences','skills'].map(k=>[k,longProfile.profile[k]]));
 longProfile=ok(await callRoute(one,a,profile,'PUT',{expectedVersion:longProfile.profile.version,confirm:true,fields:longFields},{id:longProfile.profile.id}));
 const longQuestion=ok(await callRoute(one,a,question,'POST',{expectedVersion:longProfile.profile.version,jobDescription:'产品助理',language:'zh'},{id:longProfile.profile.id},randomUUID(),{label:'long-source'}));assert.ok(longQuestion.question.includes('完整'));
 const longSnapshot={id:randomUUID(),mode:'defense',modeName:'面试',trainingLanguage:'zh',language:'zh',difficulty:'普通',stage:'preparing',round:0,followUpCount:5,turns:[{question:longQuestion.question,questionId:longQuestion.id,source:'confirmed_background'}],startedAt:new Date().toISOString()};
 const longTraining=ok(await callRoute(one,a,sessions,'POST',{snapshot:longSnapshot,confirmedProfileId:longProfile.profile.id,profileVersion:longProfile.profile.version,jobDescription:'产品助理'}));const fullDetail=ok(await callRoute(two,a,session,'GET',undefined,{id:longTraining.session.id}));assert.ok(fullDetail.session.background_snapshot.sources.some(source=>source.text===longText));pass(step);
 report.syntheticUpstreamCalls=[...counts.values()].reduce((a,b)=>a+b,0);report.passed=true;
}catch(error){report.failure={step,name:error.name,code:error.code,message:error.message?.slice(0,280),location:error.stack?.split('\n').find(l=>l.includes('check-background-extra-live.mjs:'))};process.exitCode=1;console.log(JSON.stringify(report.failure));}
finally{
 for(const w of workers)try{await w.stop();}catch{report.cleanupFailure=true;report.passed=false;process.exitCode=1;}
 for(const entry of users)try{
  const actorHash=createHmac('sha256',Buffer.from(settings.ECLIPSAY_AUTH_COOKIE_SECRET,'hex')).update('eclipsay-quota-actor-v1:user:'+entry.uid).digest('hex');
  cloudSql(`BEGIN; SELECT 1 FROM eclipsay_quota_private.gate WHERE singleton FOR UPDATE; DO $cleanup$ DECLARE r record; n integer; BEGIN FOR r IN SELECT kind,quota_day,sum(units)::integer AS units FROM eclipsay_quota_private.operations WHERE actor_hash=${q(actorHash)} AND state<>'released' GROUP BY kind,quota_day LOOP UPDATE eclipsay_quota_private.buckets SET used=used-r.units WHERE kind=r.kind AND quota_day=r.quota_day AND scope='global' AND used>=r.units; GET DIAGNOSTICS n=ROW_COUNT; IF n<>1 THEN RAISE EXCEPTION 'Owned quota cleanup mismatch'; END IF; END LOOP; END $cleanup$; DELETE FROM eclipsay_quota_private.operations WHERE actor_hash=${q(actorHash)}; DELETE FROM eclipsay_quota_private.buckets WHERE scope='user' AND actor_hash=${q(actorHash)}; DELETE FROM eclipsay_data.profiles WHERE owner_id=${q(entry.uid)}; DELETE FROM eclipsay_auth_private.sessions WHERE owner_id=${q(entry.uid)}; COMMIT;`);cloudCli(['user','delete',entry.uid]);
 }catch{report.cleanupFailure=true;report.passed=false;process.exitCode=1;}
 if(server)await server.close();await new Promise(r=>countServer.close(r));report.finishedAt=new Date().toISOString();report.cleanedUsers=users.length;writeFileSync(path.join(dir,'extra-live.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({suite:report.suite,passed:report.passed,checks:report.checks.length,failure:report.failure,cleanedUsers:report.cleanedUsers}));
}
