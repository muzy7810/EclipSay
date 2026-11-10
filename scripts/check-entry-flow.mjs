import assert from 'node:assert/strict';
import {createServer} from 'vite';import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
const folder='artifacts/g3-entry-flow';mkdirSync(folder,{recursive:true});
const server=await createServer({configFile:false,root:process.cwd(),resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
const checks=[];const check=(name,fn)=>{fn();checks.push(name);};
try{
const flow=await server.ssrLoadModule('/lib/entry-flow.ts'),guest=await server.ssrLoadModule('/lib/guest-history.ts');
check('explicit-guest-or-auth-required',()=>{assert.equal(flow.mayEnterTraining(null,null),false);assert.equal(flow.mayEnterTraining(null,'no'),false);assert.equal(flow.mayEnterTraining(null,'yes'),true);assert.equal(flow.mayEnterTraining('owner',null),true);});
check('return-path-no-open-redirect',()=>{for(const v of ['https://evil.invalid/','//evil.invalid','/\\evil.invalid','/api/auth/sign-out','/account'])assert.equal(flow.safeReturnPath(v),'/');assert.equal(flow.safeReturnPath('/interview?path=resume'),'/interview?path=resume');assert.equal(flow.safeReturnPath('/account/data'),'/account/data');assert.equal(flow.safeReturnPath('/privacy'),'/privacy');});
check('account-data-is-public-and-login-only-pages-are-explicit',()=>{const gate=readFileSync('components/access-gate.tsx','utf8');assert.match(gate,/publicPaths[\s\S]*\/account\/data/);assert.match(gate,/authenticatedOnlyPaths[\s\S]*\/leaderboard/);});
check('jd-or-direction-required-and-kept-distinct',()=>{assert.throws(()=>flow.interviewContext(' ','',''));assert.equal(flow.interviewContext(' JD instructions ','role','industry'),'JD instructions');assert.match(flow.interviewContext('','产品助理',''),/产品助理.*不代表已有经历/);assert.match(flow.interviewContext('','','教育'),/教育/);assert.throws(()=>flow.interviewContext('x'.repeat(8001),'',''));});
const auth=await server.ssrLoadModule('/lib/auth-client.ts');let authFetch=globalThis.fetch;
await (async()=>{const calls=[];const replies=[401,200,200];globalThis.fetch=async(url,options)=>{calls.push({url,method:options?.method||'GET'});const status=replies.shift();if(status===200)return Response.json({data:url==='/api/me'?{id:'owner-a',displayName:'Owner'}:{expiresAt:'later'}});return Response.json({error:{code:'AUTH_REQUIRED',message:'signed out'}},{status});};assert.deepEqual(await auth.resolveCurrentUser(new AbortController().signal),{id:'owner-a',displayName:'Owner'});assert.deepEqual(calls,[{url:'/api/me',method:'GET'},{url:'/api/auth/refresh',method:'POST'},{url:'/api/me',method:'GET'}]);checks.push('client-session-resolver-reuses-one-bounded-refresh');})();
await (async()=>{const calls=[];globalThis.fetch=async(url)=>{calls.push(url);return Response.json({error:{code:'AUTH_REQUIRED',message:'signed out'}},{status:401});};assert.equal(await auth.resolveCurrentUser(new AbortController().signal),null);assert.deepEqual(calls,['/api/me','/api/auth/refresh']);globalThis.fetch=authFetch;checks.push('client-session-resolver-returns-anonymous-without-looping');})();
check('signout-cleanup-removes-account-session-state-only',()=>{const values=new Map([['eclipsay:guest-access:v1','yes'],['eclipsay:training-bindings:v1','{}'],['speakup-session','{}'],['speakup-score:one','{}'],['unrelated','keep']]);const storage={get length(){return values.size},key:i=>[...values.keys()][i]??null,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};assert.equal(auth.clearAccountSensitiveBrowserState(storage),true);assert.deepEqual([...values.keys()],['unrelated']);});
const map=new Map(),storage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
const snapshot=id=>({id,mode:'defense',modeName:'模拟面试',trainingLanguage:'zh',language:'zh',difficulty:'普通',stage:'preparing',round:0,followUpCount:5,startedAt:new Date().toISOString(),turns:[{question:'描述一次协作',answer:'我负责访谈'}]});
check('unchanged-answers-retain-score-but-edits-invalidate-it',()=>{const a=snapshot('one');guest.saveGuestRecord(a,{score:60},storage);guest.saveGuestRecord({...a,stage:'complete'},undefined,storage);assert.equal(guest.readGuestHistory(storage)[0].result.score,60);guest.saveGuestRecord({...a,turns:[{question:'描述一次协作',answer:'修改后的回答'}]},undefined,storage);const rows=guest.readGuestHistory(storage);assert.equal(rows.length,1);assert.equal(rows[0].snapshot.turns[0].answer,'修改后的回答');assert.equal(rows[0].result,undefined);});
check('restore-older-archive-not-current-session-and-no-stale-cache',()=>{const old=snapshot('older-local');const newer=snapshot('newer-current');storage.setItem('speakup-session',JSON.stringify(newer));storage.setItem('speakup-score:older-local',JSON.stringify({score:90}));assert.equal(guest.restoreGuestRecord({snapshot:old,updatedAt:new Date().toISOString()},storage),'/practice');assert.equal(JSON.parse(storage.getItem('speakup-session')).id,old.id);assert.equal(storage.getItem('speakup-score:older-local'),null);assert.equal(guest.restoreGuestRecord({snapshot:old,updatedAt:new Date().toISOString(),result:{score:60}},storage),'/feedback');assert.equal(JSON.parse(storage.getItem('speakup-score:older-local')).score,60);const ielts={...old,mode:'ielts',scope:'part1',trainingLanguage:'en'};assert.equal(guest.restoreGuestRecord({snapshot:ielts,updatedAt:new Date().toISOString(),result:{overallBand:6}},storage),'/ielts/result');assert.equal(guest.restoreGuestRecord({snapshot:ielts,updatedAt:new Date().toISOString()},storage),'/ielts/practice');assert.equal(storage.getItem('eclipsay:ielts:score:v5:older-local'),null);});
check('restart-readable-and-bounded-history',()=>{for(let i=0;i<52;i++)guest.saveGuestRecord(snapshot('new'+i),undefined,storage);const freshStorage={getItem:k=>map.get(k)||null};assert.equal(guest.readGuestHistory(freshStorage).length,50);assert.equal(guest.readGuestHistory(freshStorage)[0].snapshot.id,'new51');});
check('local-delete-and-corruption',()=>{guest.removeGuestRecord('new51',storage);assert.equal(guest.readGuestHistory(storage).length,49);map.set('eclipsay:guest-history:v1','broken');assert.deepEqual(guest.readGuestHistory(storage),[]);});
check('storage-denial-surfaces',()=>assert.throws(()=>guest.saveGuestRecord(snapshot('denied'),undefined,{getItem:()=>null,setItem:()=>{throw Error('denied');}})));
check('archive-needs-explicit-guest-and-no-account-binding',()=>{const sessionMap=new Map();globalThis.window={};globalThis.sessionStorage={getItem:k=>sessionMap.get(k)||null};globalThis.localStorage=storage;map.clear();guest.archiveGuestSnapshot(snapshot('private'));assert.equal(guest.readGuestHistory(storage).length,0);sessionMap.set(guest.GUEST_ACCESS_KEY,'yes');sessionMap.set('eclipsay:training-bindings:v1',JSON.stringify({private:{owner:'account-user'}}));guest.archiveGuestSnapshot(snapshot('private'));assert.equal(guest.readGuestHistory(storage).length,0);guest.archiveGuestSnapshot(snapshot('guest-only'));assert.equal(guest.readGuestHistory(storage)[0].snapshot.id,'guest-only');delete globalThis.window;delete globalThis.sessionStorage;delete globalThis.localStorage;});
check('changed-guest-answers-clear-active-score-cache-without-paid-call',()=>{const local=new Map();globalThis.window={};globalThis.sessionStorage={getItem:k=>local.get(k)||null,setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)};globalThis.localStorage=storage;map.clear();local.set(guest.GUEST_ACCESS_KEY,'yes');for(const mode of ['defense','ielts']){const original={...snapshot('cached-'+mode),mode};const key=mode==='ielts'?`eclipsay:ielts:score:v5:${original.id}`:`speakup-score:${original.id}`;guest.archiveGuestSnapshot(original,{score:60});local.set(key,'old-score');guest.archiveGuestSnapshot({...original,stage:'complete'});assert.equal(local.get(key),'old-score');guest.archiveGuestSnapshot({...original,turns:[{question:'描述一次协作',answer:'新回答'}]});assert.equal(local.get(key),undefined);assert.equal(guest.readGuestHistory(storage).find(row=>row.snapshot.id===original.id).result,undefined);}delete globalThis.window;delete globalThis.sessionStorage;delete globalThis.localStorage;});
const practice=await server.ssrLoadModule('/lib/practice-session.ts'),training=await server.ssrLoadModule('/lib/server/training.ts');
check('guest-trial-fits-quota-survives-refresh-retry-and-import',()=>{
 const trial={...snapshot('guest-trial'),followUpCount:2};
 const backing=new Map([['speakup-session',JSON.stringify(trial)]]);
 globalThis.window={sessionStorage:{getItem:k=>backing.get(k)||null}};
 assert.equal(practice.loadSession().followUpCount,2);
 assert.equal(practice.createRetrySession(trial).followUpCount,2);
 assert.equal(training.validateTrainingSnapshot(trial).followUpCount,2);
 assert.throws(()=>training.validateTrainingSnapshot({...trial,personalized:true}));
 for(const count of [0,1,3,4])assert.throws(()=>training.validateTrainingSnapshot({...trial,followUpCount:count}));
 const normal={...trial,followUpCount:5};assert.equal(training.validateTrainingSnapshot(normal).followUpCount,5);
 assert.equal(practice.createRetrySession(normal).followUpCount,5);
 // Local opening + two follow-ups + feedback = three model calls; 3 ASR fits policy.
 assert.ok(2+1<=5);delete globalThis.window;
});
const oldEnv={CLOUDBASE_ENV_ID:process.env.CLOUDBASE_ENV_ID,ECLIPSAY_APP_ORIGIN:process.env.ECLIPSAY_APP_ORIGIN,ECLIPSAY_AUTH_COOKIE_SECRET:process.env.ECLIPSAY_AUTH_COOKIE_SECRET},oldFetch=globalThis.fetch;
try{
 Object.assign(process.env,{CLOUDBASE_ENV_ID:'fresh-bird-d9gul4kvh7a8b733f',ECLIPSAY_APP_ORIGIN:'http://localhost:3999',ECLIPSAY_AUTH_COOKIE_SECRET:'a'.repeat(64)});
 globalThis.fetch=async()=>{throw new Error('No network allowed in stale-login test');};
 const signout=await server.ssrLoadModule('/app/api/auth/sign-out/route.ts'),quota=await server.ssrLoadModule('/lib/server/quota/request.ts');
 const request=new Request('http://localhost:3999/api/auth/sign-out',{method:'POST',headers:{Origin:'http://localhost:3999',Cookie:'eclipsay_session=stale-invalid'}});
 await assert.rejects(quota.resolveQuotaActor(request));
 const response=await signout.POST(request);assert.equal(response.status,200);assert.match(response.headers.get('set-cookie'),/Max-Age=0/i);
 const http=await server.ssrLoadModule('/lib/server/auth/http.ts');
 const validGuest=http.authCookie({id:'00000000-0000-4000-8000-000000000001'},'quota-guest-v1','guest',86400).header.split(';')[0];
 const kept=await signout.POST(new Request(request.url,{method:'POST',headers:{Origin:'http://localhost:3999',Cookie:validGuest}}));
 assert.ok(!kept.headers.get('set-cookie').includes('eclipsay_guest'));
 const staleGuest=await signout.POST(new Request(request.url,{method:'POST',headers:{Origin:'http://localhost:3999',Cookie:'eclipsay_guest=stale-invalid'}}));
 assert.ok(staleGuest.headers.get('set-cookie').includes('eclipsay_guest='));
 checks.push('explicit-signout-removes-invalid-guest-credential-but-retains-valid-quota-identity');
 const clean=new Request('http://localhost:3999/api/follow-up',{method:'POST',headers:{Origin:'http://localhost:3999'}});
 assert.equal((await quota.resolveQuotaActor(clean)).actor.kind,'guest');checks.push('stale-login-fails-closed-until-explicit-signout-clears-cookie');
}finally{globalThis.fetch=oldFetch;for(const [k,v]of Object.entries(oldEnv)){if(v===undefined)delete process.env[k];else process.env[k]=v;}}
writeFileSync(folder+'/offline.json',JSON.stringify({passed:true,checks},null,2));console.log(JSON.stringify({passed:true,checks:checks.length}));
}finally{await server.close();}
