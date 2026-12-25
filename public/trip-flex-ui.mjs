import {showTripShareCard} from './trip-share-card.mjs';
import {copy,makeDay,makeStop,plusDay,parseFlexText,validateDays,projectFlex,actualFromPlan,completePlan,journalDraft,safeLink} from './trip-flex-core.mjs';
import {createTrip} from './itinerary-v2-core.mjs';
import {markTripDirty,syncLabel,retryTripSync} from './trip-flex-sync.mjs';
const e=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date());
export function newFlex(){return {trip:createTrip({title:'家庭出遊',date:today()}),plan:[],actual:null,mode:'import',dirty:false,base:null,text:'',error:'',title:'',start:today()};}
export function legacyNotesFlex(trip){
 if(!trip?.id||trip.model==='itinerary-v2'||(trip.stops||[]).length||!String(trip.notes||'').trim())throw Error('只可匯入尚未安排站點的舊行程。');
 return {...newFlex(),trip:{...copy(trip),departureTime:trip.startTime||'09:00'},base:trip.updatedAt||null,text:trip.notes,title:trip.title,start:trip.date,dirty:false};
}
export function existingFlex(trip,{day=false}={}){return {trip:copy(trip),plan:copy(trip.flex.planDays),actual:trip.flex.actualDays?copy(trip.flex.actualDays):null,mode:day?'actual':'plan',dirty:false,base:trip.updatedAt,text:'',error:'',start:trip.date,title:trip.title};}
const current=f=>f.mode==='actual'?(f.actual||(f.actual=actualFromPlan(f.plan))):f.plan;
function maps(s){return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent([s.title,s.address].filter(Boolean).join(' '));}
function field(key,label,value,placeholder=''){return '<label>'+label+'<input data-flex-field="'+key+'" value="'+e(value)+'" placeholder="'+e(placeholder)+'"></label>';}
function stopCard(s,d,i,len,mode){
 const actual=mode==='actual',status=s.status==='done'?'已去':s.status==='skipped'?'略過':s.alternative?'備選':'待出發';
 return '<article class="flex-stop '+(s.alternative?'alt ':'')+e(s.status)+'" data-flex-day="'+e(d.id)+'" data-flex-stop="'+e(s.id)+'"><div class="flex-stop-head"><span class="flex-badge">'+status+'</span><span class="flex-ord">'+(i+1)+'</span></div>'+(actual?'<div class="flex-visit-label"><small>'+e(s.time||'時間彈性')+'</small><strong>'+e(s.title||'新地點')+'</strong>'+(s.note?'<span>'+e(s.note)+'</span>':'')+'</div><details class="flex-detail"><summary>編輯時間、地點、連結</summary><div class="flex-main-fields">'+field('time','時間',s.time,'08:30／下午')+field('title','地點／活動',s.title,'例如：棒棒積木飯店')+'</div>':'<div class="flex-main-fields">'+field('time','時間（可留空）',s.time,'08:30／下午')+field('title','地點／活動',s.title,'例如：棒棒積木飯店')+'</div><details class="flex-detail"><summary>備註、車程、介紹連結</summary>')+field('note','備註／車程',s.note,'約 2 小時、午睡…')+field('url','介紹網址',s.url,'https://…')+'<div class="flex-actions"><button data-flex-action="prev-day" class="it2-btn">移到前一天</button><button data-flex-action="next-day" class="it2-btn">移到後一天</button>'+(actual?'<button class="it2-btn" data-flex-action="up" '+(!i?'disabled':'')+'>往上</button><button class="it2-btn" data-flex-action="down" '+(i===len-1?'disabled':'')+'>往下</button><button class="it2-btn" data-flex-action="remove">移除</button>':'')+'</div></details><div class="flex-actions">'+(actual?'<button class="it2-btn '+(s.status==='done'?'it2-btn-primary':'')+'" data-flex-action="done">'+(s.status==='done'?'✓ 已去（復原）':s.alternative?'加入並完成':'完成這站')+'</button><button class="it2-btn" data-flex-action="skip">'+(s.status==='skipped'?'恢復':'略過')+'</button>':'<button class="it2-btn" data-flex-action="alternative">'+(s.alternative?'設為主要站點':'設為備選')+'</button>')+(s.title&&!/^(返程|回家|到家|接小孩|買午餐|下課接)/.test(s.title)?'<a class="it2-btn flex-link" target="_blank" rel="noopener noreferrer" href="'+e(maps(s))+'">地圖</a>':'')+(safeLink(s.url)?'<a class="it2-btn flex-link" target="_blank" rel="noopener noreferrer" href="'+e(safeLink(s.url))+'">介紹</a>':'')+(actual?'':'<button aria-label="往上" class="it2-btn" data-flex-action="up" '+(!i?'disabled':'')+'>↑</button><button aria-label="往下" class="it2-btn" data-flex-action="down" '+(i===len-1?'disabled':'')+'>↓</button><button class="it2-btn" data-flex-action="remove">移除</button>')+'</div></article>';
}
function quickOverview(days){
 return '<div class="flex-overview-wrap"><button class="it2-btn flex-share-trigger" data-flex-action="share-card">⇧ 產生分享圖卡</button><details class="flex-overview"><summary>一眼看行程 · '+days.length+' 天</summary>'+days.map((d,i)=>'<div class="flex-overview-day"><strong>Day '+(i+1)+' · '+e(d.date.slice(5))+'</strong><ul>'+d.stops.map(s=>'<li class="'+(s.alternative?'flex-overview-alt':'')+'"><span>'+e(s.time||'彈性')+'</span><div>'+e(s.title)+(s.alternative?' <small>備選</small>':'')+(s.note?'<small>'+e(s.note)+'</small>':'')+'</div></li>').join('')+'</ul></div>').join('')+'</details></div>';
}
export function renderFlex(f){
 if(f.mode==='import')return '<section class="it2-page it2-flow flex-page" data-it2-screen="flex"><button class="it2-back" data-flex-action="back">‹ 我的行程</button><h1>貼上或安排行程</h1><p class="it2-lead">單日或多日都可以；LINE、Word 的筆記可整段貼入，或直接新增天數與站點。日期、時間和地點都可再改。</p><div class="flex-panel"><label>行程名稱<input id="flexTitle" value="'+e(f.title)+'" placeholder="例如：嘉義兩天一夜"></label><label>第一天日期<input id="flexStart" type="date" value="'+e(f.start)+'"></label><label>行程內容（選填）<textarea id="flexText" rows="9" placeholder="Day 1&#10;12:00 接嘟嘟 → 麥當勞&#10;14:30 咩咩上樹&#10;Day 2&#10;早餐後 好想兔樂園">'+e(f.text)+'</textarea></label><button data-flex-action="parse" class="it2-btn it2-btn-primary">整理成行程卡</button><small>只整理你提供的內容；時間與連結未填就留空。</small></div><p role="alert">'+e(f.error)+'</p></section>';
 const ds=current(f),actual=f.mode==='actual';
 return '<section class="it2-page it2-flow flex-page" data-it2-screen="flex"><button class="it2-back" data-flex-action="back">‹ 我的行程</button><h1>'+e(f.title||'家庭出遊')+'</h1>'+(f.notice?'<div class="it2-list-notice" role="status"><strong>'+e(f.notice)+'</strong></div>':'')+'<p class="it2-lead">'+(actual?'勾選、略過會自動存進度；原計畫會保留。':'時間可精確、概略或不填。備選地點不會當成必去。')+'</p><div class="flex-switch"><button data-flex-action="plan" class="it2-btn '+(!actual?'it2-btn-primary':'')+'">原始計畫</button><button data-flex-action="actual" class="it2-btn '+(actual?'it2-btn-primary':'')+'">出遊模式</button><button class="it2-btn" data-flex-action="preview-journal">預覽旅遊日誌</button></div><details class="flex-rename"><summary>修改旅遊名稱</summary><label>旅遊名稱<input id="flexTitle" value="'+e(f.title)+'"></label></details><div class="flex-sync"><span role="status" data-flex-sync-status>'+e(f.dirty?'有尚未儲存的調整':syncLabel())+'</span><button class="it2-btn" data-flex-action="sync">立即同步</button></div><nav class="flex-day-jumps" aria-label="選擇日期">'+ds.map((d,i)=>'<button class="it2-btn" data-flex-action="jump" data-flex-target="'+e(d.id)+'">Day '+(i+1)+' · '+e(d.date.slice(5))+'</button>').join('')+'</nav>'+(!actual?quickOverview(ds):'')+ds.map((d,i)=>'<section class="flex-day" data-flex-day="'+e(d.id)+'"><header><h2>Day '+(i+1)+'</h2><label>日期<input type="date" data-flex-date value="'+e(d.date)+'"></label></header>'+d.stops.map((s,j)=>stopCard(s,d,j,d.stops.length,f.mode)).join('')+'<div class="flex-actions"><button data-flex-action="add" class="it2-btn">＋ 加地點</button><button data-flex-action="add-alt" class="it2-btn">＋ 加備選</button>'+(ds.length>1&&d.stops.length===0?'<button data-flex-action="remove-day" class="it2-btn">移除空白日</button>':'')+'</div></section>').join('')+'<button class="it2-btn" data-flex-action="add-day">＋ 增加一天</button><p role="alert">'+e(f.error)+'</p><div class="flex-bottom"><button class="it2-btn it2-btn-primary" data-flex-action="save">'+(actual?'儲存出遊進度':'儲存行程')+'</button>'+(actual?'<button class="it2-btn" data-flex-action="all-done">按計畫完成剩餘站點</button><button class="it2-btn it2-btn-primary" data-flex-action="journal">轉成旅遊日誌</button>':'')+'</div></section>';
}
export function flexInput(f,event){
 const t=event.target;if(t.id==='flexTitle'){f.title=t.value;f.dirty=true;return;}
 if(t.id==='flexStart'){f.start=t.value;return;}if(t.id==='flexText'){f.text=t.value;return;}
 const d=current(f).find(d=>d.id===t.closest('[data-flex-day]')?.dataset.flexDay);if(!d)return;
 if(t.hasAttribute('data-flex-date')){d.date=t.value;f.dirty=true;return;}
 const s=d.stops.find(s=>s.id===t.closest('[data-flex-stop]')?.dataset.flexStop);
 if(s&&['title','time','note','url'].includes(t.dataset.flexField)){s[t.dataset.flexField]=t.value;f.dirty=true;}
}
export async function persistFlex(f){
 if(!f.title.trim())throw Error('請填行程名稱');
 if(!validateDays(f.plan)|| (f.actual&&!validateDays(f.actual)))throw Error('請檢查日期、地點名稱及網址（必須是 http 或 https），每一天日期不可重複。');
 const existing=await window.TwinDB.get('itineraries',f.trip.id);
 if((existing?.updatedAt||null)!==f.base)throw Error('這份行程已在其他畫面更新。請先保留目前草稿，重新開啟最新版後再合併。');
 if(existing&&!f.dirty)return existing;
 const next={...f.trip,...projectFlex({...f.trip,title:f.title},f.plan,f.actual)};
 await window.TwinDB.put('itineraries',next);
 f.trip=copy(next);f.base=next.updatedAt;f.dirty=false;markTripDirty();return next;
}
export async function flexAction(f,b,{render,back}){
 const a=b.dataset.flexAction;f.error='';
 try{
 if(a==='back'){if(f.dirty&&!window.confirm('尚有未儲存調整，確定返回？'))return;return back();}
 if(a==='parse'){f.plan=parseFlexText(f.text,f.start);f.title=f.title.trim()||'家庭出遊';f.mode='plan';f.dirty=true;return render();}
 if(a==='sync'){retryTripSync();return;}
 if(a==='share-card'){await showTripShareCard(f.title,copy(f.plan));return;}
 if(a==='jump'){document.querySelector('.flex-day[data-flex-day="'+CSS.escape(b.dataset.flexTarget)+'"]')?.scrollIntoView({block:'start',behavior:'smooth'});return;}
 if(a==='plan'||a==='actual'){if(a==='actual'&&!f.actual){if(!validateDays(f.plan))throw Error('先完成原始計畫再進出遊模式');f.actual=actualFromPlan(f.plan);f.dirty=true;}f.mode=a;return render();}
 if(a==='save'){await persistFlex(f);return render();}
 if(a==='preview-journal'){
  if(!validateDays(f.plan))throw Error('先完成原始計畫再預覽日誌。');
  const actualDraft=f.mode==='actual'&&f.actual?journalDraft({...f.trip,title:f.title},f.actual):null;
  const draft=actualDraft||journalDraft({...f.trip,title:f.title},completePlan(actualFromPlan(f.plan)));
  if(!draft)throw Error('先新增至少一個主要地點，再預覽日誌。');
  await window.TwinJournalShell.openPreview({...draft,planned:!actualDraft});return;
 }
 if(a==='journal'){
  const draft=journalDraft({...f.trip,title:f.title},current(f));if(!draft)throw Error('還沒有已去的地點，先勾選實際到訪站點。');
  await persistFlex(f);render();await window.TwinJournalShell.openDraft(draft);return;
 }
 if(a==='all-done'){if(!window.confirm('將剩餘主要站點全部標記完成？備選與略過不會加入。'))return;f.actual=completePlan(current(f));f.dirty=true;await persistFlex(f);return render();}
 const ds=current(f);const d=ds.find(d=>d.id===b.closest('[data-flex-day]')?.dataset.flexDay);
 if(a==='add-day'){const last=ds.at(-1)?.date||f.start;ds.push(makeDay(plusDay(last)));f.dirty=true;return render();}
 if(!d)return;
 if(a==='add'||a==='add-alt'){d.stops.push(makeStop('',{alternative:a==='add-alt'}));f.dirty=true;render();const field=document.querySelector('[data-flex-stop="'+d.stops.at(-1).id+'"] [data-flex-field="title"]');if(field?.closest('details'))field.closest('details').open=true;field?.focus();return;}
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
