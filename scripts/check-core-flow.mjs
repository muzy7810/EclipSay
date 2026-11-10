import assert from 'node:assert/strict';
import {createServer} from 'vite';
import {mkdirSync,writeFileSync} from 'node:fs';
const server=await createServer({configFile:false,root:process.cwd(),cacheDir:'artifacts/core-flow/vite',resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
const checks=[];
try{
 const file=await server.ssrLoadModule('/lib/interview-file.ts');
 for(const [name,size,ok] of [['a.pdf',1,true],['a.DOCX',5242880,true],['a.txt',5,false],['a.pdf',0,false],['a.pdf',5242881,false]])assert.equal(!file.interviewFileError({name,size}),ok);
 checks.push('file-extension-empty-and-5MB-boundary');
 const values=new Map();globalThis.sessionStorage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};
 const drafts=await server.ssrLoadModule('/lib/answer-draft.ts');
 assert.equal(drafts.writeAnswerDraft('a',0,{transcript:'draft'}),true);assert.equal(drafts.readAnswerDraft('a',0).transcript,'draft');assert.equal(drafts.readAnswerDraft('b',0),null);assert.equal(drafts.readAnswerDraft('a',1),null);
 const [key,stored]=[...values.entries()][0];values.set(key,JSON.stringify({...JSON.parse(stored),expiresAt:0}));assert.equal(drafts.readAnswerDraft('a',0),null);values.set(key,'broken');assert.equal(drafts.readAnswerDraft('a',0),null);drafts.clearAnswerDraft('a',0);assert.equal(values.size,0);
 checks.push('draft-round-isolation-expiry-corruption-and-cleanup');
 globalThis.sessionStorage.setItem=()=>{throw Error('denied');};assert.equal(drafts.writeAnswerDraft('a',0,{transcript:'unsaved'}),false);checks.push('draft-storage-denial-is-visible');
 const auth=await server.ssrLoadModule('/lib/auth-client.ts');let calls=0,release;
 globalThis.fetch=()=>{calls++;return new Promise(r=>release=()=>r(Response.json({data:{id:'owner',displayName:'Test'}})));};
 const aborted=new AbortController();const first=auth.resolveCurrentUser(aborted.signal),second=auth.resolveCurrentUser(new AbortController().signal);aborted.abort();release();await assert.rejects(first);assert.equal((await second).id,'owner');assert.equal(calls,1);checks.push('concurrent-auth-one-request-and-independent-cancellation');
 globalThis.fetch=async()=>{calls++;return Response.json({data:{id:'owner-2',displayName:'Changed'}})};assert.equal((await auth.resolveCurrentUser(new AbortController().signal)).id,'owner-2');assert.equal(calls,2);checks.push('subsequent-owner-check-is-fresh');
 console.log(JSON.stringify({passed:true,checks}));mkdirSync('artifacts/core-flow',{recursive:true});writeFileSync('artifacts/core-flow/unit.json',JSON.stringify({passed:true,checks,paidCalls:0},null,2));
}finally{await server.close();}
