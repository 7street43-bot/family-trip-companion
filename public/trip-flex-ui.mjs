import {showTripShareCard} from './trip-share-card.mjs';
import {copy,makeDay,makeStop,plusDay,parseFlexText,validateDays,projectFlex,actualFromPlan,completePlan,journalDraft,journalDraftForReview,safeLink,refreshUntouchedActual,outingStatus,insertFlexStop,reorderFlexStop} from './trip-flex-core.mjs';
import {createTrip} from './itinerary-v2-core.mjs';
import {markTripDirty,syncLabel,retryTripSync} from './trip-flex-sync.mjs';
const e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
export function newFlex(){return {trip:createTrip({title:'家庭出遊',date:today()}),plan:[],actual:null,mode:'import',editing:false,actualBaseline:null,dirty:false,base:null,text:'',error:'',title:'',start:today()};}
export function legacyNotesFlex(trip){
 if(!trip?.id||trip.model==='itinerary-v2'||(trip.stops||[]).length||!String(trip.notes||'').trim())throw Error('只可匯入尚未安排站點的舊行程。');
 return {...newFlex(),trip:{...copy(trip),departureTime:trip.startTime||'09:00'},base:trip.updatedAt||null,text:trip.notes,title:trip.title,start:trip.date,dirty:false};
}
export function existingFlex(trip,{day=false}={}){return {trip:copy(trip),plan:copy(trip.flex.planDays),actual:trip.flex.actualDays?copy(trip.flex.actualDays):null,mode:day?'actual':'plan',editing:false,actualBaseline:copy(trip.flex.planDays),selectedDay:null,dirty:false,base:trip.updatedAt,text:'',error:'',start:trip.date,title:trip.title};}
function refreshActual(f){
 if(f.actual && f.actualBaseline) f.actual=refreshUntouchedActual(f.actualBaseline,f.plan,f.actual);
 f.actualBaseline=copy(f.plan);
}
const current=f=>f.mode==='actual'?(f.actual||(f.actual=actualFromPlan(f.plan))):f.plan;
function dirty(f){f.roadDisplay=[];document.querySelector('.c24-road-preview')?.remove();f.dirty=true;const status=document.querySelector('[data-flex-sync-status]');if(status){status.dataset.flexDraftDirty='true';status.textContent='有尚未儲存的調整';}}

function maps(s){return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([s.title,s.address].filter(Boolean).join(' '));}
function field(key,label,value,placeholder=''){return '<label>'+label+'<input data-flex-field="'+key+'" value="'+e(value)+'" placeholder="'+e(placeholder)+'"></label>';}
function stopCard(s,d,i,len,mode,editing=false,focus=false){
 const actual=mode==='actual',status=s.status==='done'?'已去':s.status==='skipped'?'略過':s.alternative?'備選':'待出發';
 const label='<div class="flex-visit-label"><small>'+e(s.time||'時間彈性')+'</small><strong>'+e(s.title||'新地點')+'</strong>'+(s.note?'<span>'+e(s.note)+'</span>':'')+'</div>';
 const fields='<div class="flex-main-fields">'+field('time','時間（可留空）',s.time,'08:30／下午')+field('title','地點／活動',s.title,'例如：棒棒積木飯店')+'</div>'+field('note','備註／車程',s.note,'約 2 小時、午睡…')+field('url','介紹網址',s.url,'https://…');
 const change='<div class="flex-actions"><button data-flex-action="prev-day" class="it2-btn">移到前一天</button><button data-flex-action="next-day" class="it2-btn">移到後一天</button><button aria-label="往上" class="it2-btn" data-flex-action="up" '+(!i?'disabled':'')+'>往上</button><button aria-label="往下" class="it2-btn" data-flex-action="down" '+(i===len-1?'disabled':'')+'>往下</button>'+(!actual?'<button class="it2-btn" data-flex-action="alternative">'+(s.alternative?'設為主要站點':'設為備選')+'</button>':'')+'<button class="it2-btn flex-remove" data-flex-action="remove">移除</button></div>';
 const location=s.title&&!/^(返程|回家|到家|接小孩|買午餐|下課接|早餐$|午餐$|晚餐$|出發$)/.test(s.title)?'<a class="it2-btn flex-link" target="_blank" rel="noopener noreferrer" href="'+e(maps(s))+'">地圖</a>':'';
 const intro=safeLink(s.url)?'<a class="it2-btn flex-link" target="_blank" rel="noopener noreferrer" href="'+e(safeLink(s.url))+'">介紹</a>':'';
 if(!actual&&!editing)return '<article class="flex-stop flex-read-stop '+(s.alternative?'alt ':'')+e(s.status)+'" data-flex-day="'+e(d.id)+'" data-flex-stop="'+e(s.id)+'"><details class="flex-read-detail"><summary><span class="flex-read-time">'+e(s.time||'彈性')+'</span><span class="flex-read-title"><strong>'+e(s.title||'新地點')+'</strong>'+(s.alternative?'<small class="flex-read-alt">備選</small>':'')+(s.note?'<small>'+e(s.note)+'</small>':'')+'</span><span class="flex-read-edit" aria-label="編輯">✎</span></summary><div class="flex-read-fields">'+fields+change+'</div></details>'+(location||intro?'<div class="flex-read-links">'+location+intro+'</div>':'')+'</article>';
 const action=actual?'<button class="it2-btn it2-btn-primary" data-flex-action="done">'+(s.status==='done'?'✓ 已去（復原）':s.alternative?'加入並完成':'完成這站')+'</button><button class="it2-btn" data-flex-action="skip">'+(s.status==='skipped'?'恢復':'略過')+'</button>'+location+intro:location+intro;
 return '<article class="flex-stop '+(focus?'flex-focus-stop ':'')+(s.alternative?'alt ':'')+e(s.status)+'" data-flex-day="'+e(d.id)+'" data-flex-stop="'+e(s.id)+'"><div class="flex-stop-head"><span class="flex-badge">'+(focus?'現在這站':status)+'</span><span class="flex-ord">'+(i+1)+'</span></div>'+(!actual&&editing?'':label)+(focus?'<div class="flex-actions">'+action+'</div>':'')+'<details class="flex-detail" '+(!actual&&editing?'open':'')+'><summary>'+(!actual&&editing?'編輯站點':'編輯時間、地點、連結')+'</summary>'+fields+change+'</details>'+(focus?'':'<div class="flex-actions">'+action+'</div>')+'</article>';
}
function dayButtons(ds,selected){return '<nav class="flex-day-jumps" aria-label="選擇日期">'+ds.map((d,i)=>'<button class="it2-btn '+(d.id===selected?'it2-btn-primary':'')+'" data-flex-action="jump" data-flex-target="'+e(d.id)+'" aria-pressed="'+(d.id===selected)+'">第 '+(i+1)+' 天 · '+e(d.date.slice(5))+'</button>').join('')+'</nav>';}
function dayRouteLinks(f,d,i,ds){
 const places=day=>day?.stops?.filter(s=>s.entityId&&!s.alternative&&s.status!=='skipped')||[];
 const place=s=>s?{label:s.title,value:[s.title,s.address].filter(Boolean).join(' ')}:null;
 const home=f.trip.origin;
 const origin=home?{label:home.kind==='home'?'家':home.label||'出發地',value:home.address||(Number.isFinite(home.latitude)&&Number.isFinite(home.longitude)?home.latitude+','+home.longitude:'')}:null;
 const finish=f.trip.destination||home;
 const destination=finish?{label:finish.kind==='home'?'家':finish.label||'終點',value:finish.address||(Number.isFinite(finish.latitude)&&Number.isFinite(finish.longitude)?finish.latitude+','+finish.longitude:'')}:null;
 const stops=places(d).map(place);if(!stops.length)return '';
 const nodes=[i===0?origin:place(places(ds[i-1]).at(-1)),...stops,...(i===ds.length-1?[destination]:[])];
 const rows=[];for(let n=1;n<nodes.length;n++){const a=nodes[n-1],b=nodes[n];if(!a?.value||!b?.value)continue;const link='https://www.google.com/maps/dir/?api=1&travelmode=driving&origin='+encodeURIComponent(a.value)+'&destination='+encodeURIComponent(b.value);rows.push('<a class="c24-route-link" href="'+e(link)+'" target="_blank" rel="noopener noreferrer"><span>'+e(a.label)+' → '+e(b.label)+'</span><b>查車程 ›</b></a>');}
 return rows.length?'<details class="c24-day-route"><summary>Google 地圖 · 查看各段最新車程</summary>'+rows.join('')+'<small>點選才會將該段地點交給 Google 地圖查詢；不寫入住家地址到分享圖。</small></details>':'';
}
function quickInsertPanel(f,d){
 const draft=f.insertDraft?.dayId===d.id?f.insertDraft:null;
 if(!draft)return '';
 const actual=f.mode==='actual';
 return '<div class="flex-quick-insert" role="group" aria-label="插入站點"><strong>新增到這一天</strong>'+ '<label>地點名稱<input data-flex-insert="title" value="'+e(draft.title)+'" placeholder="例如：故宮南院兒童創藝中心"></label><label>插入位置<select data-flex-insert="beforeId">'+d.stops.map(s=>'<option value="'+e(s.id)+'" '+(draft.beforeId===s.id?'selected':'')+'>在 '+e(s.title)+' 前</option>').join('')+'<option value="" '+(!draft.beforeId?'selected':'')+'>當天最後</option></select></label><label>時間（選填）<input data-flex-insert="time" value="'+e(draft.time)+'" placeholder="例如 15:30"></label>'+(actual?'<label class="flex-insert-visited"><input type="checkbox" data-flex-insert="done" '+(draft.done?'checked':'')+'> 已經去過／完成這站</label>':'')+'<div class="flex-actions"><button class="it2-btn it2-btn-primary" data-flex-action="insert-confirm">插入並儲存</button><button class="it2-btn" data-flex-action="insert-cancel">取消</button></div></div>';
}
function sortPanel(f,d){
 if(f.sortDay!==d.id)return '';
 return '<div class="flex-sort-panel"><strong>拖曳調整順序</strong><small>按住 ≡ 上下拖曳，也可用箭頭。只調整當天順序，時間保留、可另改。</small>'+d.stops.map((s,i)=>'<div class="flex-sort-row" data-flex-stop="'+e(s.id)+'"><button type="button" class="flex-sort-handle" aria-label="拖曳 '+e(s.title)+'" data-flex-drag>≡</button><div><b>'+e(s.title)+'</b><small>'+e(s.time||'時間彈性')+' · '+(s.status==='done'?'已去':s.status==='skipped'?'略過':s.alternative?'備選':'待出發')+'</small></div><button class="it2-btn" aria-label="'+e(s.title)+' 往上" data-flex-action="up" '+(!i?'disabled':'')+'>↑</button><button class="it2-btn" aria-label="'+e(s.title)+' 往下" data-flex-action="down" '+(i===d.stops.length-1?'disabled':'')+'>↓</button></div>').join('')+'<button class="it2-btn it2-btn-primary" data-flex-action="sort-close">完成排序</button></div>';
}
export function bindFlexDrag(root,onMove){
 for(const handle of root.querySelectorAll('[data-flex-drag]')){
  handle.addEventListener('pointerdown',ev=>{
   if(ev.button!==0||!ev.isPrimary)return;
   const row=handle.closest('.flex-sort-row'),panel=handle.closest('.flex-sort-panel'),rows=[...panel.querySelectorAll('.flex-sort-row')];
   let target=row,start=ev.clientY,dragging=false;
   ev.preventDefault();handle.setPointerCapture(ev.pointerId);
   const clear=()=>{rows.forEach(r=>r.classList.remove('flex-drag-source','flex-drag-target'));handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',end);handle.removeEventListener('pointercancel',cancel);handle.removeEventListener('lostpointercapture',cancel);};
   const move=e=>{if(!dragging&&Math.abs(e.clientY-start)<6)return;dragging=true;row.classList.add('flex-drag-source');let nearest=Infinity;for(const r of rows){const box=r.getBoundingClientRect(),distance=Math.abs(e.clientY-(box.top+box.height/2));if(distance<nearest){nearest=distance;target=r;}}rows.forEach(r=>r.classList.toggle('flex-drag-target',r===target&&r!==row));if(e.clientY<100)window.scrollBy(0,-18);else if(e.clientY>innerHeight-100)window.scrollBy(0,18);};
   const end=ev=>{clear();if(!dragging||target===row||!row.isConnected)return;ev.preventDefault();onMove(row,target);};
   const cancel=()=>clear();
   handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',end);handle.addEventListener('pointercancel',cancel);handle.addEventListener('lostpointercapture',cancel);
  });
 }
}
function quickTools(f,d){
 return '<div class="flex-fast-tools"><button class="it2-btn it2-btn-primary" data-flex-action="insert-open">＋ 臨時插入站點</button><button class="it2-btn" data-flex-action="sort-open">≡ 調整順序</button></div>'+quickInsertPanel(f,d)+sortPanel(f,d);
}
function dayView(f,d,i,ds){
 const actual=f.mode==='actual',edit=f.editing;
 const head='<header><div><span class="flex-day-kicker">第 '+(i+1)+' 天</span><h2>'+e(d.date.slice(5).replace('-','/'))+'</h2></div>'+(!actual&&edit?'<label>日期<input type="date" data-flex-date value="'+e(d.date)+'"></label>':actual?'<details class="flex-date-edit"><summary>改日期</summary><label>日期<input type="date" data-flex-date value="'+e(d.date)+'"></label></details>':'')+'</header>';
 const adds='<div class="flex-actions flex-add"><button data-flex-action="add" class="it2-btn">＋ 加地點</button><button data-flex-action="add-alt" class="it2-btn">＋ 加備選</button>'+(ds.length>1&&!d.stops.length?'<button data-flex-action="remove-day" class="it2-btn">移除空白日</button>':'')+'</div>';
 if(!actual)return '<section class="flex-day flex-timeline" data-flex-day="'+e(d.id)+'">'+head+quickTools(f,d)+dayRouteLinks(f,d,i,ds)+d.stops.map((s,j)=>stopCard(s,d,j,d.stops.length,f.mode,edit)).join('')+adds+'</section>';
 const info=outingStatus([d],d.date),focus=info.current;
 const other=d.stops.filter(s=>s.id!==focus?.id);
 const alts=other.filter(s=>s.alternative&&s.status==='pending');
 const backups=focus&&alts.length?'<details class="flex-backup-picker"><summary>改去備案 · '+alts.length+' 個選擇</summary>'+alts.map(s=>'<button class="it2-btn" data-flex-action="choose-alt" data-flex-alt-id="'+e(s.id)+'"><strong>'+e(s.title)+'</strong><small>改去這裡 ›</small></button>').join('')+'</details>':'';
 return '<section class="flex-day flex-outing-day" data-flex-day="'+e(d.id)+'" '+(d.id!==f.selectedDay?'hidden':'')+'>'+head+(focus?stopCard(focus,d,d.stops.indexOf(focus),d.stops.length,f.mode,false,true):'<div class="flex-finished">✓ 今天的主要站點已完成或略過</div>')+(info.next?'<div class="flex-next"><small>下一站</small><strong>'+e(info.next.title)+'</strong><span>'+e(info.next.time||'時間彈性')+'</span></div>':'')+'<div class="flex-progress"><span>已去 '+info.done+'／'+info.total+' 站'+(info.skipped?' · 略過 '+info.skipped:'')+'</span><progress value="'+(info.done+info.skipped)+'" max="'+Math.max(1,info.total)+'"></progress></div>'+quickTools(f,d)+backups+'<details class="flex-rest" '+(f.expandedDays?.has(d.id)?'open':'')+' data-flex-rest="'+e(d.id)+'"><summary>查看全部其他站點（'+other.length+'）</summary>'+other.map(s=>stopCard(s,d,d.stops.indexOf(s),d.stops.length,f.mode)).join('')+'</details>'+adds+'</section>';
}
function quickOverview(days){
 return '<div class="flex-overview-wrap"><button class="it2-btn flex-share-trigger" data-flex-action="share-card">⇧ 產生分享圖卡</button><details class="flex-overview"><summary>一眼看行程 · '+days.length+' 天</summary>'+days.map((d,i)=>'<div class="flex-overview-day"><strong>Day '+(i+1)+' · '+e(d.date.slice(5))+'</strong><ul>'+d.stops.map(s=>'<li class="'+(s.alternative?'flex-overview-alt':'')+'"><span>'+e(s.time||'彈性')+'</span><div>'+e(s.title)+(s.alternative?' <small>備選</small>':'')+(s.note?'<small>'+e(s.note)+'</small>':'')+'</div></li>').join('')+'</ul></div>').join('')+'</details></div>';
}
export function renderFlex(f){
 if(f.mode==='import')return '<section class="it2-page it2-flow flex-page" data-it2-screen="flex"><button class="it2-back" data-flex-action="back">‹ 我的行程</button><h1>貼上或安排行程</h1><p class="it2-lead">單日或多日都可以；LINE、Word 的筆記可整段貼入，或直接新增天數與站點。日期、時間和地點都可再改。</p><div class="flex-panel"><label>行程名稱<input id="flexTitle" value="'+e(f.title)+'" placeholder="例如：嘉義兩天一夜"></label><label>第一天日期<input id="flexStart" type="date" value="'+e(f.start)+'"></label><label>行程內容（選填）<textarea id="flexText" rows="9" placeholder="Day 1&#10;12:00 接嘟嘟 → 麥當勞&#10;14:30 咩咩上樹&#10;Day 2&#10;早餐後 好想兔樂園">'+e(f.text)+'</textarea></label><button data-flex-action="parse" class="it2-btn it2-btn-primary">整理成行程卡</button><small>只整理你提供的內容；時間與連結未填就留空。</small></div><p role="alert">'+e(f.error)+'</p></section>';
 const ds=current(f),actual=f.mode==='actual';
 const chosen=ds.find(d=>d.id===f.selectedDay)||outingStatus(ds,today()).day;
 f.selectedDay=chosen?.id;
 const daysRange=ds.length?ds[0].date.slice(5).replace('-','/')+(ds.length>1?' – '+ds.at(-1).date.slice(5).replace('-','/'):''):'';
 const mainCount=ds.flatMap(d=>d.stops).filter(s=>!s.alternative).length;
 const reviewDraft=journalDraftForReview({...f.trip,title:f.title},f.plan,f.actual,today());
 const nav='<div class="flex-switch"><button data-flex-action="plan" class="it2-btn '+(!actual?'it2-btn-primary':'')+'">原始計畫</button><button data-flex-action="actual" class="it2-btn '+(actual?'it2-btn-primary':'')+'">出遊模式</button><button class="it2-btn" data-flex-action="preview-journal">預覽旅遊日誌</button>'+(!actual&&reviewDraft?'<button class="it2-btn it2-btn-primary" data-flex-action="journal">轉成旅遊日誌</button>':'')+'</div>';
 const canAlign=actual&&f.actual&&f.actual.every(d=>d.stops.every(s=>s.status==='pending'))&&JSON.stringify(f.actual)!==JSON.stringify(actualFromPlan(f.plan));
 const align=canAlign?'<div class="flex-align-note"><span>出遊草稿與原始計畫不同。</span><button class="it2-btn" data-flex-action="align-plan">套用最新版計畫</button></div>':'';
 const sync='<div class="flex-sync"><span role="status" data-flex-sync-status '+(f.dirty?'data-flex-draft-dirty="true"':'')+'>'+e(f.dirty?'有尚未儲存的調整':syncLabel())+'</span><button class="it2-btn" data-flex-action="sync">立即同步</button></div>';
 const sidebar='<aside class="flex-side">'+dayButtons(ds,f.selectedDay)+(!actual?quickOverview(ds)+sync:'')+'</aside>';
 return '<section class="it2-page it2-flow flex-page flex-v14 '+(actual?'flex-in-trip':'')+'" data-it2-screen="flex"><button class="it2-back" data-flex-action="back">‹ 我的行程</button><div class="flex-hero"><span class="flex-day-kicker">'+(actual?'出遊小幫手':'旅行計畫')+' · '+e(daysRange)+'</span><h1>'+e(f.title||'家庭出遊')+'</h1><p>'+ds.length+' 天 · '+mainCount+' 個主要站點</p>'+nav+'</div>'+(f.notice?'<div class="it2-list-notice" role="status"><strong>'+e(f.notice)+'</strong></div>':'')+(!actual&&f.roadDisplay?.length?'<section class="c24-road-preview"><h3>道路車程試算</h3><p>本次查詢，非即時交通；調整站點後請重新查詢。查詢數字僅暫時顯示，儲存的是可編輯的行程時間。</p>'+f.roadDisplay.map(r=>'<div><small>第 '+e(r.day)+' 天</small><span>'+e(r.from)+' → '+e(r.to)+'</span><strong>'+e(r.minutes)+' 分 · '+e(r.km.toFixed(1))+' km</strong></div>').join('')+'<footer>Powered by Google, ©'+new Date().getFullYear()+' Google</footer></section>':'')+(f.anchorWarnings?.length&&!actual?'<details class="c23-warnings"><summary>行前待確認 '+f.anchorWarnings.length+' 項</summary><ul>'+f.anchorWarnings.map(w=>'<li>'+e(w)+'</li>').join('')+'</ul></details>':'')+align+'<div class="flex-layout">'+sidebar+'<div class="flex-content">'+(!actual?'<div class="flex-tools"><button class="it2-btn" data-flex-action="edit-plan">'+(f.editing?'完成編輯':'編輯行程')+'</button><details class="flex-rename" '+(f.editing?'open':'')+'><summary>修改旅遊名稱</summary><label>旅遊名稱<input id="flexTitle" value="'+e(f.title)+'"></label></details></div>':'')+ds.map((d,i)=>dayView(f,d,i,ds)).join('')+(actual?'<p class="flex-mode-note">完成或略過會自動儲存；原始計畫不會被覆蓋。</p>'+sync:'')+'<button class="it2-btn" data-flex-action="add-day">＋ 增加一天</button>'+(actual?'<button class="it2-btn flex-bulk-done" data-flex-action="all-done">按計畫完成剩餘站點</button>':'')+'</div></div><div class="flex-bottom">'+(f.error?'<p role="alert">'+e(f.error)+'</p>':'')+'<button class="it2-btn it2-btn-primary" data-flex-action="save">'+(actual?'儲存出遊進度':'儲存行程')+'</button>'+(actual?'<button class="it2-btn it2-btn-primary" data-flex-action="journal">轉成旅遊日誌</button>':'')+'</div></section>';
}
export function flexInput(f,event){
 const t=event.target;if(t.dataset.flexInsert&&f.insertDraft){const k=t.dataset.flexInsert;if(['title','time','beforeId','done'].includes(k))f.insertDraft[k]=k==='done'?t.checked:t.value;return;}if(t.id==='flexTitle'){f.title=t.value;dirty(f);return;}
 if(t.id==='flexStart'){f.start=t.value;return;}if(t.id==='flexText'){f.text=t.value;return;}
 const d=current(f).find(d=>d.id===t.closest('[data-flex-day]')?.dataset.flexDay);if(!d)return;
 if(t.hasAttribute('data-flex-date')){d.date=t.value;dirty(f);return;}
 const s=d.stops.find(s=>s.id===t.closest('[data-flex-stop]')?.dataset.flexStop);
 if(s&&['title','time','note','url'].includes(t.dataset.flexField)){s[t.dataset.flexField]=t.value;dirty(f);}
}
export async function persistFlex(f){
 if(f.mode!=='actual'){const before=f.actual;refreshActual(f);if(f.dirty&&before&&before===f.actual&&JSON.stringify(f.trip.flex?.planDays||[])!==JSON.stringify(f.plan))f.notice='原始計畫已調整；已另行修改的出遊紀錄仍保留，請在出遊模式調整實際站點。';}
 if(!f.title.trim())throw Error('請填行程名稱');
 if(!validateDays(f.plan)|| (f.actual&&!validateDays(f.actual)))throw Error('請檢查日期、地點名稱及網址（必須是 http 或 https），每一天日期不可重複。');
 const existing=await window.TwinDB.get('itineraries',f.trip.id);
 if((existing?.updatedAt||null)!==f.base)throw Error('這份行程已在其他畫面更新。請先保留目前草稿，重新開啟最新版後再合併。');
 if(existing&&!f.dirty)return existing;
 const next={...f.trip,...projectFlex({...f.trip,title:f.title},f.plan,f.actual)};
 await window.TwinDB.put('itineraries',next);
 f.trip=copy(next);f.base=next.updatedAt;f.dirty=false;f.actualBaseline=copy(f.plan);markTripDirty();window.dispatchEvent(new CustomEvent('trip-local-changed',{detail:{trip:copy(next)}}));return next;
}
export async function flexAction(f,b,{render,back}){
 const a=b.dataset.flexAction;f.error='';f.expandedDays=new Set([...document.querySelectorAll('details[data-flex-rest][open]')].map(x=>x.dataset.flexRest));
 try{
 if(a==='back'){if(f.dirty&&!window.confirm('尚有未儲存調整，確定返回？'))return;return back();}
 if(a==='parse'){f.plan=parseFlexText(f.text,f.start);f.title=f.title.trim()||'家庭出遊';f.mode='plan';f.editing=false;f.dirty=true;return render();}
 if(a==='sync'){retryTripSync();return;}
 if(a==='share-card'){await showTripShareCard(f.title,copy(f.plan));return;}
 if(a==='jump'){f.selectedDay=b.dataset.flexTarget;render();document.querySelector('.flex-day[data-flex-day="'+CSS.escape(b.dataset.flexTarget)+'"]')?.scrollIntoView({block:'start',behavior:'smooth'});return;}
 if(a==='edit-plan'){f.editing=!f.editing;return render();}
 if(a==='plan'||a==='actual'){
  if(a==='actual'){if(!validateDays(f.plan))throw Error('先完成原始計畫再進出遊模式');refreshActual(f);if(!f.actual)f.actual=actualFromPlan(f.plan);}
  if(f.mode!==a){f.selectedDay=null;f.insertDraft=null;f.sortDay=null;}f.mode=a;f.editing=false;return render();
 }
 if(a==='align-plan'){
  if(!f.actual||!f.actual.every(d=>d.stops.every(s=>s.status==='pending'))||!validateDays(f.plan))throw Error('已有出遊紀錄，不能直接覆蓋。');
  if(!window.confirm('以最新版原始計畫重新建立尚未開始的出遊草稿？原始計畫不變，但出遊草稿內的個別調整會被替換。'))return;
  f.actual=actualFromPlan(f.plan);f.actualBaseline=copy(f.plan);f.dirty=true;f.selectedDay=null;await persistFlex(f);f.notice='已套用最新原始計畫。';return render();
 }
 if(a==='save'){await persistFlex(f);f.editing=false;return render();}
 if(a==='preview-journal'){
  if(!validateDays(f.plan))throw Error('先完成原始計畫再預覽日誌。');
  const actualDraft=f.actual?journalDraft({...f.trip,title:f.title},f.actual):null;
  const reviewDraft=journalDraftForReview({...f.trip,title:f.title},f.plan,f.actual,today());
  const draft=reviewDraft||actualDraft||journalDraft({...f.trip,title:f.title},completePlan(actualFromPlan(f.plan)));
  if(!draft)throw Error('先新增至少一個主要地點，再預覽日誌。');
  await window.TwinJournalShell.openPreview({...draft,planned:!actualDraft,canConvert:!!reviewDraft,requiresReview:!!reviewDraft?.requiresReview,onConvert:async()=>{await persistFlex(f);return reviewDraft;}});return;
 }
 if(a==='journal'){
  if(!validateDays(f.plan))throw Error('先完成原始計畫再轉日誌。');
  const draft=journalDraftForReview({...f.trip,title:f.title},f.plan,f.actual,today());
  if(!draft)throw Error('行程尚未開始，也沒有已到訪站點；可先預覽，出遊後再轉日誌。');
  await persistFlex(f);render();await window.TwinJournalShell.openDraft(draft);return;
 }
 if(a==='all-done'){if(!window.confirm('將剩餘主要站點全部標記完成？備選與略過不會加入。'))return;f.actual=completePlan(current(f));f.dirty=true;await persistFlex(f);return render();}
 const ds=current(f);const d=ds.find(d=>d.id===b.closest('[data-flex-day]')?.dataset.flexDay);
 if(a==='add-day'){const last=ds.at(-1)?.date||f.start;const newDay=makeDay(plusDay(last));ds.push(newDay);f.selectedDay=newDay.id;f.editing=f.mode==='plan';f.dirty=true;render();document.querySelector('.flex-day[data-flex-day="'+CSS.escape(newDay.id)+'"]')?.scrollIntoView({block:'start'});return;}
 if(!d)return;
 if(a==='insert-open'){f.insertDraft={dayId:d.id,title:'',time:'',beforeId:f.mode==='actual'?(outingStatus([d],d.date).current?.id||''):'',done:false};f.sortDay=null;render();document.querySelector('[data-flex-insert="title"]')?.focus();return;}
 if(a==='insert-cancel'){f.insertDraft=null;return render();}
 if(a==='insert-confirm'){
  const draft=f.insertDraft;if(!draft||draft.dayId!==d.id)throw Error('請重新選擇日期。');
  const before=copy(d.stops),dirtyBefore=f.dirty;
  insertFlexStop(d,{...draft,done:f.mode==='actual'&&draft.done});dirty(f);
  try{await persistFlex(f);}catch(err){d.stops=before;f.dirty=dirtyBefore;throw err;}
  f.insertDraft=null;f.notice='已插入並儲存站點。';return render();
 }
 if(a==='sort-open'){f.sortDay=f.sortDay===d.id?null:d.id;f.insertDraft=null;return render();}
 if(a==='sort-close'){if(f.dirty)await persistFlex(f);f.sortDay=null;return render();}
 if(a==='drag-move'){
  if(reorderFlexStop(d,b.closest('[data-flex-stop]')?.dataset.flexStop,b.dataset.flexTarget)){dirty(f);if(f.mode==='actual')await persistFlex(f);}
  return render();
 }
 if(a==='choose-alt'){
  const focus=outingStatus([d],d.date).current,alternate=d.stops.find(s=>s.id===b.dataset.flexAltId&&s.alternative&&s.status==='pending');
  if(!focus||!alternate)throw Error('備選已變更，請重新選擇。');
  focus.status='skipped';alternate.alternative=false;
  d.stops.splice(d.stops.indexOf(alternate),1);d.stops.splice(d.stops.indexOf(focus),0,alternate);
  f.dirty=true;await persistFlex(f);return render();
 }
 if(a==='add'||a==='add-alt'){f.editing=f.mode==='plan';if(f.mode==='actual')f.expandedDays.add(d.id);d.stops.push(makeStop('',{alternative:a==='add-alt'}));f.dirty=true;render();const field=document.querySelector('[data-flex-stop="'+d.stops.at(-1).id+'"] [data-flex-field="title"]');if(field?.closest('details'))field.closest('details').open=true;field?.focus();return;}
 if(a==='remove-day'){if(!d.stops.length&&ds.length>1)ds.splice(ds.indexOf(d),1);f.dirty=true;return render();}
 const i=d.stops.findIndex(s=>s.id===b.closest('[data-flex-stop]')?.dataset.flexStop);if(i<0)return;const s=d.stops[i];
 if(a==='alternative')s.alternative=!s.alternative;
 if(a==='done'){s.status=s.status==='done'?'pending':'done';if(s.status==='done')s.alternative=false;}
 if(a==='skip')s.status=s.status==='skipped'?'pending':'skipped';
 if(a==='remove')d.stops.splice(i,1);
 if(a==='prev-day'||a==='next-day'){const to=ds.indexOf(d)+(a==='prev-day'?-1:1);if(to<0||to>=ds.length)throw Error('沒有相鄰日期');d.stops.splice(i,1);ds[to].stops.push(s);}
 if(a==='up'&&i>0)[d.stops[i],d.stops[i-1]]=[d.stops[i-1],d.stops[i]];
 if(a==='down'&&i<d.stops.length-1)[d.stops[i],d.stops[i+1]]=[d.stops[i+1],d.stops[i]];
 f.dirty=true;if(f.mode==='actual'&&['done','skip','up','down','remove','prev-day','next-day'].includes(a)&&validateDays(f.plan)&&validateDays(f.actual))await persistFlex(f);render();
 }catch(err){f.error=err.message||String(err);render();}
}
