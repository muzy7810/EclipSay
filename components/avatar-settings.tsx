"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useAuthState } from "@/components/auth-state-provider";
import { Button } from "@/components/ui/button";
import { FileUpload } from "@/components/ui/file-upload";
import { profileRequest } from "@/lib/public-nickname";
import { prepareAvatar, type AvatarProfile } from "@/lib/avatar-client";
function Avatar({data}:{data?:string}) {
 return data?.startsWith("data:image/png;base64,") ? <Image unoptimized src={data} alt="我的头像" width={48} height={48} className="size-12 rounded-full object-cover" /> : <span role="img" aria-label="默认头像" className="inline-flex size-12 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary">E</span>;
}
export function AvatarBadge({owner}:{owner:string}) {
 const [data,setData]=useState("");
 useEffect(()=>{const controller=new AbortController();void profileRequest<AvatarProfile>("/api/me/avatar",undefined,controller.signal,owner).then(value=>{if(!controller.signal.aborted)setData(value.avatarData);}).catch(()=>{});return()=>controller.abort();},[owner]);
 return <Avatar data={data}/>;
}
export function AvatarSettings() {
 const {user}=useAuthState();const [profile,setProfile]=useState<AvatarProfile|null>(null);const [error,setError]=useState("");const [notice,setNotice]=useState("");const [pending,setPending]=useState(false);const [attempt,setAttempt]=useState(0);const [fileName,setFileName]=useState("");const lock=useRef(false);const active=useRef<AbortController|null>(null);
 useEffect(()=>{const controller=new AbortController();active.current=controller;void profileRequest<AvatarProfile>("/api/me/avatar",undefined,controller.signal,user?.id).then(value=>{if(!controller.signal.aborted){setProfile(value);setError("");}}).catch(failure=>{if(!controller.signal.aborted)setError(failure.message);});return()=>controller.abort();},[user?.id,attempt]);
 async function save(file:File|null){if(lock.current||!user)return;lock.current=true;setPending(true);setError("");setNotice("");const signal=active.current?.signal;
 try {
  const avatarData=file?await prepareAvatar(file):"";if(signal?.aborted)return;
  const current=await profileRequest<AvatarProfile>("/api/me/avatar",undefined,signal,user.id);
  const updated=await profileRequest<AvatarProfile>("/api/me/avatar",{avatarData,expectedVersion:current.version},signal,user.id);
  if(signal?.aborted)return;setProfile(updated);setFileName(file?.name||"");setNotice(file?"头像已保存。":"已恢复默认头像。");
  window.dispatchEvent(new CustomEvent("eclipsay-avatar-change",{detail:{owner:user.id,previousVersion:current.version,version:updated.version}}));
 } catch(failure){if(!signal?.aborted)setError(failure instanceof Error?failure.message:"头像未保存，请重试。");}
 finally {lock.current=false;if(!signal?.aborted)setPending(false);}}
 return <section id="avatar" className="ds-card product-panel mt-5" aria-labelledby="avatar-title"><h2 id="avatar-title" className="text-xl font-semibold">头像</h2><div className="mt-3 flex items-center gap-3"><Avatar data={profile?.avatarData}/><p className="text-sm text-muted-foreground">仅自己可见，不向训练榜公开。</p></div><FileUpload title={profile?.avatarData?"更换头像":"上传头像"} hint="PNG、JPEG 或 WebP，最大 2MB。" aria-label="上传头像" accept="image/png,image/jpeg,image/webp" disabled={pending||!profile} pending={pending||(!profile&&!error)} pendingLabel={pending?"正在保存头像…":"正在读取头像…"} fileName={fileName} successLabel="头像已保存，可重新选择文件更换" error={!!error} success={!!profile?.avatarData && !error} onChange={event=>{const file=event.target.files?.[0];event.target.value="";if(file)void save(file);}}/><details className="mt-3 text-xs text-muted-foreground"><summary>头像处理与隐私说明</summary><p className="mt-2 leading-6">裁为128像素方形并移除元数据。使用现有账号数据库保存，不保留原图；不向训练榜公开。</p></details>{profile?.avatarData?<Button variant="ghost" className="mt-3" disabled={pending} onClick={()=>void save(null)}>删除头像，恢复默认</Button>:null}{pending?<p role="status" className="mt-3 text-sm">正在保存头像…</p>:null}{error?<div className="mt-3"><p role="alert" className="text-sm text-destructive">{error} 仍显示默认或上次保存的头像。请重试或选择其他图片。</p><Button variant="ghost" disabled={pending} onClick={()=>setAttempt(value=>value+1)}>重新读取头像</Button></div>:null}{notice?<p role="status" className="product-notice product-notice--success mt-3">{notice}</p>:null}</section>;
}
