import assert from 'node:assert/strict';
import { existsSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const server=await createServer({configFile:false,root:process.cwd(),cacheDir:'artifacts/background-structure/vite',resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
const report={suite:'background-structure-quality',passed:false,checks:[],paidProviderCalls:0,boundary:'Actual extraction, grouping, profile-display and interview-input helpers with synthetic materials; no model, real resume, database or deployment claim.'};
const pass=(name,details={})=>report.checks.push({name,passed:true,...details});

try{
  const extraction=await server.ssrLoadModule('/lib/server/background-extraction.ts');
  const background=await server.ssrLoadModule('/lib/server/background.ts');
  const parser=await server.ssrLoadModule('/lib/server/background-parser.ts');
  const contract=await server.ssrLoadModule('/lib/background-contract.ts');
  const profile=await server.ssrLoadModule('/lib/background-profile.ts');
  const client=await server.ssrLoadModule('/lib/background-client.ts');
  const reviewComponent=await server.ssrLoadModule('/components/background-profile-review.tsx');

  const source=`教育背景
示例大学 本科 2022-2026
项目经历
校园二手交易平台
- 我设计访谈提纲，访谈5名同学
- 邀请3名同学试用原型
- 成果为完成课程演示，访谈反馈用于修改文案
- 用户反馈整理
- 用户反馈整理
技能
Python、SQL、Figma`;
  const projectSourceLines=source.split(/\n+/).slice(source.split(/\n+/).indexOf('项目经历')+1,source.split(/\n+/).indexOf('技能')).filter(Boolean);
  assert.equal(projectSourceLines.length,6);
  const single=extraction.extractBackground(source,'pasted');
  assert.equal(single.fields.experiences.length,1);
  const project=single.fields.experiences[0];
  assert.equal(project.text,'校园二手交易平台\n用户反馈整理');
  assert.match(project.personalAction,/设计访谈提纲/);
  assert.match(project.personalAction,/邀请3名同学/);
  assert.match(project.result,/成果为完成课程演示/);
  assert.ok(project.sourceIds.length>=4);
  assert.equal(new Set(project.sourceIds).size,project.sourceIds.length);
  assert.ok(project.sourceIds.every(id=>single.sources.some(item=>item.id===id)));
  assert.equal(project.clarifications.length,0);
  assert.equal(single.fields.skills.length,1);
  assert.equal(single.fields.skills[0].personalAction,'');
  assert.equal(single.fields.skills[0].result,'');
  pass('one project is grouped into one logical experience while preserving multiple source IDs',{
    legacyLineEntries:projectSourceLines.length,beforeRepeatedFieldRisk:true,
    afterEntries:single.fields.experiences.length,
    afterSources:project.sourceIds.length,
  });

  const duplicates=extraction.extractBackground(`项目经历
重复项目
- 我整理报名表
- 我整理报名表`,'pasted');
  assert.equal(duplicates.fields.experiences.length,1);
  assert.equal(duplicates.fields.experiences[0].sourceIds.length,2);
  assert.equal(duplicates.fields.experiences[0].personalAction,'我整理报名表');
  assert.equal(duplicates.fields.experiences[0].text,'重复项目');
  pass('exact duplicate lines are collapsed without duplicating action fields');

  const multiple=extraction.extractBackground(`项目经历
项目一：校园交易平台
- 我负责问卷设计
项目二：课程词汇工具
- 我整理课堂测试记录`,'pasted');
  assert.equal(multiple.fields.experiences.length,2);
  assert.ok(multiple.fields.experiences[0].text.includes('校园交易平台'));
  assert.ok(multiple.fields.experiences[1].text.includes('课程词汇工具'));
  pass('distinct projects stay separate');

  const ambiguous=extraction.extractBackground(`项目经历
团队课程项目
- 我们设计问卷
- 组员负责代码
项目经历
资料整理
- 我整理报名表
项目经历
体验优化项目
- 效果不错`,'pasted');
  assert.equal(ambiguous.fields.experiences.length,3);
  assert.match(ambiguous.fields.experiences[0].clarifications.join(' '),/团队|个人/);
  assert.equal(ambiguous.fields.experiences[1].personalAction,'我整理报名表');
  assert.equal(ambiguous.fields.experiences[1].clarifications.length,0);
  assert.match(ambiguous.fields.experiences[2].clarifications.join(' '),/依据|核对/);
  pass('team ambiguity and vague outcomes are flagged only when needed; missing optional results do not block');

  const title=profile.profileDisplayName(single.fields);
  assert.match(title,/校园二手交易平台/);
  assert.ok(!title.includes('档案 1'));
  const legacyEntry={id:'00000000-0000-4000-8000-000000000010',text:'已确认项目内容',personalAction:'已确认项目内容',result:'已确认项目内容',sourceIds:['00000000-0000-4000-8000-000000000011'],clarifications:['同一提示','同一提示']};
  const legacyFields={education:[],experiences:[legacyEntry],skills:[]};
  const visible=profile.visibleEntryDetails(legacyEntry);
  assert.equal(visible.personalAction,'');
  assert.equal(visible.result,'');
  assert.deepEqual(visible.clarifications,['同一提示']);
  assert.ok(contract.backgroundFieldsSchema.safeParse(legacyFields).success);
  const draftText=client.backgroundDraftAsText(legacyFields);
  assert.equal((draftText.match(/已确认项目内容/g)??[]).length,1);
  const oldSources=[{id:legacyEntry.sourceIds[0],text:'原始来源',source_kind:'pasted'}];
  const replacement={id:'00000000-0000-4000-8000-000000000012',text:'编辑后来源',source_kind:'user_edited'};
  const preservedSource=profile.reconcileEntrySources(legacyEntry,{text:legacyEntry.text,personalAction:legacyEntry.personalAction,result:legacyEntry.result},oldSources,replacement);
  assert.deepEqual(preservedSource.sourceIds,legacyEntry.sourceIds);
  const changedSource=profile.reconcileEntrySources(legacyEntry,{text:'修改后的经历',personalAction:legacyEntry.personalAction,result:legacyEntry.result},oldSources,replacement);
  assert.deepEqual(changedSource.sourceIds,[replacement.id]);
  pass('old confirmed field shapes parse unchanged and duplicate display/recovery text is suppressed');

  const snapshot={...single.fields,profileId:'00000000-0000-4000-8000-000000000001',profileVersion:1,sources:single.sources};
  const decision=background.buildQuestionDecisionInput(snapshot,'产品助理',[],[],0,'zh');
  assert.ok(decision.availableTargets.length>0);
  assert.ok(decision.sources.some(item=>project.sourceIds.includes(item.id)));
  const edited={...single.fields,experiences:[{...project,personalAction:'我设计访谈提纲并邀请同学试用'}]};
  assert.ok(contract.backgroundFieldsSchema.safeParse(edited).success);
  assert.equal(profile.profileDisplayName(edited),title);
  pass('edited grouped profiles remain schema-valid and interview selection still reads trusted source IDs');

  const reviewHtml=renderToStaticMarkup(React.createElement(reviewComponent.BackgroundProfileReview,{
    fields:multiple.fields,sources:multiple.sources,dirty:true,busy:false,expanded:true,onToggle(){},
    onEdit(){},onDelete(){},onAdd(){},onSaveDraft(){},onConfirm(){},onDeleteProfile(){},
  }));
  assert.match(reviewHtml,/项目与实践/);
  assert.match(reviewHtml,/2 组/);
  assert.match(reviewHtml,/修改这项内容/);
  assert.match(reviewHtml,/查看原始来源/);
  assert.match(reviewHtml,/内容无误，确认档案/);
  assert.doesNotMatch(reviewHtml,/背景内容/);
  pass('review component presents grouped summaries and keeps editing/source details collapsed',{htmlLength:reviewHtml.length});
  const collapsedHtml=renderToStaticMarkup(React.createElement(reviewComponent.BackgroundProfileReview,{
    fields:multiple.fields,sources:multiple.sources,dirty:false,busy:false,expanded:false,onToggle(){},
    onEdit(){},onDelete(){},onAdd(){},onSaveDraft(){},onConfirm(){},onDeleteProfile(){},
  }));
  assert.match(collapsedHtml,/已收起/);
  assert.match(collapsedHtml,/展开核对/);
  assert.match(collapsedHtml,/0 条教育 · 2 个项目\/实践 · 0 项技能/);
  assert.doesNotMatch(collapsedHtml,/修改这个项目/);
  pass('confirmed review can collapse to a compact summary before the job section');

  for(const [file,label] of [['artifacts/g3-background/browser/fixtures/synthetic-chinese.pdf','PDF'],['artifacts/g3-background/browser/fixtures/synthetic-chinese.docx','DOCX']]){
    if(!existsSync(file))continue;
    const text=await parser.parseResumeFile(new Uint8Array(readFileSync(file)),file.split(/[\\/]/).at(-1));
    const parsed=extraction.extractBackground(text,'uploaded');
    assert.ok(Object.values(parsed.fields).flat().length>0);
    pass(`${label} text reaches the same grouped extraction path without parser bypass`);
  }

  report.passed=true;
}catch(error){
  report.failure={name:error.name,message:error.message,location:error.stack?.split('\n').find(line=>line.includes('check-background-structure.mjs:'))};
  process.exitCode=1;
}finally{
  await server.close();
  mkdirSync('artifacts/background-structure',{recursive:true});
  writeFileSync('artifacts/background-structure/report.json',JSON.stringify(report,null,2));
  console.log(JSON.stringify(report));
}
