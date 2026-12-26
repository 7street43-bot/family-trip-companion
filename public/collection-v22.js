/* Local map and recommendation import. No live route, AI or map API requests. */
(() => {
  'use strict';
  const types={attraction:'景點',hotel:'住宿',restaurant:'餐廳',activity:'其他'};
  const counties=['臺北市','新北市','基隆市','桃園市','新竹市','新竹縣','苗栗縣','臺中市','彰化縣','南投縣','雲林縣','嘉義市','嘉義縣','臺南市','高雄市','屏東縣','宜蘭縣','花蓮縣','臺東縣','澎湖縣','金門縣','連江縣'];
  const esc=(v='')=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const clean=(v,n=300)=>typeof v==='string'?v.trim().slice(0,n):'';
  const norm=v=>clean(v,300).normalize('NFKC').replace(/臺/g,'台').toLowerCase().replace(/[\s・·\-—_，、。()（）]/g,'');
  const county=v=>counties.find(x=>norm(x)===norm(v))||'';
  const coord=e=>e&&Number.isFinite(e.latitude)&&Number.isFinite(e.longitude)&&e.latitude>=20&&e.latitude<=27&&e.longitude>=117&&e.longitude<=124;
  const url=value=>{try{const u=new URL(clean(value,1800));return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:'';}catch{return '';}};
  const urlKey=value=>{const s=url(value);if(!s)return '';const u=new URL(s);u.hash='';for(const k of [...u.searchParams.keys()])if(/^utm_|^fbclid$|^gclid$/i.test(k))u.searchParams.delete(k);return u.href.replace(/\/$/,'');};
  function km(a,b){if(!coord(a)||!coord(b))return Infinity;const r=x=>x*Math.PI/180;const h=Math.sin(r(b.latitude-a.latitude)/2)**2+Math.cos(r(a.latitude))*Math.cos(r(b.latitude))*Math.sin(r(b.longitude-a.longitude)/2)**2;return 12742*Math.asin(Math.sqrt(Math.min(1,h)));}
  const areaMatch=(e,c)=>!c||norm(e.county)===norm(c)||(['嘉義','新竹'].includes(c)&&(norm(e.county).startsWith(norm(c))||norm(e.geoGroup)===norm(c)));
  function duplicate(row,entities){
    const k=urlKey(row.url),n=norm(row.name);
    return entities.find(e=>[e.originalUrl,...(Array.isArray(e.sourceUrls)?e.sourceUrls:[])].filter(Boolean).some(u=>urlKey(u)===k)||
      (norm(e.name)===n && (!county(row.county)||!county(e.county)||areaMatch(e,row.county))));
  }
  function parseRecommendations(raw,entities=[]){
    if(typeof raw!=='string'||raw.length>100000)throw new Error('請貼上不超過 100 KB 的推薦資料。');
    let input;const text=raw.trim().replace(/^\s*```(?:json)?\s*|\s*```\s*$/gi,'');
    try{input=JSON.parse(text);}catch{throw new Error('請貼上 Dot 提供的 JSON 推薦資料（可含程式碼區塊）。');}
    const arr=Array.isArray(input)?input:input?.places;
    if(!Array.isArray(arr)||arr.length<1||arr.length>30)throw new Error('一次匯入 1–30 個推薦。');
    const accepted=[],errors=[];
    for(let i=0;i<arr.length;i++){
      const r=arr[i];if(!r||typeof r!=='object'||Array.isArray(r)){errors.push('第 '+(i+1)+' 筆格式不正確');continue;}
      const item={index:i,name:clean(r.name,100),type:types[r.type]&&Object.hasOwn(types,r.type)?r.type:'attraction',county:county(r.county),district:clean(r.district,40),url:url(r.url),reason:clean(r.reason,400),ageHeight:clean(r.ageHeight,300),facilities:clean(r.facilities,300),duration:clean(r.duration,100),parking:clean(r.parking,150),sourceUrl:url(r.sourceUrl),checkedAt:/^\d{4}-\d{2}-\d{2}$/.test(r.checkedAt||'')?r.checkedAt:''};
      if(!item.name||!item.url){errors.push('第 '+(i+1)+' 筆缺名稱或有效網址');continue;}
      const prior=duplicate(item,entities)||duplicate(item,accepted.map(a=>({name:a.name,county:a.county,originalUrl:a.url})));
      accepted.push({...item,duplicate:!!prior,existingName:prior?.name||''});
    }
    return {rows:accepted,errors};
  }
  function buildImportedEntity(row,id,now){
    return {id,entityType:row.type,name:row.name,county:row.county,district:row.district,cityRaw:row.county,region:'',address:'',latitude:null,longitude:null,originalUrl:row.url,sourceUrls:[...new Set([row.url,row.sourceUrl].filter(Boolean))],note:row.reason,ageNote:'',minAgeMonths:null,maxAgeMonths:null,indoor:null,favorite:false,visited:false,tags:[],coverImage:'',images:[],captureStatus:'ready',captureAutoStatus:'confirmed',createdAt:now,updatedAt:now,decisionEligible:true,decisionConfidence:'U',parentPractical:{ageHeight:row.ageHeight,facilities:row.facilities,duration:row.duration,parking:row.parking,sourceUrl:row.sourceUrl,checkedAt:row.checkedAt,origin:'dot-recommendation'}};
  }
  const status=(v,dict)=>dict[v]||'待確認';
  const yesNo={available:'有',unavailable:'無'};
  const dur={'1-2h':'約 1–2 小時','half-day':'約半天','full-day':'約一天',overnight:'住宿'};
  const sources=new Set(['official','government','first_party','manual']);
  function practical(e){
    const p=e.parentPractical||{},pr=e.decisionFieldProvenance||{};
    const src=url(p.sourceUrl||e.decisionEvidenceUrl);
    const officialAge=pr.decisionAgeNote&&sources.has(pr.decisionAgeNote.sourceType);
    const age=clean(p.ageHeight,300)||clean(e.ageNote,300)||clean(e.decisionAgeNote,300)||'未查到明確年齡／身高限制；不等於沒有限制';
    const ageHint=p.ageHeight?(p.origin==='manual'?'人工補充，出發前以來源公告為準':'Dot 整理，出發前以來源公告為準'):e.ageNote?'原收藏適齡記錄':officialAge?'已有官方／人工查證記錄':e.decisionAgeNote?'既有來源記錄，出發前複核':'未確認';
    const facilities=clean(p.facilities,300)||['哺乳室：'+status(e.nursingRoomStatus,yesNo),'尿布台：'+status(e.babyChangingStatus,yesNo),'親子廁所：'+status(e.familyRestroomStatus,yesNo)].join('・');
    const parking=clean(p.parking,150)||(Array.isArray(e.familyTags)&&e.familyTags.includes('parking')&&!e.familyTags.includes('parkingHard')?'我家實測：停車方便':Array.isArray(e.familyTags)&&e.familyTags.includes('parkingHard')&&!e.familyTags.includes('parking')?'我家實測：停車不便':'待確認');
    const fields=[['年齡 / 身高',age,ageHint],['場域',status(e.environmentType,{indoor:'室內',outdoor:'戶外',mixed:'室內＋戶外'})],['雨天',status(e.rainSuitability,{good:'雨天可考慮',partial:'部分可玩',poor:'不建議雨天'})],['幼兒遊玩',status(e.toddlerFit,{good:'較適合',partial:'部分適合',older:'較適合大童'})],['停留時間',clean(p.duration,100)||dur[e.visitDuration]||'待確認','規劃參考，非保證'],['推車',status(e.strollerFit,{good:'較方便',partial:'部分可用',poor:'可能不便'})],['停車',parking],['育兒設施',facilities]];
    return '<section class="info-box c22-practical"><div class="c22-practical-head"><div><small>出發前看這裡</small><h3>親子適用性</h3></div><span class="badge">未知不猜測</span></div><div class="c22-facts">'+fields.map(([label,value,hint])=>'<div><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong>'+(hint?'<em>'+esc(hint)+'</em>':'')+'</div>').join('')+'</div><p class="helper">資料可能變動。身高、年齡、陪同及開放規定請以當日官方公告為準。'+(p.checkedAt||e.decisionVerifiedAt?' 最近資料日期：'+esc(p.checkedAt||e.decisionVerifiedAt)+'。':'')+'</p><div class="hero-actions">'+(src?'<a class="btn small" href="'+esc(src)+'" target="_blank" rel="noopener noreferrer">查看查證來源</a>':'')+'<button class="btn small" data-c22-edit-facts="'+esc(e.id)+'">補充／修正</button></div></section>';
  }
  const merc=lat=>180/Math.PI*Math.log(Math.tan(Math.PI/4+Math.max(-85,Math.min(85,lat))*Math.PI/360));
  const invMerc=y=>Math.atan(Math.sinh(y*Math.PI/180))*180/Math.PI;
  function projection(rows,focus,scale=1,pan={}){
    const pts=rows.filter(coord);let minX=120.0,maxX=122.0,minY=merc(21.85),maxY=merc(25.4);
    if(pts.length){minX=Math.min(...pts.map(e=>e.longitude));maxX=Math.max(...pts.map(e=>e.longitude));minY=Math.min(...pts.map(e=>merc(e.latitude)));maxY=Math.max(...pts.map(e=>merc(e.latitude)));}
    const baseX=coord(focus)?focus.longitude:(minX+maxX)/2, baseY=coord(focus)?merc(focus.latitude):(minY+maxY)/2;
    const centerX=Math.max(116,Math.min(125,baseX+(Number(pan.x)||0))),centerY=Math.max(merc(20),Math.min(merc(27),baseY+(Number(pan.y)||0)));
    const extentX=coord(focus)?2*Math.max(Math.abs(maxX-baseX),Math.abs(minX-baseX)):maxX-minX;
    const extentY=coord(focus)?2*Math.max(Math.abs(maxY-baseY),Math.abs(minY-baseY)):maxY-minY;
    const w=Math.max(extentX*1.18,.12)/scale,h=Math.max(extentY*1.18,.12)/scale;
    const spanY=Math.max(h,w*440/640),spanX=spanY*640/440;
    const left=centerX-spanX/2,right=centerX+spanX/2,bottom=centerY-spanY/2,top=centerY+spanY/2;
    return {left,right,bottom,top,spanX,spanY,centerLat:invMerc(centerY),x:lon=>(lon-left)/spanX*640,y:lat=>(top-merc(lat))/spanY*440};
  }
  function visibleTiles(p){
    const z=Math.max(0,Math.min(16,Math.floor(Math.log2(360*640/(256*p.spanX))))),n=2**z,step=360/n;
    const firstX=Math.max(0,Math.floor((p.left+180)/step)),lastX=Math.min(n-1,Math.floor((p.right+180)/step));
    const firstY=Math.max(0,Math.floor((180-p.top)/step)),lastY=Math.min(n-1,Math.floor((180-p.bottom)/step));
    const tiles=[];
    for(let y=firstY;y<=lastY;y++)for(let x=firstX;x<=lastX;x++){
      tiles.push({z,x,y,left:((x*step-180)-p.left)/p.spanX*100,top:(p.top-(180-y*step))/p.spanY*100,width:step/p.spanX*100,height:step/p.spanY*100});
    }
    return tiles.length<=48?tiles:[];
  }
  function mapHtml(rows,focus,scale=1,roads=false,pan={},provider='nlsc'){
    const p=projection(rows,focus,scale,pan);
    const paths=(globalThis.TwinCollectionBoundaries||[]).map(c=>c.rings.map(r=>{
      return '<path d="'+r.map((q,i)=>(i?'L':'M')+p.x(q[0]).toFixed(1)+' '+p.y(q[1]).toFixed(1)).join(' ')+'Z"><title>'+esc(c.name)+'</title></path>';
    }).join('')).join('');
    const groups=[];
    for(const e of rows.filter(coord)){
      const x=p.x(e.longitude),y=p.y(e.latitude);
      if(x<0||x>640||y<0||y>440)continue;
      const g=groups.find(g=>Math.hypot(x-g.x,y-g.y)<23);
      if(g)g.items.push(e);else groups.push({x,y,items:[e]});
    }
    const pin=(g,index)=>{const e=g.items[0],active=g.items.some(v=>v.id===focus?.id);const cls=g.items.length>1?'cluster':e.entityType==='hotel'?'hotel':e.entityType==='restaurant'?'restaurant':'attraction',labels=groups.length<=7||active;return '<button type="button" class="c22-pin '+cls+(active?' active':'')+'" style="left:'+(g.x/6.4).toFixed(2)+'%;top:'+(g.y/4.4).toFixed(2)+'%" data-c22-pin="'+esc(e.id)+'" data-c22-cluster="'+g.items.length+'" aria-label="'+esc(g.items.map(v=>v.name).join('、'))+'" title="'+esc(g.items.map(v=>v.name).join('、'))+'">'+(g.items.length>1?g.items.length:cls==='hotel'?'宿':cls==='restaurant'?'餐':'景')+(labels&&g.items.length===1?'<span class="c22-pin-label '+(g.x>420||(!active&&groups.some(other=>other!==g&&other.x>g.x&&other.x-g.x<150&&Math.abs(other.y-g.y)<30))?'left':'')+'">'+esc(e.name)+'</span>':'')+'</button>';};
    const widthKm=p.spanX*111.32*Math.cos(p.centerLat*Math.PI/180),nice=[.1,.2,.5,1,2,5,10,20,50,100,200].filter(x=>x<=widthKm*.28).at(-1)||.1;
    const scalebar='<div class="c22-scale" style="width:'+Math.min(35,nice/widthKm*100).toFixed(1)+'%">'+nice+' km</div>';
    const tiles=roads?visibleTiles(p):[];
    const tileHtml=tiles.map(t=>'<img class="c22-tile" alt="" draggable="false" referrerpolicy="strict-origin-when-cross-origin" src="'+(provider==='osm'?'https://tile.openstreetmap.org/'+t.z+'/'+t.x+'/'+t.y+'.png':'https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/'+t.z+'/'+t.y+'/'+t.x)+'" style="left:'+t.left.toFixed(4)+'%;top:'+t.top.toFixed(4)+'%;width:'+(t.width+.15).toFixed(4)+'%;height:'+(t.height+.15).toFixed(4)+'%">').join('');
    const attribution=roads?(provider==='osm'?'<a class="c22-osm" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">© OpenStreetMap contributors</a>':'<a class="c22-osm" href="https://maps.nlsc.gov.tw/S09SOA/pro/Wmts_ajax_main.jsp" target="_blank" rel="noopener noreferrer">底圖：內政部國土測繪中心</a>'):'';
    return '<div class="c22-map" role="group" aria-label="收藏地點座標地圖"><svg viewBox="0 0 640 440" aria-hidden="true" preserveAspectRatio="none">'+paths+'</svg>'+tileHtml+groups.map(pin).join('')+scalebar+attribution+'<div class="c22-map-legend">● 景點　<span>● 住宿</span>　<em>● 餐廳</em></div></div>';
  }
  globalThis.TwinCollection22=Object.freeze({types,counties,esc,coord,county,norm,url,km,areaMatch,duplicate,parseRecommendations,buildImportedEntity,practical,projection,visibleTiles,mapHtml});
})();
