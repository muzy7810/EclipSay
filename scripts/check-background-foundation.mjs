import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createServer} from 'vite';
const checks=[];
const report={suite:'g3-background-foundation',passed:false,checks,paidProviderCalls:0,boundary:'Actual extraction/parser pure functions with synthetic materials. No model quality, real identity or database acceptance implied.'};
const server=await createServer({configFile:false,root:process.cwd(),resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
try{
 const e=await server.ssrLoadModule('/lib/server/background-extraction.ts');
 const p=await server.ssrLoadModule('/lib/server/background-parser.ts');
 for(const title of ['产品助理','用户研究','数据分析','产品经理','运营实习','软件工程','Product Assistant','SQL','Python','UX Research','Data Analyst'])assert.equal(e.cleanJobDescription(title),title);
 const dirtyJob=e.cleanJobDescription('姓名：测试甲；手机13800138000；邮箱job-fixture@example.invalid。\n产品助理');
 assert.ok(dirtyJob.includes('产品助理'));assert.ok(!/测试甲|13800138000|job-fixture@example.invalid/.test(dirtyJob));
 assert.equal(e.redactResumeText('张三\n我设计课程问卷'), '我设计课程问卷');
 checks.push({name:'Short Chinese/English job titles survive job-only redaction while names and contacts do not',passed:true});
 for(const contacts of ['手机13800138000\n邮箱only@example.invalid','Phone: +1 202 555 0199\nEmail: only@example.invalid'])assert.throws(()=>e.extractBackground(contacts,'pasted'));
 const mixed=e.extractBackground('手机13800138000\n我设计课程问卷并完成演示。','pasted');assert.ok(mixed.sources.every(s=>!s.text.includes('[电话已移除]')));assert.ok(mixed.sources.some(s=>s.text.includes('问卷')));
 checks.push({name:'Contact-only placeholders cannot become interviewable background; mixed projects survive',passed:true});
 for(const c of JSON.parse(readFileSync('scripts/fixtures/g3-background-cases.json','utf8')).cases){
  if(c.tags.includes('empty')){assert.throws(()=>e.validateResumeText(c.resume));continue;}
  const out=e.extractBackground(c.resume,'pasted');
  for(const token of c.privateCanaries??[])assert.ok(!JSON.stringify(out).includes(token),c.id+' privacy');
  for(const entry of Object.values(out.fields).flat())for(const id of entry.sourceIds)assert.ok(out.sources.some(s=>s.id===id),c.id+' source');
  for(const source of out.sources){const question=e.renderEvidenceQuestion(source.text,'clarification',c.tags.includes('en')?'en':'zh');assert.equal((question.match(/[?？]/g)||[]).length,1);}
  checks.push({name:c.id+' extraction/privacy/source/single terminal question',passed:true});
 }
 for(const [name,bytes] of [['empty.pdf',new Uint8Array()],['broken.pdf',new TextEncoder().encode('%PDF-broken')],['scan.png',new Uint8Array([1,2])],['oversize.docx',new Uint8Array(5*1024*1024+1)]]){await assert.rejects(p.parseResumeFile(bytes,name));checks.push({name:'Parser rejects '+name,passed:true});}
 assert.throws(()=>e.validateResumeText('a'.repeat(20001)));assert.throws(()=>e.validateResumeText('坏编码\ufffd\ufffd\ufffd\ufffd'));checks.push({name:'Text length and encoding failures reject explicitly',passed:true});
 report.passed=true;
}catch(error){report.failure={name:error.name,message:error.message?.slice(0,180)};process.exitCode=1;}
finally{await server.close();mkdirSync('artifacts/g3-strict/offline',{recursive:true});writeFileSync('artifacts/g3-strict/offline/foundation.json',JSON.stringify(report,null,2));console.log(JSON.stringify({suite:report.suite,passed:report.passed,checks:checks.length,failure:report.failure}));}
