import journalBinding from './journal-browser.mjs';
import journalShell from './journal-shell.mjs';
import {journalReadingSections,journalIntroUrl} from './journal-reader-core.mjs';
import {makeJournalComposer,composeJournal,composerFromText,newJournalStop,newJournalNote,nextJournalDay,validJournalDay} from './journal-compose-core.mjs';
import {journalOutbox,checkJournalPhotos} from './journal-pending.mjs';

const QUEUE_KEY='journalJ1FQueue';
const PLACE_PREFIX='@place:';
const state={open:false,status:null,recent:[],searchCorpus:[],searchResults:[],selected:null,pending:[],loading:false,message:'',messageType:'',searchQuery:'',draft:null,composing:false,editing:false,preview:null,composer:null,composerMode:'cards',composerMeta:null,quickFiles:[],formDirty:false,pendingJobs:[],pendingScope:'',localPendingCount:0,editConflict:false,composerScope:'',contentScope:''};

export function splitCsv(value=''){return [...new Set(String(value).split(/[，,]/).map(x=>x.trim()).filter(Boolean))].slice(0,30);}
export function todayLocal(d=new Date()){const y=d.getFullYear(),m=String(d.getMonth()+1).padStart(2,'0'),day=String(d.getDate()).padStart(2,'0');return `${y}-${m}-${day}`;}
export function entryLabel(entry={}){return String(entry.title||'').trim()||String(entry.summary||'').trim().slice(0,32)||'未命名日誌';}
export function queueRecord(input,mutationId,now=new Date().toISOString()){return {id:mutationId,mutationId,createdAt:now,input:{entryDate:String(input.entryDate||''),timezone:String(input.timezone||'Asia/Taipei'),title:input.title==null?null:String(input.title),summary:input.summary==null?null:String(input.summary),tags:Array.isArray(input.tags)?input.tags.map(String):[],participants:Array.isArray(input.participants)?input.participants.map(String):[],tripRef:input.tripRef??null}};}
export function encodePlaceTags(places=[],tags=[]){const normal=(Array.isArray(tags)?tags:[]).map(String).map(x=>x.trim()).filter(x=>x&&!x.startsWith(PLACE_PREFIX));const placeTags=(Array.isArray(places)?places:[]).map(String).map(x=>x.trim()).filter(Boolean).map(x=>`${PLACE_PREFIX}${x}`);return [...new Set([...normal,...placeTags])].slice(0,60);}
export function extractPlaces(entry={}){return [...new Set((Array.isArray(entry.tags)?entry.tags:[]).map(String).filter(x=>x.startsWith(PLACE_PREFIX)).map(x=>x.slice(PLACE_PREFIX.length).trim()).filter(Boolean))];}
export function visibleTags(tags=[]){return (Array.isArray(tags)?tags:[]).map(String).filter(x=>!x.startsWith(PLACE_PREFIX));}
export function periodBounds(kind='thisMonth',now=new Date()){const ds=d=>todayLocal(d),y=now.getFullYear(),m=now.getMonth();if(kind==='thisMonth')return {from:ds(new Date(y,m,1)),to:ds(new Date(y,m+1,0)),label:'本月'};if(kind==='lastMonth')return {from:ds(new Date(y,m-1,1)),to:ds(new Date(y,m,0)),label:'上月'};if(kind==='thisYear')return {from:ds(new Date(y,0,1)),to:ds(new Date(y,11,31)),label:'今年'};if(kind==='lastYear')return {from:ds(new Date(y-1,0,1)),to:ds(new Date(y-1,11,31)),label:'去年'};return {from:null,to:null,label:'全部'};}
export function groupHistory(entries=[]){const map=new Map();for(const e of Array.isArray(entries)?entries:[]){const key=String(e.entry_date||'').slice(0,7)||'unknown';if(!map.has(key))map.set(key,[]);map.get(key).push(e);}return [...map.entries()].map(([key,items])=>({key,items,places:[...new Set(items.flatMap(extractPlaces))]}));}
export function searchEntriesLocal(entries=[],query=''){const q=String(query||'').trim().toLocaleLowerCase('zh-TW');if(!q)return [];return (Array.isArray(entries)?entries:[]).filter(e=>{const hay=[e.entry_date,e.title,e.summary,...visibleTags(e.tags),...(Array.isArray(e.participants)?e.participants:[]),...extractPlaces(e)].filter(Boolean).join(' ').toLocaleLowerCase('zh-TW');return hay.includes(q);});}
export function normalizeTripDraft(input={}){
  const places=[...new Set((Array.isArray(input.places)?input.places:[]).map(String).map(x=>x.trim()).filter(Boolean))].slice(0,20);
  const tags=[...new Set((Array.isArray(input.tags)?input.tags:[]).map(String).map(x=>x.trim()).filter(Boolean))].slice(0,30);
  const participants=[...new Set((Array.isArray(input.participants)?input.participants:[]).map(String).map(x=>x.trim()).filter(Boolean))].slice(0,20);
  return {
    entryDate:String(input.entryDate||todayLocal()),
    title:String(input.title||'').trim(),
    summary:String(input.summary||'').trim(),
    places,tags,participants,
    tripRef:input.tripRef==null||String(input.tripRef).trim()===''?null:String(input.tripRef).trim(),
    ...(input.requiresReview?{requiresReview:true}:{})
  };
}

function esc(v=''){return String(v).replace(/[&<>'\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','\"':'&quot;'}[c]));}
function fmtDate(s=''){if(!s)return '';const d=new Date(`${s}T12:00:00`);return Number.isNaN(d.getTime())?s:new Intl.DateTimeFormat('zh-TW',{year:'numeric',month:'numeric',day:'numeric',weekday:'short'}).format(d);}
function uuid(){return globalThis.crypto?.randomUUID?.()||`j-${Date.now()}-${Math.random().toString(16).slice(2)}`;}
function isDesktop(){return globalThis.matchMedia?.('(pointer:fine)')?.matches&&globalThis.innerWidth>=900;}
function canRead(){return !!state.status?.originMatch&&!!state.status?.authenticated;}

async function queueScope(){try{return await journalBinding.queueScope();}catch{return '';}}
async function readQueue(scope=''){if(!window.TwinDB||!scope)return [];const row=await TwinDB.get('meta',QUEUE_KEY+':'+scope).catch(()=>null);return Array.isArray(row?.value)?row.value:[];}
async function writeQueue(rows,scope){if(!window.TwinDB||!scope)throw new Error('local_db_unavailable');await TwinDB.put('meta',{key:QUEUE_KEY+':'+scope,value:rows,savedAt:new Date().toISOString()});state.pending=rows;syncFab();}
async function enqueue(input,mutationId,scope){const rows=await readQueue(scope);const rec=queueRecord(input,mutationId);rows.push(rec);await writeQueue(rows,scope);return rec;}

function setMessage(text,type=''){state.message=String(text||'');state.messageType=type;render();}
function clearMessage(){state.message='';state.messageType='';}
function root(){return document.getElementById('journalOverlay');}
function syncFab(){const n=state.pending.length+state.pendingJobs.length+(state.pendingScope?0:state.localPendingCount);journalShell.setPending(n);const fab=document.getElementById('journalFab');if(!fab)return;const p=n?String(n):'';if(p){if(fab.dataset.pending!==p)fab.dataset.pending=p;}else if(fab.dataset.pending!==undefined){delete fab.dataset.pending;}}

async function refreshStatus(){try{state.status=await journalBinding.init();state.status=await journalBinding.getStatus();}catch(err){state.status={configured:false,authenticated:false,originMatch:false,error:err?.message||String(err)};}return state.status;}
async function loadRecent(){if(!canRead()){state.recent=[];return;}state.recent=await journalBinding.listEntries({limit:50,includeArchived:false});}
async function loadSearch(){if(!canRead()){state.searchCorpus=[];state.searchResults=[];return;}state.searchCorpus=await journalBinding.listEntries({includeArchived:false,limit:500});state.searchResults=searchEntriesLocal(state.searchCorpus,state.searchQuery);}
async function loadActive(){if(state.composing||state.editing)return;state.loading=true;render();try{await loadRecent();if(state.searchQuery)await loadSearch();}finally{state.loading=false;if(!state.composing&&!state.editing)render();}}
let queueFlush;
async function loadOutbox(){
 const scope=await journalOutbox.activeScope();
 if(scope&&state.contentScope&&scope!==state.contentScope){state.recent=[];state.searchCorpus=[];state.searchResults=[];state.selected=null;journalShell.setSelectedEntryId(null);state.preview=null;state.editing=false;state.composing=false;state.draft=null;state.composer=null;state.formDirty=false;clearQuickFiles();if(state.open){state.message='已切換家庭，原家庭的待同步資料會保留，不會送出到新家庭。';state.messageType='good';render();}}
 if(scope)state.contentScope=scope;
 state.pendingScope=scope;
 state.pendingJobs=scope?await journalOutbox.list(scope):[];
 state.localPendingCount=scope?0:await window.TwinDB?.countMetaPrefix?.('journalV17Pending:').catch(()=>0)||0;
 syncFab();const target=document.getElementById('journalPendingBox');if(target)target.innerHTML=pendingHtml();
 return scope;
}
async function flushQueue(){
 if(queueFlush)return queueFlush;
 queueFlush=(async()=>{
  const status=await refreshStatus();
  const scope=status.originMatch&&status.authenticated?await queueScope():'';
  state.pending=await readQueue(scope);await loadOutbox();syncFab();
  if(!scope||!navigator.onLine)return {flushed:0,pending:state.pending.length+state.pendingJobs.length};
  const keep=[];let flushed=0;
  for(const rec of state.pending){
   if(await queueScope()!==scope){keep.push(rec);continue;}
   try{const r=await journalBinding.createEntry(rec.input,{mutationId:rec.mutationId,expectedWorkspaceId:scope.split(':').at(-1),expectedScope:scope});if(r?.ok)flushed++;else keep.push(rec);}catch{keep.push(rec);}
  }
  // Legacy queue is separate, never rewritten using the new record layout.
  if(state.pending.length)await writeQueue(keep,scope);
  const result=await journalOutbox.flush();await loadOutbox();
  if(flushed||result.completed.length){state.searchCorpus=[];if(state.open&&!state.composing&&!state.editing){state.messageType='good';state.message=(keep.length+state.pendingJobs.length)?'已完成部分同步，其餘內容仍保存在本機。':'待同步日誌與照片已全部儲存至家庭雲端。';await loadActive();}}
  else if(state.open&&!state.composing&&!state.editing&&state.pendingJobs.length){state.messageType='good';state.message='尚有內容保存在本機，稍後會續傳，也可按立即同步。';render();}
  return {flushed:flushed+result.completed.length,pending:keep.length+state.pendingJobs.length,completed:result.completed};
 })().finally(()=>{queueFlush=null;});return queueFlush;
}
function pendingHtml(){
 const rows=state.pendingJobs;
 if(!rows.length)return state.localPendingCount?'<div class="journal-alert">本機已有待同步日誌或照片，連線並登入原帳號後即可續傳。</div>':'';
 return '<section class="journal-pending-list"><div class="journal-pending-heading"><strong>待同步 '+rows.length+' 筆</strong><button type="button" class="journal-secondary" data-journal-retry>立即同步</button></div><p>內容已保存在這個裝置，連線後會自動續傳。</p>'+rows.map(row=>{
  const title=row.input?.title||row.input?.summary?.trim().slice(0,40)||'旅行相簿';
  const remove=!row.attempted&&!row.photos.some(p=>p.attempted);
  return '<div class="journal-pending-row"><div><strong>'+esc(title)+'</strong><small>'+esc(row.entryId?'日誌已在雲端':'日誌待同步')+' · '+row.photos.length+' 張照片待同步</small>'+(row.lastError?'<small>'+esc(row.lastError)+'</small>':'')+'</div>'+(remove?'<button type="button" data-journal-remove-pending="'+esc(row.key)+'" class="journal-secondary">移除</button>':'')+'</div>';
 }).join('')+'</section>';
}
function statusHtml(){const s=state.status||{};if(!s.configured)return '<div class="journal-alert">日誌雲端尚未連線。已保存的本機待同步內容會保留。</div>';if(!s.originMatch)return '<div class="journal-alert">目前是測試版，不讀寫正式家庭日誌。</div>';if(!s.authenticated)return '<div class="journal-alert">尚未登入。使用與收藏、行程相同的帳號，即可儲存日誌和照片。<div class="journal-actions"><button class="journal-primary" data-journal-login>前往帳號登入</button></div></div>';return state.pending.length?'<div class="journal-alert good"><span class="journal-pending">'+state.pending.length+' 筆文字待同步</span></div>':'';}
function clearQuickFiles(){for(const f of state.quickFiles)if(f.url)URL.revokeObjectURL(f.url);state.quickFiles=[];}
function initComposer(input={}){
 state.composerMeta={entryDate:String(input.entryDate||todayLocal()),title:String(input.title||''),tripRef:input.tripRef||null,requiresReview:!!input.requiresReview,participants:Array.isArray(input.participants)?[...input.participants]:[]};
 state.composer=makeJournalComposer({...input,entryDate:state.composerMeta.entryDate});
 state.composerMode='cards';state.composerScope=state.pendingScope||'';state.formDirty=false;state.editConflict=false;clearQuickFiles();
}
function composerPayload(){if(!state.composer)throw Error('日誌草稿未開啟。');return composeJournal(state.composer);}
function composerHtml(edit=false){
 const model=state.composer;if(!model)return '';
 const btn=(label,action,attrs='',cls='journal-secondary')=>'<button type="button" class="'+cls+'" data-journal-compose="'+action+'" '+attrs+'>'+label+'</button>';
 if(state.composerMode==='text'){
  const c=state.composerText||{summary:model.originalSummary,places:model.originalPlaces.join(', ')};
  return '<div class="journal-compose-tools"><strong>進階文字編輯</strong>'+btn('返回日卡','cards')+'</div><p class="journal-compose-hint">修改文字時可保留原格式，也可以直接貼上日誌。</p><div class="journal-field"><label for="simpleJournalPlaces">到訪地點（逗號分隔）</label><input id="simpleJournalPlaces" name="places" value="'+esc(c.places)+'"></div><div class="journal-field"><label for="simpleJournalSummary">內容</label><textarea id="simpleJournalSummary" name="summary" maxlength="12000" rows="6">'+esc(c.summary)+'</textarea></div>';
 }
 const fields=(d,i)=>d.items.map((item,j)=>{
  const attr='data-day="'+i+'" data-item="'+j+'"';
  const input=(label,key,value,placeholder='',type='text')=>'<label class="journal-card-field"><span>'+label+'</span><input type="'+type+'" data-compose-field="'+key+'" '+attr+' value="'+esc(value||'')+'" placeholder="'+esc(placeholder)+'" '+(key==='title'?'maxlength="120"':'')+'></label>';
  const textarea=(label,key,value,placeholder)=>'<label class="journal-card-field"><span>'+label+'</span><textarea rows="2" data-compose-field="'+key+'" '+attr+' maxlength="12000" placeholder="'+esc(placeholder)+'">'+esc(value||'')+'</textarea></label>';
  if(item.kind==='note')return '<div class="journal-compose-note">'+textarea('這段回憶','text',item.text,'一句話就好…')+'<div class="journal-card-inline">'+btn('移除回憶','remove-item',attr)+'</div></div>';
  return '<article class="journal-stop-edit"><header><span class="journal-stop-marker">📍 到訪 '+(d.items.slice(0,j+1).filter(x=>x.kind==='stop').length)+'</span><div class="journal-card-inline">'+(j>0?btn('↑','move-up',attr+' aria-label="往上移動"'):'')+(j<d.items.length-1?btn('↓','move-down',attr+' aria-label="往下移動"'):'')+btn('移除','remove-item',attr)+'</div></header>'+input('地點','title',item.title,'例如：好想兔樂園')+'<details class="journal-stop-extra" '+(item.time||item.url||item.note?'open':'')+'><summary>時間、介紹連結、備註</summary>'+input('時間（可選）','time',item.time,'例如：10:30')+input('介紹網址（可選）','url',item.url,'https://','url')+textarea('回憶或備註（可選）','note',item.note,'今天有什麼特別的？')+'</details></article>';
 }).join('');
 const body=model.days.map((d,i)=>'<section class="journal-compose-day"><header class="journal-compose-day-head"><div><span class="journal-day-eyebrow">'+(d.date?'DAY '+String(model.days.slice(0,i+1).filter(x=>x.date).length).padStart(2,'0'):'其他回憶')+'</span><input aria-label="第 '+(i+1)+' 天日期" type="date" data-compose-field="date" data-day="'+i+'" value="'+esc(d.date||'')+'"></div>'+(model.days.length>1?btn('移除日卡','remove-day','data-day="'+i+'"'):'')+'</header><div class="journal-compose-items">'+fields(d,i)+'</div><div class="journal-card-inline">'+btn('＋ 到訪地點','add-stop','data-day="'+i+'"')+btn('＋ 回憶','add-note','data-day="'+i+'"')+'</div></section>').join('');
 const extras=model.extraPlaces.length?'<details class="journal-other-places"><summary>其他到訪地點 · '+model.extraPlaces.length+' 項</summary>'+model.extraPlaces.map((p,i)=>'<div class="journal-other-place"><input aria-label="其他地點 '+(i+1)+'" data-compose-field="extraPlace" data-extra="'+i+'" value="'+esc(p)+'">'+btn('移除','remove-extra','data-extra="'+i+'"')+'</div>').join('')+'</details>':'';
 return '<div class="journal-compose-tools"><strong>每日回憶</strong>'+btn('進階文字編輯','text')+'</div><p class="journal-compose-hint">按實際到訪編輯，可增減站點、保留介紹連結，回憶不必寫滿。</p>'+body+extras+btn('＋ 新增一天','add-day','','journal-add-day');
}
function renderComposer(){const box=document.getElementById('journalDayEditor');if(box)box.innerHTML=composerHtml(state.editing);}
function photoListHtml(){return state.quickFiles.length?'<div class="journal-queued-previews">'+state.quickFiles.map((x,i)=>'<article><img alt="預覽照片 '+(i+1)+'" src="'+esc(x.url)+'"><button type="button" data-journal-remove-file="'+i+'" aria-label="移除照片 '+(i+1)+'">×</button><small>'+esc(x.file.name)+'</small></article>').join('')+'</div>':'';}
function renderQuickPhotos(){const node=document.getElementById('journalQuickPhotos');if(node)node.innerHTML=photoListHtml();const label=document.getElementById('journalQuickPhotoCount');if(label)label.textContent=state.quickFiles.length?'已選 '+state.quickFiles.length+' 張':'可一次選取多張，也可不選';}
function quickForm(){
 if(!state.composer)initComposer(state.draft||{});
 const d=state.composerMeta;
 return '<form id="journalQuickForm" class="journal-quick simple-journal"><div class="journal-compose-header"><h3>記一篇日誌</h3><p>'+esc(d.tripRef?'已帶入行程，依實際到訪調整':'把今天的美好留下來')+'</p></div>'+(d.requiresReview?'<p class="journal-preview-notice">已帶入當日及過去的未勾選站點供你核對。請移除沒有去的地方、補上臨時行程與心得；儲存即確認這是實際旅行紀錄，原計畫不變。</p>':'')+'<input name="tripRef" type="hidden" value="'+esc(d.tripRef||'')+'"><div class="journal-field"><label for="simpleJournalTitle">標題 <small>可不填</small></label><input id="simpleJournalTitle" name="title" maxlength="120" value="'+esc(d.title)+'" placeholder="例如：嘉義兩天一夜"></div><div class="journal-field"><label for="simpleJournalDate">日誌日期</label><input id="simpleJournalDate" name="entryDate" type="date" value="'+esc(d.entryDate||todayLocal())+'" required></div><div id="journalDayEditor">'+composerHtml()+'</div><div class="journal-photo-select"><label for="simpleJournalPhoto">旅行照片 <small id="journalQuickPhotoCount">'+(state.quickFiles.length?'已選 '+state.quickFiles.length+' 張':'可一次選取多張，也可不選')+'</small></label><input id="simpleJournalPhoto" name="photo" type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*"><div id="journalQuickPhotos">'+photoListHtml()+'</div><p>離線也能先儲存。照片保留在本機，連線後自動續傳。</p></div><p data-simple-journal-status aria-live="polite"></p><div class="journal-actions journal-sticky-save"><button class="journal-primary" type="submit">'+(d.requiresReview?'確認到訪並儲存日誌':'儲存日誌')+'</button><button class="journal-secondary" type="button" data-journal-cancel-new>取消</button></div></form>';
}
function entryButton(e){
 const places=extractPlaces(e),sections=journalReadingSections(e.summary,places,visibleTags(e.tags).includes('行程日誌')),days=sections.filter(s=>s.date);
 const date=days.length>1?fmtDate(days[0].date)+' ～ '+fmtDate(days.at(-1).date):fmtDate(e.entry_date);
 const prose=sections.flatMap(s=>s.items.filter(i=>i.kind==='note').map(i=>i.text.trim())).filter(Boolean).join(' ');
 const list=places.slice(0,3).map(esc).join('、')+(places.length>3?' · 另 '+(places.length-3)+' 項':'');
 return `<button class="journal-item ${state.selected?.entry?.id===e.id?'active':''}" data-journal-select="${esc(e.id)}"><div class="journal-item-top"><span class="journal-item-date">${esc(date)}</span>${days.length>1?'<span class="journal-item-duration">'+days.length+' 天</span>':''}</div><div class="journal-item-title"><strong>${esc(entryLabel(e))}</strong><span class="journal-item-chevron" aria-hidden="true">›</span></div>${places.length?`<div class="journal-place-line">📍 ${list}</div>`:''}${prose?`<p>${esc(prose)}</p>`:''}</button>`;
}

function searchResultsHtml(){
  const result=state.searchQuery?state.searchResults:state.recent;
  let body='';
  if(!state.status?.originMatch)body='<div class="journal-empty">Preview 不讀正式日誌資料。</div>';
  else if(!state.status?.authenticated)body='<div class="journal-empty">登入後會顯示你的日誌。</div>';
  else if(!result.length)body=state.searchQuery?'<div class="journal-empty">找不到符合的日誌。</div>':'<div class="journal-empty">還沒有日誌。先新增第一篇。</div>';
  else body='<div class="journal-list">'+groupHistory(result).map(group=>'<section class="journal-month"><header><strong>'+esc(/^\d{4}-\d{2}$/.test(group.key)?group.key.slice(0,4)+' 年 '+Number(group.key.slice(5))+' 月':'未分類日期')+'</strong><small>'+group.items.length+' 篇</small></header>'+group.items.map(entryButton).join('')+'</section>').join('')+'</div>';
  return '<div class="journal-section-title"><h3>'+(state.searchQuery?'搜尋結果':'最近日誌')+'</h3><span>'+result.length+' 篇</span></div>'+body;
}
function simpleSearchHtml(){
  return '<div class="journal-search-simple"><input type="search" data-journal-live-search value="'+esc(state.searchQuery)+'" placeholder="搜尋日誌" autocomplete="off"></div><div id="journalSearchResults">'+searchResultsHtml()+'</div>';
}
function refreshSearchResults(){
  const el=document.getElementById('journalSearchResults');
  if(el)el.innerHTML=searchResultsHtml();
}
function applyLiveSearch(value){
  state.searchQuery=String(value||'').trim();
  const corpus=state.searchCorpus.length?state.searchCorpus:state.recent;
  state.searchResults=state.searchQuery?searchEntriesLocal(corpus,state.searchQuery):[];
  refreshSearchResults();
}
async function primeSearchCorpus(){
  if(!canRead()||state.searchCorpus.length)return;
  state.searchCorpus=await journalBinding.listEntries({includeArchived:false,limit:500});
  if(state.searchQuery)state.searchResults=searchEntriesLocal(state.searchCorpus,state.searchQuery);
  refreshSearchResults();
}
function mainHtml(){if(state.composing||state.draft)return quickForm();return '<button class="journal-new-btn" type="button" data-journal-new>＋ 新增日誌</button><div id="journalPendingBox">'+pendingHtml()+'</div>'+simpleSearchHtml();}

function stopReadTitle(item){
 const url=journalIntroUrl(item.url);
 return '<strong>'+(url?'<a class="journal-intro-link" href="'+esc(url)+'" target="_blank" rel="noopener noreferrer" aria-label="'+esc(item.title+'，開啟介紹網頁')+'">'+esc(item.title)+' <span aria-hidden="true">↗</span></a>':esc(item.title))+'</strong>';
}
function readingHtml(e,{preview=false,planned=false}={}){
 const places=extractPlaces(e),sections=journalReadingSections(e.summary,places,visibleTags(e.tags).includes('行程日誌')),days=sections.filter(s=>s.date);
 const date=days.length>1?fmtDate(days[0].date)+' ～ '+fmtDate(days.at(-1).date):fmtDate(e.entry_date);
 const counts=sections.reduce((n,s)=>n+s.items.filter(i=>i.kind==='stop').length,0);
 const detail=sections.map((s,i)=>'<section class="journal-memory-day">'+(s.date?'<header class="journal-day-head"><span>第 '+(days.indexOf(s)+1)+' 天</span><h4>'+esc(fmtDate(s.date))+'</h4><small>'+s.items.filter(i=>i.kind==='stop').length+' 個站點</small></header>':'')+'<div class="journal-memory-lines">'+s.items.map(item=>item.kind==='stop'?'<div class="journal-memory-stop"><span class="journal-timeline-dot" aria-hidden="true"></span><div><small>'+esc(item.time||'彈性時間')+'</small>'+stopReadTitle(item)+(item.note?'<p>'+esc(item.note)+'</p>':'')+'</div></div>':'<div class="journal-memory-note">'+esc(item.text)+'</div>').join('')+'</div></section>').join('');
 return '<article id="journalReadView" class="journal-memory" aria-label="旅遊日誌閱讀">'+
  '<div class="journal-reading-toolbar"><button class="journal-secondary" type="button" '+(preview?'data-journal-preview-back':'data-journal-back')+'>'+ (preview?'‹ 返回行程':'‹ 返回日誌')+'</button>'+(preview?(state.preview?.canConvert?'<button class="journal-primary" type="button" data-journal-preview-convert>編輯並轉成日誌</button>':''):'<button class="journal-primary" type="button" data-journal-edit>編輯日誌</button>')+'</div>'+
  (!preview&&state.message?'<div class="journal-alert '+esc(state.messageType)+'">'+esc(state.message)+'</div>':'')+'<div class="journal-memory-hero">'+(!preview?'<div class="journal-cover-photo" id="journalCoverPhoto" data-entry-id="'+esc(e.id)+'" hidden></div>':'')+'<div class="journal-memory-hero-copy"><div class="journal-memory-kicker">'+(preview?'預覽 · 不會儲存':'雙寶旅行回憶')+'</div><h3>'+esc(entryLabel(e))+'</h3><p>'+esc(date)+'</p><div class="journal-memory-meta">'+(days.length?'<span>'+days.length+' 天</span>':'')+(counts?'<span>'+counts+(preview&&state.preview?.requiresReview?' 個待核對站點':planned?' 個規劃站點':' 個到訪站點')+'</span>':'')+'</div></div></div>'+
  (preview?'<p class="journal-preview-notice">'+(state.preview?.canConvert?(state.preview.requiresReview?'這是可編輯的行程底稿，包含尚待確認的站點。點「編輯並轉成日誌」核對、加心得及照片。':'這是已到訪站點的預覽，可直接進入編輯並儲存日誌。'):(planned?'這是根據原始計畫產生的預覽，尚未實際到訪。':'這是已勾選實際到訪的預覽，不會修改或儲存日誌。'))+'</p>':'')+
  '<div class="journal-memory-content"><h4 class="journal-content-heading">'+(days.length?(preview&&state.preview?.requiresReview?'待核對的行程底稿':planned?'每日規劃':'旅行足跡與回憶'):'旅行心得')+'</h4>'+(detail||'<p class="journal-empty">還沒有紀錄。</p>')+'</div>'+
  (!preview?'<section id="journalMediaSection" class="journal-media-section journal-reading-media" data-read-only="true" data-entry-id="'+esc(e.id)+'"></section>':'<div class="journal-preview-photo">旅行照片可在正式日誌中加入。</div>')+
  (places.length?'<details class="journal-memory-places"><summary>'+ (preview&&state.preview?.requiresReview?'待確認地點':planned?'規劃地點':'去過的地方')+' · '+places.length+' 項</summary><div>'+places.map(p=>'<span>'+esc(p)+'</span>').join('')+'</div></details>':'')+'</article>';
}
function viewHtml(){
 if(state.preview){const p=state.preview;return readingHtml({id:'',title:p.title,summary:p.summary,entry_date:p.entryDate,tags:encodePlaceTags(p.places,p.tags)},{preview:true,planned:!!p.planned});}
 if(state.selected?.entry&&!state.editing)return readingHtml(state.selected.entry);
 return editorHtml();
}
function scrollJournalTop(){const el=root()?.querySelector('.journal-body');if(el)el.scrollTop=0;const right=root()?.querySelector('.journal-right');if(right)right.scrollTop=0;}
function openPreview(input={}){
 state.open=true;state.selected=null;state.draft=null;state.composing=false;state.editing=false;
 state.preview={...normalizeTripDraft(input),planned:!!input.planned&&!input.requiresReview,canConvert:!!input.canConvert,onConvert:input.onConvert};state.composer=null;clearQuickFiles();clearMessage();
 journalShell.setSelectedEntryId(null);journalShell.setOpen(true);render();scrollJournalTop();return true;
}
let convertingPreview=false;
async function convertPreview(button){
 const preview=state.preview;
 if(!preview?.canConvert||convertingPreview)return;
 convertingPreview=true;button.disabled=true;
 try{
  const draft=typeof preview.onConvert==='function'?await preview.onConvert():preview;
  if(state.preview!==preview||!state.open)return;
  await openDraft(draft);
 }catch(err){
  if(state.preview===preview){const notice=root()?.querySelector('.journal-preview-notice');if(notice)notice.textContent=err?.message||'無法開啟日誌草稿，請重試。';}
 }finally{convertingPreview=false;if(button.isConnected)button.disabled=false;}
}
function editSelected(){if(!state.selected?.entry||state.preview)return;const e=state.selected.entry;initComposer({entryDate:e.entry_date,title:e.title,summary:e.summary,tags:visibleTags(e.tags),places:extractPlaces(e),participants:e.participants,tripRef:e.trip_ref});state.editing=true;clearMessage();render();scrollJournalTop();}
function cancelEdit(force=false){if(!force&&state.formDirty&&!confirm('修改尚未儲存，確定取消？'))return;state.editing=false;state.composer=null;state.formDirty=false;clearMessage();render();scrollJournalTop();}

function editorHtml(){
 const e=state.selected?.entry;if(!e)return '<div class="journal-editor"><div class="journal-empty">點一篇日誌即可查看或修改。</div></div>';
 if(!state.composer)initComposer({entryDate:e.entry_date,title:e.title,summary:e.summary,tags:visibleTags(e.tags),places:extractPlaces(e),participants:e.participants,tripRef:e.trip_ref});
 const d=state.composerMeta;
 return '<form id="journalEditForm" class="journal-editor" data-id="'+esc(e.id)+'" data-version="'+(Number(e.version)||1)+'">'+(state.message?'<div class="journal-alert '+esc(state.messageType)+'">'+esc(state.message)+'</div>':'')+'<div class="journal-editor-head"><button class="journal-back-btn" type="button" data-journal-back>返回日誌</button><h3>編輯日誌</h3></div><div class="journal-field"><label>標題 <small>可不填</small><input name="title" maxlength="120" value="'+esc(d.title)+'"></label></div><div class="journal-field"><label>日誌日期<input name="entryDate" type="date" required value="'+esc(d.entryDate)+'"></label></div><div id="journalDayEditor">'+composerHtml(true)+'</div><p data-simple-journal-status aria-live="polite"></p>'+(state.editConflict?'<div class="journal-alert error">雲端已有更新；目前編輯內容保留，請先複製需要的文字再載入最新版本。<button type="button" class="journal-secondary" data-journal-reload-edit>載入最新版</button></div>':'')+'<section id="journalMediaSection" class="journal-media-section" data-entry-id="'+esc(e.id)+'"></section><div class="journal-actions journal-sticky-save"><button class="journal-primary" type="submit">儲存修改</button><button type="button" class="journal-secondary" data-journal-cancel-edit>取消編輯</button></div></form>';
}

function render(){
  const r=root();if(!r)return;
  r.hidden=!state.open;journalShell.setOpen(state.open);
  if(!state.open){journalShell.rendered({open:false,tab:'quick',selectedEntryId:null,pending:state.pending.length,loading:false});return;}
  r.classList.toggle('journal-loading',state.loading);
  const panelClass='journal-panel'+(state.selected||state.preview?' has-selection':'')+(state.preview?' has-preview':'')+(state.selected&&!state.editing?' has-reader':'')+((state.composing||state.draft)?' has-composer':'');
  r.innerHTML=`<section class="${panelClass}" role="dialog" aria-modal="true" aria-labelledby="journalTitle">
    <div class="journal-head">
      <div class="journal-head-copy"><h2 id="journalTitle">旅遊日誌</h2></div>
      <button class="journal-close" type="button" data-journal-close aria-label="關閉">×</button>
    </div>
    <div class="journal-body">
      <div class="journal-left">${state.message&&!state.selected?`<div class="journal-alert ${esc(state.messageType)}">${esc(state.message)}</div>`:''}${statusHtml()}${mainHtml()}</div>
      <div class="journal-right">${viewHtml()}</div>
    </div>
  </section>`;
  journalShell.rendered({open:true,tab:'quick',selectedEntryId:state.selected?.entry?.id||null,pending:state.pending.length,loading:state.loading});
}

async function openJournal(){
  state.preview=null;state.open=true;journalShell.setOpen(true);clearMessage();await refreshStatus();
  state.pending=await readQueue(await queueScope());await loadOutbox();syncFab();
  // The composer accepts input immediately. Do not replace it as background
  // history or an earlier queue flush resolves.
  if(state.composing||state.draft||state.editing){render();return true;}
  if(canRead()&&navigator.onLine){try{await flushQueue();if(!state.composing&&!state.editing)await loadActive();}catch{state.loading=false;state.message='目前無法讀取雲端日誌，可先建立本機待同步日誌。';state.messageType='good';render();}}else render();
  return true;
}
async function openDraft(input={}){
  state.preview=null;state.editing=false;
  if(input.tripRef){
    const scope=await loadOutbox();
    if(scope&&(await journalOutbox.list(scope)).some(r=>r.input?.tripRef===input.tripRef)){await openJournal();setMessage('這趟已有本機待同步日誌，連線後會自動完成，避免重複建立。','good');return true;}
    const st=await refreshStatus();
    if(st?.authenticated&&st?.originMatch&&navigator.onLine){
      try{
        const existing=await journalBinding.listEntries({tripRef:input.tripRef,includeArchived:false,limit:2});
        if(existing.length===1){if(!state.open)await openJournal();await selectEntry(existing[0].id);setMessage('這趟已有日誌，可直接補充或修改。','good');return true;}
        if(existing.length>1){if(!state.open)await openJournal();setMessage('這趟已有多篇日誌，請從列表選擇修改。','good');return true;}
      }catch{}
    }
  }
  state.draft=normalizeTripDraft(input);
  initComposer(state.draft);
  state.composing=true;
  state.selected=null;
  journalShell.setSelectedEntryId(null);
  clearMessage();
  if(!state.open)return openJournal();
  render();
  return true;
}
function abandonDraft(){return !(state.formDirty||state.quickFiles.length)||confirm('內容尚未儲存，確定離開？');}
function closeJournal(){if((state.composing||state.editing)&&!abandonDraft())return false;selectToken++;state.loading=false;state.preview=null;state.editing=false;state.open=false;state.composing=false;state.draft=null;state.selected=null;state.composer=null;state.formDirty=false;clearQuickFiles();journalShell.setSelectedEntryId(null);journalShell.setOpen(false);render();document.getElementById('journalNavBtn')?.focus?.();return true;}
function updateFormMeta(form){
 const d=state.composerMeta;if(!d)return;
 if(form?.elements.entryDate)d.entryDate=form.elements.entryDate.value||d.entryDate;
 if(form?.elements.title)d.title=form.elements.title.value;
}
function formInput(form){
 updateFormMeta(form);const d=state.composerMeta;
 let payload;
 if(state.composerMode==='text'){
   const summary=form.querySelector('[name=summary]')?.value??state.composerText?.summary??'';
   const placeText=form.querySelector('[name=places]')?.value??state.composerText?.places??'';
   // Original advanced-text edit stays compatible with historical formats.
   payload={summary:String(summary).trim(),places:splitCsv(placeText),tags:state.composer.tags};
 }else payload=composerPayload();
 if(payload.summary.length>12000)throw Error('日誌內容最多 12,000 字。');
 if(!validJournalDay(d.entryDate))throw Error('請確認日誌日期。');
 if(payload.places.length+payload.tags.filter(t=>!t.startsWith(PLACE_PREFIX)).length>60)throw Error('地點和標籤太多，請分篇記錄。');
 return {entryDate:d.entryDate,timezone:'Asia/Taipei',title:d.title.trim()||null,summary:payload.summary.trim(),tags:encodePlaceTags(payload.places,payload.tags),participants:[...d.participants],tripRef:d.tripRef||null};
}
function resetQuickForm(){state.draft=null;state.composing=false;state.composer=null;state.formDirty=false;clearQuickFiles();}
function formWarning(form,text){const node=form?.querySelector('[data-simple-journal-status]');if(node)node.textContent=text;}
let savingQuick=false,savingEdit=false;
async function saveQuick(form){
 if(savingQuick)return;
 let input;try{input=formInput(form);}catch(err){return formWarning(form,err.message);}
 const files=state.quickFiles.map(x=>x.file);
 if(!input.summary&&!files.length)return formWarning(form,'請記下一點回憶、到訪地點或加入照片。');
 try{checkJournalPhotos(files);}catch(err){return formWarning(form,err.message);}
 savingQuick=true;const submit=form.querySelector('[type=submit]');if(submit)submit.disabled=true;
 try{
   const status=await refreshStatus();
   if(!status.originMatch||!status.authenticated)return formWarning(form,'請先在有網路時登入原家庭帳號。此頁的文字和所選照片仍保留。');
   const scope=await journalOutbox.activeScope();if(!scope)return formWarning(form,'無法確認目前家庭，草稿仍在表單。');
   if(state.composerScope&&state.composerScope!==scope)return formWarning(form,'家庭已切換，請回到原家庭再儲存。');
   if(input.tripRef&&(await journalOutbox.list(scope)).some(r=>r.input?.tripRef===input.tripRef))return formWarning(form,'同一趟行程已在待同步清單，請先完成同步，避免重複建立。');
   const record=await journalOutbox.enqueue({scope,input,files});
   // At this point all text and all selected originals are durably stored.
   resetQuickForm();clearMessage();await loadOutbox();render();
   if(!navigator.onLine){setMessage('文字與照片已保存在這個裝置，連線後自動續傳。','good');return;}
   setMessage('已保存在本機，正在同步到家庭雲端…','good');
   const output=await journalOutbox.flush();await loadOutbox();
   if(await journalOutbox.activeScope()!==scope)return;
   const pending=(await journalOutbox.list(scope)).find(r=>r.key===record.key);
   const target=pending?.entryId||output.results?.find(x=>x.key===record.key&&x.status==='complete')?.entryId||null;
   state.searchCorpus=[];
   try{await loadRecent();if(target&&state.open&&!state.composing)await selectEntry(target);}catch{}
   if(state.composing||state.editing)return;
   if(pending)setMessage(pending.entryId?'日誌已儲存；剩餘照片保留於本機，連線後會續傳。':'這篇日誌與照片已保留於本機，將於連線後續傳。','good');
   else setMessage(files.length?'日誌和所有照片已儲存。':'日誌已儲存。','good');
 }catch(err){formWarning(form,err?.message||'儲存失敗，這份草稿仍在表單。');}
 finally{savingQuick=false;if(submit)submit.disabled=false;}
}
let selectToken=0;
async function selectEntry(id){
 const token=++selectToken;clearMessage();state.preview=null;state.editing=false;state.composing=false;state.draft=null;state.composer=null;state.formDirty=false;clearQuickFiles();state.loading=true;render();
 try{const detail=await journalBinding.getEntry(id,{includeRevisions:false});if(token!==selectToken||!state.open)return;state.selected=detail;journalShell.setSelectedEntryId(state.selected?.entry?.id||id);}catch(err){if(token===selectToken)setMessage(err?.message||'讀取日誌失敗。','error');}finally{if(token===selectToken){state.loading=false;render();scrollJournalTop();}}
}
const pendingEditMutations=new WeakMap();
async function saveEdit(form){
 if(savingEdit)return;
 let input;try{input=formInput(form);}catch(err){return formWarning(form,err.message);}
 const id=form.dataset.id,version=Number(form.dataset.version),patch={entryDate:input.entryDate,title:input.title,summary:input.summary,tags:input.tags,participants:input.participants};
 if(state.editConflict)return formWarning(form,'這篇有新版本，請先載入最新版。');
 if(!navigator.onLine)return formWarning(form,'現在離線，修改仍保留在這頁。連線後再儲存。');
 const scope=await journalOutbox.activeScope();if(!scope||state.composerScope&&state.composerScope!==scope)return formWarning(form,'無法確認原家庭帳號。');
 const signature=JSON.stringify(patch),prev=pendingEditMutations.get(form),mutationId=prev?.signature===signature?prev.mutationId:uuid();
 pendingEditMutations.set(form,{signature,mutationId});
 savingEdit=true;const submit=form.querySelector('[type=submit]');if(submit)submit.disabled=true;
 try{
   const r=await journalBinding.updateEntry(id,version,patch,{mutationId,expectedScope:scope});
   if(r.status==='conflict'){state.editConflict=true;formWarning(form,'另一個裝置已更新，尚未覆蓋雲端資料。目前草稿保留。');submit.disabled=true;const reload=document.createElement('button');reload.type='button';reload.className='journal-secondary';reload.setAttribute('data-journal-reload-edit','');reload.textContent='載入最新版';form.querySelector('[data-simple-journal-status]').after(reload);return;}
   if(!r?.ok&&r?.status!=='applied'&&r?.status!=='replayed')throw Error('修改尚未確認。');
   if(await journalOutbox.activeScope()!==scope)return;
   state.selected=await journalBinding.getEntry(id,{includeRevisions:false});state.searchCorpus=[];state.editing=false;state.composer=null;state.formDirty=false;journalShell.setSelectedEntryId(state.selected?.entry?.id||id);await loadActive();setMessage('修改已儲存。','good');scrollJournalTop();
 }catch(err){formWarning(form,err?.message||'修改失敗，目前草稿仍保留。');}
 finally{savingEdit=false;if(submit&&!state.editConflict)submit.disabled=false;}
}
function startNew(){state.preview=null;state.editing=false;state.composing=true;state.draft=null;state.selected=null;initComposer({entryDate:todayLocal()});journalShell.setSelectedEntryId(null);clearMessage();render();scrollJournalTop();}
function cancelNew(){if(!abandonDraft())return;resetQuickForm();clearMessage();render();}
function backToList(){if(state.editing&&!abandonDraft())return;state.preview=null;state.editing=false;state.selected=null;state.composer=null;state.formDirty=false;journalShell.setSelectedEntryId(null);clearMessage();render();scrollJournalTop();}
function handleComposeClick(t){
 const model=state.composer;if(!model)return;
 const action=t.dataset.journalCompose,i=Number(t.dataset.day),j=Number(t.dataset.item),d=model.days[i],attr=Number(t.dataset.extra);
 updateFormMeta(t.closest('form'));
 if(action==='text'){
   try{const c=composeJournal(model);state.composerText={summary:c.summary,places:c.places.join(', ')};state.composer.tags=c.tags;state.composerMode='text';}catch(err){return formWarning(t.closest('form'),err.message);}
 }else if(action==='cards'){
   const f=t.closest('form'),summary=f.querySelector('[name=summary]')?.value||'',places=splitCsv(f.querySelector('[name=places]')?.value||'');
   state.composer=composerFromText(model,summary,places);state.composerMode='cards';
 }else{
   if(action==='add-day'){const last=model.days.map(x=>x.date).filter(validJournalDay).at(-1)||state.composerMeta.entryDate;model.days.push({date:nextJournalDay(last)||state.composerMeta.entryDate,items:[newJournalNote()]});}
   if(action==='add-stop'&&d){if(!d.date)d.date=state.composerMeta.entryDate;d.items.push(newJournalStop());}
   if(action==='add-note'&&d)d.items.push(newJournalNote());
   if(action==='remove-item'&&d)d.items.splice(j,1);
   if(action==='remove-day'&&d){if(d.items.some(x=>x.kind==='stop'?x.title?.trim():x.text?.trim())&&!confirm('移除這一天及其中的到訪與回憶？'))return;model.days.splice(i,1);}
   if(action==='remove-extra')model.extraPlaces.splice(attr,1);
   if(action==='move-up'&&d&&j>0)[d.items[j-1],d.items[j]]=[d.items[j],d.items[j-1]];
   if(action==='move-down'&&d&&j<d.items.length-1)[d.items[j+1],d.items[j]]=[d.items[j],d.items[j+1]];
   model.dirty=true;state.formDirty=true;
 }
 renderComposer();
}
function handleComposeInput(t){
 if(!state.composer||!(state.composing||state.editing))return;
 if(t.name==='entryDate'||t.name==='title'){const old=state.composerMeta.entryDate;updateFormMeta(t.closest('form'));if(t.name==='entryDate'&&state.composerMode==='cards'){const first=state.composer.days.find(x=>x.date===old);if(first&&validJournalDay(t.value)){first.date=t.value;state.composer.dirty=true;const dayInput=document.querySelector('[data-compose-field=date][data-day="'+state.composer.days.indexOf(first)+'"]');if(dayInput)dayInput.value=t.value;}}state.formDirty=true;return;}
 if(state.composerMode==='text'&&(t.name==='summary'||t.name==='places')){state.composerText[t.name]=t.value;state.formDirty=true;return;}
 const key=t.dataset.composeField;if(!key)return;
 const model=state.composer,d=model.days[Number(t.dataset.day)],item=d?.items[Number(t.dataset.item)];
 if(key==='date'&&d){const first=model.days.find(x=>x.date);if(d===first||model.days.length===1){state.composerMeta.entryDate=t.value||state.composerMeta.entryDate;const date=t.closest('form').elements.entryDate;if(date&&t.value)date.value=t.value;}d.date=t.value||null;}else if(key==='extraPlace')model.extraPlaces[Number(t.dataset.extra)]=t.value;else if(item&&['text','title','time','url','note'].includes(key))item[key]=t.value;
 model.dirty=true;state.formDirty=true;
}
function addQuickFiles(input){
 const files=[...(input.files||[])];if(!files.length)return;try{checkJournalPhotos([...state.quickFiles.map(x=>x.file),...files]);}catch(err){input.value='';return formWarning(input.closest('form'),err.message);}
 for(const file of files)state.quickFiles.push({file,url:URL.createObjectURL(file)});
 input.value='';state.formDirty=true;renderQuickPhotos();formWarning(input.closest('form'),'');
}

async function login(){if(!state.status?.originMatch)return setMessage('預覽版不會連到正式登入。','error');const settings=document.querySelector('#settingsBtn');if(!settings)return setMessage('請從首頁的設定登入。','error');settings.click();requestAnimationFrame(()=>document.querySelector('#cloudEmailLogin')?.focus());}

function mount(){if(document.getElementById('journalFab'))return;const fab=document.createElement('button');fab.id='journalFab';fab.className='journal-fab';fab.type='button';fab.textContent='✎ 日誌';fab.setAttribute('aria-label','開啟旅遊日誌');document.body.appendChild(fab);const overlay=document.createElement('div');overlay.id='journalOverlay';overlay.className='journal-overlay';overlay.hidden=true;document.body.appendChild(overlay);journalShell.registerCommands({open:openJournal,close:closeJournal,openEntry:async id=>{if(!state.open)await openJournal();await selectEntry(id);return true;},openDraft,openPreview});fab.addEventListener('click',()=>journalShell.open());overlay.addEventListener('click',async ev=>{if(ev.target===overlay)return closeJournal();const t=ev.target.closest('[data-journal-compose],[data-journal-remove-file],[data-journal-retry],[data-journal-remove-pending],[data-journal-reload-edit],[data-journal-close],[data-journal-login],[data-journal-select],[data-journal-new],[data-journal-cancel-new],[data-journal-back],[data-journal-edit],[data-journal-cancel-edit],[data-journal-preview-back],[data-journal-preview-convert]');if(!t)return;if(t.hasAttribute('data-journal-preview-convert'))return convertPreview(t);if(t.dataset.journalCompose)return handleComposeClick(t);if(t.hasAttribute('data-journal-remove-file')){const x=state.quickFiles.splice(Number(t.dataset.journalRemoveFile),1)[0];if(x?.url)URL.revokeObjectURL(x.url);return renderQuickPhotos();}if(t.hasAttribute('data-journal-retry')){t.disabled=true;try{await flushQueue();}finally{t.disabled=false;}return;}if(t.dataset.journalRemovePending){if(confirm('移除這筆尚未送出的本機資料？'))await journalOutbox.removeUnattempted(state.pendingScope,t.dataset.journalRemovePending);return;}if(t.hasAttribute('data-journal-reload-edit')){if(confirm('目前編輯尚未儲存，確定載入雲端最新版？')){state.formDirty=false;await selectEntry(state.selected.entry.id);editSelected();}return;}if(t.matches('[data-journal-close],[data-journal-preview-back]'))return closeJournal();if(t.matches('[data-journal-login]'))return login();if(t.matches('[data-journal-new]'))return startNew();if(t.matches('[data-journal-cancel-new]'))return cancelNew();if(t.matches('[data-journal-back]'))return backToList();if(t.matches('[data-journal-edit]'))return editSelected();if(t.matches('[data-journal-cancel-edit]'))return cancelEdit();if(t.dataset.journalSelect){if((state.editing||state.composing)&&!abandonDraft())return;return selectEntry(t.dataset.journalSelect);}});overlay.addEventListener('submit',async ev=>{if(ev.target.id==='journalQuickForm'){ev.preventDefault();await saveQuick(ev.target);}else if(ev.target.id==='journalEditForm'){ev.preventDefault();await saveEdit(ev.target);}});overlay.addEventListener('focusin',ev=>{const t=ev.target.closest?.('[data-journal-live-search]');if(t)primeSearchCorpus().catch(()=>{});});overlay.addEventListener('input',ev=>{const t=ev.target.closest?.('[data-journal-live-search]');if(t)applyLiveSearch(t.value);else handleComposeInput(ev.target);});overlay.addEventListener('change',ev=>{if(ev.target.id==='simpleJournalPhoto')addQuickFiles(ev.target);else handleComposeInput(ev.target);});document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&state.open)closeJournal();});window.addEventListener('online',()=>flushQueue().catch(()=>{}));window.addEventListener('journal-pending-changed',()=>loadOutbox().catch(()=>{}));window.addEventListener('trip-cloud-synced',()=>{if(state.open||state.localPendingCount||state.pendingJobs.length)flushQueue().catch(()=>{});});window.TwinDB?.countMetaPrefix?.('journalV17Pending:').then(n=>{state.localPendingCount=n;syncFab();if(n&&navigator.onLine)flushQueue().catch(()=>{});}).catch(()=>{});journalShell.setTab('quick');journalShell.setOpen(false);}

if(typeof window!=='undefined')window.addEventListener('journal-scope-changed',()=>{
 selectToken++;state.recent=[];state.searchCorpus=[];state.searchResults=[];state.selected=null;state.preview=null;state.composing=false;state.editing=false;state.draft=null;state.composer=null;state.formDirty=false;state.contentScope='';state.pendingScope='';state.pending=[];state.pendingJobs=[];state.status=null;clearQuickFiles();journalShell.setSelectedEntryId(null);syncFab();if(state.open){state.message='家庭已切換，原家庭已暫存的資料仍保留。';state.messageType='good';render();}
});
if(typeof document!=='undefined'){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();}

export const __test={splitCsv,todayLocal,entryLabel,queueRecord,encodePlaceTags,extractPlaces,visibleTags,periodBounds,searchEntriesLocal,groupHistory,normalizeTripDraft};