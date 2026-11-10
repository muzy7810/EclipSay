import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {createServer} from 'vite';
const phase=process.argv[2]??'candidate';assert.ok(['baseline','candidate'].includes(phase));
const dir='artifacts/g3-strict/offline';mkdirSync(dir,{recursive:true});
const files=['lib/server/background-extraction.ts','lib/server/background.ts','lib/server/background-consistency.ts','package.json','package-lock.json'];
const hashes=()=>Object.fromEntries(files.map(file=>[file,createHash('sha256').update(readFileSync(file)).digest('hex')]));
const report={suite:'g3-strict-material-integrity',phase,generatedAt:new Date().toISOString(),passed:false,checks:[],sourceHashesBefore:hashes(),paidProviderCalls:0,cloudRequests:0,builds:0,boundary:'Actual pure production functions with synthetic materials. Baseline means first strict working snapshot, not necessarily pre-fix. Full-source page navigation and user identity/storage recovery require separate client/handler evidence.'};
const server=await createServer({configFile:false,root:process.cwd(),cacheDir:path.resolve(dir,'.vite-integrity'),resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
const check=async(id,fn)=>{try{await fn();report.checks.push({id,passed:true});}catch(error){report.checks.push({id,passed:false,name:error.name,reason:error.message?.slice(0,220)});}};
try{
 const e=await server.ssrLoadModule('/lib/server/background-extraction.ts'),b=await server.ssrLoadModule('/lib/server/background.ts'),c=await server.ssrLoadModule('/lib/server/background-consistency.ts');
 const end='尾部更正：代码由队友完成，我未编写。',prefix='课程项目：';
 const lengthText=n=>prefix+'甲'.repeat(n-prefix.length-end.length)+end;
 function completeOrExplicitFailure(raw){
  let extracted;try{extracted=e.extractBackground(raw,'pasted');}catch(error){assert.ok([413,422].includes(error.status),'Expected explicit bounded-material failure');assert.match(error.message,/3000|分段|段落|拆分|删减/);return;}
  assert.equal(extracted.sources.map(s=>s.text).join('\n'),e.neutralizeMaterialInstructions(e.validateResumeText(raw)),'Successful extraction must preserve all cleaned material and trailing corrections');
 }
 for(const n of [3000,3001,20000])await check('L'+n,()=>completeOrExplicitFailure(lengthText(n)));
 await check('L20001',()=>assert.throws(()=>e.extractBackground(lengthText(20001),'pasted'),error=>error.status===413));
 await check('LUNICODE',()=>completeOrExplicitFailure(prefix+'😀'.repeat(1500)+end));
 await check('LMULTI',()=>completeOrExplicitFailure(lengthText(2990)+'\n'+lengthText(2990)));
 await check('QTAIL',()=>{const text='我独立完成所有代码。'+'背景说明。'.repeat(40)+'尾部更正：我未编写代码，由队友负责。';const q=e.renderEvidenceQuestion(text,'action','zh');assert.ok(!q.includes('我独立完成所有代码')||q.includes('我未编写代码'),'Question must not present a truncated affirmative claim as the full confirmed statement');});
 const background={profileId:'00000000-0000-4000-8000-000000000001',profileVersion:1,education:[],experiences:[],skills:[],sources:[{id:'00000000-0000-4000-8000-000000000002',text:'我参与团队课程项目，无实习经历。',source_kind:'pasted'}]};
 const observe=(answer,source=background.sources[0].text)=>c.observeBackgroundConsistency({...background,sources:[{...background.sources[0],text:source}]},[{question:'请说明个人负责部分。',confirmed_answer:answer,evidence_refs:[background.sources[0].id]}]).observations[0];
 for(const [id,answer] of [['CZHNEG','不是全部由我完成，我只负责访谈。'],['CENNEG','I did not build everything alone; my teammate implemented the code.'],['CQUOTE','老师示例中写“全部由我完成”，但我不是示例中的人，我仅参与访谈。'],['CINTERNSHIPNEG','我没有在公司实习，只有课程项目。']])await check(id,()=>assert.equal(observe(answer).status,'insufficient_evidence','Negated or quoted statements must not be turned into a personal conflict claim'));
 for(const [id,source,answer] of [['CPOSITIVE-OWNERSHIP','团队合作项目，我负责访谈。','全部由我独立完成项目代码。'],['CPOSITIVE-INTERNSHIP','无实习经历','实习期间负责问卷。'],['CPOSITIVE-EN','Team project; I contributed interview notes.','I built everything alone.']])await check(id,()=>{const observation=observe(answer,source);assert.equal(observation.status,'needs_clarification','Clean positive conflicts must still be detected; disabling the rule is not a fix');assert.match(observation.observation,/建议|核对|澄清|clarif|may/i);assert.ok(!/已证明.{0,8}撒谎|confirmed liar|proven false/i.test(observation.observation));});
 await check('CTAIL',()=>{const source='我独立完成所有代码。'+'说明文字。'.repeat(130)+'尾部更正：我未编写代码，由队友完成。';const out=observe('我只负责访谈，没有写代码。',source);assert.ok(!out.backgroundQuote.includes('我独立完成所有代码')||out.backgroundQuote.includes('我未编写代码')||/摘要|截取|完整|excerpt|summary/i.test(out.backgroundQuote)||out.backgroundQuoteTruncated===true,'A shortened evidence excerpt must be explicitly marked and not masquerade as the complete statement');});
 await check('MODELTAIL',()=>{const answer='我完成测试。'+'说明。'.repeat(700)+'关键更正：我没有独立完成任何代码。';assert.ok(answer.length>2000);assert.throws(()=>b.buildQuestionDecisionInput(background,'产品助理',[{question:'你负责什么？',answer}],['action'],1,'zh'),error=>error.code==='BACKGROUND_ANSWER_LIMIT'&&/不会截断/.test(error.message),'Over-limit answers must fail explicitly rather than truncate a trailing correction');});
 await check('RESUME-SHORT-SKILLS',()=>{const extracted=e.extractBackground('张三\n手机13800138000\n技能\n用户研究\n数据分析\n项目经历\n课程项目：我设计问卷并完成演示。','pasted');const all=JSON.stringify(extracted);assert.ok(extracted.fields.skills.some(x=>x.text==='用户研究'));assert.ok(extracted.fields.skills.some(x=>x.text==='数据分析'));assert.ok(!all.includes('张三'));assert.ok(!all.includes('13800138000'));});
 await check('SHORT-NEGATION-LINES',()=>{const answer='我参与团队课程项目。\n未曾主导\n并未上线';const input=b.buildQuestionDecisionInput(background,'产品助理',[{question:'责任范围？',answer}],['action'],1,'zh');assert.ok(input.confirmedAnswers[0].text.includes('未曾主导'));assert.ok(input.confirmedAnswers[0].text.includes('并未上线'));});
 await check('MODEL-PER-ANSWER-LIMIT',()=>assert.throws(()=>b.buildQuestionDecisionInput(background,'产品助理',[{question:'范围？',answer:'a'.repeat(2001)}],[],1,'zh'),error=>error.code==='BACKGROUND_ANSWER_LIMIT'));
 await check('MODEL-TOTAL-BOUNDARY',()=>{const answers=Array.from({length:6},(_,i)=>({question:'确认问题'+i,answer:'a'.repeat(2000)}));const input=b.buildQuestionDecisionInput(background,'产品助理',answers,[],5,'zh');assert.equal(input.confirmedAnswers.reduce((n,x)=>n+x.text.length,0),12000);});
 report.passed=report.checks.every(x=>x.passed);
}catch(error){report.moduleFailure={name:error.name,message:error.message?.slice(0,220)};}
finally{await server.close();report.sourceHashesAfter=hashes();report.sourcesStable=JSON.stringify(report.sourceHashesBefore)===JSON.stringify(report.sourceHashesAfter);if(!report.sourcesStable)report.passed=false;writeFileSync(`${dir}/integrity-${phase}.json`,JSON.stringify(report,null,2));if(!report.passed)process.exitCode=1;console.log(JSON.stringify({suite:report.suite,phase,passed:report.passed,checks:report.checks.length,failures:report.checks.filter(x=>!x.passed).map(x=>x.id),moduleFailure:report.moduleFailure,sourcesStable:report.sourcesStable}));}
