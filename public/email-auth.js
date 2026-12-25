(() => {
  'use strict';
  const COOLDOWN_KEY='twinEmailLoginCooldown';
  let resendUntil=0,sending=false,verifying=false,passwordBusy=false,googleBusy=false,timer=null;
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
    if(/over_email_send_rate_limit|email rate limit exceeded/i.test(msg+' '+(err?.code||'')))return 3600;
    if(err?.status===429||/rate.limit|too many requests/i.test(msg+' '+(err?.code||'')))return 60;
    return 0;
  }
  function friendlyError(err){
    const msg=String(err?.message||err||'');const code=String(err?.code||'');
    const secs=cooldownFrom(err);
    if(secs)return '寄送或驗證太頻繁，請稍後再試。';
    if(/provider_disabled|provider.*not enabled|unsupported provider/i.test(code+' '+msg))return 'Google 登入尚未啟用，請先保留原有資料，等正式設定完成。';
    if(msg==='google_session_storage_unavailable')return '這個瀏覽器無法保留登入狀態，請用一般瀏覽器開啟正式站。';
    if(msg==='app_password_invalid')return '請輸入 App 專用密碼。';
    if(msg==='app_password_strength')return '請使用 12 至 128 個字元的 App 專用密碼。';
    if(/reauthentication_needed|reauthentication_not_valid|reauthenticate|secure password change/i.test(code+' '+msg))return '為了安全，需要在電腦重新用登入信登入，再設定 App 專用密碼。';
    if(/invalid_credentials|invalid login credentials|invalid_grant/i.test(code+' '+msg))return 'Email 或 App 專用密碼不正確。第一次使用請在已登入的電腦設定密碼。';
    if(/weak_password|password.*(weak|short|strength)/i.test(code+' '+msg))return '密碼不符合安全規定，請改用更長、獨特的密碼。';
    if(msg==='cloud_sync_not_authenticated')return '請先在電腦使用 Email 登入，再設定 App 專用密碼。';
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
    if(send){send.disabled=sending||googleBusy||n>0;label(send,sending?'正在寄送…':n>0?'請等 '+n+' 秒再寄送':'寄送 Email 登入信');}
    if(verify){verify.disabled=verifying||googleBusy;label(verify,verifying?'正在驗證…':'驗證並登入');}
    for(const b of document.querySelectorAll('[data-cloud-password-login],[data-cloud-password-set]'))b.disabled=passwordBusy||sending||verifying||googleBusy;
    const google=document.querySelector('[data-cloud-google-login]');if(google){google.disabled=googleBusy||passwordBusy||sending||verifying;label(google,googleBusy?'正在開啟 Google…':'使用 Google 帳號登入');}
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
        <button class="btn primary full" data-cloud-google-login type="button" style="margin:8px 0">使用 Google 帳號登入</button>
        <div class="helper" style="margin:6px 0 12px">選擇原本同步的 Google 帳號，不必等待登入信。</div>
        <div class="field">
          <label for="cloudEmailLogin">Email</label>
          <input id="cloudEmailLogin" type="email" inputmode="email" autocomplete="email" placeholder="name@example.com" />
        </div>
        <div class="field">
          <label for="cloudAppPassword">App 專用密碼</label>
          <input id="cloudAppPassword" type="password" autocomplete="current-password" maxlength="256" placeholder="輸入 App 專用密碼" />
        </div>
        <button class="btn primary full" data-cloud-password-login type="button" style="margin:8px 0">密碼登入</button>
        <div class="helper" data-email-login-status role="status" style="margin:8px 0 10px">如主畫面 App 的 Google 登入跳到瀏覽器，請在已登入的瀏覽器設定 App 專用密碼，回主畫面 App 用密碼登入。</div>
        <details data-email-fallback>
         <summary>首次設定或忘記密碼：用 Email 登入信</summary>
         <div data-email-send-slot style="margin:8px 0"></div>
         <div class="field" style="margin-bottom:10px">
          <label for="cloudEmailLink">貼上登入連結（備用）</label>
          <input id="cloudEmailLink" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="2048" placeholder="貼上 Gmail 的登入連結" />
         </div>
         <button class="btn primary full" data-cloud-verify-link type="button" style="margin-bottom:10px">驗證並登入</button>
         <div class="helper" style="margin-bottom:8px">電腦瀏覽器可直接點最新信件連結。手機若使用貼上登入連結，不要先點開。</div>
        </details>`;
      const grid=button.closest('.form-grid');if(grid)block.insertBefore(ui,grid);else button.before(ui);
      ui.querySelector('[data-email-send-slot]').append(button);
    }
    const ui=block.querySelector('[data-email-login-ui]');
    if(ui)ui.hidden=button.style.display==='none';
    try{if(ui&&!ui.hidden&&sessionStorage.getItem('twinGoogleLoginError')==='google_account_mismatch'){sessionStorage.removeItem('twinGoogleLoginError');setStatus(block,'這個 Google 帳號不是原本同步帳號；此裝置資料已保留，請選擇原帳號。','error');}}catch(_){}
    if(!block.querySelector('[data-password-setup-ui]')){
      const setup=document.createElement('details');setup.dataset.passwordSetupUi='1';setup.hidden=true;
      setup.innerHTML=`<summary>設定／變更 App 專用密碼</summary><div class="helper" style="margin:8px 0">日後在手機、電腦使用同一個 Email 與 App 專用密碼登入。不使用你的 Gmail 原始密碼。</div>
       <div class="field"><label for="cloudNewPassword">新 App 專用密碼（至少 12 字元）</label><input id="cloudNewPassword" type="password" autocomplete="new-password" maxlength="128"></div>
       <div class="field"><label for="cloudConfirmPassword">再次輸入新密碼</label><input id="cloudConfirmPassword" type="password" autocomplete="new-password" maxlength="128"></div>
       <button type="button" class="btn primary full" data-cloud-password-set style="margin:8px 0">設定 App 專用密碼</button><div data-password-setup-status role="status" class="helper"></div>`;
      const grid=block.querySelector('.form-grid');if(grid)grid.before(setup);else block.append(setup);
    }
    const setup=block.querySelector('[data-password-setup-ui]');
    const signout=block.querySelector('[data-cloud-signout]');
    if(setup)setup.hidden=signout?.style.display==='none'||button.style.display!=='none';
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
  async function handlePassword(ev){
    const login=ev.target?.closest?.('[data-cloud-password-login]'),set=ev.target?.closest?.('[data-cloud-password-set]');
    if(!login&&!set)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    if(passwordBusy||sending||verifying||googleBusy)return;
    const block=(login||set).closest('.setting-block');
    if(set){
      const status=block.querySelector('[data-password-setup-status]');
      const first=block.querySelector('#cloudNewPassword'),second=block.querySelector('#cloudConfirmPassword');
      if(first.value.length<12||first.value.length>128){status.textContent='請使用 12 至 128 個字元的 App 專用密碼。';first.focus();return;}
      if(first.value!==second.value){status.textContent='兩次密碼不一致。';second.focus();return;}
      passwordBusy=true;updateButtons();status.textContent='正在設定…';
      try{
        const password=first.value;first.value='';second.value='';
        await window.TwinCloudSync.setAppPassword(password);
        status.textContent='設定完成！手機可用同一個 Email 和這組 App 專用密碼登入。';
      }catch(err){status.textContent=friendlyError(err);first.focus();}
      finally{passwordBusy=false;updateButtons();}
      return;
    }
    const input=block.querySelector('#cloudEmailLogin'),field=block.querySelector('#cloudAppPassword');
    const email=normalizeEmail(input?.value);if(!validEmail(email)){setStatus(block,'請輸入正確的 Email。','error');input?.focus();return;}
    if(!field?.value){setStatus(block,'請輸入 App 專用密碼。','error');field?.focus();return;}
    passwordBusy=true;updateButtons();setStatus(block,'正在登入…','pending');
    try{
      const password=field.value;field.value='';
      await window.TwinCloudSync.signInWithAppPassword(email,password);
      setStatus(block,'登入成功，正在載入雲端同步。','success');
      try{sessionStorage.setItem('twinReopenSyncSettings','1');}catch(_){}
      location.reload();
    }catch(err){setStatus(block,friendlyError(err),'error');field.focus();}
    finally{passwordBusy=false;updateButtons();}
  }

  async function handleClick(ev){
    const send=ev.target?.closest?.('[data-cloud-login]'),verify=ev.target?.closest?.('[data-cloud-verify-link]');
    if(!send&&!verify)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    const block=(send||verify).closest('.setting-block'),input=block?.querySelector('#cloudEmailLogin'),code=block?.querySelector('#cloudEmailLink');
    const email=normalizeEmail(input?.value);
    if(!validEmail(email)){setStatus(block,'請輸入正確的 Email。','error');input?.focus();return;}
    if(send){
      if(sending||passwordBusy||googleBusy||remaining()>0)return;
      sending=true;updateButtons();setStatus(block,'正在寄送登入信…','pending');
      try{
        await sendMagicLink(email);startCooldown(60);
        setStatus(block,'登入信已寄出。請查看 Gmail（含垃圾郵件），長按最新信件的「Sign in」複製連結，回到這裡貼上。','success');code?.focus();
      }catch(err){
        const wait=cooldownFrom(err);if(wait)startCooldown(wait);
        setStatus(block,wait===3600?'登入服務已達每小時寄信上限，請稍後再試，或使用 Google 帳號登入。':wait?'剛才已寄送或請求過，請先查看信箱；再等 '+wait+' 秒可重新寄送。':friendlyError(err),'error');
      }finally{sending=false;updateButtons();}
      return;
    }
    if(verifying||passwordBusy||googleBusy)return;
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
  async function handleGoogle(ev){
    const button=ev.target?.closest?.('[data-cloud-google-login]');if(!button)return;
    ev.preventDefault();ev.stopImmediatePropagation();
    if(googleBusy||passwordBusy||sending||verifying)return;
    const block=button.closest('.setting-block');googleBusy=true;updateButtons();setStatus(block,'正在開啟 Google 帳號選擇…','pending');
    try{await window.TwinCloudSync.signInWithGoogle();setStatus(block,'已開啟 Google 帳號選擇。若未跳轉，請再開啟一次或使用原瀏覽器。','pending');}
    catch(err){setStatus(block,friendlyError(err),'error');}
    finally{googleBusy=false;updateButtons();}
  }
  document.addEventListener('click',handleGoogle,true);
  document.addEventListener('click',handlePassword,true);
  document.addEventListener('click',handleClick,true);
  document.addEventListener('input',ev=>{
    if(ev.target?.id==='cloudEmailLogin'){
      const code=ev.target.closest('.setting-block')?.querySelector('#cloudEmailLink');if(code)code.value='';
    }
  });
  document.addEventListener('keydown',ev=>{
    if(ev.key==='Enter'&&ev.target?.id==='cloudAppPassword'){ev.preventDefault();ev.target.closest('.setting-block')?.querySelector('[data-cloud-password-login]')?.click();return;}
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
