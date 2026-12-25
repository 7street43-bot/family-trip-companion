// One debounced sync queue for all local collection, itinerary, pack and
// settings writes. The durable token is stamped with each local DB transaction;
// only the matching successful cloud attempt may clear it.
let timer,pending=false,running=false,last='尚未確認同步',kind='idle',retries=0,conflict=false;
function paint(){
 document.querySelectorAll('[data-flex-sync-status]:not([data-flex-draft-dirty])').forEach(e=>e.textContent=last);
 const labels={idle:'尚未同步',local:'僅存本機',pending:'待同步',syncing:'同步中',ok:'已同步',offline:'離線待同步',error:'同步未完成',conflict:'同步衝突'};
 document.querySelectorAll('[data-family-sync-status]').forEach(e=>{e.textContent=labels[kind]||'同步狀態';e.dataset.syncState=kind;e.title=last;e.setAttribute('aria-label',last);});
}
function report(text,state='idle'){last=text;kind=state;paint();}
export function syncLabel(){return last;}
function schedule(ms=650){clearTimeout(timer);timer=setTimeout(()=>void attempt(),ms);}
export function markTripDirty(){pending=true;conflict=false;retries=0;report(navigator.onLine?'已存本機・待同步':'離線・已存本機，待同步',navigator.onLine?'pending':'offline');schedule();}
function onResult(res){
 if(res?.status==='ok'){
   conflict=false;retries=0;
   if(res.pending){pending=true;report('已存本機・待同步','pending');schedule();}
   else {pending=false;report('已同步','ok');}
 }else if(res?.status==='error'){
   conflict=/conflict/i.test(String(res.error||''));pending=true;
   report(conflict?'部分資料同步衝突，兩方版本均保留；其他資料可同步':'已存本機・同步未完成，稍後再試',conflict?'conflict':'error');
 }
}
async function attempt(){
 if(running||!pending)return;
 if(!navigator.onLine){report('離線・已存本機，待同步','offline');return;}
 running=true;
 try{
   const api=window.TwinCloudSync,st=await api?.getStatus?.();
   if(!st?.authenticated||!st.originMatch){report('已存本機・登入同一帳號後同步','local');return;}
   pending=false;report('同步中…','syncing');
   const res=await api.syncNow();
   if(res?.status==='busy'){pending=true;report('待同步','pending');schedule(800);return;}
   if(res?.status!=='ok')throw Error('同步未完成');
   const hasPending=typeof res.pending==='boolean'?(res.pending||!!(await window.TwinDB?.pendingSyncToken?.())):pending;
   // A user action during the request can stamp a new token. Never clear it
   // from JS; the cloud sync function owns the matching-token acknowledgement.
   onResult({...res,pending:hasPending});
   window.dispatchEvent(new CustomEvent('trip-cloud-synced',{detail:res}));
 }catch(err){
   pending=true;conflict=/conflict/i.test(String(err));report(conflict?'部分資料同步衝突，兩方版本均保留；其他資料可同步':'已存本機・同步未完成，稍後再試',conflict?'conflict':'error');
   if(!conflict&&retries<3){retries++;schedule([2000,6000,15000][retries-1]);}
 }finally{running=false;}
}
export function retryTripSync(){pending=true;conflict=false;retries=0;schedule(100);}
function resume(){if(pending){conflict=false;retries=0;schedule(150);}else void window.TwinDB?.pendingSyncToken?.().then(token=>{if(token){pending=true;report('已存本機・待同步','pending');schedule(150);}}).catch(()=>{});}
if(typeof window!=='undefined'){
 window.addEventListener('twin-local-data-changed',markTripDirty);
 window.addEventListener('twin-cloud-sync-result',e=>onResult(e.detail));
 window.addEventListener('online',resume);
 window.addEventListener('offline',()=>{if(pending)report('離線・已存本機，待同步','offline');});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')resume();});
 window.addEventListener('pageshow',resume);
 // A reload while offline keeps the token; do not depend on an in-memory flag.
 setTimeout(()=>void window.TwinDB?.pendingSyncToken?.().then(token=>{if(token&&!pending){pending=true;report(navigator.onLine?'已存本機・待同步':'離線・已存本機，待同步',navigator.onLine?'pending':'offline');schedule(1700);}}).catch(()=>{}),100);
}
