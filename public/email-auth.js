(() => {
  'use strict';
  const COOLDOWN_KEY='twinEmailLoginCooldown';
  let resendUntil=0,sending=false,verifying=false,timer=null;
  try {resendUntil=Number(sessionStorage.getItem(COOLDOWN_KEY))||0;} catch (_) {}

  const normalizeEmail=value=>String(value||'').trim().toLowerCase();
  const validEmail=email=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  const remaining=()=>Math.max(0,Math.ceil((resendUntil-Date.now())/1000));
  const statusNode=root=>root?.querySelector('[data-email-login-status]');
  function setStatus(root,message,kind=''){
    const node=statusNode(root);if(!node)return;
    if(node.textContent!==message)node.textContent=message;
    node.dataset.kind=kind;
  }
  function cooldownFrom(err){
    const msg=String(err?.message||err||'');
    const sec=msg.match(/(?:after|in|wait)\s+(\d+)\s*seconds?/i);
    if(sec)return Math.max(1,Math.min(3600,Number(sec[1])));
    if(err?.status===429||/rate.limit|too many requests|over_email_send_rate_limit/i.test(msg+' '+(err?.code||'')))return 60;
    return 0;
  }
  function friendlyError(err){
    const msg=String(err?.message||err||'');const code=String(err?.code||'');
    const secs=cooldownFrom(err);
    if(secs)return '寄送或驗證太頻繁，請稍後再試。';
    if(msg==='email_invalid')return '請輸入正確的 Email。';
    if(msg==='email_link_invalid')return '請貼上最新登入信中「Sign in」的原始連結，不要貼已開啟後的網址。';
    if(msg==='cloud_auth_email_mismatch')return '這封登入信與上方 Email 不一致，請確認信箱後重新寄送。';
    if(msg==='cloud_auth_already_signed_in')return 'App 已登入，請重新整理查看同步狀態。';
    if(/cloud_site_origin_mismatch/.test(msg))return 'Email 登入只允許正式站網址。';
    if(/cloud_sync_not_configured/.test(msg))return '目前尚未連接雲端，請稍後重試。';
    if(/not authorized|signup.*disabled|signups.*not allowed/i.test(msg))return '此帳號目前無法登入，請確認是原本使用的 Email。';
    if(/otp_expired|invalid.*(otp|token)|expired.*(otp|token)|token.*expired|otp.*invalid/i.test(code+' '+msg))return '登入連結已使用或過期，請重新寄送登入信。';
    if(/failed to fetch|network|timeout/i.test(msg))return '網路連線不穩，請確認網路後再試。';
    if(msg==='cloud_auth_session_unverified')return '驗證完成後未能確認登入狀態，請重新開啟 App 後再試。';
    return '登入未完成，請確認信件及網路後再試。';
  }
  function startCooldown(seconds){
    resendUntil=Math.max(resendUntil,Date.now()+seconds*1000);
    try{sessionStorage.setItem(COOLDOWN_KEY,String(resendUntil));}catch(_){}
    updateButtons();
    if(timer===null)timer=setInterval(updateButtons,1000);
  }
  function label(button,value){
    if(!button)return;if(button.textContent!==value)button.textContent=value;
    if(button.getAttribute('aria-label')!==value)button.setAttribute('aria-label',value);
  }
  function updateButtons(){
    const send=document.querySelector('[data-cloud-login]'),verify=document.querySelector('[data-cloud-verify-link]');
    const n=remaining();
    if(send){send.disabled=sending||n>0;label(send,sending?'正在寄送…':n>0?'請等 '+n+' 秒再寄送':'寄送 Email 登入信');}
    if(verify){verify.disabled=verifying;label(verify,verifying?'正在驗證…':'驗證並登入');}
    if(n===0&&timer!==null){clearInterval(timer);timer=null;}
  }
  function patchCloudGateCopy(){
    const api=window.TwinCloudSync;
    if(!api||api.__emailAuthGatePatched||typeof api.cloudGate!=='function')return;
    const original=api.cloudGate.bind(api);
    api.cloudGate=async(...args)=>(await original(...args)||[]).map(row=>row?.id==='auth'&&row?.status==='WAIT'?{...row,detail:'請先使用 Email 登入'}:row);
    Object.defineProperty(api,'__emailAuthGatePatched',{value:true});
  }
  function patchCloudSyncUi(){
    patchCloudGateCopy();
    const button=document.querySelector('[data-cloud-login]'),block=button?.closest('.setting-block');if(!block)return;
    if(!block.querySelector('[data-email-login-ui]')){
      const ui=document.createElement('div');ui.dataset.emailLoginUi='1';
      ui.innerHTML=`
        <div class="field">
          <label for="cloudEmailLogin">Email</label>
          <input id="cloudEmailLogin" type="email" inputmode="email" autocomplete="email" placeholder="name@example.com" />
        </div>
        <div data-email-send-slot style="margin:8px 0"></div>
        <div class="helper" data-email-login-status role="status" style="margin:8px 0 10px">手機主畫面 App：先寄登入信，再打開 Gmail，長按信中「Sign in」並選「複製連結」。回到這個 App 貼上下方即可登入。</div>
        <div class="field" style="margin-bottom:10px">
          <label for="cloudEmailLink">貼上登入連結</label>
          <input id="cloudEmailLink" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="2048" placeholder="貼上 Gmail 的登入連結" />
        </div>
        <button class="btn primary full" data-cloud-verify-link type="button" style="margin-bottom:10px">驗證並登入</button>
        <div class="helper" style="margin-bottom:8px">手機請貼上連結，不要先點開（連結只能用一次）。電腦瀏覽器仍可直接點信件內的登入連結。</div>`;
      const grid=button.closest('.form-grid');if(grid)block.insertBefore(ui,grid);else button.before(ui);
      ui.querySelector('[data-email-send-slot]').append(button);
    }
    const ui=block.querySelector('[data-email-login-ui]');
    if(ui)ui.hidden=button.style.display==='none';
    updateButtons();
    if(remaining()>0&&timer===null)timer=setInterval(updateButtons,1000);
  }
  async function sendMagicLink(rawEmail){
    const email=normalizeEmail(rawEmail);
    if(!validEmail(email))throw new Error('email_invalid');
    if(!window.TwinCloudSync?.sendEmailLoginLink)throw new Error('cloud_sync_not_configured');
    return window.TwinCloudSync.sendEmailLoginLink(email);
  }
  async function verifyLink(rawEmail,rawToken){
    const email=normalizeEmail(rawEmail),token=String(rawToken||'').trim();
    if(!validEmail(email))throw new Error('email_invalid');
    if(!token)throw new Error('email_link_invalid');
    if(!window.TwinCloudSync?.verifyEmailLoginLink)throw new Error('cloud_sync_not_configured');
    return window.TwinCloudSync.verifyEmailLoginLink(email,token);
  }
  async function handleClick(ev){
    const send=ev.target?.closest?.('[data-cloud-login]'),verify=ev.target?.closest?.('[data-cloud-verify-link]');
    if(!send&&!verify)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    const block=(send||verify).closest('.setting-block'),input=block?.querySelector('#cloudEmailLogin'),code=block?.querySelector('#cloudEmailLink');
    const email=normalizeEmail(input?.value);
    if(!validEmail(email)){setStatus(block,'請輸入正確的 Email。','error');input?.focus();return;}
    if(send){
      if(sending||remaining()>0)return;
      sending=true;updateButtons();setStatus(block,'正在寄送登入信…','pending');
      try{
        await sendMagicLink(email);startCooldown(60);
        setStatus(block,'登入信已寄出。請查看 Gmail（含垃圾郵件），長按最新信件的「Sign in」複製連結，回到這裡貼上。','success');code?.focus();
      }catch(err){
        const wait=cooldownFrom(err);if(wait)startCooldown(wait);
        setStatus(block,wait?'剛才已寄送或請求過，請先查看信箱；再等 '+wait+' 秒可重新寄送。':friendlyError(err),'error');
      }finally{sending=false;updateButtons();}
      return;
    }
    if(verifying)return;
    if(!String(code?.value||'').trim()){setStatus(block,'請貼上登入信中的連結。','error');code?.focus();return;}
    verifying=true;updateButtons();setStatus(block,'正在驗證登入連結…','pending');
    try{
      const link=code.value;code.value='';await verifyLink(email,link);
      setStatus(block,'登入成功，正在載入雲端同步。','success');
      // A same-context reload initializes Cloud Sync and Journal from the
      // persistent SDK session. No authentication redirect is involved.
      try{sessionStorage.setItem('twinReopenSyncSettings','1');sessionStorage.removeItem(COOLDOWN_KEY);}catch(_){}
      location.reload();
    }catch(err){setStatus(block,friendlyError(err),'error');code?.focus();}
    finally{verifying=false;updateButtons();}
  }
  document.addEventListener('click',handleClick,true);
  document.addEventListener('input',ev=>{
    if(ev.target?.id==='cloudEmailLogin'){
      const code=ev.target.closest('.setting-block')?.querySelector('#cloudEmailLink');if(code)code.value='';
    }
  });
  document.addEventListener('keydown',ev=>{
    if(ev.key==='Enter'&&ev.target?.id==='cloudEmailLink'){
      ev.preventDefault();ev.target.closest('.setting-block')?.querySelector('[data-cloud-verify-link]')?.click();
    }
  });
  const observer=new MutationObserver(patchCloudSyncUi);
  observer.observe(document.documentElement,{childList:true,subtree:true});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',patchCloudSyncUi,{once:true});
  else patchCloudSyncUi();
  window.TwinEmailAuth={sendMagicLink,verifyLink};
})();
