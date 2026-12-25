import {journalReadingSections,journalIntroUrl,journalStopLine} from './journal-reader-core.mjs';

export const validJournalDay=s=>/^\d{4}-\d{2}-\d{2}$/.test(String(s??''))&&!Number.isNaN(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
const unique=arr=>[...new Set((Array.isArray(arr)?arr:[]).map(v=>String(v??'').trim()).filter(Boolean))];
export const newJournalStop=()=>({kind:'stop',title:'',time:'',url:'',note:''});
export const newJournalNote=()=>({kind:'note',text:''});
export function nextJournalDay(date){
 if(!validJournalDay(date))return '';
 const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10);
}
export function makeJournalComposer(input={}){
 const entryDate=String(input.entryDate||''),summary=String(input.summary??''),places=unique(input.places),tags=unique(input.tags);
 const isTrip=tags.includes('行程日誌');
 const parsed=journalReadingSections(summary,places,isTrip);
 const days=parsed.map(section=>({date:section.date||null,items:section.items.map(x=>({...x}))}));
 if(!days.length)days.push({date:validJournalDay(entryDate)?entryDate:null,items:[newJournalNote()]});
 const represented=new Set(days.flatMap(d=>d.items.filter(x=>x.kind==='stop').map(x=>x.title)));
 return {entryDate,days,extraPlaces:places.filter(x=>!represented.has(x)),tags,originalSummary:summary,originalPlaces:places,isTrip,dirty:false};
}
export function composeJournal(model){
 const days=model.days||[],extra=unique(model.extraPlaces),tagSet=unique(model.tags);
 if(!model.dirty)return {summary:model.originalSummary,places:model.originalPlaces,tags:tagSet};
 const stops=days.flatMap(d=>d.items.filter(i=>i.kind==='stop'));
 for(const x of stops){
  const any=[x.title,x.time,x.url,x.note].some(v=>String(v||'').trim());
  if(any&&!String(x.title||'').trim())throw Error('請填寫到訪地點名稱，或移除空白站點。');
  if(/[｜\r\n]/.test(String(x.time||'')))throw Error('時間欄請勿包含分隔符號或換行。');
  if(String(x.url||'').trim()&&!journalIntroUrl(x.url))throw Error('介紹連結請填入有效的 http 或 https 網址。');
 }
 const active=days.filter(d=>d.items.some(i=>i.kind==='stop'?String(i.title||'').trim():String(i.text||'').trim()));
 const structured=model.isTrip||active.length>1||stops.some(s=>String(s.title||'').trim());
 if(structured&&active.some(d=>d.items.some(i=>i.kind==='stop'&&String(i.title||'').trim())&&!validJournalDay(d.date)))throw Error('有到訪地點的日卡需要日期。');
 const text=active.map(d=>{
   const lines=d.items.map(i=>i.kind==='stop'?(i.title?.trim()?journalStopLine({title:i.title.trim(),time:String(i.time||'').trim(),url:i.url,note:String(i.note||'').trim()}):''):String(i.text||'')).filter(v=>v.trim());
   return [...(structured&&validJournalDay(d.date)?[d.date]:[]),...lines].join('\n');
 }).join('\n\n').trim();
 if(text.length>12000)throw Error('日誌內容最多 12,000 字，請分篇記錄。');
 const places=unique([...stops.map(s=>s.title),...extra]);
 const tags=structured?unique([...tagSet,'行程日誌']):tagSet;
 if(places.length+tags.filter(t=>!t.startsWith('@place:')).length>60)throw Error('地點與標籤超過上限，請分篇記錄。');
 return {summary:text,places,tags};
}
// The advanced text editor preserves the original compatibility path, even
// for unusual historical text. It deliberately does not infer new places.
export function composerFromText(model,summary,places){
 return makeJournalComposer({entryDate:model.entryDate,summary,places,tags:model.tags});
}
