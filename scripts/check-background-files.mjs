import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {createServer} from 'vite';
import {strToU8} from 'fflate';
import {docx,pdf,chinesePdf,spoofCentralSizes} from './fixtures/background-files.mjs';
const server=await createServer({configFile:false,root:process.cwd(),resolve:{alias:{'@':process.cwd()}},server:{middlewareMode:true,hmr:false}});
const report={suite:'g3-file-parser',passed:false,checks:[],paidProviderCalls:0,boundary:'Actual parser; generated synthetic PDF/OOXML fixtures. No real resumes or model calls.'};
try{
 const {parseResumeFile:parse}=await server.ssrLoadModule('/lib/server/background-parser.ts');
 const accept=async(name,bytes)=>{assert.match(await parse(bytes,name),/survey/);report.checks.push({name,passed:true});};
 const reject=async(name,bytes)=>{await assert.rejects(parse(bytes,name));report.checks.push({name,passed:true});};
 await accept('valid.pdf',pdf());await accept('valid.docx',docx());
 assert.match(await parse(chinesePdf(),'chinese.pdf'),/我设计问卷并完成课程项目演示/);report.checks.push({name:'Chinese PDF with explicit ToUnicode mapping',passed:true});
 assert.match(await parse(docx('我设计问卷并完成课程项目演示'),'chinese.docx'),/我设计问卷并完成课程项目演示/);report.checks.push({name:'Chinese DOCX text survives extraction',passed:true});
 await accept('photo-reference.docx',docx(undefined,'<w:p><w:r><w:pict><v:imagedata xmlns:v="urn:schemas-microsoft-com:vml" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="photo"/></w:pict></w:r></w:p>'));
 await reject('missing-font-mapping.pdf',chinesePdf(false));
 await reject('no-text-scan.pdf',pdf(''));await reject('too-many-pages.pdf',pdf('survey',21));
 await reject('encrypted.pdf',new Uint8Array(Buffer.from(readFileSync('scripts/fixtures/g3-encrypted-pdf.base64','utf8'),'base64')));
 await reject('encoding.docx',docx('\ufffd'.repeat(30)));
 await reject('complex.docx',docx(undefined,'<w:p><w:r><w:txbxContent/></w:r></w:p>'));
 await reject('encrypted.docx',new Uint8Array([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]));
 await reject('expanded.docx',docx(undefined,'',{'word/media/large.bin':new Uint8Array(6*1024*1024)}));
 // The unrelated compressed attachment tests validation BEFORE mammoth opens
 // the package, rather than merely checking document.xml after expansion.
 await reject('forged-central-size.docx',spoofCentralSizes(docx(undefined,'',{'word/media/large.bin':strToU8('a'.repeat(6*1024*1024))})));
 report.passed=true;
}catch(error){report.failure={name:error.name,message:error.message?.slice(0,160)};process.exitCode=1;}
finally{await server.close();mkdirSync('artifacts/g3-strict/offline',{recursive:true});writeFileSync('artifacts/g3-strict/offline/files.json',JSON.stringify(report,null,2));console.log(JSON.stringify(report));}
