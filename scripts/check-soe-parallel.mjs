import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {quotaOffline} from './quota/offline.mjs';
const quota=quotaOffline();
const originalFetch=globalThis.fetch;
globalThis.fetch=quota.fetch(async()=>{throw new Error('Unexpected provider fetch');});
const server=await createServer({configFile:false,root:process.cwd(),resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
const originalSocket=globalThis.WebSocket;
const names=['TENCENT_SOE_POC_ENABLED','TENCENT_SOE_APP_ID','TENCENT_SOE_SECRET_ID','TENCENT_SOE_SECRET_KEY'];
const previous=names.map(name=>process.env[name]);
for(const name of names)process.env[name]=name==='TENCENT_SOE_POC_ENABLED'?'1':'test-only';
const sockets=[];
class FakeSocket{
  handlers={};closed=false;
  constructor(url){this.segmentIndex=Number(new URL(url).searchParams.get('voice_id').split('-').at(-1))-1;sockets.push(this);queueMicrotask(()=>this.emit('message',{data:JSON.stringify({code:0})}));}
  addEventListener(name,fn){(this.handlers[name]??=[]).push(fn);}
  emit(name,event){for(const fn of this.handlers[name]??[])fn(event);}
  send(data){if(typeof data!=='string')this.audioBytes=data.length;}
  close(){this.closed=true;this.emit('close',{});}
}
globalThis.WebSocket=FakeSocket;
function request(controller=new AbortController()){
  const wav=new Uint8Array(44+120*32000);const view=new DataView(wav.buffer);
  const label=(offset,text)=>[...text].forEach((c,i)=>view.setUint8(offset+i,c.charCodeAt(0)));
  label(0,'RIFF');view.setUint32(4,wav.length-8,true);label(8,'WAVEfmt ');view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,16000,true);view.setUint32(28,32000,true);view.setUint16(32,2,true);view.setUint16(34,16,true);label(36,'data');view.setUint32(40,wav.length-44,true);
  const form=new FormData();form.append('audio',new Blob([wav],{type:'audio/wav'}),'test.wav');return new Request('http://localhost/api/soe-poc',{method:'POST',headers:{Origin:'http://localhost'},body:form,signal:controller.signal});
}
async function waitUntil(predicate){for(let i=0;i<100;i++){if(predicate())return;await new Promise(r=>setTimeout(r,5));}throw new Error('Timed out waiting for test event');}
try{
  const {POST}=await server.ssrLoadModule('/app/api/soe-poc/route.ts');
  const result=POST(request());await waitUntil(()=>sockets.length===3&&sockets.every(s=>s.audioBytes));
  // Signing can finish out of order. Identify jobs from their signed IDs rather
  // than assuming socket construction order equals audio segment order.
  for(const i of [2,0,1])sockets.find(s=>s.segmentIndex===i).emit('message',{data:JSON.stringify({code:0,final:1,result:{PronAccuracy:70+i}})});
  const response=await result;const data=await response.json();assert.equal(response.status,200);assert.deepEqual(data.segments.map(s=>s.offsetSeconds),[0,40,80]);assert.deepEqual(data.segments.map(s=>s.result.PronAccuracy),[70,71,72]);assert.equal(data.segments.reduce((n,s)=>n+s.durationSeconds,0),120);assert.ok(sockets.every(s=>s.closed));
  const controller=new AbortController();const abortResult=POST(request(controller));await waitUntil(()=>sockets.length===6);controller.abort();const aborted=await abortResult;assert.equal(aborted.status,409);assert.equal((await aborted.json()).code,'QUOTA_UNKNOWN');assert.ok(sockets.every(s=>s.closed));
  console.log('[recording latency] bounded parallel segments, complete audio coverage, ordered output and cancellation PASS');
}finally{
  globalThis.fetch=originalFetch;quota.restore();globalThis.WebSocket=originalSocket;names.forEach((name,i)=>{if(previous[i]===undefined)delete process.env[name];else process.env[name]=previous[i];});await server.close();
}
