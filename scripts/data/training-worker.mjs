import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { root } from '../data/cloud.mjs';
assert.ok(process.send && process.env.ECLIPSAY_TRAINING_TEST_WORKER==='1');
const server=await createServer({configFile:false,root,cacheDir:`node_modules/.vite-training-${process.pid}`,optimizeDeps:{noDiscovery:true,include:[]},resolve:{alias:{'@':root}},server:{middlewareMode:true,hmr:false}});
const nativeFetch=globalThis.fetch;
const criterion={band:6,reason:'能够围绕问题说明理由，但具体细节和展开仍然不足。'};
const model={contentPerformance:{mode:'impromptu',totalScore:60,dimensions:['topic_focus','structure','content','coherence'].map((key,index)=>({key,name:['主题聚焦度','结构清晰度','内容充实度','表达连贯度'][index],score:15,maxScore:25,diagnosis:'观点表达较为清楚。',evidence:'回答说明了学习做饭的具体过程和两次尝试。'})),summaryTitle:'理由展开仍然不足',summary:'回答能够围绕问题展开，但是具体理由和细节仍然可以进一步补充。',strength:'能够直接回应问题。',mainProblem:'具体的理由和过程说明仍然不足。',nextStep:'下一次补充一个具体的例子与相应解释。'},deliveryAnalysis:{fillerCount:0,fillerWords:[],repetitionCount:0,selfCorrectionCount:0,feedback:'本轮没有明显的填充或无意义重复。'}};
const routes={};
process.on('message',async({id,path,method='GET',headers={},body,params={},provider='success',counterUrl,label='score',query=''})=>{
 try{
  if(!routes[path])routes[path]=await server.ssrLoadModule(`/app/api/training-sessions${path}/route.ts`);
  process.env.DEEPSEEK_API_KEY=provider==='unconfigured'?'':'test-only';process.env.DEEPSEEK_BASE_URL='https://api.deepseek.com';
  globalThis.fetch=async(url,options)=>{
   const host=new URL(url).hostname;
   if(host==='api.deepseek.com'){
    assert.ok(counterUrl && new URL(counterUrl).hostname==='127.0.0.1');
    const counted=await nativeFetch(counterUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({label,prompt:JSON.parse(options.body).messages})});assert.equal(counted.status,200);
    if(provider==='unknown')throw new TypeError('Synthetic response lost after dispatch');
    const isIelts=label.includes('ielts');
    return Response.json({choices:[{message:{content:JSON.stringify(isIelts?{fluencyCoherence:criterion,lexicalResource:criterion,grammaticalRangeAccuracy:criterion,summary:'能够表达清晰的观点，但支撑仍然可以更加具体。',nextSteps:['下一次请补充一个具体例子，并解释其作用。']}:model)}}]});
   }
   assert.equal(host,'fresh-bird-d9gul4kvh7a8b733f.api.tcloudbasegateway.com');
   return nativeFetch(url,options);
  };
  const request=new Request(process.env.ECLIPSAY_APP_ORIGIN+'/api/training-sessions'+path.replace('[id]',params.id??'id').replace('[index]',params.index??'0')+query,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  const response=await routes[path][method](request,{params:Promise.resolve(params)});
  process.send({id,status:response.status,data:await response.json()});
 }catch(e){process.send({id,status:typeof e.status==='number'?e.status:503,code:typeof e.code==='string'?e.code:'TRAINING_TEST_FAILURE'});}
 finally{globalThis.fetch=nativeFetch;}
});
process.on('disconnect',async()=>{try{await server.close();}finally{process.exit(0);}});
process.send({ready:true});
