import {zipSync,strToU8} from 'fflate';
export function docx(text='I designed a survey for a university course project.',extraXml='',extraFiles={}) {
 const xml=`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p>${extraXml}</w:body></w:document>`;
 return zipSync({'[Content_Types].xml':strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),'_rels/.rels':strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'),'word/document.xml':strToU8(xml),...extraFiles});
}
export function pdf(text='I designed a survey for a university course project.',pages=1) {
 const objects=['<< /Type /Catalog /Pages 2 0 R >>',''];
 const kids=[];
 for(let n=0;n<pages;n++){const page=objects.length+1;const content=page+1;kids.push(`${page} 0 R`);const stream=text?`BT /F1 12 Tf 40 700 Td (${text.replace(/[()\\]/g,'\\$&')}) Tj ET`:'';objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents ${content} 0 R >>`,`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`);}
 objects[1]=`<< /Type /Pages /Count ${pages} /Kids [${kids.join(' ')}] >>`;
 let result='%PDF-1.4\n';const offsets=[0];objects.forEach((o,i)=>{offsets.push(Buffer.byteLength(result));result+=`${i+1} 0 obj\n${o}\nendobj\n`;});const start=Buffer.byteLength(result);result+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.slice(1).map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
 return new Uint8Array(Buffer.from(result));
}
export function spoofCentralSizes(bytes) {
 const copy=bytes.slice();const v=new DataView(copy.buffer,copy.byteOffset,copy.byteLength);
 for(let i=0;i+46<=copy.length;i++)if(v.getUint32(i,true)===0x02014b50)v.setUint32(i+24,1,true);
 return copy;
}
export function chinesePdf(withMapping=true) {
 const text='我设计问卷并完成课程项目演示';
 const chars=[...text],hex=n=>n.toString(16).padStart(4,'0');
 const content=`BT /F1 12 Tf 40 700 Td <${chars.map((_,i)=>hex(i+1)).join('')}> Tj ET`;
 const cmap=`/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def /CMapName /G3Unicode def /CMapType 2 def 1 begincodespacerange <0000> <FFFF> endcodespacerange ${chars.length} beginbfchar ${chars.map((ch,i)=>`<${hex(i+1)}> <${hex(ch.codePointAt(0))}>`).join('\n')} endbfchar endcmap CMapName currentdict /CMap defineresource pop end end`;
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',`<< /Length ${content.length} >>\nstream\n${content}\nendstream`,`<< /Type /Font /Subtype /Type0 /BaseFont /G3Synthetic /Encoding /Identity-H /DescendantFonts [6 0 R] ${withMapping?'/ToUnicode 7 0 R':''} >>`,'<< /Type /Font /Subtype /CIDFontType2 /BaseFont /G3Synthetic /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 1000 >>',`<< /Length ${cmap.length} >>\nstream\n${cmap}\nendstream`];
 let result='%PDF-1.4\n';const offsets=[];objects.forEach((o,i)=>{offsets.push(result.length);result+=`${i+1} 0 obj\n${o}\nendobj\n`;});const start=result.length;result+=`xref\n0 ${objects.length+1}\n0000000000 65535 f \n`+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('')+`trailer\n<< /Size ${objects.length+1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`;
 return new Uint8Array(Buffer.from(result));
}
