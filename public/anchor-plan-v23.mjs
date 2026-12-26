import {validDate,plusDay,makeDay,makeStop,safeLink} from './trip-flex-core.mjs';
import {journalEntityIntro} from './journal-reader-core.mjs';
import {venueNotice} from './official-place-hours.mjs';
const norm=value=>String(value||'').normalize('NFKC').replace(/臺/g,'台').trim();
const coord=e=>e&&Number.isFinite(e.latitude)&&Number.isFinite(e.longitude)&&e.latitude>=20&&e.latitude<=27&&e.longitude>=117&&e.longitude<=124;
const mins=t=>/^([01]\d|2[0-3]):[0-5]\d$/.test(t||'')?Number(t.slice(0,2))*60+Number(t.slice(3)):null;
const clock=t=>Number.isFinite(t)&&t>=0&&t<=1439?String(Math.floor(t/60)).padStart(2,'0')+':'+String(Math.round(t%60)).padStart(2,'0'):'';
export const ORIGINS={'新竹市':{latitude:24.803,longitude:120.968},'竹北市':{latitude:24.838,longitude:121.011},'桃園市':{latitude:24.993,longitude:121.301},'台北市':{latitude:25.047,longitude:121.517},'台中市':{latitude:24.143,longitude:120.686},'嘉義市':{latitude:23.481,longitude:120.448},'台南市':{latitude:22.997,longitude:120.205},'高雄市':{latitude:22.627,longitude:120.301}};
export const area=(e,c)=>norm(e.county)===norm(c)||(['嘉義','新竹'].includes(c)&&(norm(e.county).startsWith(c)||norm(e.geoGroup)===c));
export function distanceKm(a,b){if(!coord(a)||!coord(b))return null;const r=x=>x*Math.PI/180;const h=Math.sin(r(b.latitude-a.latitude)/2)**2+Math.cos(r(a.latitude))*Math.cos(r(b.latitude))*Math.sin(r(b.longitude-a.longitude)/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,h)));}
export function travelEstimate(a,b){
 const km=distanceKm(a,b);if(km===null)return null;
 if(km<.1)return {km,minutes:5};
 const minutes=Math.max(10,Math.ceil((km<35?km*1.4/30*60+10:km*1.25/75*60+15)/5)*5);
 return {km,minutes};
}
export function duration(e){
 const v=e?.visitDuration;return e?.entityType==='hotel'?45:e?.entityType==='restaurant'?60:v==='1-2h'?90:v==='half-day'?150:v==='full-day'?330:90;
}
const places=new Set(['attraction','hotel','restaurant']);
export const eligible=e=>e&&places.has(e.entityType)&&e.captureStatus!=='inbox'&&e.placeMatchStatus!=='collection'&&e.decisionEligible!==false&&!/^(全[台臺])|一日遊|二日遊|三日遊|懶人包|景點整理|推薦清單|總整理/.test(e.name||'');
const closed=(e,date)=>/CLOSED|NOT_OPERATIONAL/i.test(e?.businessStatus||'')||venueNotice({...e,title:e?.name},date)?.closed===true;
const ageMismatch=(e,a)=>Number.isFinite(a)&&(Number.isFinite(e.decisionMinAgeMonths)&&a<e.decisionMinAgeMonths||Number.isFinite(e.decisionMaxAgeMonths)&&a>e.decisionMaxAgeMonths)||e.toddlerFit==='older'||e.toddlerAccess==='restricted';
const supported=(e,a)=>!ageMismatch(e,a)&&e.toddlerFit==='good';
const distinct=(stops)=>[...new Map(stops.map(e=>[e.id,e])).values()];
function selectCandidates(entities,{center,county,used,blocked,date,age,radius=20,indoor=false,allowUnknown=false}){
 return entities.filter(e=>eligible(e)&&e.entityType==='attraction'&&!used.has(e.id)&&!blocked.has(e.id)&&!closed(e,date)&&!ageMismatch(e,age)&&(allowUnknown||supported(e,age)))
 .filter(e=>coord(center)?coord(e)&&distanceKm(center,e)<=radius:(county?area(e,county):false))
 .map(e=>({e,km:distanceKm(center,e),score:(supported(e,age)?30:0)+(e.environmentType==='indoor'?(indoor?20:5):e.environmentType==='mixed'?5:0)+(e.visited?-3:5)+(e.familyRating||0)*2-(distanceKm(center,e)||0)*1.1}))
 .sort((a,b)=>b.score-a.score||String(a.e.name).localeCompare(b.e.name,'zh-Hant')).map(x=>x.e);
}
const labelLeg=l=>l?.provider==='google-routes'?'依道路試算安排，出發前重新核對':l?'車程粗估 '+l.minutes+' 分（直線 '+l.km.toFixed(1)+' km；非導航結果）':'車程待確認（無可靠座標）';
const source=e=>safeLink(journalEntityIntro(e)||e.originalUrl||'');
const statusHint=e=>e?.parentPractical?.ageHeight?'限制參考親子適用性卡':'行前確認營業／適齡';
function stopPlace(e,time,note,alternative=false){
 return makeStop(e.name,{entityId:e.id,time,note,url:source(e),address:String(e.address||[e.county,e.district].filter(Boolean).join(' ')),alternative});
}
function assertInput(o){
 if(!validDate(o.date))throw Error('請選有效出遊日期。');
 if(!Number.isInteger(o.days)||o.days<1||o.days>7)throw Error('行程天數請選1–7天。');
 if(mins(o.departure)===null||mins(o.returnTime)===null||(o.days===1&&mins(o.returnTime)<=mins(o.departure)))throw Error('請確認出發與返家時間。');
 if(!(o.anchors||[]).length&&!(o.counties||[]).length)throw Error('請至少選一個主景點、飯店或縣市。');
}
export function buildAnchorPlan(entities,options){
 assertInput(options);
 const {date,days,departure,returnTime,ageMonths,origin='',indoor=false}=options;
 const counties=distinct((options.counties||[]).filter(Boolean).map(id=>({id}))).map(v=>v.id), selected=options.anchors||[];
 const byId=new Map(entities.filter(eligible).map(e=>[e.id,e]));
 if(selected.some(a=>!byId.has(a.id)))throw Error('有主軸收藏已變更，請重新選擇。');
 if(new Set(selected.map(a=>a.id)).size!==selected.length)throw Error('主軸不應重複。');
 const daily=Array.from({length:days},(_,i)=>({at:plusDay(date,i),anchors:[]}));
 const hotels=selected.filter(x=>byId.get(x.id).entityType==='hotel');
 const other=selected.filter(x=>byId.get(x.id).entityType!=='hotel');
 for(const list of [other,hotels])list.forEach((a,index)=>{
   const isHotel=byId.get(a.id).entityType==='hotel';
   const slots=isHotel?Math.max(1,days-1):days;
   const chosen=a.day==null||a.day===''?Math.min(days-1,Math.floor(index*slots/Math.max(1,list.length))):Number(a.day);
   if(!Number.isInteger(chosen)||chosen<0||chosen>=days)throw Error('主軸日期超出行程天數。');
   daily[chosen].anchors.push(byId.get(a.id));
 });
 const blocked=new Set(selected.map(a=>a.id)),used=new Set(),backupUsed=new Set(),warnings=[];
 const home=options.originLocation?.kind==='home'?options.originLocation:null;
 const originPlace=home?{...home,id:'__anchor_origin__',name:'家'}:ORIGINS[origin]?{...ORIGINS[origin],id:'__anchor_origin__',name:origin,kind:'place',label:origin+'（市中心）',source:'city-center'}:null;
 const legKey=(a,b)=>a?.id&&b?.id?JSON.stringify([a.id,b.id]):'';
 const legEstimate=(a,b)=>options.roadLegs?.[legKey(a,b)]||travelEstimate(a,b);
 const fixedDays=options.fixedDays||null, routeDays=[], roadDisplay=[];
 let previousHotel=null,previousLast=null;
 const plan=daily.map(({at,anchors},i)=>{
   const day=i+1,last=i===days-1,dayStart=i===0?mins(departure):540,deadline=last?mins(returnTime):1140;
   const hotelAnchors=anchors.filter(e=>e.entityType==='hotel'),fixed=anchors.filter(e=>e.entityType!=='hotel');
   const hotel=hotelAnchors[0]||previousHotel;
   const county=counties[i%Math.max(1,counties.length)]||fixed[0]?.county||hotel?.county||previousLast?.county||'';
   const anchorRef=fixed.find(coord)||hotelAnchors.find(coord)||previousHotel||null;
   const reference=counties.length&&county&&anchorRef&&!area(anchorRef,county)&&!fixed.length&&!hotelAnchors.length?null:anchorRef;
   const currentOrigin=i===0?originPlace:(previousHotel||previousLast);
   const dayWarnings=[];
   if(hotelAnchors.length>1)dayWarnings.push('同一天選了多間住宿，請確認入住順序。');
   const frozen=fixedDays?.[i];
   if(frozen){hotelAnchors.length=0;hotelAnchors.push(...frozen.map(id=>byId.get(id)).filter(e=>e?.entityType==='hotel'));}
   let primary=frozen?frozen.map(id=>byId.get(id)).filter(e=>e&&e.entityType!=='hotel'):[...fixed];
   // A day without a selected play spot may use one suitable, nearby saved place.
   if(!primary.length&&!frozen){
     const nearby=selectCandidates(entities,{center:reference,county,used,blocked,date:at,age:ageMonths,indoor}).filter(coord);
     const candidate=nearby.find(e=>{
       if(!hotelAnchors.length)return true;
       const hotel=hotelAnchors[0],from=legEstimate(currentOrigin,e),on=legEstimate(e,hotel);
       // With a hotel anchor, don't fill the pre-check-in window unless
       // estimated travel + play + meal buffer fit comfortably.
       return from&&on&&dayStart+from.minutes+duration(e)+on.minutes+(dayStart>=690?30:60)<=960;
     });
     if(candidate)primary.push(candidate);
     else if(!hotelAnchors.length)dayWarnings.push('當日找不到足夠合適的收藏，保留自由安排，不硬湊景點。');
   }
   // When only a county or attractions are selected for a multi-day outing,
   // offer a known nearby hotel (not a reservation); reuse the same hotel for
   // consecutive nights in the same region instead of inventing lodging.
   let lodgingMissing=false;
   if(days>1&&!last&&!hotelAnchors.length&&!hotels.length&&!frozen){
     const lodgingCenter=primary.find(coord)||reference;
     if(!previousHotel||county&&!area(previousHotel,county)){
       const lodging=entities.filter(e=>eligible(e)&&e.entityType==='hotel'&&coord(e)&&supported(e,ageMonths)&&!used.has(e.id)&&!blocked.has(e.id)&&!closed(e,at))
       .filter(e=>lodgingCenter?distanceKm(lodgingCenter,e)<=20:county&&area(e,county))
       .sort((a,b)=>(distanceKm(lodgingCenter,a)||0)-(distanceKm(lodgingCenter,b)||0)||String(a.name).localeCompare(b.name,'zh-Hant'))[0];
       if(lodging)hotelAnchors.push(lodging);else{lodgingMissing=true;dayWarnings.push('住宿尚未決定，請由收藏或訂房網站選擇。');}
     }
   }
   // Keep explicitly selected venue order. For county-based primary, the chosen nearby place is the anchor.
   let provisional=[...primary,...hotelAnchors],lastPlace=provisional.at(-1)||currentOrigin;
   if(last&&hotelAnchors.length&&days>1)dayWarnings.push('最後一天選了飯店，請確認是日間活動還是需要延長住宿。');
   const initialReturn=last?legEstimate(lastPlace,originPlace):null;
   let cutoff=last&&initialReturn?deadline-initialReturn.minutes:deadline;
   if(last&&!initialReturn)dayWarnings.push('返程路線未確認，不能保證準時到家。');
   let cursor=dayStart,prev=currentOrigin,unknownArrival=false,lunch=false;
   const routeStops=[];
   const stops=[makeStop(i===0?(home?'從家出發':origin?origin+'出發':'出發'):(previousHotel?'飯店早餐後出發':'早餐後出發'),{time:clock(dayStart),note:i===0&&home?'以設定的住家為起點，不在分享圖顯示住址。':i===0&&origin?'以市區位置粗估，不是住家地址。':'保留彈性'})];
   const addLunch=()=>{if(lunch)return;lunch=true;const start=cursor>=690?cursor:720;if(start+60<=cutoff){stops.push(makeStop('午餐／休息（餐廳待選）',{time:clock(start),note:'預留約60分鐘；可換成收藏餐廳，雙寶午睡依現場調整。'}));cursor=Math.max(cursor,start+60);}else stops.push(makeStop('午餐／休息（彈性）',{note:'時間依實際行車與孩子狀況調整。'}));};
   if(i===0&&dayStart>=690){stops.push(makeStop('午餐（途中或到達後）',{note:'先預留孩子用餐，不指定未查證的餐廳。'}));lunch=true;cursor+=30;}
   const appendPlace=(e,selectedMain)=>{
     const isHotel=e.entityType==='hotel'&&days>1&&!last,isMeal=e.entityType==='restaurant';
     const leg=legEstimate(prev,e);
     routeStops.push(e);
     if(leg?.provider==='google-routes')roadDisplay.push({day,from:prev?.name||'出發地',to:e.name,minutes:leg.minutes,km:leg.km});
     let arrive=leg?cursor+leg.minutes:cursor;
     if(!leg){unknownArrival=true;dayWarnings.push(e.name+'：車程待確認。');}
     if(isHotel&&arrive<960)arrive=960;
     if(!lunch&&(isMeal||arrive>=720)){if(!isMeal){addLunch();arrive=Math.max(arrive,cursor+(leg?leg.minutes:0));}else lunch=true;}
     const stay=isHotel?45:e.entityType==='hotel'?120:duration(e);
     const warning=closed(e,at)?'已知該日休館／不可營運，請替換或改日。':ageMismatch(e,ageMonths)?'現有資料顯示可能不適合幼兒，請核實限制。':'';
     if(warning)dayWarnings.push(e.name+'：'+warning);
     const over=arrive+stay>cutoff;
     if(over)dayWarnings.push(e.name+'：預估超出當日時間，保留主軸但暫不指定時間。');
     const timing=over||unknownArrival?'':clock(arrive);
     const note=[selectedMain?'你選定的主軸':'附近適合收藏',isHotel?'入住時間需核對':'預留約 '+stay+' 分鐘',labelLeg(leg),warning,statusHint(e)].filter(Boolean).join('；');
     stops.push(stopPlace(e,timing,note));used.add(e.id);cursor=Math.max(cursor,arrive+stay);prev=e;
     if(!lunch&&arrive<720&&cursor>=750){lunch=true;stops.push(makeStop('園內／附近午餐、休息',{time:'午餐時段',note:'與主景點內的停留時間彈性安排，不另硬塞餐廳。'}));}
   };
   for(const e of primary)appendPlace(e,blocked.has(e.id));
   // Only add a primary place when nearby, age-suitable and the time budget remains.
   // If a hotel is selected, protect its check-in buffer; missing route evidence -> backup only.
   if(primary.length&&primary.length<2&&!unknownArrival&&!frozen){
     const near=selectCandidates(entities,{center:prev||reference,county,used,blocked,date:at,age:ageMonths,indoor,radius:15});
     const candidate=near.find(e=>{
       const l=legEstimate(prev,e),back=hotelAnchors.length?legEstimate(e,hotelAnchors[0]):last?legEstimate(e,originPlace):null;
       const latest=hotelAnchors.length?Math.min(cutoff,960):last?deadline-(back?.minutes||0):cutoff;
       return l&&(!last||back||!originPlace)&&cursor+l.minutes+duration(e)+(hotelAnchors.length?(back?.minutes||30):0)+(!lunch?60:0)+30<=latest;
     });
     if(candidate)appendPlace(candidate,false);
   }
   for(const e of hotelAnchors)appendPlace(e,true);
   if(!lunch&&cursor<cutoff&&cutoff>=730)addLunch();
   if(last){
     const estimate=legEstimate(prev,originPlace);
     if(estimate?.provider==='google-routes')roadDisplay.push({day,from:prev?.name||'最後一站',to:originPlace?.name||'返家',minutes:estimate.minutes,km:estimate.km});
     const depart=estimate?deadline-estimate.minutes:null;
     if(depart!==null&&cursor>depart)dayWarnings.push('行程可能趕不上預定到家時間，請縮減或移動主軸。');
     stops.push(makeStop('返程',{time:depart!==null&&cursor<=depart?clock(depart):'',note:estimate?'最晚返程粗估 '+(clock(depart)||'待調整')+'；'+labelLeg(estimate)+'；目標 '+returnTime+' 前到家':'目標 '+returnTime+' 前到家；返程車程待確認'}));
   }else {if(lodgingMissing)stops.push(makeStop('住宿（待選）',{note:'尚未選定飯店，不作為已預訂住宿。'}));stops.push(makeStop('晚餐／回住宿休息',{time:cursor<=1080?clock(Math.max(cursor,1080)):'',note:'不強制晚間景點，依孩子精神狀況選擇。'}));}
   const backupCenter=reference||(counties.length&&prev&&!area(prev,county)?null:prev),backups=selectCandidates(entities,{center:backupCenter,county,used,blocked,date:at,age:ageMonths,indoor:true,allowUnknown:true})
      .filter(e=>!backupUsed.has(e.id)).slice(0,2);
   for(const e of backups){backupUsed.add(e.id);stops.push(stopPlace(e,'','備選；'+(distanceKm(backupCenter,e)!==null?'距主軸直線 '+distanceKm(backupCenter,e).toFixed(1)+' km':'同縣市，距離待確認')+'；'+statusHint(e),true));}
   if(hotelAnchors.length&&days>1&&!last)previousHotel=hotelAnchors.at(-1);
   previousLast=prev;
   routeDays.push({day,origin:currentOrigin,stops:routeStops,destination:last?originPlace:routeStops.at(-1),returnHome:last});
   warnings.push(...dayWarnings.map(w=>'第 '+day+' 天：'+w));
   return makeDay(at,stops);
 });
 if(counties.length>days)warnings.push('選擇縣市多於天數，部分縣市未自動安排；請增加天數或指定主景點。');
 // Remove an alternative on an earlier day if it becomes a primary later.
 for(const d of plan)d.stops=d.stops.filter(s=>!s.alternative||!used.has(s.entityId));
 const title=String(options.title||'').trim()||((counties.length?counties.join('・'):selected.map(x=>byId.get(x.id).county||byId.get(x.id).name).filter((x,i,a)=>a.indexOf(x)===i).slice(0,2).join('・'))||'家庭')+' '+days+'日遊';
 return {plan,title,warnings:[...new Set(warnings)],estimateOnly:!roadDisplay.length,origin:originPlace,routeDays,roadDisplay};
}


export function routeNode(e,key){
 if(!e)return null;
 const address=String(e.address||e.formattedAddress||'').trim();
 const placeId=String(e.googlePlaceId||e.placeId||'').trim();
 if(!placeId&&!coord(e)&&!address)return null;
 return {key,title:e.name||e.label||'地點',...(placeId?{placeId}:{}),...(coord(e)?{latitude:e.latitude,longitude:e.longitude}:{}),...(address?{address}:{})};
}
export async function fetchRoadEstimates(result,fetcher=globalThis.fetch){
 const roadLegs=Object.create(null),issues=[];
 let requestedElements=0,providerUnavailable=false;
 for(const d of result.routeDays){
  if(!d.stops.length)continue;
  if(providerUnavailable){issues.push('第 '+d.day+' 天未查詢：道路服務暫不可用。');continue;}
  const origin=routeNode(d.origin,'origin'),destination=routeNode(d.destination,'destination');
  const stops=d.stops.map(e=>routeNode(e,e.id));
  if(!origin||!destination||stops.some(s=>!s)||stops.length>8){issues.push('第 '+d.day+' 天有地址或位置待補，保留原估算。');continue;}
  const elements=(stops.length+2)**2;
  if(requestedElements+elements>200){issues.push('第 '+d.day+' 天超過本次輕量查詢上限，保留粗估。');continue;}
  requestedElements+=elements;
  try{
   const response=await fetcher('/api/itinerary-route-matrix',{method:'POST',headers:{'content-type':'application/json'},cache:'no-store',signal:typeof AbortSignal?.timeout==='function'?AbortSignal.timeout(22000):undefined,body:JSON.stringify({origin,destination,stops})});
   if(!response.ok){issues.push('第 '+d.day+' 天道路車程未取得，保留原估算。');if([401,403,429,502,503].includes(response.status))providerUnavailable=true;continue;}
   const data=await response.json();
   const expected=['origin',...stops.map(s=>s.key)];
   const legs=data.current?.legs;
   if(data.provider!=='google-routes'||data.routingPreference!=='TRAFFIC_UNAWARE'||!Array.isArray(legs)||legs.length!==stops.length+1)throw Error('unexpected response');
   for(let i=0;i<stops.length;i++){
    const row=legs[i];if(row.fromKey!==expected[i]||row.toKey!==expected[i+1]||!Number.isFinite(row.durationSeconds)||row.durationSeconds<0||!Number.isFinite(row.distanceMeters)||row.distanceMeters<0)throw Error('unexpected leg');
   }
   const tail=legs.at(-1);
   if(tail.fromKey!==expected.at(-1)||!['origin','destination'].includes(tail.toKey)||!Number.isFinite(tail.durationSeconds)||tail.durationSeconds<0||!Number.isFinite(tail.distanceMeters)||tail.distanceMeters<0)throw Error('unexpected return');
   const route=[d.origin,...d.stops];
   const put=(a,b,row)=>{roadLegs[JSON.stringify([a.id,b.id])]={minutes:Math.ceil(row.durationSeconds/60),km:row.distanceMeters/1000,provider:'google-routes'};};
   for(let i=0;i<stops.length;i++)put(route[i],route[i+1],legs[i]);
   if(d.returnHome)put(route.at(-1),d.destination,tail);
  }catch{issues.push('第 '+d.day+' 天道路車程未取得，保留原估算。');providerUnavailable=true;}
 }
 if(issues.length)issues.push('沒有道路資料的路段仍為粗估或待確認；不是 Google 導航結果。');
 return {roadLegs,issues};
}
