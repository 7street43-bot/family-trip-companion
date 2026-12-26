/* Persistent map viewport. Leaflet is a locally bundled BSD-2-Clause library, loaded only when opening the collection map. */
(() => {
  'use strict';
  let loading=null;
  function loadLeaflet(){
    if(loading)return loading;
    const append=(tag,attrs)=>new Promise((resolve,reject)=>{
      const e=document.createElement(tag);
      Object.assign(e,attrs);
      e.onload=()=>resolve(e);
      e.onerror=()=>{e.remove();reject(new Error('地圖元件載入失敗'));};
      document.head.append(e);
    });
    const js=window.L?.version==='1.9.4'?Promise.resolve():append('script',{src:'./vendor/leaflet/leaflet.js',async:true});
    const css=document.querySelector('link[data-twin-leaflet]')?Promise.resolve():append('link',{rel:'stylesheet',href:'./vendor/leaflet/leaflet.css'}).then(el=>el.dataset.twinLeaflet='1');
    loading=Promise.all([js,css]).then(()=>{if(window.L?.version!=='1.9.4')throw Error('地圖元件版本不符');return window.L;}).catch(e=>{loading=null;throw e;});
    return loading;
  }
  const mapBounds=[[20,116],[27.5,125.5]];
  const initialBounds=[[21.85,119.25],[25.4,122.15]];
  const providers=Object.freeze({
    nlsc:'https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}',
    osm:'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
  });
  function groupPoints(rows,project,radius=31){
    // Group by stable screen distance at the current zoom, never on every pointer move.
    const groups=[];
    for(const e of rows){
      const p=project(e);
      let group=groups.find(g=>Math.hypot(p.x-g.x,p.y-g.y)<radius);
      if(!group){group={x:p.x,y:p.y,items:[]};groups.push(group);}
      group.items.push(e);
    }
    return groups;
  }
  function createViewport(L,element,{onSelect,onStatus,root}){
    const C=window.TwinCollection22;
    const map=L.map(element,{zoomControl:false,attributionControl:false,preferCanvas:true,
      minZoom:6,maxZoom:18,maxBounds:mapBounds,maxBoundsViscosity:.8,
      inertia:true,worldCopyJump:false,touchZoom:true,scrollWheelZoom:true,zoomAnimation:true,
      wheelDebounceTime:65,wheelPxPerZoomLevel:90,bounceAtZoomLimits:false,zoomSnap:1});
    map.createPane('collectionBoundary');map.getPane('collectionBoundary').style.zIndex='190';
    const renderer=L.canvas({pane:'collectionBoundary',padding:.1});
    const boundaries=L.layerGroup();
    for(const county of window.TwinCollectionBoundaries||[]){
      for(const ring of county.rings||[]){
        if(ring.length<3)continue;
        L.polygon(ring.map(c=>[c[1],c[0]]),{renderer,pane:'collectionBoundary',interactive:false,
          color:'#aab4a1',weight:1,fillColor:'#e9e4cf',fillOpacity:1,smoothFactor:2}).addTo(boundaries);
      }
    }
    boundaries.addTo(map);
    L.control.scale({position:'bottomleft',metric:true,imperial:false,maxWidth:90}).addTo(map);
    const markerLayer=L.layerGroup().addTo(map);
    let rows=[],selectedId='',markers=new Map(),tileLayer=null,provider=null,disposed=false,fitDone=false;
    const latLng=e=>[e.latitude,e.longitude];
    const setStatus=s=>{if(!disposed)onStatus?.(s);};
    const defaultStatus='可拖曳、滾輪或雙指縮放；點標記查看收藏。';
    function select(e,source='pin'){
      if(disposed)return;
      onSelect(e.id,source);
    }
    function clusterPopup(group,marker){
      const wrap=document.createElement('div');wrap.className='c25-cluster-popup';
      const title=document.createElement('strong');title.textContent=group.items.length+' 個收藏';wrap.append(title);
      for(const e of group.items){
        const btn=document.createElement('button');btn.type='button';btn.className='c25-cluster-option';btn.textContent=e.name;
        btn.addEventListener('click',ev=>{ev.stopPropagation();map.closePopup();select(e);});wrap.append(btn);
      }
      if(map.getZoom()<18){
        const zoom=document.createElement('button');zoom.type='button';zoom.className='c25-cluster-option c25-zoom-option';zoom.textContent='放大此處';
        zoom.addEventListener('click',ev=>{ev.stopPropagation();map.closePopup();map.setView(marker.getLatLng(),Math.min(18,map.getZoom()+2),{animate:true});});wrap.append(zoom);
      }
      L.DomEvent.disableClickPropagation(wrap);L.DomEvent.disableScrollPropagation(wrap);
      L.popup({autoPan:false,closeButton:true,maxWidth:260}).setLatLng(marker.getLatLng()).setContent(wrap).openOn(map);
    }
    function iconFor(group,showLabels){
      const e=group.items.find(v=>v.id===selectedId)||group.items[0],count=group.items.length,active=group.items.some(v=>v.id===selectedId);
      const cls=count>1?'cluster':e.entityType==='hotel'?'hotel':e.entityType==='restaurant'?'restaurant':'attraction';
      return {html:'<span class="c25-pin '+cls+(active?' active':'')+'">'+(count>1?count:cls==='hotel'?'宿':cls==='restaurant'?'餐':'景')+'</span>'+((showLabels||active)&&count===1?'<span class="c25-pin-name">'+C.esc(e.name)+'</span>':''),
        active, label:group.items.map(v=>v.name).join('、')};
    }
    function updateMarkers(){
      if(disposed||!fitDone)return;
      const zoom=map.getZoom();
      const groups=groupPoints(rows,e=>map.project(latLng(e),zoom));
      const keep=new Set();
      for(const group of groups){
        const key=JSON.stringify(group.items.map(e=>e.id).sort()),anchor=group.items[0],info=iconFor(group,groups.length<=9);
        const signature=info.html;
        let current=markers.get(key);
        const icon=()=>L.divIcon({className:'c25-marker',html:info.html,iconSize:[30,30],iconAnchor:[15,15]});
        if(!current){
          const marker=L.marker(latLng(anchor),{icon:icon(),keyboard:true,title:info.label,alt:info.label,riseOnHover:true});
          current={marker,group,signature};
          marker.on('click',()=>{const g=current.group;if(g.items.length===1)select(g.items[0]);else clusterPopup(g,marker);});
          marker.addTo(markerLayer);
          markers.set(key,current);
        }else{
          current.group=group;
          if(current.signature!==signature){current.marker.setIcon(icon());current.signature=signature;}
        }
        current.marker.setZIndexOffset(info.active?1000:0);
        const el=current.marker.getElement();
        if(el){el.dataset.c22Pin=String(anchor.id);el.dataset.c22Cluster=String(group.items.length);el.setAttribute('aria-label',info.label);el.title=info.label;}
        keep.add(key);
      }
      for(const [key,item] of markers)if(!keep.has(key)){item.marker.remove();markers.delete(key);}
    }
    map.on('zoomend',updateMarkers);
    function fit(){
      const coords=rows.map(latLng);
      if(!coords.length)map.fitBounds(initialBounds,{padding:[20,20],animate:false,maxZoom:10});
      else if(coords.length===1)map.setView(coords[0],14,{animate:false});
      else map.fitBounds(L.latLngBounds(coords),{padding:[35,35],maxZoom:14,animate:false});
      fitDone=true;updateMarkers();
    }
    function setData(next,focus,mode='keep'){
      if(disposed)return;
      rows=next.filter(C.coord).slice().sort((a,b)=>String(a.id).localeCompare(String(b.id)));selectedId=focus?.id||'';
      if(!fitDone||mode==='fit'){fit();}
      else {
        updateMarkers();
        if(mode==='center'&&C.coord(focus))map.panTo(latLng(focus),{animate:true,duration:.22});
      }
    }
    function setProvider(next){
      if(disposed||provider===next)return;
      if(tileLayer){tileLayer.remove();tileLayer=null;}
      provider=next;
      if(!provider){setStatus('離線收藏圖，可拖曳與縮放。');return;}
      if(!providers[provider])return;
      setStatus('道路底圖載入中；收藏位置與地圖操作不需等待。');
      let loaded=0,failed=0;
      const layer=L.tileLayer(providers[provider],{minZoom:0,maxZoom:18,maxNativeZoom:provider==='nlsc'?16:18,
        updateWhenIdle:true,updateWhenZooming:false,keepBuffer:2,detectRetina:false,
        noWrap:true,referrerPolicy:'strict-origin-when-cross-origin',bounds:mapBounds});
      tileLayer=layer;
      layer.on('loading',()=>{loaded=0;failed=0;});
      layer.on('tileload',()=>{loaded++;});
      layer.on('tileerror',()=>{failed++;});
      layer.on('load',()=>{
        if(tileLayer!==layer||disposed)return;
        setStatus(failed&&loaded===0?'道路底圖暫時無法載入，仍可使用離線收藏圖。':failed?'部分道路底圖未載入，收藏與地圖操作仍可使用。':defaultStatus);
      });
      layer.addTo(map);
    }
    function zoom(delta){if(!disposed&&fitDone)map.setZoom(map.getZoom()+delta,{animate:true});}
    let resize;
    if(typeof ResizeObserver!=='undefined'){
      resize=new ResizeObserver(()=>{if(!disposed&&fitDone)map.invalidateSize({animate:false,pan:false});});
      resize.observe(element);
    }
    const observer=new MutationObserver(()=>{if(!root.isConnected)destroy();});
    if(root.parentNode)observer.observe(root.parentNode,{childList:true});
    function destroy(){if(disposed)return;disposed=true;resize?.disconnect();observer.disconnect();map.remove();markers.clear();}
    return Object.freeze({setData,setProvider,zoom,destroy});
  }
  window.TwinCollectionMap25=Object.freeze({loadLeaflet,createViewport,groupPoints});
})();
