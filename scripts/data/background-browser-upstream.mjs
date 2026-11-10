import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {backgroundScoringReplacement} from '../fixtures/background-scoring.mjs';
const nativeFetch=globalThis.fetch;
assert.equal(process.env.ECLIPSAY_G3_BROWSER_REPLACEMENT,'1');
const file='artifacts/g3-strict/browser/upstream.json';
globalThis.fetch=async(url,options)=>{
 const parsed=new URL(typeof url==='string'?url:url.url??url);
 if(parsed.hostname==='api.deepseek.com'){
  const body=JSON.parse(options.body),message=body.messages.find(m=>m.role==='user');
  let input;try{input=JSON.parse(message.content);}catch{input=null;}
  const question=Boolean(input?.sources&&input?.allowedFocus);
  mkdirSync('artifacts/g3-strict/browser',{recursive:true});
  const report=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{syntheticCalls:0,paidProviderCalls:0,inputs:[]};
  report.syntheticCalls++;report.inputs.push(question?input:{kind:'scoring',messages:body.messages});writeFileSync(file,JSON.stringify(report,null,2));
  return Response.json({choices:[{message:{content:JSON.stringify(question?(input.availableTargets?.length?(({sourceId,focus,targetId})=>({sourceId,focus,targetId}))(input.availableTargets[0]):{error:"NO_UNANSWERED_TARGET"}):backgroundScoringReplacement())}}]});
 }
 assert.ok(parsed.hostname==='fresh-bird-d9gul4kvh7a8b733f.api.tcloudbasegateway.com'||parsed.hostname==='127.0.0.1'||parsed.hostname==='localhost','Unexpected external fetch in G3 fixture');
 return nativeFetch(url,options);
};
