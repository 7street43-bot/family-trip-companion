import { venueNotice } from '../../public/official-place-hours.mjs';

const DAY=86_400_000;
function isoStamp(date){
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
  const n=Date.parse(date+'T00:00:00Z');
  return Number.isFinite(n)&&new Date(n).toISOString().slice(0,10)===date?n:null;
}
function pointStamp(point){
  const d=point?.date;
  if(!d)return null;
  const hour=point.hour??0, minute=point.minute??0;
  if(![d.year,d.month,d.day,hour,minute].every(Number.isInteger))return null;
  const s=isoStamp([String(d.year).padStart(4,'0'),String(d.month).padStart(2,'0'),String(d.day).padStart(2,'0')].join('-'));
  if(s===null||hour<0||hour>23||minute<0||minute>59)return null;
  if(Number.isInteger(point.day)&&point.day!==new Date(s).getUTCDay())return null;
  return s+(hour*60+minute)*60_000;
}
function localDate(now, offset){
  return new Date(+now+offset*60_000).toISOString().slice(0,10);
}
function hhmm(delta){
  const n=Math.floor(delta/60_000);
  return [Math.floor(n/60),n%60].map(i=>String(i).padStart(2,'0')).join(':');
}
function mergeWindows(ranges,day){
  const intervals=ranges.sort((a,b)=>a[0]-b[0]);
  const merged=[];
  for(const [a,b] of intervals){
    if(b<=a)continue;
    const prev=merged.at(-1);
    if(prev&&a<=prev[1])prev[1]=Math.max(prev[1],b);
    else merged.push([a,b]);
  }
  return merged.map(([a,b])=>({from:hhmm(a-day),to:hhmm(b-day)}));
}

export function deriveVisitEvidence(place,date,{now=new Date()}={}){
  const target=isoStamp(date);
  if(target===null||!Number.isFinite(+now))return [];
  const official=venueNotice(place,date);
  if(official)return [official];
  // The app currently plans in Taiwan, UTC+08. Avoid interpreting a provider
  // date or time for a different/unknown timezone as a Taiwan visit.
  if(place?.utcOffsetMinutes!==480)return [];
  const today=isoStamp(localDate(now,480)),end=target+DAY;
  if(today===null||target<today||target>=today+7*DAY)return [];
  const hours=place.currentOpeningHours;
  if(!hours||!Array.isArray(hours.periods))return [];
  const ranges=[];
  for(const p of hours.periods){
    let from=pointStamp(p.open),to=pointStamp(p.close);
    // Only the literal provider representation of 24/7 is unambiguous when undated.
    if(hours.periods.length===1&&!p.close&&!p.open?.date&&p.open&&[p.open.day,p.open.hour,p.open.minute].every(value=>value===0||value===undefined)&&Object.keys(p.open).some(key=>['day','hour','minute'].includes(key))){
      ranges.push([target,end]);continue;
    }
    if(from===null||to===null||to<=from)return [];
    // Provider clips the last day at 23:59. Do not stretch it into midnight.
    if(to>target&&from<end)ranges.push([Math.max(from,target),Math.min(to,end)]);
  }
  const windows=mergeWindows(ranges,target);
  return windows.length?[{date,source:'provider',windows}]:[{date,source:'provider',closed:true}];
}
