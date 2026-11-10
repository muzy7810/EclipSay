import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import path from 'node:path';
import {createServer} from 'vite';
import {backgroundScoringReplacement} from './fixtures/background-scoring.mjs';
const folder='artifacts/g3-strict/offline';mkdirSync(folder,{recursive:true});
const server=await createServer({configFile:false,root:process.cwd(),cacheDir:path.resolve(folder,'.vite-schema'),resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
const report={suite:'g3-strict-schema-compatibility',passed:false,checks:[],networkCalls:0,boundary:'Actual production schema/validators after restricted dependency upgrades. UI branch assertions are explicitly source inspection, not browser/DOM interaction.'};
const check=(id,run,evidenceKind='actual-function')=>{run();report.checks.push({id,passed:true,evidenceKind});};
try{
 const contract=await server.ssrLoadModule('/lib/background-contract.ts'),training=await server.ssrLoadModule('/lib/server/training.ts'),score=await server.ssrLoadModule('/lib/scoring/schema.ts');
 const id='00000000-0000-4000-8000-000000000001';
 const base={id,mode:'defense',modeName:'面试',trainingLanguage:'zh',language:'zh',difficulty:'普通',stage:'preparing',round:0,followUpCount:5,turns:[{question:'确认问题？',frameworkSnapshot:{custom:{deep:true},list:[1,2]},task:{arbitrary:'retained'}}],startedAt:'2026-10-30T00:00:00.000Z'};
 check('ZOD-RECORD-ARBITRARY-KEYS',()=>{const value=training.validateTrainingSnapshot(base);assert.deepEqual(value.turns[0].frameworkSnapshot,base.turns[0].frameworkSnapshot);assert.deepEqual(value.turns[0].task,base.turns[0].task);});
 check('SNAPSHOT-MODE-LANGUAGE-REJECTS',()=>assert.throws(()=>training.validateTrainingSnapshot({...base,language:'en'})));
 const entry={id,text:'我设计课程问卷并完成课堂演示。',sourceIds:[id]};
 let parsed;
 check('BACKGROUND-DEFAULTS',()=>{parsed=contract.backgroundEntrySchema.parse(entry);assert.equal(parsed.personalAction,'');assert.equal(parsed.result,'');assert.deepEqual(parsed.clarifications,[]);});
 check('BACKGROUND-STRICT-UNKNOWN-OWNER',()=>assert.equal(contract.backgroundEntrySchema.safeParse({...entry,ownerId:'forged'}).success,false));
 check('BACKGROUND-ID-AND-EMPTY-SOURCE-REJECT',()=>{assert.equal(contract.backgroundEntrySchema.safeParse({...entry,id:'not-a-uuid'}).success,false);assert.equal(contract.backgroundEntrySchema.safeParse({...entry,sourceIds:[]}).success,false);});
 check('BACKGROUND-EXACT-LENGTH-LIMIT',()=>{assert.equal(contract.backgroundEntrySchema.safeParse({...entry,text:'a'.repeat(3000)}).success,true);assert.equal(contract.backgroundEntrySchema.safeParse({...entry,text:'a'.repeat(3001)}).success,false);});
 const model=backgroundScoringReplacement(),consistency={version:1,boundary:'仅对照已保存文本，不判断经历真伪。',observations:[{turnIndex:0,sourceRefs:[id],backgroundQuote:'团队合作项目，我负责访谈。',answerQuote:'不是全部由我完成。',status:'needs_clarification',observation:'OLD_RULE_CONFLICT_SENTINEL'}]};
 const old={schemaVersion:2,contentPerformance:model.contentPerformance,deliveryPerformance:{status:'unavailable'},backgroundConsistency:consistency};let oldParsed,newParsed;
 check('OLD-SAVED-EVALUATION-PARSES',()=>{oldParsed=score.validateEvaluationResult(old,'defense');assert.equal(oldParsed.contentPerformance.totalScore,60);assert.equal(oldParsed.contentPerformance.dimensions.length,4);assert.equal(oldParsed.backgroundConsistency.ruleVersion,undefined);});
 check('NEW-RULE-EVALUATION-PARSES',()=>{newParsed=score.validateEvaluationResult({...old,backgroundConsistency:{...consistency,ruleVersion:2}},'defense');assert.equal(newParsed.backgroundConsistency.ruleVersion,2);});
 check('RULE-UPGRADE-DOES-NOT-ALTER-FOUR-SCORES',()=>{assert.deepEqual(newParsed.contentPerformance,oldParsed.contentPerformance);assert.deepEqual(newParsed.deliveryPerformance,oldParsed.deliveryPerformance);assert.equal(old.backgroundConsistency.observations[0].observation,'OLD_RULE_CONFLICT_SENTINEL');});
 check('UNKNOWN-RULE-VERSION-REJECTS',()=>assert.equal(score.evaluationResultSchema.safeParse({...old,backgroundConsistency:{...consistency,ruleVersion:3}}).success,false));
 check('FOUR-DIMENSION-COUNT-AND-RANGE',()=>{assert.equal(score.evaluationResultSchema.safeParse({...old,contentPerformance:{...old.contentPerformance,dimensions:old.contentPerformance.dimensions.slice(0,3)}}).success,false);assert.equal(score.evaluationResultSchema.safeParse({...old,contentPerformance:{...old.contentPerformance,dimensions:old.contentPerformance.dimensions.map((x,i)=>i?x:{...x,score:26})}}).success,false);});
 check('WRONG-MODE-REJECTS-AND-MODEL-ALIASES-CANONICALIZE',()=>{assert.throws(()=>score.validateEvaluationResult(old,'speech'));const dimensions=model.contentPerformance.dimensions.map((x,i)=>i===1?{...x,key:model.contentPerformance.dimensions[0].key}:x);const parsed=score.parseEvaluationModelText(JSON.stringify({...model,contentPerformance:{...model.contentPerformance,dimensions}}),'defense');assert.deepEqual(parsed.contentPerformance.dimensions.map(x=>x.key),model.contentPerformance.dimensions.map(x=>x.key));assert.equal(parsed.contentPerformance.totalScore,60);});
 check('LEGACY-FEEDBACK-SOURCE-BRANCH-GUARD',()=>{const source=readFileSync('app/feedback/page.tsx','utf8');assert.match(source,/backgroundConsistency\?\.ruleVersion\s*===\s*2/);const guard=source.indexOf('backgroundConsistency?.ruleVersion'),current=source.indexOf('backgroundConsistency.observations.map',guard),legacy=source.indexOf('这份反馈使用旧版文本观察规则',current);assert.ok(guard>=0&&current>guard&&legacy>current);assert.ok(source.slice(legacy,source.indexOf(':null',legacy)).includes('/history?id='));},'source-branch-inspection');
 check('FULL-SOURCE-LINK-READ-AND-RENDER-PATH',()=>{const history=readFileSync('app/history/page.tsx','utf8');assert.match(history,/new URLSearchParams\(location\.search\)\.get\("id"\)/);assert.ok(history.includes('encodeURIComponent(id)'));assert.ok(history.includes('background_snapshot.sources.map'));assert.ok(history.includes('{source.text}'));assert.ok(!history.includes('source.text.slice'));for(const file of ['app/practice/page.tsx','app/feedback/page.tsx'])assert.ok(readFileSync(file,'utf8').includes('/history?id='));},'source-branch-inspection');
 report.passed=true;
}catch(error){report.failure={name:error.name,message:error.message?.slice(0,250)};process.exitCode=1;}
finally{await server.close();writeFileSync(folder+'/schema.json',JSON.stringify(report,null,2));console.log(JSON.stringify({suite:report.suite,passed:report.passed,checks:report.checks.length,failure:report.failure}));}
