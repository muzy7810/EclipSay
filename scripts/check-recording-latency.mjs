import {readFile,writeFile} from 'node:fs/promises';
const source = await readFile('artifacts/english-flow-synthetic.wav');
const seconds = Number(process.argv[3] || 22.115);
let pcm;
for(let offset=12;offset+8<=source.length;){const size=source.readUInt32LE(offset+4);if(source.toString('ascii',offset,offset+4)==='data'){pcm=source.subarray(offset+8,offset+8+size);break;}offset+=8+size+(size%2);}
if(!pcm)throw new Error('Missing data');
const audio = Buffer.alloc(44 + Math.round(seconds * 32000 / 2) * 2);
audio.write('RIFF',0);audio.writeUInt32LE(audio.length-8,4);audio.write('WAVEfmt ',8);audio.writeUInt32LE(16,16);audio.writeUInt16LE(1,20);audio.writeUInt16LE(1,22);audio.writeUInt32LE(16000,24);audio.writeUInt32LE(32000,28);audio.writeUInt16LE(2,32);audio.writeUInt16LE(16,34);audio.write('data',36);audio.writeUInt32LE(audio.length-44,40);
for(let offset=44;offset<audio.length;offset+=pcm.length)pcm.copy(audio,offset,0,Math.min(pcm.length,audio.length-offset));
const report={kind:'repeated synthetic WAV, not microphone',seconds,mode:process.argv[2]||'before',requests:[]};
async function call(path) {const form=new FormData();form.append('audio',new Blob([audio],{type:'audio/wav'}),'benchmark.wav');if(path==='transcription'){form.append('trainingLanguage','en');form.append('recordingDurationMs',String(seconds*1000));}const start=performance.now();const response=await fetch('http://localhost:5173/api/'+path,{method:'POST',body:form});const body=await response.json();const item={path,status:response.status,elapsedMs:Math.round(performance.now()-start),serverTiming:response.headers.get('server-timing'),transcript:body.transcript,error:body.error,segments:body.segments?.length};report.requests.push(item);console.log(JSON.stringify({...item,transcript:undefined,transcriptCharacters:item.transcript?.length}));}
const started=performance.now();
if(report.mode==='before'){await call('transcription');await call('soe-poc');}else await Promise.all([call('transcription'),call('soe-poc')]);
report.totalMs=Math.round(performance.now()-started);await writeFile('artifacts/recording-latency-'+report.mode+'-'+seconds+'.json',JSON.stringify(report,null,2));console.log('TOTAL',report.totalMs);
