import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {root} from './cloud.mjs';
import {backgroundScoringReplacement} from '../fixtures/background-scoring.mjs';
assert.ok(process.send&&process.env.ECLIPSAY_BACKGROUND_TEST_WORKER==='1');
const server=await createServer({configFile:false,root,cacheDir:`node_modules/.vite-background-${process.pid}`,optimizeDeps:{noDiscovery:true,include:[]},resolve:{alias:{'@':root}},server:{middlewareMode:true,hmr:false}});
const nativeFetch=globalThis.fetch,routes={};
process.on('message',async({id,route,method='GET',headers={},body,params={},counterUrl,provider='success',label='question'})=>{
 try{
  assert.match(route,/^\/api\/(?:training-profiles|training-sessions)(?:\/[\w[\]-]+)*$/);
  routes[route]??=await server.ssrLoadModule(`/app${route}/route.ts`);
  process.env.DEEPSEEK_API_KEY=provider==='unconfigured'?'':'test-only';process.env.DEEPSEEK_BASE_URL='https://api.deepseek.com';
  globalThis.fetch=async(url,options)=>{
   const host=new URL(url).hostname;
   if(host==='api.deepseek.com'){
    assert.equal(new URL(counterUrl).hostname,'127.0.0.1');const prompt=JSON.parse(options.body).messages;
    const counted=await nativeFetch(counterUrl,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({label,prompt})});assert.equal(counted.status,200);
    if(provider==='unknown')throw new TypeError('Synthetic response lost after dispatch');
    let input;try{input=JSON.parse(prompt.find(m=>m.role==='user').content);}catch{input=null;}
    const output=provider==='exhausted'?{error:'NO_UNANSWERED_TARGET'}:input?.sources?(input.availableTargets?.length?(({sourceId,focus,targetId})=>({sourceId,focus,targetId}))(input.availableTargets[0]):{error:"NO_UNANSWERED_TARGET"}):backgroundScoringReplacement();
    return Response.json({choices:[{message:{content:JSON.stringify(output)}}]});
   }
   assert.equal(host,'fresh-bird-d9gul4kvh7a8b733f.api.tcloudbasegateway.com');return nativeFetch(url,options);
  };
  const pathname=route.replace(/\[([a-z]+)\]/g,(_,key)=>params[key]);
  const request=new Request(process.env.ECLIPSAY_APP_ORIGIN+pathname,{method,headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  const response=await routes[route][method](request,{params:Promise.resolve(params)});
  process.send({id,status:response.status,data:await response.json()});
 }catch(error){process.send({id,status:typeof error.status==='number'?error.status:503,code:typeof error.code==='string'?error.code:'BACKGROUND_TEST_FAILURE'});}
 finally{globalThis.fetch=nativeFetch;}
});
process.on('disconnect',async()=>{try{await server.close();}finally{process.exit(0);}});
process.send({ready:true});
