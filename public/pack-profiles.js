// Profile IDs are stable. Legacy rows with no profileId remain the original day list.
(function(g){
 const DAY='day',MULTI='multi';
 const META='packProfile:',TRIP='packTripProfile:',ITEM='packProfileItem:',CHECK='packProfileCheck:';
 const extras=[['clothes','換洗衣物','住宿與過夜'],['sleep','睡衣','住宿與過夜'],['brush','牙刷、牙膏','住宿與過夜'],['diapers','過夜備用尿布','住宿與過夜'],['milk','備用奶粉、奶瓶','住宿與過夜'],['charger','充電器','住宿與過夜']];
 const text=x=>String(x??'').trim();
 const nameKey=x=>text(x).normalize('NFKC').replace(/[\s、，,／/]+/g,'');
 const metaKey=id=>META+id;
 const tripKey=id=>TRIP+id;
 const itemKey=id=>ITEM+id,checkKey=id=>CHECK+id;
 const contextKey=id=>id===DAY?'packContextTripId':'packContextTripId:'+id;
 const itemProfile=item=>item.profileId||DAY;
 const itemCategory=item=>text(item?.cat)||'其他';
 // Existing labels retain their exact values; default categories remain selectable
 // even when the last item in a category is removed.
 function categories(items=[],profileId=DAY){
  const defaults=['衛生','衣物','飲食','其他',...(profileId===MULTI?['住宿與過夜']:[])];
  return [...new Set([...items.map(itemCategory),...defaults])];
 }
 // Non-day records live as individual settings records. Older installed versions
 // only see the original packItems/packState collections and cannot reset new lists.
 function mergeItems(dayItems=[],settings={}){
  return [...dayItems,...Object.entries(settings).filter(([key,item])=>key.startsWith(ITEM)&&item?.id===key.slice(ITEM.length)&&itemProfile(item)!==DAY).map(([,item])=>item)];
 }
 function mergeChecks(dayChecks=[],settings={}){
  return [...dayChecks,...Object.entries(settings).filter(([key,row])=>key.startsWith(CHECK)&&row?.itemId===key.slice(CHECK.length)).map(([,row])=>row)];
 }
 function profiles(settings={}){
  const builtin=[{id:DAY,name:'一日遊'},{id:MULTI,name:'多日遊'}].map(p=>({...p,name:text(settings[metaKey(p.id)]?.name)||p.name,builtin:true}));
  const custom=Object.entries(settings).filter(([k,v])=>k.startsWith(META)&&!['day','multi'].includes(k.slice(META.length))&&v&&text(v.name)).map(([k,v])=>({id:k.slice(META.length),name:text(v.name),builtin:false}));
  return [...builtin,...custom];
 }
 function profileForTrip(settings={},trip=null){
  const explicit=trip?.id&&settings[tripKey(trip.id)];
  if(profiles(settings).some(p=>p.id===explicit))return explicit;
  return trip&&(trip.endDate&&trip.endDate!==trip.date||trip.flex?.planDays?.length>1)?MULTI:DAY;
 }
 function multiSeed(items=[]){
  const source=items.filter(x=>itemProfile(x)===DAY);
  const base=source.map((x,i)=>({...x,id:'pack-multi-copy-'+x.id,profileId:MULTI,order:i+1,updatedAt:x.updatedAt||'2000-01-01T00:00:00.000Z'}));
  const labels=new Set(base.map(x=>nameKey(x.label)));
  for(const [id,label,cat] of extras){if(!labels.has(nameKey(label)))base.push({id:'pack-multi-extra-'+id,profileId:MULTI,label,cat,order:base.length+1,createdAt:'2000-01-01T00:00:00.000Z',updatedAt:'2000-01-01T00:00:00.000Z'});}
  return base;
 }
 function itemsFor(items=[],settings={},id=DAY){
  const own=items.filter(x=>itemProfile(x)===id);
  if(id===MULTI&&!settings[metaKey(id)]) {
   const byId=new Map(multiSeed(items).map(x=>[x.id,x]));for(const x of own)byId.set(x.id,x);
   return [...byId.values()].sort((a,b)=>(a.order||0)-(b.order||0));
  }
  return own.sort((a,b)=>(a.order||0)-(b.order||0));
 }
 function progress(items=[],checks=[],settings={},id=DAY,trip=null){
  const rows=itemsFor(items,settings,id),map=new Map(checks.map(x=>[x.itemId,!!x.checked]));
  const done=rows.filter(x=>map.get(x.id)).length;
  const stale=!!(trip?.id&&done&&String(settings[contextKey(id)]||'')!==String(trip.id));
  return {rows,done,total:rows.length,stale,pct:rows.length?Math.round(done/rows.length*100):0};
 }
 g.TwinPackProfiles=Object.freeze({DAY,MULTI,metaKey,tripKey,itemKey,checkKey,contextKey,itemProfile,itemCategory,categories,mergeItems,mergeChecks,profiles,profileForTrip,multiSeed,itemsFor,progress});
})(globalThis);
