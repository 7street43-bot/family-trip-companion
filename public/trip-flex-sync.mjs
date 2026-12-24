let timer, pending=false, running=false, last='尚未確認同步';
function report(text){last=text;document.querySelectorAll('[data-flex-sync-status]').forEach(e=>e.textContent=text);}
export function syncLabel(){return last;}
export function markTripDirty(){pending=true;report('已存本機・待同步');schedule();}
function schedule(ms=450){clearTimeout(timer);timer=setTimeout(()=>void attempt(),ms);}
async function attempt(){
 if(running||!pending)return;
 if(!navigator.onLine){report('離線・已存本機，待同步');return;}
 running=true;
 try{
  const api=window.TwinCloudSync;
  const st=await api?.getStatus?.();
  if(!st?.authenticated||!st.originMatch){report('已存本機・登入同一 Email 後同步');return;}
  pending=false;report('同步中…');
  const res=await api.syncNow();
  if(res?.status==='busy'){pending=true;report('待同步');schedule(800);return;}
  if(res?.status!=='ok')throw Error('同步未完成');
  report(pending?'待同步':'已同步');window.dispatchEvent(new CustomEvent('trip-cloud-synced'));
 }catch(err){pending=true;report(/conflict/i.test(String(err))?'有同步衝突・未覆蓋，請至設定核對':'已存本機・同步未完成，稍後再試');}
 finally{running=false;if(pending&&last==='待同步')schedule(800);}
}
export function retryTripSync(){pending=true;schedule(100);}
if(typeof window!=='undefined'){
 window.addEventListener('online',()=>{if(pending) schedule(100);});
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&pending)schedule(100);});
 window.addEventListener('pageshow',()=>{if(pending)schedule(100);});
}
