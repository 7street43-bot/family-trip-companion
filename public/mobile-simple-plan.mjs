import {venueNotice} from './official-place-hours.mjs';
export function minutesLabel(value){
  const safe=Math.max(0,Math.min(1439,Math.round(value)));
  return [Math.floor(safe/60),safe%60].map(x=>String(x).padStart(2,'0')).join(':');
}
export function timeMinutes(value, fallback=540){
  const m=/^(\d\d):(\d\d)$/.exec(value||'');
  return m && Number(m[1])<24 && Number(m[2])<60 ? Number(m[1])*60+Number(m[2]) : fallback;
}
export function isVisitDate(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(s+'T00:00:00Z');
  return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===s;
}
// Time is in the venue's local timezone. The dated feed must not derive from
// openNow; it must provide either an explicit full-day closure or full hours.
export function normalizeVisitEvidence(value){
  if(!Array.isArray(value))return [];
  const rows=[];
  for(const rec of value.slice(0,40)){
    if(!isVisitDate(rec?.date)||!['official','venue','provider'].includes(rec?.source))continue;
    if(rec.closed===true){rows.push({date:rec.date,source:rec.source,closed:true});continue;}
    if(!Array.isArray(rec.windows)||!rec.windows.length||rec.windows.length>8)continue;
    const windows=rec.windows.map(w=>{
      const from=timeMinutes(w?.from,-1),to=w?.to==='24:00'?1440:timeMinutes(w?.to,-1);
      return from>=0&&to>from?{from:w.from,to:w.to}:null;
    });
    if(windows.every(Boolean))rows.push({date:rec.date,source:rec.source,windows});
  }
  return rows;
}
export function visitStatus(candidate,date,time){
  if(!candidate)return 'unknown';
  if(/CLOSED|NOT_OPERATIONAL/i.test(candidate.businessStatus||''))return 'closed';
  if(!isVisitDate(date))return 'unknown';
  const official=venueNotice(candidate,date);
  if(official?.closed)return 'closed';
  const rows=normalizeVisitEvidence(candidate.visitEvidence).filter(x=>x.date===date);
  const entries=official?[...rows.filter(x=>x.source!=='provider'),official]:rows;
  if(entries.some(x=>x.closed))return 'closed';
  const minutes=timeMinutes(time,-1);
  if(!entries.length||minutes<0)return 'unknown';
  // Conflicting complete schedules should not be passed off as verified.
  const matches=entries.map(e=>e.windows.some(w=>minutes>=timeMinutes(w.from,-1)&&minutes<(w.to==='24:00'?1440:timeMinutes(w.to,-1))));
  return matches.every(Boolean)?'open':matches.every(x=>!x)?'closed':'unknown';
}
const point=p=>p&&Number.isFinite(p.latitude)&&Number.isFinite(p.longitude)&&Math.abs(p.latitude)<=90&&Math.abs(p.longitude)<=180;
const equalTitle=(a,b)=>String(a??'').normalize('NFKC').replace(/\s+/g,'').toLowerCase()===String(b??'').normalize('NFKC').replace(/\s+/g,'').toLowerCase();
export function nearbyKm(a,b){
  if(!point(a)||!point(b))return Infinity;
  const rad=x=>x*Math.PI/180;
  const h=Math.sin(rad(b.latitude-a.latitude)/2)**2+Math.cos(rad(a.latitude))*Math.cos(rad(b.latitude))*Math.sin(rad(b.longitude-a.longitude)/2)**2;
  return 12742*Math.asin(Math.sqrt(Math.min(1,h)));
}
export function makeSimpleDraft({anchor,candidates=[],duration='half',departureTime='09:00',date}){
  if(!anchor?.key)return {rows:[],pending:[],closed:[],anchorStatus:'unknown'};
  const seen=new Set([anchor.key]), pending=[], closed=[];
  const nearby=candidates.filter(c=>{
    if(!c?.key||seen.has(c.key)||(c.placeId&&c.placeId===anchor.placeId)||equalTitle(c.title,anchor.title)||nearbyKm(anchor,c)>6)return false;
    seen.add(c.key);
    return true;
  });
  const nearest=(types,origin,time)=>{
    const rows=nearby.filter(c=>types.includes(c.entityType)).sort((a,b)=>nearbyKm(origin,a)-nearbyKm(origin,b)||a.key.localeCompare(b.key));
    let verified=null;
    for(const candidate of rows){
      const status=visitStatus(candidate,date,minutesLabel(time));
      if(status==='open'){verified??=candidate;continue;}
      const item={candidate,time:minutesLabel(time),status};
      (status==='closed'?closed:pending).push(item);
    }
    return verified;
  };
  const start=timeMinutes(departureTime),startAt=start+30;
  const restaurant=anchor.entityType==='restaurant', hotel=anchor.entityType==='hotel';
  const lunchAt=Math.max(hotel?start+45:startAt+(restaurant?60:90),720);
  const restAt=lunchAt+75, afternoonAt=restAt+75;
  const anchorAt=hotel?Math.max(start+30,duration==='half'?900:960):restaurant?Math.max(720,startAt):startAt;
  const anchorStatus=visitStatus(anchor,date,minutesLabel(anchorAt));
  const includeMeal=!restaurant&&lunchAt<=810&&(duration==='day'||lunchAt<=start+270);
  const includeAfternoon=duration==='day'&&afternoonAt<1080&&(!hotel||afternoonAt<anchorAt);
  const canSuggest=anchorStatus!=='closed';
  const meal=canSuggest&&includeMeal?nearest(['restaurant'],anchor,lunchAt):null;
  const space=canSuggest&&includeAfternoon?nearest(['attraction','activity'],meal||anchor,afternoonAt):null;
  const row=(candidate,time,role,note)=>({candidate,time:minutesLabel(time),role,note});
  const rows=[row(anchor,anchorAt,'主地點',hotel?'暫排入住，請核對飯店時間。':'')];
  if(canSuggest&&includeMeal)rows.push(row(meal,lunchAt,'午餐',meal?'兒童椅與現場候位請出發前確認。':'保留午餐時間，餐廳尚未安排。'));
  if(canSuggest&&duration==='day'&&restAt<1140)rows.push(row(null,restAt,'午睡／休息','依雙寶狀況保留彈性。'));
  if(space)rows.push(row(space,afternoonAt,'順遊','估計時間，實際車程請再確認。'));
  return {rows:rows.sort((a,b)=>a.time.localeCompare(b.time)),pending,closed,anchorStatus};
}
export function makeSimpleSchedule(options){return makeSimpleDraft(options).rows;}
export function stopForStorage(stop){
  const {visitEvidence,businessStatus,...rest}=stop;
  const durable=normalizeVisitEvidence(visitEvidence).filter(row=>row.source==='official'||row.source==='venue');
  return durable.length?{...rest,visitEvidence:durable}:rest;
}
