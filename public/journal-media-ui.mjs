import journalBinding from './journal-browser.mjs';
import {journalOutbox,checkJournalPhotos} from './journal-pending.mjs';
import journalShell from './journal-shell.mjs';

const state={entryId:null,media:[],urls:new Map(),loading:false,message:'',messageType:'',seq:0,scope:'',files:[],manage:false,busy:false,pending:0};
const ACCEPTED=new Set(['image/jpeg','image/png','image/webp','image/heic','image/heif']);
const MAX_BYTES=25*1024*1024;

function esc(v=''){return String(v).replace(/[&<>'\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','\"':'&quot;'}[c]));}
function fmtTaken(v){if(!v)return '';const d=new Date(v);return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(d);}
export function safeTakenAt(file){const n=Number(file?.lastModified||0);if(!Number.isFinite(n)||n<Date.UTC(2000,0,1))return null;const d=new Date(n);return Number.isNaN(d.getTime())?null:d.toISOString();}
export function visibleMedia(items=[],showHidden=false){return (Array.isArray(items)?items:[]).filter(m=>m?.upload_state==='ready'&&(showHidden||!m?.deleted_at)).sort((a,b)=>(Number(a.sort_order)||0)-(Number(b.sort_order)||0)||String(a.created_at||'').localeCompare(String(b.created_at||'')));}
export function pendingMediaCount(items=[]){return (Array.isArray(items)?items:[]).filter(m=>m?.upload_state==='pending'&&!m?.deleted_at).length;}
export function validatePhotoFile(file){if(!file)return {ok:false,reason:'沒有選到照片'};const type=String(file.type||'').toLowerCase();if(!ACCEPTED.has(type))return {ok:false,reason:'僅支援 JPEG、PNG、WebP、HEIC、HEIF'};if(Number(file.size||0)<=0)return {ok:false,reason:'照片檔案是空的'};if(Number(file.size)>MAX_BYTES)return {ok:false,reason:'單張照片不可超過 25MB'};return {ok:true,type};}

function clearFiles(){for(const f of state.files)URL.revokeObjectURL(f.url);state.files=[];}
function resetAlbum(){state.seq++;clearFiles();Object.assign(state,{entryId:null,scope:'',media:[],urls:new Map(),loading:false,manage:false,pending:0,message:'',messageType:''});}
function section(){return document.getElementById('journalMediaSection');}
function selectedEntryId(){return String(journalShell.snapshot().selectedEntryId||section()?.dataset?.entryId||'');}
function statusMessage(text,type=''){state.message=String(text||'');state.messageType=type;renderSection();}
async function status(){try{await journalBinding.init();return await journalBinding.getStatus();}catch(err){return {configured:false,authenticated:false,originMatch:false,error:err?.message||String(err)};}}
async function hydrateUrls(items,token){const next=new Map();for(let i=0;i<items.length;i+=4){if(token!==state.seq)return;await Promise.all(items.slice(i,i+4).map(async m=>{try{next.set(m.id,await journalBinding.mediaSignedUrl(m.storage_path,900));}catch(_){next.set(m.id,'');}}));}if(token===state.seq)state.urls=next;}
async function loadAlbum(entryId=selectedEntryId()){
 if(!entryId)return;
 if(state.entryId!==entryId){resetAlbum();state.entryId=entryId;}
 const token=++state.seq;state.loading=true;renderSection();
 try{
  const s=await status(),scope=await journalOutbox.activeScope();if(token!==state.seq)return;
  if(!s.originMatch||!s.authenticated||!scope){state.media=[];state.urls=new Map();state.scope='';return;}
  if(state.scope&&state.scope!==scope){clearFiles();state.media=[];state.urls=new Map();state.manage=false;}
  state.scope=scope;
  state.pending=(await journalOutbox.list(scope)).filter(r=>r.entryId===entryId).reduce((n,r)=>n+r.photos.length,0);
  if(!navigator.onLine)return;
  const detail=await journalBinding.getEntry(entryId,{includeRevisions:false});
  if(token!==state.seq||await journalOutbox.activeScope()!==scope)return;
  state.media=Array.isArray(detail?.media)?detail.media:[];
  await hydrateUrls(visibleMedia(state.media,false),token);
  if(await journalOutbox.activeScope()!==scope&&token===state.seq){resetAlbum();return;}
 }catch(err){if(token===state.seq){state.message='目前無法讀取雲端照片，已暫存的照片不會遺失。';state.messageType='error';}}
 finally{if(token===state.seq){state.loading=false;renderSection();}}
}
export function mediaDateGroups(items=[]){
 const groups=new Map();
 for(const m of visibleMedia(items)){
   const d=m.taken_at?new Date(m.taken_at):null;
   const key=d&&!Number.isNaN(d.getTime())?new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(d):'';
   if(!groups.has(key))groups.set(key,[]);groups.get(key).push(m);
 }
 return [...groups.entries()].sort((a,b)=>a[0]&&b[0]?a[0].localeCompare(b[0]):a[0]?-1:b[0]?1:0);
}
function albumCards(readOnly=false){
 const items=visibleMedia(state.media,false);
 if(!items.length)return '<div class="journal-media-empty">目前還沒有照片。</div>';
 const groups=mediaDateGroups(items);
 return groups.map(([date,group])=>'<section class="journal-photo-day"><h5>'+esc(date?date.replaceAll('-','/')+' · 照片日期':'日期未記錄')+' <small>'+group.length+' 張</small></h5><div class="journal-media-grid">'+group.map(m=>{
   const url=state.urls.get(m.id)||'';
   return '<article class="journal-media-card" data-media-id="'+esc(m.id)+'"><div class="journal-media-photo">'+
    (url?'<button class="journal-photo-open" type="button" data-media-view="'+esc(m.id)+'" aria-label="放大旅遊照片"><img src="'+esc(url)+'" alt="旅遊日誌照片" loading="lazy"></button>':'<div class="journal-media-no-preview">照片預覽暫時不可用</div>')+
    '</div>'+(readOnly?'':'<div class="journal-media-actions"><button type="button" class="journal-danger" data-media-delete="'+esc(m.id)+'" data-version="'+(Number(m.version)||1)+'">刪除照片</button></div>')+'</article>';
 }).join('')+'</div></section>').join('');
}
function renderCover(){
 const el=document.getElementById('journalCoverPhoto');
 if(!el)return;
 const item=!state.loading&&el.dataset.entryId===state.entryId?visibleMedia(state.media).find(x=>state.urls.get(x.id)):null;
 el.hidden=!item;
 el.innerHTML=item?'<button type="button" class="journal-photo-open journal-cover-open" data-media-view="'+esc(item.id)+'" aria-label="放大日誌封面"><img alt="旅遊日誌封面照片" src="'+esc(state.urls.get(item.id))+'"></button>':'';
}
function openPhoto(id){
 const url=state.urls.get(id);if(!url||!visibleMedia(state.media).some(m=>m.id===id))return;
 const dialog=document.createElement('dialog');dialog.className='journal-photo-dialog';dialog.setAttribute('aria-label','旅行照片');
 dialog.innerHTML='<button type="button" class="journal-secondary" data-photo-close>關閉 ✕</button><img alt="旅遊日誌照片" src="'+esc(url)+'">';
 document.body.append(dialog);dialog.querySelector('[data-photo-close]').addEventListener('click',()=>dialog.close());dialog.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopPropagation();});dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
}
function renderSection(){
  renderCover();const el=section();if(!el||el.dataset.entryId!==state.entryId)return;
  const readOnly=el.dataset.readOnly==='true'&&!state.manage;
  const count=visibleMedia(state.media,false).length;
  const previews=state.files.length?'<div class="journal-queued-previews">'+state.files.map((x,i)=>'<article><img alt="預覽照片 '+(i+1)+'" src="'+esc(x.url)+'"><button type="button" data-media-remove-file="'+i+'" aria-label="移除照片 '+(i+1)+'">×</button><small>'+esc(x.file.name)+'</small></article>').join('')+'</div>':'';
  el.innerHTML='<div class="journal-media-head"><div><h4>旅行相簿</h4><small>'+count+' 張 · 依照片日期整理</small></div>'+(el.dataset.readOnly==='true'?'<button type="button" class="journal-secondary" data-media-manage>'+ (state.manage?'完成管理':'＋ 管理／加入照片')+'</button>':'')+'</div>'+
    (state.message?'<div class="journal-media-message '+esc(state.messageType)+'">'+esc(state.message)+'</div>':'')+
    (state.pending?'<div class="journal-media-message good">'+state.pending+' 張照片已在本機待同步，連線後續傳。</div>':'')+
    (readOnly?'':'<div class="journal-media-upload"><label class="journal-photo-select">選取照片（可多選）<input type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*" multiple data-journal-media-files '+(state.busy?'disabled':'')+'></label>'+previews+'<button type="button" class="journal-primary" data-journal-media-upload '+(state.busy||!state.files.length?'disabled':'')+'>'+(state.busy?'儲存中…':'加入 '+state.files.length+' 張照片')+'</button></div>')+
    (state.loading?'<div class="journal-media-empty">正在處理照片…</div>':albumCards(readOnly));
}
function syncFromRender(detail={}){if(!detail.open||!detail.selectedEntryId){resetAlbum();return;}const id=String(detail.selectedEntryId);if(id!==state.entryId){loadAlbum(id).catch(()=>{});}else renderSection();}
function selectFiles(input){if(state.busy)return;const files=[...(input.files||[])];try{checkJournalPhotos([...state.files.map(x=>x.file),...files]);}catch(err){input.value='';return statusMessage(err.message,'error');}for(const file of files)state.files.push({file,url:URL.createObjectURL(file)});input.value='';state.message='';renderSection();}
async function uploadSelected(){
 const id=selectedEntryId(),files=state.files.map(x=>x.file);if(state.busy||!id||!files.length)return;
 const s=await status();if(!s.originMatch)return statusMessage('Preview 安全模式只驗收相簿介面，不會上傳正式照片。','error');
 const scope=await journalOutbox.activeScope();if(!s.authenticated||!scope||state.scope!==scope)return statusMessage('請先在原家庭帳號登入，所選照片仍在這裡。','error');
 state.busy=true;renderSection();
 try{
  const jobs=await journalOutbox.list(scope),order=Math.max(0,...state.media.map(m=>Number(m.sort_order)||0),...jobs.filter(r=>r.entryId===id).flatMap(r=>r.photos.map(p=>p.sortOrder)))+100;
  const row=await journalOutbox.enqueue({scope,entryId:id,files,sortOrder:order});clearFiles();
  if(navigator.onLine)await journalOutbox.flush();
  if(state.entryId!==id||await journalOutbox.activeScope()!==scope)return;
  const left=(await journalOutbox.list(scope)).find(r=>r.key===row.key);
  state.message=left?'照片已儲存在本機，尚有 '+left.photos.length+' 張待同步。':'已加入 '+files.length+' 張照片。';state.messageType='good';
 }catch(err){if(state.entryId===id){state.message=err?.message||'照片暫存失敗，請重試。';state.messageType='error';}}
 finally{state.busy=false;if(state.entryId===id)await loadAlbum(id);}
}
async function deleteMedia(button){
  const id=selectedEntryId(),mediaId=String(button.dataset.mediaDelete||''),version=Number(button.dataset.version);
  if(!id||!mediaId)return;
  const s=await status(),scope=await journalOutbox.activeScope();
  if(!s.originMatch||!scope||state.scope!==scope)return statusMessage('Preview 安全模式不修改正式照片。','error');
  if(!confirm('刪除這張照片？'))return;
  state.loading=true;renderSection();
  try{
    const r=await journalBinding.archiveMedia(id,mediaId,version,{expectedScope:scope});
    if(r?.status==='conflict')statusMessage('照片已被更新，請重新確認。','error');
    else statusMessage('照片已刪除。','good');
  }catch(err){statusMessage(err?.message||'刪除照片失敗。','error');}
  finally{state.loading=false;await loadAlbum(id);}
}
function mount(){
 journalShell.on('rendered',syncFromRender);
 document.addEventListener('change',ev=>{if(ev.target.matches?.('[data-journal-media-files]'))selectFiles(ev.target);});
 document.addEventListener('click',ev=>{
  const t=ev.target.closest?.('[data-journal-media-upload],[data-media-delete],[data-media-view],[data-media-manage],[data-media-remove-file]');
  if(t?.matches('[data-media-view]')){openPhoto(t.dataset.mediaView);return;}
  if(!t||!section())return;
  if(t.matches('[data-media-manage]')){if(state.manage&&state.files.length&&!confirm('捨棄尚未儲存的所選照片？'))return;if(state.manage)clearFiles();state.manage=!state.manage;renderSection();return;}
  if(section().dataset.readOnly==='true'&&!state.manage)return;
  if(t.matches('[data-media-remove-file]')){const f=state.files.splice(Number(t.dataset.mediaRemoveFile),1)[0];if(f)URL.revokeObjectURL(f.url);renderSection();}
  else if(t.matches('[data-journal-media-upload]'))uploadSelected().catch(err=>statusMessage(err?.message||'照片上傳失敗。','error'));
  else if(t.dataset.mediaDelete)deleteMedia(t).catch(()=>{});
 });
 window.addEventListener('journal-pending-changed',async ev=>{if(state.entryId&&state.scope===ev.detail.scope&&!state.busy)await loadAlbum(state.entryId);});
 window.addEventListener('journal-scope-changed',()=>{resetAlbum();renderCover();const el=section();if(el)el.innerHTML='';});
 syncFromRender(journalShell.snapshot());
}
if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();}
