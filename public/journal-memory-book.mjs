import binding from './journal-browser.mjs';
import shell from './journal-shell.mjs';
import {sourceRange,buildSourceArchive,SOURCE_LIMIT_MOBILE,SOURCE_LIMIT_DESKTOP} from './journal-source-export.mjs';
import {bookEntries,bookStats,normalizePhotos,makeBookDraft,draftForSave,selectedEntries,moveItem,planBookPages,renderBookPage,assembleBookPdf} from './journal-memory-book-core.mjs';
const state={open:false,epoch:0,scope:'',year:new Date().getFullYear(),draft:null,working:false,progress:'',error:'',pendingCount:0,pages:[],page:0,preview:'',thumbs:new Map(),expanded:new Set(),sourceFrom:'',sourceTo:''};
let controller=null;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const q=x=>document.querySelector(x);
const root=()=>document.getElementById('familyMemoryBook');
const scopeKey=()=>`familyBookDraftV20:${state.scope}:${state.year}`;
function active(epoch){if(!state.open||state.epoch!==epoch)throw Error('book_cancelled');}
async function verifiedScope(){
 await binding.init();
 const st=await binding.getStatus();
 if(!st?.authenticated||!st?.originMatch)throw Error('book_signin');
 const scope=await binding.queueScope();
 if(!scope||!scope.includes(':'))throw Error('book_scope');
 const wid=scope.slice(scope.lastIndexOf(':')+1);
 const family=await window.TwinCloudSync?.listWorkspaces?.();
 if(!Array.isArray(family)||!family.some(w=>String(w.id)===wid))throw Error('book_scope');
 return scope;
}
async function checkScope(epoch){active(epoch);const next=await verifiedScope();active(epoch);if(next!==state.scope)throw Error('book_scope');}
function message(err){
 const s=String(err?.message||err);
 if(s.includes('book_signin'))return '請先用自己的 Google 帳號登入家庭雲端。';
 if(s.includes('book_scope'))return '家庭空間已變更或權限不足，已停止讀取，請重新開啟。';
 if(s.includes('source_range'))return '請在選定年份內指定起訖日期，開始日期不能晚於結束日期。';
 if(s.includes('source_pending'))return '仍有日誌或照片待同步／尚未可用。請先完成同步，再匯出完整素材包。未產生不完整檔案。';
 if(s.includes('source_changed'))return '整理期間日誌有變動，為確保完整請重新匯出。';
 if(s.includes('source_empty'))return '這段期間還沒有已同步的旅遊日誌。';
 if(s.includes('source_limit'))return '素材量太大，未產生不完整檔案。請在電腦操作，或展開「按日期分批匯出」，切成較短期間。';
 if(s.includes('source_photo'))return '有照片未能完整下載。請確認網路後重試；不會產生缺漏的素材包。';
 if(s.includes('book_no_entries'))return '先挑選至少一篇日誌。';
 if(s.includes('book_page_limit'))return '這份回憶錄超過 160 頁。請減少篇數或照片，再分冊輸出。';
 if(s.includes('book_limit'))return '資料量超過這次可以完整讀取的上限。請縮小月份範圍或分冊，不會製作不完整的回憶錄。';
 if(s.includes('book_photo_failed'))return '有照片未能讀取或格式不支援。請重新下載，或取消選取該照片再試，原照片不會被刪除。';
 return '暫時無法完成，原日誌與照片未被修改。請確認網路後重試。';
}
function clearPreview(){if(state.preview)URL.revokeObjectURL(state.preview);state.preview='';state.pages=[];state.page=0;}
function clearThumbs(){for(const u of state.thumbs.values())URL.revokeObjectURL(u);state.thumbs.clear();}
function close(){
 controller?.abort();state.epoch++;state.open=false;state.working=false;state.scope='';state.draft=null;state.error='';state.progress='';state.pendingCount=0;state.sourceFrom='';state.sourceTo='';state.expanded.clear();clearPreview();clearThumbs();
 const el=root();if(el){el.hidden=true;el.replaceChildren();}const j=q('#journalOverlay');if(j)j.inert=false;
}
function update(busy,text='',error=''){if(error.includes('家庭空間已變更或權限不足')){state.draft=null;clearPreview();clearThumbs();state.scope='';}state.working=busy;state.progress=text;state.error=error;render();}
function dialog(){
 let el=root();if(!el){el=document.createElement('div');el.id='familyMemoryBook';el.className='book-overlay';el.hidden=true;document.body.append(el);}return el;
}
function photoRow(entry,p){
 const checked=entry.photoIds.includes(p.id);
 const res=p.width&&p.height? p.width+' × '+p.height:'原圖尺寸未提供';
 const url=state.thumbs.get(p.id)||'';
 return `<article class="book-photo-row"><label class="book-check"><input type="checkbox" data-book-field="photo" data-entry="${esc(entry.id)}" data-photo="${esc(p.id)}" ${checked?'checked':''}>選入相冊</label>
 ${url?`<img src="${esc(url)}" alt="日誌原照片預覽" loading="lazy">`:'<div class="book-photo-placeholder">📷</div>'}
 <div class="book-photo-info"><small>${esc(p.date||entry.date)} · ${esc(res)}</small><label>相片說明<input data-book-field="caption" data-entry="${esc(entry.id)}" data-photo="${esc(p.id)}" value="${esc(entry.captions[p.id]||'')}" maxlength="500"></label></div>
 ${checked?`<div class="book-order"><button data-book-action="photo-up" data-entry="${esc(entry.id)}" data-photo="${esc(p.id)}" aria-label="照片往前移">↑</button><button data-book-action="photo-down" data-entry="${esc(entry.id)}" data-photo="${esc(p.id)}" aria-label="照片往後移">↓</button></div>`:''}</article>`;
}
function entryHtml(e){
 const ordered=[...e.photoIds.map(id=>e.photos.find(p=>p.id===id)).filter(Boolean),...e.photos.filter(p=>!e.photoIds.includes(p.id))];
 return `<article class="book-entry"><header><label class="book-check"><input type="checkbox" data-book-field="included" data-entry="${esc(e.id)}" ${e.included?'checked':''}>納入</label><strong>${esc(e.date)}</strong><span>${e.photoIds.length} 張選取</span><div class="book-order"><button data-book-action="entry-up" data-entry="${esc(e.id)}" aria-label="日誌往前移">↑</button><button data-book-action="entry-down" data-entry="${esc(e.id)}" aria-label="日誌往後移">↓</button></div></header>
 <label>相冊標題<input data-book-field="entry-title" data-entry="${esc(e.id)}" value="${esc(e.bookTitle)}" maxlength="120"></label>
 <details ${state.expanded.has(e.id)?'open':''} data-book-details="${esc(e.id)}"><summary>編輯旅遊文字與照片（${e.photos.length} 張）</summary>
 <label>回憶文字<textarea data-book-field="entry-note" data-entry="${esc(e.id)}" rows="5">${esc(e.bookNote)}</textarea></label>
 ${e.places.length?`<div class="book-places">足跡：${esc(e.places.join('、'))}</div>`:''}
 ${e.photos.length?`<button type="button" class="book-btn" data-book-action="thumbs" data-entry="${esc(e.id)}">顯示照片縮圖</button><div class="book-photo-list">${ordered.map(p=>photoRow(e,p)).join('')}</div>`:'<p class="book-muted">這篇目前沒有可用相片。</p>'}
 </details></article>`;
}
function render(){
 const el=dialog();if(!state.open){el.hidden=true;return;}
 const old=el.querySelector('.book-scroll')?.scrollTop||0,oldRight=el.querySelector('.book-preview-scroll')?.scrollTop||0;
 const d=state.draft,entries=d?selectedEntries(d):[],stats=d?bookStats(entries,d.year):null,all=entries.flatMap(e=>e.selectedPhotos.map(p=>({...p,title:e.title,date:e.date}))),busy=state.working;
 el.hidden=false;el.innerHTML=`<section class="book-panel" role="dialog" aria-modal="true" aria-labelledby="bookTitle">
 <header class="book-head"><div><small>家庭記憶工作室</small><h2 id="bookTitle">年度家庭回憶錄</h2></div><button type="button" class="book-close" data-book-action="close" aria-label="關閉回憶錄">×</button></header>
 <div class="book-scroll"><div class="book-intro"><h3>把雙寶的旅程，留成一本書</h3><p>依真實日誌、足跡與照片整理。可修改回憶錄內容，原日誌不會被改寫。</p>
 <div class="book-year"><label>年份<input data-book-year type="number" min="2000" max="2100" value="${state.year}"></label><button type="button" class="book-primary" data-book-action="load" ${busy?'disabled':''}>載入年度日誌</button></div></div>
 <section class="book-source-card" aria-label="年度回憶錄素材包">
 <div><small>珍藏版 · 交給 AI 設計</small><h3>匯出年度回憶素材</h3><p>一次打包這一年的已同步日誌、原存照片與照片說明，不裁切、不重新壓縮。交給 ChatGPT 製作精緻圖文相冊。</p></div>
 <details class="book-source-period" ${state.sourceFrom||state.sourceTo?'open':''}><summary>按日期分批匯出（照片多時使用）</summary><div class="book-source-dates"><label>從<input type="date" data-source-from min="${state.year}-01-01" max="${state.year}-12-31" value="${esc(state.sourceFrom)}"></label><label>至<input type="date" data-source-to min="${state.year}-01-01" max="${state.year}-12-31" value="${esc(state.sourceTo)}"></label></div><p class="book-muted">留空即匯出整年，按日誌起始日篩選。跨日旅程完整保留。建議大量照片在電腦操作。</p></details>
 <button type="button" class="book-primary book-source-download" data-book-action="source-export" ${busy?'disabled':''}>↓ 下載年度素材包（ZIP）</button><p class="book-source-note">僅下載到這台裝置，不會自動傳給 AI。原日誌與照片不變。</p>
 </section>
 <div class="book-status" role="status">${state.error?`<p class="book-error">${esc(state.error)}</p>`:esc(state.progress)}</div>
 ${d?`<p class="book-muted">僅列已同步完成的日誌與可用照片。未同步、上傳中或已移除的照片不會列入。 ${state.pendingCount?'本裝置尚有 '+state.pendingCount+' 筆日誌或照片待同步，建議先完成同步再製作。':''}</p><div class="book-stats"><div><b>${stats.entries}</b><span>篇日誌</span></div><div><b>${stats.days}</b><span>紀錄日</span></div><div><b>${stats.places}</b><span>足跡</span></div><div><b>${all.length}</b><span>張選照</span></div></div><div class="book-edit-layout"><section class="book-config">
 <h3>封面與內容</h3><label>書名<input maxlength="120" data-book-field="title" value="${esc(d.title)}"></label><label>副標題<input maxlength="120" data-book-field="subtitle" value="${esc(d.subtitle)}"></label>
 <label>封面照片<select data-book-field="cover"><option value="">文字封面</option>${all.map(p=>`<option value="${esc(p.id)}" ${d.coverPhotoId===p.id?'selected':''}>${esc(p.date+' · '+p.title+(p.caption?' · '+p.caption.slice(0,30):''))}</option>`).join('')}</select></label>
 <p class="book-muted">預設按日誌日期排列，可個別勾選、修改書中文字和照片順序。</p>
 <div class="book-actions"><button type="button" class="book-btn" data-book-action="save" ${busy?'disabled':''}>儲存本機草稿</button><button type="button" class="book-btn" data-book-action="preview" ${busy?'disabled':''}>預覽成品</button></div>
 <div class="book-entry-list">${d.entries.length?d.entries.map(entryHtml).join(''):'<p class="book-muted">這一年還沒有日誌，之後累積後再來製作。</p>'}</div></section>
 <aside class="book-preview-scroll"><h3>相冊預覽</h3><p class="book-muted">A4 直式、300 dpi 影像型 PDF。不含裁切出血；送印前請與相片書廠商確認尺寸與格式。</p>
 ${state.preview?`<img src="${esc(state.preview)}" class="book-preview-page" alt="回憶錄第 ${state.page+1} 頁預覽"><div class="book-page-nav"><button data-book-action="prev" ${state.page===0||busy?'disabled':''}>‹ 上一頁</button><span>${state.page+1} / ${state.pages.length}</span><button data-book-action="next" ${state.page>=state.pages.length-1||busy?'disabled':''}>下一頁 ›</button></div>`:'<div class="book-preview-placeholder">📖<p>選好日誌與相片後，按「預覽成品」。</p></div>'}
 <button class="book-primary" data-book-action="export" ${busy||!stats.entries?'disabled':''}>下載印刷用 PDF</button><p class="book-muted">原始照片畫質會影響成品。匯出僅在裝置上完成，不會傳給廠商。多頁相冊建議用電腦製作。</p></aside></div>`:'<div class="book-preview-placeholder">📚<p>選年份，即可整理已儲存的家庭旅遊日誌。</p></div>'}
 </div></section>`;
 if(busy)for(const c of el.querySelectorAll('input, select, textarea, button'))if(c.dataset.bookAction!=='close')c.disabled=true;
 el.querySelector('.book-scroll').scrollTop=old;const right=el.querySelector('.book-preview-scroll');if(right)right.scrollTop=oldRight;
}
async function rangeEntries(year,month,epoch){
 const start=`${year}-${String(month).padStart(2,'0')}-01`,last=new Date(Date.UTC(year,month,0)).getUTCDate();
 const end=`${year}-${String(month).padStart(2,'0')}-${String(last).padStart(2,'0')}`;
 const rows=await binding.listEntries({from:start,to:end,includeArchived:false,limit:500});active(epoch);
 if(!Array.isArray(rows))throw Error('book_scope');
 if(rows.length<500)return rows;
 const out=[];for(let d=1;d<=last;d++){const date=`${year}-${String(month).padStart(2,'0')}-${String(d).padStart(2,'0')}`;const part=await binding.listEntries({from:date,to:date,includeArchived:false,limit:500});active(epoch);if(part.length>=500)throw Error('book_limit');out.push(...part);}return out;
}
async function fetchMedia(ids,epoch){
 if(!ids.length)return [];
 let rows=await binding.listMediaForEntries(ids,{limit:500});active(epoch);if(!Array.isArray(rows))throw Error('book_scope');
 if(rows.length<500)return rows;
 if(ids.length>1){const mid=Math.floor(ids.length/2);return [...await fetchMedia(ids.slice(0,mid),epoch),...await fetchMedia(ids.slice(mid),epoch)];}
 const detail=await binding.getEntry(ids[0],{includeArchived:false});active(epoch);if(!detail?.entry||detail.entry.deleted_at)throw Error('book_scope');const m=detail.media||[];if(m.length>=1000)throw Error('book_limit');return m;
}
async function load(){
 const year=Number(q('[data-book-year]')?.value||state.year);if(!Number.isInteger(year)||year<2000||year>2100){state.error='請選 2000–2100 的年份。';return render();}
 if(state.year!==year){state.sourceFrom="";state.sourceTo="";}state.year=year;const epoch=++state.epoch;controller?.abort();controller=new AbortController();
 state.draft=null;state.expanded.clear();clearPreview();clearThumbs();update(true,'正在確認家庭身分…');
 try{
  state.scope=await verifiedScope();active(epoch);
  state.pendingCount=(await TwinDB.getMetaPrefix?.('journalV17Pending:'+state.scope+':')||[]).length;active(epoch);
  const rows=[];for(let m=1;m<=12;m++){state.progress=`整理 ${m}/12 個月份…`;render();rows.push(...await rangeEntries(year,m,epoch));if(rows.length>1000)throw Error('book_limit');}
  const entries=bookEntries(rows,year);const media=[];
  for(let i=0;i<entries.length;i+=25){state.progress='讀取相簿清單（不下載原照片）…';render();media.push(...await fetchMedia(entries.slice(i,i+25).map(e=>e.id),epoch));}
  await checkScope(epoch);
  const photos={};for(const e of entries)photos[e.id]=normalizePhotos(media,e.id);
  const old=(await TwinDB.get('meta',scopeKey()))?.value||{};active(epoch);
  state.draft=makeBookDraft(entries,photos,year,old);
  update(false,entries.length?'年度日誌已整理，可挑選與編輯。':'這一年尚無可匯出的日誌。');
 }catch(err){if(state.open&&epoch===state.epoch){state.draft=null;update(false,'',message(err));}}
}
async function save(){const epoch=state.epoch;if(!state.draft)return;update(true,'儲存草稿…');try{await checkScope(epoch);await TwinDB.put('meta',{key:scopeKey(),value:draftForSave(state.draft),savedAt:new Date().toISOString()});active(epoch);update(false,'草稿已存於這台裝置，原日誌不變。');}catch(err){if(state.open&&epoch===state.epoch)update(false,'',message(err));}}
async function blobForPhoto(photo,epoch){
 active(epoch);const url=await binding.mediaSignedUrl(photo.path,300);active(epoch);
 if(typeof url!=='string'||!/^https:\/\//.test(url))throw Error('book_photo_failed');
 const result=await fetch(url,{signal:controller?.signal,credentials:'omit',cache:'no-store'});if(!result.ok)throw Error('book_photo_failed');
 const raw=await result.blob();active(epoch);return raw;
}
async function imageForPhoto(photo,epoch){
 try{const b=await blobForPhoto(photo,epoch);let img;if(typeof createImageBitmap==='function'){img=await createImageBitmap(b);try{active(epoch);}catch(e){img.close();throw e;}return img;}
  const u=URL.createObjectURL(b);try{img=new Image();img.src=u;await img.decode();active(epoch);return img;}finally{URL.revokeObjectURL(u);}
 }catch(err){if(String(err?.message).includes('book_cancelled'))throw err;throw Error('book_photo_failed');}
}
async function thumbs(e){
 const epoch=state.epoch;state.expanded.add(e.id);update(true,'載入照片縮圖…');
 try{await checkScope(epoch);for(const photo of e.photos.slice(0,24)){if(state.thumbs.has(photo.id))continue;const source=await imageForPhoto(photo,epoch);const c=document.createElement('canvas');c.width=320;c.height=240;const ctx=c.getContext('2d');ctx.fillStyle='#eef3ee';ctx.fillRect(0,0,320,240);const iw=source.width||source.naturalWidth,ih=source.height||source.naturalHeight,s=Math.min(320/iw,240/ih);ctx.drawImage(source,(320-iw*s)/2,(240-ih*s)/2,iw*s,ih*s);source.close?.();const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.8));active(epoch);state.thumbs.set(photo.id,URL.createObjectURL(blob));c.width=c.height=1;}update(false,e.photos.length>24?'先顯示前 24 張縮圖，全部照片仍可依日期與說明選取。':'縮圖已顯示。');}
 catch(err){if(state.open&&state.epoch===epoch)update(false,'',message(err));}
}
async function preview(page=0){
 const epoch=state.epoch;update(true,'正在編排印刷頁面…');
 try{await checkScope(epoch);const c=document.createElement('canvas');
 if(!state.pages.length)state.pages=planBookPages(state.draft,c);
 state.page=Math.max(0,Math.min(page,state.pages.length-1));
 await renderBookPage(c,state.pages[state.page],p=>imageForPhoto(p,epoch));active(epoch);
 const small=document.createElement('canvas');small.width=720;small.height=Math.round(720*c.height/c.width);small.getContext('2d').drawImage(c,0,0,small.width,small.height);c.width=c.height=1;
 const b=await new Promise(ok=>small.toBlob(ok,'image/jpeg',.92));active(epoch);
 if(state.preview)URL.revokeObjectURL(state.preview);state.preview=URL.createObjectURL(b);update(false,'預覽已更新。');
 }catch(err){if(state.open&&state.epoch===epoch)update(false,'',message(err));}
}
async function exportPdf(){
 const epoch=state.epoch;update(true,'準備輸出印刷 PDF…');
 try{
  await checkScope(epoch);const c=document.createElement('canvas'),pages=planBookPages(state.draft,c),jpegs=[];let bytes=0;
  for(const p of pages){active(epoch);state.progress=`製作第 ${p.number} / ${pages.length} 頁…`;render();
   await renderBookPage(c,p,x=>imageForPhoto(x,epoch));active(epoch);
   const blob=await new Promise(ok=>c.toBlob(ok,'image/jpeg',.94));if(!blob)throw Error('book_photo_failed');
   const a=new Uint8Array(await blob.arrayBuffer());jpegs.push(a);bytes+=a.length;c.width=c.height=1;
   if(bytes>130000000)throw Error('book_page_limit');
  }
  // Recheck membership/scope before creating any downloadable private book.
  await checkScope(epoch);const pdf=assembleBookPdf(jpegs),url=URL.createObjectURL(pdf);
  const a=document.createElement('a');a.href=url;a.download=`${state.year}家庭回憶錄.pdf`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  update(false,`PDF 已產生：${pages.length} 頁，請先預覽或確認廠商印刷規格。`);
 }catch(err){if(state.open&&state.epoch===epoch)update(false,'',message(err));}
}
async function localSourcePending(scope){
 const pending=await TwinDB.getMetaPrefix('journalV17Pending:'+scope+':');
 const legacy=await TwinDB.get('meta','journalJ1FQueue:'+scope);
 return (pending||[]).length+(Array.isArray(legacy?.value)?legacy.value.length:0);
}
async function exportSources(){
 let range;
 const year=Number(q('[data-book-year]')?.value||state.year);
 const from=q('[data-source-from]')?.value||'',to=q('[data-source-to]')?.value||'';
 try{range=sourceRange(year,from,to);}catch(err){state.error=message(err);render();return;}
 if(state.year!==year){state.draft=null;state.expanded.clear();clearPreview();clearThumbs();}
 state.year=year;state.sourceFrom=from;state.sourceTo=to;const epoch=++state.epoch;
 controller?.abort();controller=new AbortController();
 update(true,'正在確認家庭空間與日誌同步狀態…');
 try{
  const sourceScope=await verifiedScope();active(epoch);if(state.scope&&state.scope!==sourceScope)throw Error('book_scope');state.scope=sourceScope;
  if(await localSourcePending(state.scope))throw Error('source_pending');
  const rows=[],first=Number(range.from.slice(5,7)),last=Number(range.to.slice(5,7));
  for(let m=first;m<=last;m++){
   await checkScope(epoch);state.progress='整理 '+m+' 月的日誌…';render();
   const group=await rangeEntries(year,m,epoch);rows.push(...group.filter(r=>r.entry_date>=range.from&&r.entry_date<=range.to));
   if(rows.length>1000)throw Error('source_limit');
  }
  const entries=bookEntries(rows,year),raws=new Map(rows.map(r=>[String(r.id),r]));
  if(!entries.length)throw Error('source_empty');
  if(entries.length!==raws.size)throw Error('source_changed');
  const sources=[],media=[];
  // Read actual details to retain all ready originals, including photos
  // unselected in the PDF draft, and detect incomplete remote photo uploads.
  for(let i=0;i<entries.length;i+=4){
   await checkScope(epoch);state.progress='核對 '+Math.min(i+4,entries.length)+' / '+entries.length+' 篇日誌與照片…';render();
   const chunk=entries.slice(i,i+4),details=await Promise.all(chunk.map(e=>binding.getEntry(e.id,{includeArchived:false})));active(epoch);
   for(let k=0;k<chunk.length;k++){
    const orig=chunk[k],detail=details[k],row=detail?.entry,list=detail?.media,blocks=detail?.blocks;
    if(!row||String(row.id)!==orig.id||row.deleted_at||row.entry_date!==orig.date||Number(row.version)!==orig.version||!Array.isArray(list)||!Array.isArray(blocks))throw Error('source_changed');
    if(list.length>=1000||blocks.length>=1000)throw Error('source_limit');
    const current=list.filter(p=>!p.deleted_at);
    if(current.some(p=>p.upload_state!=='ready'||!p.storage_path||String(p.entry_id)!==orig.id))throw Error('source_pending');
    const photos=normalizePhotos(current,orig.id);
    if(photos.length!==current.length)throw Error('source_changed');
    const source=bookEntries([row],year)[0];if(!source)throw Error('source_changed');
    sources.push({...source,raw:row,photos,blocks:blocks.filter(b=>!b.deleted_at).map(b=>({type:b.block_type,sort_order:b.sort_order,content:b.content}))});
    media.push(...current);
   }
  }
  await checkScope(epoch);
  let n=0;
  const packageResult=await buildSourceArchive({range,entries:sources,media,
   limit:window.matchMedia('(max-width: 760px)').matches?SOURCE_LIMIT_MOBILE:SOURCE_LIMIT_DESKTOP,
   check:()=>active(epoch),
   progress:(current,total)=>{state.progress='下載原存照片 '+current+' / '+total+'…';render();},
   readPhoto:async(p)=>{try{if(n++%8===0)await checkScope(epoch);return await blobForPhoto(p,epoch);}catch(err){if(/book_scope|book_cancelled|book_signin/.test(String(err?.message)))throw err;throw Error('source_photo');}}
  });
  await checkScope(epoch);if(await localSourcePending(state.scope))throw Error('source_pending');active(epoch);
  const url=URL.createObjectURL(packageResult.zip),a=document.createElement('a');
  const full=range.from===year+'-01-01'&&range.to===year+'-12-31';
  a.href=url;a.download=full?year+'雙寶年度回憶素材包.zip':range.from+'至'+range.to+'雙寶回憶素材包.zip';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
  update(false,'素材包已產生：'+packageResult.manifest.journals.length+' 篇日誌、'+packageResult.manifest.photo_count+' 張原存照片。下載後即可提供給 AI 設計。');
 }catch(err){if(state.open&&state.epoch===epoch)update(false,'',message(err));}
}
function invalidate(){clearPreview();const image=q('.book-preview-page');if(image){const placeholder=document.createElement('div');placeholder.className='book-preview-placeholder';placeholder.textContent='內容已變更，請重新預覽。';image.replaceWith(placeholder);q('.book-page-nav')?.remove();}}
function updateCover(){const ids=state.draft?.entries.filter(e=>e.included).flatMap(e=>e.photoIds)||[];if(state.draft.coverPhotoId&&!ids.includes(state.draft.coverPhotoId))state.draft.coverPhotoId='';}
function onInput(ev){
 const t=ev.target,key=t.dataset.bookField,d=state.draft;if(!key||!d||state.working)return;
 const e=d.entries.find(x=>x.id===t.dataset.entry);
 if(key==='title')d.title=t.value;else if(key==='subtitle')d.subtitle=t.value;else if(key==='cover')d.coverPhotoId=t.value;
 else if(e&&key==='entry-title')e.bookTitle=t.value;else if(e&&key==='entry-note')e.bookNote=t.value;
 else if(e&&key==='caption')e.captions[t.dataset.photo]=t.value;
 else if(e&&key==='included'){e.included=t.checked;updateCover();invalidate();return render();}
 else if(e&&key==='photo'){if(t.checked&&!e.photoIds.includes(t.dataset.photo))e.photoIds.push(t.dataset.photo);if(!t.checked)e.photoIds=e.photoIds.filter(id=>id!==t.dataset.photo);state.expanded.add(e.id);updateCover();invalidate();return render();}
 invalidate();
}
function open(){close();state.open=true;controller=new AbortController();state.year=new Date().getFullYear();const j=q('#journalOverlay');if(j)j.inert=true;render();q('[data-book-year]')?.focus();}
function mountButton(){const n=q('[data-journal-new]');if(n&&!q('[data-book-open]')){const button=document.createElement('button');button.className='book-journal-button';button.type='button';button.dataset.bookOpen='1';button.textContent='📔 年度家庭回憶錄';n.after(button);}}
document.addEventListener('click',ev=>{
 if(ev.target.closest('[data-book-open]')){ev.preventDefault();open();return;}
 const t=ev.target.closest('[data-book-action]');if(!t||!state.open)return;
 const a=t.dataset.bookAction;if(a==='close'){close();return;}if(state.working)return;
 if(a==='source-export')return void exportSources();if(a==='load')return void load();if(a==='save')return void save();if(a==='preview')return void preview(0);if(a==='prev')return void preview(state.page-1);if(a==='next')return void preview(state.page+1);if(a==='export')return void exportPdf();
 const d=state.draft,e=d?.entries.find(x=>x.id===t.dataset.entry);if(!d||!e)return;
 if(a==='thumbs')return void thumbs(e);
 if(a==='entry-up'||a==='entry-down'){let i=d.entries.indexOf(e);d.entries=moveItem(d.entries,i,i+(a==='entry-up'?-1:1));}
 if(a==='photo-up'||a==='photo-down'){let i=e.photoIds.indexOf(t.dataset.photo);e.photoIds=moveItem(e.photoIds,i,i+(a==='photo-up'?-1:1));state.expanded.add(e.id);}
 invalidate();render();
});
document.addEventListener('input',ev=>{
 if(ev.target.matches('[data-book-year]')&&!state.working){
  const y=Number(ev.target.value);if(Number.isInteger(y)&&y>=2000&&y<=2100&&String(y)!==q('[data-source-from]')?.getAttribute('min')?.slice(0,4)){
   for(const el of [q('[data-source-from]'),q('[data-source-to]')]){if(el){el.value='';el.min=y+'-01-01';el.max=y+'-12-31';}}state.sourceFrom='';state.sourceTo='';
  }
 }
});
document.addEventListener('input',ev=>{if(ev.target.closest('#familyMemoryBook')&&ev.target.type!=='checkbox'&&ev.target.tagName!=='SELECT')onInput(ev);});
document.addEventListener('change',ev=>{if(ev.target.closest('#familyMemoryBook')&&(ev.target.type==='checkbox'||ev.target.tagName==='SELECT'))onInput(ev);});
document.addEventListener('toggle',ev=>{const id=ev.target.dataset?.bookDetails;if(!id)return;if(ev.target.open)state.expanded.add(id);else state.expanded.delete(id);},true);
document.addEventListener('keydown',ev=>{if(state.open&&ev.key==='Escape'){ev.preventDefault();ev.stopImmediatePropagation();close();}},true);
window.addEventListener('journal-scope-changed',close);window.addEventListener('family-workspace-switched',close);window.addEventListener('family-workspace-stale',close);
shell.on('rendered',()=>mountButton());shell.on('open',(_,s)=>{if(!s.open&&state.open)close();});
export const __test={open,close,state};
