import { cloudbasePublishableKey } from "@/lib/server/cloudbase-publishable-key";
import { hasAnswer } from "@/lib/training-state";
import { cleanJobDescription } from '@/lib/server/background-extraction';
import { createHmac } from "node:crypto";
import { z } from "zod";
import { AuthError } from "@/lib/server/auth/cloudbase";
import { assertAuthWriteOrigin, authSettings } from "@/lib/server/auth/http";
import { currentStoredIdentity } from "@/lib/server/auth/session-store";
import { readJsonRequest } from "@/lib/api-request";
import type { DataIdentity } from "@/lib/server/data/client";
import { INTERVIEW_ANSWER_TEXT_LIMIT, INTERVIEW_ANSWER_TOTAL_LIMIT } from "@/lib/background-contract";

export type TrainingRow = Record<string, unknown> & { id: string; version: number; mode: string; status: string; created_at: string };
export type TrainingDetail = { session: TrainingRow; snapshot: Record<string, unknown> & { id: string; turns: Record<string, unknown>[] }; turns: Record<string, unknown>[]; evaluations: Record<string, unknown>[] };
export type EvaluationStart = { execute: boolean; token: string | null; evaluation: Record<string, unknown>; detail: TrainingDetail };
const uuid = z.string().uuid();
const key = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/);
const version = z.number().int().positive().safe();
const observation = z.object({rawTranscript:z.string().max(20000),recordingDurationMs:z.number().finite().nonnegative(),asrAudioDurationMs:z.number().finite().nonnegative().optional(),timing:z.object({source:z.enum(['none','sentence','word']),segments:z.array(z.object({text:z.string().max(20000),startMs:z.number().finite().nonnegative(),endMs:z.number().finite().nonnegative()})).max(1000).optional()}).optional()});
// Whitelist page-state fields. SOE/model scores and arbitrary client evidence are
// deliberately absent; only a trusted paid-operation result can become a score.
const turn = z.object({evidenceRefs:z.array(z.string().max(100)).max(20).optional(),interviewFocus:z.string().max(40).optional(),question:z.string().trim().min(1).max(10000),answer:z.string().max(20000).optional(),source:z.string().max(64).optional(),questionId:z.string().max(200).optional(),topic:z.string().max(1000).optional(),context:z.string().max(10000).optional(),difficulty:z.enum(['简单','普通','困难']).optional(),questionTypeId:z.string().max(100).optional(),recommendedFrameworkId:z.string().max(100).optional(),selectedFrameworkId:z.string().max(100).optional(),alternativeFrameworkIds:z.array(z.string().max(100)).max(20).optional(),frameworkSnapshot:z.record(z.string(),z.unknown()).optional(),guidance:z.array(z.unknown()).max(30).optional(),task:z.record(z.string(),z.unknown()).optional(),deliveryObservation:observation.optional(),part:z.union([z.literal(1),z.literal(2),z.literal(3)]).optional(),topicId:z.string().max(200).optional(),questionIndex:z.number().int().nonnegative().optional(),cueCardId:z.string().max(200).optional()});
const snapshotSchema = z.object({personalized:z.boolean().optional(),id:z.string().max(128),mode:z.enum(['impromptu','concept','defense','speech','ielts']),modeName:z.string().max(100),trainingLanguage:z.enum(['zh','en']),language:z.enum(['zh','en']),difficulty:z.enum(['简单','普通','困难']).optional(),stage:z.enum(['preparing','recording','thinking','complete']).optional(),round:z.number().int().min(0).max(100).optional(),followUpCount:z.number().int().min(0).max(99).optional(),plannedFollowUpCount:z.number().int().min(0).max(5).optional(),completionReason:z.literal('material_exhausted').optional(),careerIntent:z.object({role:z.string().max(80),industry:z.string().max(80)}).strict().optional(),turns:z.array(turn).min(1).max(100),startedAt:z.string().datetime(),retryOfSessionId:uuid.optional(),schemaVersion:z.literal(1).optional(),scope:z.enum(['part1','part2','part3','full_mock']).optional(),phase:z.enum(['setup','part1_question','part2_preparation','part2_answer','part3_question','complete']).optional(),currentPart:z.union([z.literal(1),z.literal(2),z.literal(3)]).optional(),currentQuestionIndex:z.number().int().min(0).max(100).optional(),questionSet:z.object({part1TopicIds:z.array(z.string()).max(100),part2SetId:z.string().optional(),part3QuestionIds:z.array(z.string()).max(100)}).optional()}).superRefine((s,c)=>{if(s.language!==s.trainingLanguage || (s.mode==='ielts' && (s.trainingLanguage!=='en'||!s.phase||!s.scope||!s.questionSet))) c.addIssue({code:'custom',message:'Invalid mode state'});});
function failure(status:number,code:string,message:string,retryable=false):never {throw new AuthError(status,code,message,retryable);}
export function validateTrainingSnapshot(value:unknown) {
 const parsed=snapshotSchema.safeParse(value);if(!parsed.success)failure(400,'TRAINING_INVALID','训练数据无效，请检查后重试。');
 if(Buffer.byteLength(JSON.stringify(parsed.data),'utf8')>500000)failure(413,'TRAINING_TOO_LARGE','训练内容过长。');
 const snapshot=parsed.data;
 if(snapshot.mode!=='ielts') {
  const count=snapshot.mode==='defense'&&!snapshot.personalized&&snapshot.followUpCount===2?2:{impromptu:0,concept:0,defense:5,speech:3}[snapshot.mode];
  const early=snapshot.mode==='defense'&&snapshot.personalized===true&&snapshot.stage==='complete'&&snapshot.completionReason==='material_exhausted';
  const correctEarly=early&&snapshot.plannedFollowUpCount===5&&snapshot.followUpCount!==undefined&&snapshot.followUpCount>=0&&snapshot.followUpCount<5
   &&snapshot.round===snapshot.turns.length-1&&snapshot.turns.length===snapshot.followUpCount+1&&snapshot.turns.every(turn=>hasAnswer(turn.answer));
  if((early&&!correctEarly)||(snapshot.mode==='speech' ? snapshot.followUpCount===undefined || snapshot.followUpCount<0 || snapshot.followUpCount>count : !early&&snapshot.followUpCount!==count) || !snapshot.stage || snapshot.turns.length>count+1)failure(400,'TRAINING_INVALID','训练轮次与模式不一致。');
 }
 return snapshot;
}
function parse<T>(schema:z.ZodType<T>,value:unknown):T {const r=schema.safeParse(value);if(!r.success)failure(400,'TRAINING_INVALID','训练数据无效，请检查后重试。');return r.data;}
export async function trainingRpc<T>(identity:DataIdentity,action:string,input:Record<string,unknown>,domain:'training'|'background'='training'):Promise<T> {
 if(process.env.CLOUDBASE_ENV_ID!=='fresh-bird-d9gul4kvh7a8b733f'||!identity?.user?.id||!identity.accessToken||identity.accessToken===cloudbasePublishableKey()) failure(503,'TRAINING_UNAVAILABLE','训练保存服务暂时不可用。',true);
 const proof=createHmac('sha256',authSettings().key).update('eclipsay-quota-capability-v1').digest('hex');
 try {
  const response=await fetch(`https://fresh-bird-d9gul4kvh7a8b733f.api.tcloudbasegateway.com/v1/rdb/rest/rpc/eclipsay_${domain}_action`,{method:'POST',redirect:'error',cache:'no-store',signal:AbortSignal.timeout(15000),headers:{'Content-Type':'application/json',Authorization:`Bearer ${identity.accessToken}`},body:JSON.stringify({p_proof:proof,p_action:action,p_input:input})});
  if(!response.ok)failure(503,'TRAINING_UNAVAILABLE','训练保存服务暂时不可用。',true);
  const reader=response.body?.getReader();if(!reader)failure(503,'TRAINING_UNAVAILABLE','训练保存服务暂时不可用。',true);
  const chunks:Uint8Array[]=[];let size=0;try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>32*1024*1024){await reader.cancel();failure(503,'TRAINING_UNAVAILABLE','训练保存服务暂时不可用。',true);}chunks.push(value);}}finally{reader.releaseLock();}
  const result=JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if(result.status==='missing')failure(404,'TRAINING_NOT_FOUND','未找到可访问的训练。');
  if(result.status==='conflict')failure(409,'TRAINING_CONFLICT','训练已更新或请求标识冲突，请刷新后重试。');
  if(result.status==='invalid')failure(400,'TRAINING_INVALID','训练数据无效，请检查后重试。');
  if(result.status!=='ok'||result.data===undefined)failure(503,'TRAINING_UNAVAILABLE','训练保存服务暂时不可用。',true);
  return result.data as T;
 }catch(e){if(e instanceof AuthError)throw e;failure(503,'TRAINING_UNAVAILABLE','尚未确认保存成功，请保留内容并使用原请求重试。',true);}
}
export async function readTrainingJson(request:Request):Promise<Record<string,unknown>> {
 assertAuthWriteOrigin(request);const r=await readJsonRequest(request,700000);if(r.error)failure(r.error.status,'TRAINING_INVALID','提交的训练内容无效。');return parse(z.record(z.string(),z.unknown()),r.data);
}
export async function getTraining(identity:DataIdentity,id:string) {return trainingRpc<TrainingDetail>(identity,'get',{id:parse(uuid,id)});}
export async function startEvaluation(identity:DataIdentity,id:string,idempotencyKey:string,expectedVersion:number,metadata?:{rubricVersion:string;promptVersion:string;modelVersion:string}) {return trainingRpc<EvaluationStart>(identity,'evaluation_start',{id:parse(uuid,id),key:parse(key,idempotencyKey),expectedVersion:parse(version,expectedVersion),...metadata});}
export async function finishEvaluation(identity:DataIdentity,id:string,evaluationId:string,token:string,outcome:{result?:Record<string,unknown>;errorCode?:string}) {
 return trainingRpc<TrainingDetail>(identity,'evaluation_finish',{id:parse(uuid,id),evaluationId:parse(uuid,evaluationId),token:parse(uuid,token),...outcome});
}
export async function trainingWrite(request:Request,action:'create'|'import'|'turn'|'complete'|'delete',id?:string,index?:string) {
 const body=await readTrainingJson(request);const identity=await currentStoredIdentity(request);
 if(request.headers.has("X-EclipSay-Owner")&&request.headers.get("X-EclipSay-Owner")!==identity.user.id)failure(409,"TRAINING_OWNER_CHANGED","账号已变化，请重新读取训练记录并确认。");
 const input:Record<string,unknown>={key:parse(key,request.headers.get('Idempotency-Key'))};
 const allowed=action==='create'||action==='import'?['snapshot',...(action==='create'?['confirmedProfileId','profileVersion','jobDescription']:[])]:action==='delete'?['expectedVersion']:['snapshot','expectedVersion'];
 if(Object.keys(body).some(k=>!allowed.includes(k)))failure(400,'TRAINING_INVALID','训练数据包含无效字段。');
 if(id)input.id=parse(uuid,id);
 if(action==='create'&&body.confirmedProfileId!==undefined){input.confirmedProfileId=parse(uuid,body.confirmedProfileId);input.profileVersion=parse(version,body.profileVersion);input.jobDescription=cleanJobDescription(parse(z.string().max(10000),body.jobDescription??''));}
 if(action!=='create'&&action!=='import')input.expectedVersion=parse(version,body.expectedVersion);
 if(action==='turn')input.index=parse(z.coerce.number().int().min(0).max(99),index);
 if(body.snapshot!==undefined)input.snapshot=validateTrainingSnapshot(body.snapshot);
 if(['create','import','turn'].includes(action)&&!input.snapshot)failure(400,'TRAINING_INVALID','缺少训练内容。');
 const actionSnapshot=input.snapshot as ReturnType<typeof validateTrainingSnapshot>|undefined;
 if(action==='turn'&&actionSnapshot?.mode==='defense'){
  const snapshot=actionSnapshot;
  const answer=snapshot.turns[Number(input.index)]?.answer?.trim()??'';
  if(answer.length>INTERVIEW_ANSWER_TEXT_LIMIT)failure(422,'TRAINING_ANSWER_LIMIT',`本轮回答超过 ${INTERVIEW_ANSWER_TEXT_LIMIT} 字，尚未保存，也未截断。请精简后重试。`);
  const total=snapshot.turns.reduce((sum,turn)=>sum+(turn.answer?.trim().length??0),0);
  if(total>INTERVIEW_ANSWER_TOTAL_LIMIT)failure(422,'TRAINING_ANSWER_LIMIT',`整场回答超过 ${INTERVIEW_ANSWER_TOTAL_LIMIT} 字，尚未保存，也未截断。请精简本轮后重试。`);
 }
 if(action==='create'){
  const snapshot=input.snapshot as ReturnType<typeof validateTrainingSnapshot>;
  // A new session cannot smuggle answers without the confirmation transaction.
  snapshot.turns=snapshot.turns.map(t=>{const clean={...t};delete clean.answer;delete clean.deliveryObservation;return clean;});
  if(snapshot.mode==='ielts') { snapshot.currentQuestionIndex=0;snapshot.currentPart=snapshot.turns[0].part;snapshot.phase=snapshot.currentPart===2?'part2_preparation':snapshot.currentPart===3?'part3_question':'part1_question'; }
  else {snapshot.stage='preparing';snapshot.round=0;snapshot.turns=snapshot.turns.slice(0,1);}
 }
 if(action==='import'){
  const snapshot=input.snapshot as ReturnType<typeof validateTrainingSnapshot>;
  if(!snapshot.turns.some(turn=>hasAnswer(turn.answer)))failure(400,'TRAINING_INVALID','没有已确认回答的草稿不能导入正式历史。');
  if((snapshot.stage==='complete'||snapshot.phase==='complete') && (snapshot.turns.some(t=>!t.answer?.trim()) || (snapshot.mode!=='ielts'&&snapshot.turns.length!==snapshot.followUpCount!+1)))failure(400,'TRAINING_INVALID','完成的训练必须包含全部已确认回答。');
  let gap=false;for(const t of snapshot.turns){if(!t.answer?.trim())gap=true;else if(gap)failure(400,'TRAINING_INVALID','只能导入连续确认的回答。');}
  snapshot.turns=snapshot.turns.map(t=>{const clean={...t};delete clean.deliveryObservation;return clean;});
 }
 return trainingRpc<TrainingDetail>(identity,action,input);
}
export async function trainingList(request:Request) {
 const params=new URL(request.url).searchParams;const input:Record<string,unknown>={};
 const scope=parse(z.enum(['history','drafts']),params.get('scope')||'history');
 for(const name of ['mode','limit','beforeCreatedAt','beforeId'])if(params.has(name))input[name]=params.get(name);
 if(input.mode)parse(z.enum(['impromptu','concept','defense','speech','ielts']),input.mode);
 if(input.limit)input.limit=parse(z.coerce.number().int().min(1).max(50),input.limit);
 if(input.beforeCreatedAt)parse(z.string().datetime({offset:true}),input.beforeCreatedAt);
 if(input.beforeId)parse(uuid,input.beforeId);
 const identity=await currentStoredIdentity(request);
 const result=await trainingRpc<{items:TrainingDetail[];nextCursor:{beforeCreatedAt:string;beforeId:string}|null}>(identity,'list',input);
 // RPC enforces auth.uid() ownership. Fail closed on inconsistent projection as defense in depth.
 if(!Array.isArray(result.items)||result.items.some(item=>item.session.owner_id!==identity.user.id||!Array.isArray(item.turns)||item.turns.some(turn=>turn.owner_id!==identity.user.id||turn.session_id!==item.session.id)))failure(503,'TRAINING_UNAVAILABLE','无法确认训练记录归属。');
 return {...result,items:result.items.filter(item=>item.turns.some(turn=>hasAnswer(turn.confirmed_answer)) === (scope==='history'))};
}
