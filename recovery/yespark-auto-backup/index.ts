import JSZip from "npm:jszip@3.10.1";
const MAX=30*1024*1024,MAX_IMAGE=2*1024*1024;
const tables=["listing_categories","listings","ads","banners","reviews","site_settings","legal_contact"];
const base=(Deno.env.get("SUPABASE_URL")||"").replace(/\/$/,""),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")||"";
const auth={apikey:service,...(service.startsWith("eyJ")?{Authorization:"Bearer "+service}:{})};
const encoder=new TextEncoder();
const hex=async (data:Uint8Array)=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",data)),x=>x.toString(16).padStart(2,"0")).join("");
const safe=(s:unknown)=>typeof s==="string"&&s.length<=512&&/^[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/.test(s)&&s.split("/").every(x=>x!=="."&&x!=="..");
const uid=(s:unknown)=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const mime=["image/png","image/jpeg","image/webp"];
const encodePath=(s:string)=>s.split("/").map(encodeURIComponent).join("/");
const response=(status:number,data:object)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
const error=(code:string)=>{throw new Error(code)};
async function rpc(op:string,p:object){
 const r=await fetch(base+"/rest/v1/rpc/yespark_auto_backup_engine",{method:"POST",headers:{...auth,"Content-Type":"application/json"},body:JSON.stringify({op,p}),signal:AbortSignal.timeout(12000)});
 if(!r.ok)error("BACKUP_ENGINE_"+r.status);
 return await r.json();
}
async function read(bucket:string,path:string,limit:number){
 const r=await fetch(base+"/storage/v1/object/authenticated/"+bucket+"/"+encodePath(path),{headers:auth,signal:AbortSignal.timeout(15000)});
 if(!r.ok)error("BACKUP_DOWNLOAD_"+r.status);
 const len=Number(r.headers.get("content-length")||0);
 if(len>limit)error("BACKUP_SIZE_LIMIT");
 const reader=r.body?.getReader();if(!reader)error("BACKUP_READ_EMPTY");
 const chunks:Uint8Array[]=[];let size=0;
 for(;;){const x=await reader!.read();if(x.done)break;size+=x.value.length;if(size>limit){await reader!.cancel();error("BACKUP_SIZE_LIMIT")}chunks.push(x.value)}
 const out=new Uint8Array(size);let at=0;for(const c of chunks){out.set(c,at);at+=c.length}
 return {bytes:out,etag:r.headers.get("etag")};
}
async function remove(id:string){
 if(!uid(id))error("BACKUP_ID_INVALID");
 const r=await fetch(base+"/storage/v1/object/yespark-backups",{method:"DELETE",headers:{...auth,"Content-Type":"application/json"},body:JSON.stringify({prefixes:[id+".zip"]}),signal:AbortSignal.timeout(15000)});
 if(!r.ok)error("BACKUP_DELETE_FAILED");
}
const tag=(s:unknown)=>String(s||"").replace(/^W\//,"").replaceAll('"',"");
const imageType=(b:Uint8Array)=>b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71?"image/png":b[0]===255&&b[1]===216&&b[2]===255?"image/jpeg":b[0]===82&&b[1]===73&&b[2]===70&&b[3]===70&&b[8]===87&&b[9]===69&&b[10]===66&&b[11]===80?"image/webp":"";
Deno.serve(async req=>{
 if(req.method!=="POST")return response(405,{error:"METHOD_NOT_ALLOWED"});
 if(!base||!service)return response(503,{error:"BACKUP_CONFIGURATION"});
 if(Number(req.headers.get("content-length")||0)>512)return response(413,{error:"REQUEST_LIMIT"});
 let body:any;
 try{const t=await req.text();if(t.length>512)return response(413,{error:"REQUEST_LIMIT"});body=JSON.parse(t)}catch{return response(400,{error:"INVALID_REQUEST"})}
 if(!body||Object.keys(body).length!==1||typeof body.ticket!=="string"||!/^[a-f0-9]{64}$/.test(body.ticket))return response(403,{error:"TICKET_REQUIRED"});
 let job:any=null,uploaded=false,committed=false;
 try{
  job=await rpc("claim",{ticket:body.ticket});
  if(!job)return response(403,{error:"TICKET_INVALID"});
  if(!uid(job.id)||!uid(job.lease))error("BACKUP_LEASE_INVALID");
  const snap=job.snapshot;
  if(!snap?.tables||Object.keys(snap.tables).length!==tables.length||tables.some(t=>!Array.isArray(snap.tables[t])||snap.tables[t].length>20000)||!Array.isArray(snap.media)||snap.media.length>10000)error("BACKUP_SNAPSHOT_INVALID");
  const data=encoder.encode(JSON.stringify(snap.tables));if(data.length>9*1024*1024)error("BACKUP_DATA_LIMIT");
  const names=new Set<string>();let total=data.length;
  for(const m of snap.media){if(!safe(m.name)||names.has(m.name)||!Number.isSafeInteger(m.size)||m.size<1||m.size>MAX_IMAGE||!mime.includes(m.type))error("BACKUP_MEDIA_INVALID");names.add(m.name);total+=m.size}
  if(total>MAX-1024*1024)error("BACKUP_SIZE_LIMIT");
  const prefix=new URL(base).origin+"/storage/v1/object/public/yespark-media/";
  for(const t of ["listings","ads","banners"])for(const row of snap.tables[t])for(const f of ["image_url","profile_image_url"])if(typeof row[f]==="string"&&row[f].startsWith(prefix)&&!names.has(decodeURIComponent(row[f].slice(prefix.length))))error("BACKUP_MISSING_MEDIA");
  const zip=new JSZip(),media=[];
  zip.file("tables.json",data,{createFolders:false});
  for(let i=0;i<snap.media.length;i+=4){
   const group=await Promise.all(snap.media.slice(i,i+4).map(async(m:any)=>{
    const item=await read("yespark-media",m.name,MAX_IMAGE);
    if(item.bytes.length!==m.size||imageType(item.bytes)!==m.type||(m.etag&&item.etag&&tag(m.etag)!==tag(item.etag)))error("BACKUP_MEDIA_CHANGED");
    return {bytes:item.bytes,entry:{name:m.name,size:m.size,type:m.type,sha256:await hex(item.bytes)}};
   }));
   for(const x of group){zip.file("media/"+x.entry.name,x.bytes,{createFolders:false});media.push(x.entry)}
  }
  const manifest={format:"yespark-backup",version:1,source:new URL(base).origin,createdAt:new Date().toISOString(),tablesHash:await hex(data),media};
  zip.file("manifest.json",JSON.stringify(manifest),{createFolders:false});
  const archive=await zip.generateAsync({type:"uint8array",compression:"STORE",streamFiles:false});
  if(archive.length>MAX)error("BACKUP_SIZE_LIMIT");
  const digest=await hex(archive),path=job.id+".zip";
  const r=await fetch(base+"/storage/v1/object/yespark-backups/"+path,{method:"POST",headers:{...auth,"Content-Type":"application/zip","x-upsert":"false","cache-control":"no-store"},body:archive,signal:AbortSignal.timeout(30000)});
  if(!r.ok)error("BACKUP_UPLOAD_"+r.status);uploaded=true;
  const reread=await read("yespark-backups",path,MAX);
  if(reread.bytes.length!==archive.length||await hex(reread.bytes)!==digest)error("BACKUP_HASH_MISMATCH");
  const result=await rpc("complete",{id:job.id,lease:job.lease,sha256:digest,bytes:archive.length});committed=true;
  let retentionPending=false;
  for(const id of result.prune||[]){try{await remove(id);await rpc("pruned",{id})}catch{retentionPending=true}}
  return response(200,{ready:true,retentionPending});
 }catch(e){
  const code=e instanceof Error&&/^BACKUP_[A-Z0-9_]+$/.test(e.message)?e.message:"BACKUP_WORKER_FAILED";
  if(job?.id&&job?.lease&&!committed){
   // Do not delete a verified object on an ambiguous completion response; it remains private for inspection.
   try{await rpc("fail",{id:job.id,lease:job.lease,error:code});if(uploaded)await remove(job.id)}catch{}
  }
  return response(500,{error:code});
 }
});