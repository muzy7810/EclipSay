import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {createServer} from 'vite';
const server=await createServer({configFile:false,root:process.cwd(),resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
const report={suite:'g3-s2-frozen-actor-reachability-and-failure-replay',paidProviderCalls:0,semanticMetricsEvaluated:false,passed:false,dialogues:[],replays:[]};
try{
 const e=await server.ssrLoadModule('/lib/server/background-extraction.ts'),b=await server.ssrLoadModule('/lib/server/background.ts');
 const original=JSON.parse(readFileSync('scripts/fixtures/g3-strict-dialogues.json','utf8')),actor=JSON.parse(readFileSync('scripts/fixtures/g3-target-actor.json','utf8'));
 const snapshot=text=>{const x=e.extractBackground(text,'pasted');return {...x.fields,sources:x.sources,profileId:'00000000-0000-4000-8000-000000000001',profileVersion:1};};
 for(const d of original.dialogues){
  const bg=snapshot(d.resume),cards=actor.cases.find(c=>c.dialogueId===d.id).targetCards;
  // Exhaustive deterministic reachability, not an oracle for provider quality. No answer adaptation.
  const deadEnds=[];let longest=[],complete=0,nodes=0;
  function visit(answers,turns,history,trace){nodes++;if(trace.length>longest.length)longest=trace;if(trace.length===6){complete++;return;}
   const planning=turns.length?e.rebuildInterviewPlanState(bg,turns,history):undefined;
   const input=b.buildQuestionDecisionInput(bg,d.jobDescription,answers,[],answers.length,d.language,planning);
   if(!input.availableTargets.length){deadEnds.push(trace.map(t=>t.targetId));return;}
   // Fix first positive concrete root, not an unrelated biography/secondary source. All later targets explored.
   const firstRoot=input.availableTargets.find(t=>bg.experiences.some(entry=>entry.sourceIds.includes(t.sourceId)))?.sourceId??input.availableTargets[0]?.sourceId;
   const candidates=answers.length?input.availableTargets:input.availableTargets.filter(t=>t.sourceId===firstRoot);
   for(const t of candidates){const card=cards[t.targetId];assert.ok(card);const source=[...input.sources,...input.confirmedAnswers].find(s=>s.id===t.sourceId);const question=e.renderTargetQuestion(source.text,t.targetId,d.language),answer=card.text;
    visit([...answers,{question,answer}],[...turns,{turn_index:answers.length,question,confirmed_answer:answer,evidence_refs:answers.length?[t.sourceId,t.rootExperienceId]:[t.rootExperienceId]}],[...history,{turn_index:answers.length,question,focus:t.focus}],[...trace,{targetId:t.targetId,availableTargets:input.availableTargets.map(t=>t.targetId)}]);
   }
  }
  visit([],[],[],[]);report.dialogues.push({id:d.id,maxReachableRounds:longest.length,completePaths:complete,exploredNodes:nodes,longestPath:longest,deadEndCount:deadEnds.length,deadEndExamples:deadEnds.slice(0,8)});
 }
 const old=JSON.parse(readFileSync('artifacts/g3-strict/real-execution.json','utf8'));
 for(const d of old.dialogues){
  const bg=d.snapshot,eligible=e.classifyInterviewSources(bg).filter(s=>s.kind!=='constraint');assert.ok(eligible.length);
  for(const index of d.id==='D1'?[3]:d.id==='D2'?[3]:d.id==='D3'?[0,1,3]:[4,5]){
   const previous=d.turns.slice(0,index).map(t=>({question:t.question.question,answer:t.answer}));
   const root=eligible.find(s=>bg.experiences.some(entry=>entry.sourceIds.includes(s.id)))?.id??eligible[0].id;
   const planning=index?{rootExperienceId:root,usedTargets:['overview_context'],legacy:true,latestAnswerId:`answer:${index-1}`}:undefined;
   const input=b.buildQuestionDecisionInput(bg,d.jobDescription,previous,[],index,d.language,planning);
   if(index)assert.ok(input.availableTargets.every(t=>t.sourceId===`answer:${index-1}`&&t.rootExperienceId===root&&t.focus!=='overview'));
   if(d.id==='D3'&&index===0)assert.ok(input.availableTargets.every(t=>!input.constraints.some(s=>s.id===t.sourceId)));
   if(d.id==='D4'&&index===5)assert.ok(!input.availableTargets.some(t=>t.targetId==='challenge_response'));
   report.replays.push({id:`${d.id}-Q${index}`,passed:true,availableTargets:input.availableTargets.map(t=>t.targetId),boundary:'Original captured answer input, new pure planner only; no regenerated real output or overwritten score.'});
  }
 }
 report.passed=true;
}catch(error){report.failure={message:error.message,stack:error.stack?.split('\n').slice(0,4)};process.exitCode=1;}
finally{await server.close();mkdirSync('artifacts/g3-strict/s2-repair/offline',{recursive:true});writeFileSync('artifacts/g3-strict/s2-repair/offline/actor-replay.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
