import { inflateSync } from "node:zlib";
import { AuthError } from "@/lib/server/auth/cloudbase";
function invalid(): never { throw new AuthError(400,"AVATAR_INVALID","头像无效，请选择 PNG、JPEG 或 WebP 图片后重新上传。",false); }
function crc(bytes: Uint8Array) { let value=0xffffffff;for(const byte of bytes){value^=byte;for(let i=0;i<8;i++)value=(value>>>1)^((value&1)?0xedb88320:0);}return (value^0xffffffff)>>>0; }
/** Only a bounded, decodable raster. Strip every ancillary chunk (metadata). */
export function validatedAvatar(value: unknown): string {
 if(value === "")return "";
 if(typeof value!=="string"||value.length>90000||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value))invalid();
 const body=Buffer.from(value.slice(22),"base64");
 if(body.length>65536||!body.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))invalid();
 let offset=8,width=0,height=0,ended=false;const chunks:Buffer[]=[],data:Buffer[]=[];
 while(offset<body.length){
  if(offset+12>body.length)invalid();const size=body.readUInt32BE(offset),end=offset+12+size;if(end>body.length)invalid();
  const type=body.toString("ascii",offset+4,offset+8),payload=body.subarray(offset+8,end-4);
  if(crc(body.subarray(offset+4,end-4))!==body.readUInt32BE(end-4))invalid();
  if(type==="IHDR") { if(offset!==8||size!==13)invalid();width=payload.readUInt32BE(0);height=payload.readUInt32BE(4);if(width<1||height<1||width>128||height>128||payload[8]!==8||payload[9]!==6||payload[10]||payload[11]||payload[12])invalid(); }
  else if(!width)invalid();
  if(type==="IDAT")data.push(payload);
  else if(type==="IEND"){if(size!==0||end!==body.length)invalid();ended=true;}
  else if(type!=="IHDR" && !(body[offset+4]&32))invalid();
  if(["IHDR","IDAT","IEND"].includes(type))chunks.push(body.subarray(offset,end));offset=end;
 }
 if(!ended||!data.length)invalid();
 try { const decoded=inflateSync(Buffer.concat(data),{maxOutputLength:height*(width*4+1)});if(decoded.length!==height*(width*4+1))invalid();for(let i=0;i<height;i++)if(decoded[i*(width*4+1)]>4)invalid(); }
 catch { invalid(); }
 return "data:image/png;base64,"+Buffer.concat([body.subarray(0,8),...chunks]).toString("base64");
}
