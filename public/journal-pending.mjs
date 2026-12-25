// Local-only durable outbox: identity-bound, stable idempotency keys, bounded
// original photos. No cloud credentials or signed URLs are persisted.
const PREFIX='journalV17Pending:';
const allowed=new Set(['image/jpeg','image/png','image/webp','image/heic','image/heif']);
export const MAX_JOURNAL_PHOTOS=20,MAX_JOURNAL_PHOTO_BYTES=25*1024*1024,MAX_JOURNAL_BATCH_BYTES=100*1024*1024;
const MAX_SCOPE_BYTES=150*1024*1024;
const newId=()=>globalThis.crypto.randomUUID();
const scopeKey=scope=>{if(typeof scope!=='string'||scope.split(':').length!==2||scope.split(':').some(s=>!s))throw Error('journal_scope_unverified');return PREFIX+scope+':';};
export function checkJournalPhotos(files=[]){
 const items=[...files],size=items.reduce((n,f)=>n+Number(f.size||0),0);
 if(items.length>MAX_JOURNAL_PHOTOS)throw Error('一次最多加入 20 張照片，請分批選取。');
 if(size>MAX_JOURNAL_BATCH_BYTES)throw Error('此次照片超過 100MB，請分批選取。');
 for(const f of items){
  if(!allowed.has(String(f.type).toLowerCase()))throw Error('僅支援 JPEG、PNG、WebP、HEIC、HEIF 照片。');
  if(!f.size||f.size>MAX_JOURNAL_PHOTO_BYTES)throw Error('單張照片須介於 1 byte 至 25MB。');
 }
 return size;
}
function photoEntry(file,sortOrder){
 const stamp=Number(file.lastModified||0),takenAt=Number.isFinite(stamp)&&stamp>=Date.UTC(2000,0,1)?new Date(stamp).toISOString():null;
 return {name:String(file.name||'旅行照片'),blob:file.slice(0,file.size,file.type),type:file.type,takenAt,lastModified:stamp,sortOrder,mediaId:newId(),reserveMutationId:newId(),finalizeMutationId:newId(),attempted:false};
}
const sumBytes=rows=>rows.reduce((n,r)=>n+(r.photos||[]).reduce((k,p)=>k+(p.blob?.size||0),0),0);
let serial=Promise.resolve();
async function localLock(scope,task){
 if(globalThis.navigator?.locks?.request)return navigator.locks.request('family-journal-v17:'+scope,task);
 const run=serial.catch(()=>{}).then(task);serial=run;return run;
}
export function createJournalOutbox({db=()=>globalThis.TwinDB,binding,online=()=>globalThis.navigator?.onLine!==false,onChange=()=>{}}={}){
 let processing=null;
 const list=async scope=>scope?await db().getMetaPrefix(scopeKey(scope)):[];
 const activeScope=async()=>{try{return await binding.queueScope();}catch{return '';}};
 const notify=async scope=>{if(await activeScope()!==scope)return;onChange(await list(scope),scope);};
 async function enqueue({scope,input=null,entryId=null,files=[],sortOrder=100,mutationId=null}){
  const bytes=checkJournalPhotos(files);if(!input&&!entryId)throw Error('journal_target_missing');
  if(await activeScope()!==scope)throw Error('家庭已切換，照片未儲存。');
  return localLock(scope,async()=>{
   if(await activeScope()!==scope)throw Error('家庭已切換，照片未儲存。');
   const rows=await list(scope);if(sumBytes(rows)+bytes>MAX_SCOPE_BYTES)throw Error('本機待同步照片已接近 150MB，請先連線完成同步。');
   const id=mutationId||newId(),key=scopeKey(scope)+id;
   const item={key,revision:newId(),scope,mutationId:id,entryId,input,photos:files.map((f,i)=>photoEntry(f,sortOrder+i*100)),createdAt:new Date().toISOString(),attempted:false,lastError:''};
   if(!await db().compareJournalMeta(key,null,item))throw Error('這筆日誌已在待同步清單，請勿重複送出。');
   try{onChange(await list(scope),scope);}catch{}return item;
  });
 }
 async function replace(row,patch){
  const next={...row,...patch,revision:newId()};
  if(!await db().compareJournalMeta(row.key,row.revision,next))return null;
  return next;
 }
 async function flushOne(start,scope){
  let row=await db().get('meta',start.key);if(!row||row.scope!==scope)return {status:'stale'};
  const same=async()=>online()&&await activeScope()===scope;
  if(!await same())return {status:'pending'};
  let entryId=row.entryId;
  try{
   if(!entryId){
    // An offline trip may already have been converted on another device.
    // Do not generate a different journal for that trip or overwrite it.
    if(!row.attempted&&row.input?.tripRef){
      const existing=await binding.listEntries({tripRef:row.input.tripRef,includeArchived:false,limit:2});
      if(existing.length){await replace(row,{lastError:'這趟已有雲端日誌；請開啟原日誌確認內容，再決定是否移除這份本機草稿。'});return {status:'pending',entryId:null};}
    }
    if(!await same())return {status:'pending'};
    // Persist attempt before network; retry with the same operation ID even
    // if the create response or subsequent local write was interrupted.
    row=await replace(row,{attempted:true,lastError:''});if(!row)return {status:'stale'};
    const r=await binding.createEntry(row.input,{mutationId:row.mutationId,expectedWorkspaceId:scope.split(':').at(-1),expectedScope:scope});
    if(!r?.ok||!r.targetId)throw Error('日誌尚未確認儲存。');
    entryId=r.targetId;
    row=await replace(row,{entryId,lastError:''});if(!row)return {status:'stale'};
   }
   while(row.photos.length){
    if(!await same())return {status:'pending',entryId};
    const p=row.photos[0];
    row=await replace(row,{photos:[{...p,attempted:true},...row.photos.slice(1)],lastError:''});if(!row)return {status:'stale'};
    const file=new File([p.blob],p.name,{type:p.type,lastModified:p.lastModified||0});
    const result=await binding.uploadPhoto(entryId,file,{mediaId:p.mediaId,reserveMutationId:p.reserveMutationId,finalizeMutationId:p.finalizeMutationId,takenAt:p.takenAt,sortOrder:p.sortOrder,expectedScope:scope});
    if(!['applied','replayed'].includes(result?.result?.status))throw Error('照片尚未確認上傳。');
    row=await replace(row,{photos:row.photos.slice(1),lastError:''});if(!row)return {status:'stale'};
   }
   if(await db().compareJournalMeta(row.key,row.revision,null))return {status:'complete',entryId};
   return {status:'stale',entryId};
  }catch(err){
   // Keep bytes, exact key and remaining queue. No automatic deletion or
   // force-overwrite of existing cloud media.
   if(row)await replace(row,{lastError:err?.category==='access'?'家庭或權限已變更，暫停同步。':'尚未完成同步，保留於本機；可稍後重試。'}).catch(()=>{});
   return {status:'pending',entryId};
  }
 }
 async function flush(){
  if(processing)return processing;
  processing=(async()=>{
   const scope=await activeScope();if(!scope||!online())return {scope,pending:scope?(await list(scope)).length:0,completed:[]};
   return localLock(scope,async()=>{
    if(await activeScope()!==scope)return {scope,pending:0,completed:[]};
    const rows=await list(scope),completed=[],results=[];
    for(const r of rows){if(!online()||await activeScope()!==scope)break;const out=await flushOne(r,scope);results.push({...out,key:r.key});if(out.status==='complete')completed.push(out.entryId);}
    const remaining=await list(scope);
    if(await activeScope()===scope)try{onChange(remaining,scope);}catch{}
    return {scope,pending:remaining.length,completed,results};
   });
  })().finally(()=>{processing=null;});
  return processing;
 }
 async function removeUnattempted(scope,key){
  return localLock(scope,async()=>{if(await activeScope()!==scope)return false;const row=await db().get('meta',key);if(!row||row.scope!==scope||row.attempted||row.photos.some(p=>p.attempted))return false;const ok=await db().compareJournalMeta(key,row.revision,null);try{await notify(scope);}catch{}return ok;});
 }
 return Object.freeze({list,activeScope,enqueue,flush,removeUnattempted});
}

import journalBinding from './journal-browser.mjs';
export const journalOutbox=createJournalOutbox({binding:journalBinding,onChange:(rows,scope)=>{
 globalThis.window?.dispatchEvent(new CustomEvent('journal-pending-changed',{detail:{scope,count:rows.length}}));
}});
