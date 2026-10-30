export function backgroundScoringReplacement(){
 const keys=['answer_quality','structure_logic','credibility_ownership','followup_response'],names=['回答质量','结构与逻辑','可信度与个人贡献','追问应对'];
 return {contentPerformance:{mode:'defense',totalScore:60,dimensions:keys.map((key,i)=>({key,name:names[i],score:15,maxScore:25,diagnosis:'回答能够说明个人行动。',evidence:'回答提到了个人负责的问卷设计和同学试用过程。'})),summaryTitle:'个人行动说明仍需展开',summary:'回答能够说明课程项目和个人行动，但是具体证据与结果仍然可以更加充分。',strength:'能够说明本人负责的行动。',mainProblem:'对行动的具体依据和结果说明仍然不足。',nextStep:'下一次补充一条可核对的行动证据与结果。'},deliveryAnalysis:{fillerCount:0,fillerWords:[],repetitionCount:0,selfCorrectionCount:0,feedback:'本轮没有明显的填充或无意义重复。'}};
}
