export async function prepareAvatar(file: File): Promise<string> {
 if(!["image/png","image/jpeg","image/webp"].includes(file.type)||! /\.(png|jpe?g|webp)$/i.test(file.name))throw new Error("请选择 PNG、JPEG 或 WebP 图片，不支持 SVG 或动图。");
 if(!file.size||file.size>2*1024*1024)throw new Error("图片需大于0且不超过2MB。");
 const bitmap=await createImageBitmap(file).catch(()=>{throw new Error("图片无法读取，请更换文件。");});
 try {
  if(bitmap.width*bitmap.height>16_000_000)throw new Error("图片像素过大，请缩小后重试。");
  const canvas=document.createElement("canvas");canvas.width=128;canvas.height=128;
  const ctx=canvas.getContext("2d");if(!ctx)throw new Error("当前浏览器无法处理图片。");
  const size=Math.min(bitmap.width,bitmap.height);ctx.drawImage(bitmap,(bitmap.width-size)/2,(bitmap.height-size)/2,size,size,0,0,128,128);
  const data=canvas.toDataURL("image/png");if(data.length>87406)throw new Error("头像压缩后仍过大，请更换较简单的图片。");return data;
 } finally {bitmap.close();}
}
export type AvatarProfile={avatarData:string;version:number};
