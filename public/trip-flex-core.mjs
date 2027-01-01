import {createTrip} from './itinerary-v2-core.mjs';
import {journalStopLine,journalEntityIntro} from './journal-reader-core.mjs';
const id=()=>globalThis.crypto?.randomUUID?.()||'flex-'+Date.now()+'-'+Math.random().toString(36).slice(2);
export const copy=o=>JSON.parse(JSON.stringify(o));
export const validDate=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')&&!Number.isNaN(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
export function plusDay(s,n=1){if(!validDate(s))throw Error('請選正確日期');const d=new Date(s+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);}
export function safeLink(s){try{const u=new URL(s);return ['http:','https:'].includes(u.protocol)?u.href:'';}catch{return '';}}
export function makeStop(title='',opts={}){return {id:id(),title:String(title),time:'',note:'',url:'',alternative:false,status:'pending',...opts};}
export function makeDay(date,stops=[]){return {id:id(),date,stops};}
function parseStop(line,alternative=false){
 let raw=line.trim().replace(/^[-•・\u2022]\s*/,'');if(!raw)return null;
 const departure=raw.match(/^(早餐後|午餐後|晚餐後)\s*出發[，,、\s]*預計\s*(\d{1,2}:\d{2}|\d{4})$/);
 if(departure){let t=departure[2];if(/^\d{4}$/.test(t))t=t.slice(0,2)+':'+t.slice(2);const [h,n]=t.split(':').map(Number);if(h<=23&&n<=59)return makeStop('出發',{time:t.padStart(5,'0'),note:departure[1],alternative});}
 const original=raw;
 const matches=[...raw.matchAll(/https?:\/\/[^\s<>"，。；、）]+/g)];
 const links=matches.map(m=>m[0].replace(/[),，。；]+$/,''));
 let linkNote='';
 if(matches.length){
  const first=matches[0], prefix=raw.slice(0,first.index).trim();
  if(prefix&&prefix.replace(/[：:(（\s]+$/,'').trim()){
   raw=prefix.replace(/[：:(（\s]+$/,'').trim();
   linkNote=matches.map((m,i)=>original.slice(m.index+m[0].length,matches[i+1]?.index??original.length).replace(/^[)）:：\s]+/,'').replace(/[(（\s]+$/,'').trim()).filter(Boolean).join(' ');
  }else raw=raw.replace(/https?:\/\/[^\s<>"，。；、）]+/g,'').trim().replace(/[：:]$/,'');
 }
 if(!raw&&links.length)return makeStop('',{url:links[0],alternative,note:links.slice(1).join('\n')});
 let time='';const m=raw.match(/^(最晚\s*)?(\d{1,2}:\d{2}|[0-2]\d[0-5]\d|早餐後|午餐後|晚餐後|上午|下午|晚餐|午餐|早餐)\s*(?:[：:、]\s*|\s+|(?=[\u3400-\u9fff]))/);
 if(m){let t=m[2];if(/^\d{4}$/.test(t))t=t.slice(0,2)+':'+t.slice(2);if(/^\d{1,2}:\d{2}$/.test(t)){const [h,n]=t.split(':').map(Number);if(h>23||n>59)t='';}if(t){time=(m[1]||'')+t;raw=raw.slice(m[0].length);}}
 let note='';const notes=raw.match(/[（(]([^()（）]+)[）)]/g)||[];if(notes.length){note=notes.join(' ');raw=raw.replace(/[（(]([^()（）]+)[）)]/g,'').trim();}
 return makeStop(raw.trim().replace(/[：:]$/,'')||'未命名地點',{time,note:[note,linkNote,...links.slice(1)].filter(Boolean).join('\n'),url:links[0]||'',alternative});
}
export function parseFlexText(text,startDate){
 if(!validDate(startDate))throw Error('請選正確日期');
 const days=[makeDay(startDate)];let day=days[0],alt=false;
 for(const l of String(text||'').split(/\r?\n/)){
  const line=l.trim();if(!line)continue;
  const heading=line.match(/^(?:第([一二三四五六七八九十\d]+)[日天]|day\s*(\d+)|D(\d+)|第(\d+)天)\s*[：:]?\s*(.*)$/i);
  if(heading){const cn={一:1,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10};const n=cn[heading[1]]||Number(heading[1]||heading[2]||heading[3]||heading[4]);if(n>=1&&n<=30){while(days.length<n)days.push(makeDay(plusDay(startDate,days.length)));day=days[n-1];alt=false;if(heading[5]){const s=parseStop(heading[5]);if(s)day.stops.push(s);}continue;}}
  if(/^(備選|備案|額外安排|可額外安排|然後，?以下是行程可額外安排)/.test(line)){alt=true;const tail=line.split(/[：:]/).slice(1).join(':');if(!tail)continue;const s=parseStop(tail,true);if(s)day.stops.push(s);continue;}
  if(/^晚餐後\s*[：:]\s*[1１][、.]/.test(line)){for(const part of line.replace(/^晚餐後\s*[：:]/,'').split(/[1-9１-９][、.]/).filter(Boolean)){const s=parseStop(part,true);if(s){s.time='晚餐後';day.stops.push(s);}}continue;}
  const pieces=line.split(/\s*(?:--?>|==>|→|➜|⇒)\s*/);
  for(const part of pieces){
   const deadline=part.match(/^(?:午後|下午)?最晚(?:玩到)?\s*(\d{4}|\d{1,2}:\d{2})\s*(?:要)?(返程|出發)[。；]\s*(\d{4}|\d{1,2}:\d{2})前(.*)$/);
   if(deadline){const fmt=t=>t.length===4&&!t.includes(':')?t.slice(0,2)+':'+t.slice(2):t;day.stops.push(makeStop(deadline[2],{time:'最晚 '+fmt(deadline[1]),alternative:alt}),makeStop(deadline[4],{time:fmt(deadline[3])+' 前',alternative:alt}));continue;}
   const or=part.match(/^(.*?)(?:\s+)或\s*(.+)$/);if(or&&/^(午餐|晚餐|早餐)[：:]/.test(part)){const main=parseStop(or[1],alt),backup=parseStop(or[2],true);if(main)day.stops.push(main);if(backup){backup.time=main?.time||'午餐';day.stops.push(backup);}continue;}
   const s=parseStop(part,alt);if(!s)continue;
   if(!s.title&&s.url){day.stops.push({...s,title:'待填地點名稱'});}
   else day.stops.push(s);
  }
 }
 return days;
}
export function validateDays(days){return Array.isArray(days)&&days.length>0&&days.every(d=>validDate(d.date)&&Array.isArray(d.stops)&&d.stops.every(s=>s.title.trim()&&(!s.url||safeLink(s.url))))&&new Set(days.map(d=>d.date)).size===days.length&&days.some(d=>d.stops.length);}
export function projectFlex(trip,planDays,actualDays=null){
 const days=copy(planDays).sort((a,b)=>a.date.localeCompare(b.date));const actual=actualDays?copy(actualDays).sort((a,b)=>a.date.localeCompare(b.date)):null;
 const chosen=actual||days;
 const stops=chosen.flatMap(d=>d.stops.filter(s=>!s.alternative&&s.status!=='skipped').map(s=>({id:s.id,kind:'custom',title:s.title,plannedTime:s.time,note:s.note,dayDone:s.status==='done',done:s.status==='done',flexDate:d.date})));
 const base=createTrip({...trip,date:chosen[0]?.date||trip.date,stops});
 // Existing home reads the first/next stop projection; the rich plan remains the source.
 base.stops=base.stops.map((s,i)=>({...s,done:stops[i]?.done,flexDate:stops[i]?.flexDate}));
 return {...base,flex:{version:1,planDays:days,actualDays:actual},endDate:chosen.at(-1)?.date||base.date,status:'planned'};
}
// Add from a saved place to the authoritative daily plan, not its flat projection.
export function addSavedPlace(plan,actual,entity,{dayId,beforeId='',time='',alternative=false}={}){
 const days=copy(plan), day=days.find(d=>d.id===dayId);
 if(!day||!entity?.id||!String(entity.name||'').trim())throw Error('行程日期或收藏已變更，請重新選擇。');
 const same=s=>s.entityId===entity.id||(!s.entityId&&s.title.trim().normalize('NFKC')===entity.name.trim().normalize('NFKC'));
 if(day.stops.some(same))throw Error('這個景點已在這一天，不需要重複加入。');
 const stop=makeStop(entity.name.trim(),{entityId:entity.id,time:String(time).trim(),alternative:!!alternative,url:journalEntityIntro(entity),address:String(entity.address||[entity.county,entity.district].filter(Boolean).join(' ')),note:''});
 const index=beforeId?day.stops.findIndex(s=>s.id===beforeId):day.stops.length;
 if(index<0)throw Error('站點順序已變更，請重新選擇。');
 day.stops.splice(index,0,stop);
 const progress=actual?copy(actual):null;
 if(progress){
  let actualDay=progress.find(d=>d.id===day.id||d.date===day.date);
  if(!actualDay){actualDay={id:day.id,date:day.date,stops:[]};progress.push(actualDay);}
  if(!actualDay.stops.some(same)){
   const at=beforeId?actualDay.stops.findIndex(s=>s.id===beforeId):-1;
   actualDay.stops.splice(at<0?actualDay.stops.length:at,0,copy(stop));
  }
 }
 return {plan:days,actual:progress,stop};
}
// A positional insert is scoped to a single day and never changes other stops.
export function insertFlexStop(day,{title,time='',url='',beforeId='',done=false}={}){
 const name=String(title||'').trim(), link=String(url||'').trim();
 if(!name)throw Error('請輸入地點名稱。');
 if(link&&!safeLink(link))throw Error('介紹網址須為 http 或 https。');
 const index=beforeId?day.stops.findIndex(s=>s.id===beforeId):day.stops.length;
 if(index<0)throw Error('插入位置已變更，請重新選擇。');
 const stop=makeStop(name,{time:String(time).trim(),url:link,status:done?'done':'pending'});
 day.stops.splice(index,0,stop);return stop;
}
export function reorderFlexStop(day,fromId,toId){
 const from=day.stops.findIndex(s=>s.id===fromId),to=day.stops.findIndex(s=>s.id===toId);
 if(from<0||to<0)throw Error('站點已變更，請重新選擇。');
 if(from===to)return false;
 const [stop]=day.stops.splice(from,1);day.stops.splice(to,0,stop);return true;
}
export function actualFromPlan(plan){return copy(plan).map(d=>({...d,stops:d.stops.map(s=>({...s,status:'pending'}))}));}
// An opened-but-untouched outing is a projection, not a second frozen plan.
export function refreshUntouchedActual(previousPlan, nextPlan, actual) {
 if(!actual) return null;
 return JSON.stringify(actual)===JSON.stringify(actualFromPlan(previousPlan))
  ? actualFromPlan(nextPlan) : actual;
}
export function outingStatus(days,date) {
 const ordered=[...days].sort((a,b)=>a.date.localeCompare(b.date));
 const day=ordered.find(d=>d.date===date)||ordered.find(d=>d.date>date)||ordered.at(-1);
 const main=(day?.stops||[]).filter(s=>!s.alternative);
 const pending=main.filter(s=>s.status==='pending');
 return {day,current:pending[0]||null,next:pending[1]||null,done:main.filter(s=>s.status==='done').length,skipped:main.filter(s=>s.status==='skipped').length,total:main.length};
}
export function completePlan(actual){return copy(actual).map(d=>({...d,stops:d.stops.map(s=>s.alternative||s.status==='skipped'?s:s.status==='pending'?{...s,status:'done'}:s)}));}
export function journalDraft(trip,actual){
 const visited=actual.map(d=>({...d,stops:d.stops.filter(s=>s.status==='done'&&!s.alternative)})).filter(d=>d.stops.length);
 const places=[...new Set(visited.flatMap(d=>d.stops.map(s=>s.title)))];
 if(!places.length)return null;
 return {entryDate:visited[0].date,title:trip.title,places,tripRef:trip.id,tags:['行程日誌'],summary:visited.map(d=>d.date+'\n'+d.stops.map(s=>journalStopLine({time:s.time,title:s.title,note:s.note,url:s.url})).join('\n')).join('\n\n')};
}

// Journal conversion is a reviewable copy, never a write to plan/actual status.
// Include elapsed, unmarked main stops for review; explicit skips and unused
// alternatives are excluded. Future unvisited stops remain planning only.
export function journalDraftForReview(trip,plan,actual,asOf){
 const source=Array.isArray(actual)?actual:actualFromPlan(plan);
 let unconfirmed=0;
 const candidates=source.map(d=>({...d,stops:d.stops.filter(s=>!s.alternative&&s.status!=='skipped'&&(s.status==='done'||d.date<=asOf)).map(s=>{
  if(s.status!=='done')unconfirmed++;
  return {...s,status:'done'};
 })}));
 const draft=journalDraft(trip,candidates);
 return draft?{...draft,requiresReview:unconfirmed>0,unconfirmed}:null;
}
