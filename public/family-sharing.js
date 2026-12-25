(() => {
  'use strict';
  const selector='[data-family-sharing-ui]';
  const active=new WeakMap();
  const channel=typeof BroadcastChannel==='function'?new BroadcastChannel('twin-family-workspace-v19'):null;
  let switchingLocally=false;
  function setStatus(root,text,kind=''){const n=root?.querySelector('[data-family-status]');if(n){n.textContent=text;n.dataset.kind=kind;n.style.color=kind==='error'?'#a12b35':kind==='success'?'#236c48':'';}}
  function friendly(error){
    const msg=String(error?.message||error||'');
    const rules=[
      ['workspace owner required','只有家庭管理者可以執行這項操作。'],
      ['invite email invalid','請輸入正確的 Google 帳號 Email。'],
      ['email_invalid','請輸入正確的 Email。'],
      ['invite own account','這就是你的帳號，不需要邀請自己。'],
      ['already family member','這個帳號已加入家庭。'],
      ['invite_token_invalid','邀請碼不完整，請重新複製。'],
      ['invite account mismatch','邀請碼只適用於指定且已驗證的 Google 帳號。請確認登入身份。'],
      ['invite expired','邀請碼已過期，請家人重新建立。'],
      ['invite already used','這個邀請碼已使用或成員資格已取消。'],
      ['invite revoked','邀請碼已撤銷，請家人重新建立。'],
      ['invite invalid','找不到這組邀請碼。'],
      ['workspace_sync_busy','同步正在進行，請稍候完成再操作。'],
      ['cloud_sync_conflict','目前有尚未解決的同步衝突，先保留雙方資料，暫不切換。'],
      ['workspace_pre_switch_sync_failed','還有尚未同步的修改，資料沒有被覆蓋。先完成同步再切換。'],
      ['workspace_local_changed','切換前資料又有變動，沒有覆蓋，請重試。'],
      ['workspace_scope_changed_reload','另一個分頁已切換家庭，請重新載入。'],
      ['workspace_access_denied','目前無法存取這個家庭。可切回自己的家庭，原資料不會混合。'],
      ['workspace_shared_unsynced_signout','有尚未同步的家人資料，請先保留需要的內容再切換。'],
      ['cloud_sync_not_authenticated','請先登入自己的 Google 帳號。']
    ];
    for(const [needle,text] of rules)if(msg.includes(needle))return text;
    return '目前無法完成操作，資料保持原狀。請確認網路後再試。';
  }
  function node(tag,text,cls){const e=document.createElement(tag);if(text!=null)e.textContent=text;if(cls)e.className=cls;return e;}
  function button(text,action,id){const b=node('button',text,'btn small');b.type='button';b.dataset.familyAction=action;if(id)b.dataset.familyId=id;return b;}
  function formatDate(raw){if(!raw)return '';const d=new Date(raw);return Number.isFinite(+d)?d.toLocaleString('zh-TW',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',timeZone:'Asia/Taipei'}):'';}
  function renderList(root,management){
    for(const [kind,items] of [['members',management.members],['invites',management.invites]]){
      const target=root.querySelector('[data-family-list="'+kind+'"]');target.replaceChildren();
      if(!items.length){target.append(node('p',kind==='invites'?'沒有待使用邀請碼。':'尚無其他家庭成員。','helper'));continue;}
      for(const item of items){
        const row=node('div',null,'family-share-row');
        const left=node('div',null);left.append(node('strong',item.email||'家庭成員'));
        left.append(node('small',kind==='invites'?('有效至 '+formatDate(item.expiresAt)):item.role==='owner'?'家庭管理者':'共編成員'));
        row.append(left);
        if(kind==='invites')row.append(button('撤銷','revoke',item.id));
        if(kind==='members'&&item.role!=='owner')row.append(button('移除','remove',item.userId));
        target.append(row);
      }
    }
  }
  async function refresh(root){
    if(!root.isConnected)return;const api=window.TwinCloudSync;const state=active.get(root);if(!api||!state||state.refreshing||state.busy)return;
    state.refreshing=true;
    try{
      const st=await api.getStatus();if(!root.isConnected)return;
      root.querySelector('[data-family-login]').hidden=!!st.authenticated;
      root.querySelector('[data-family-controls]').hidden=!st.authenticated;
      if(!st.authenticated){setStatus(root,'請先用上方 Google 登入，便可邀請家人或加入家庭。');return;}
      // Do not implicitly fall back to personal data after membership removal.
      if(!st.workspaceId)await api.ensureWorkspace();
      const all=await api.listWorkspaces();if(!root.isConnected)return;
      const selected=all.find(w=>w.active)||null;state.current=selected;
      const select=root.querySelector('[data-family-workspace]');select.replaceChildren();
      if(!selected){const op=node('option','目前家庭已無法存取');op.value='';op.disabled=true;op.selected=true;select.append(op);}
      for(const w of all){const op=node('option',w.name+(w.role==='owner'?'（管理者）':'（共編成員）'));op.value=w.id;op.selected=w.active;select.append(op);}
      root.querySelector('[data-family-current]').textContent=selected?(selected.name+' · '+(selected.role==='owner'?'管理者':'共編成員')):'需要切換家庭';
      root.querySelector('[data-family-owner]').hidden=selected?.role!=='owner';
      root.querySelector('[data-family-member]').hidden=selected?.role!=='member';
      root.querySelector('[data-family-action=switch]').disabled=!all.length;
      setStatus(root,selected?'同一家庭中的成員可一起編輯收藏、行程、外出包和旅遊日誌。':'原家庭無法存取，請切回自己的家庭。',selected?'success':'error');
      if(selected?.role==='owner'){
        const management=await api.listFamilyManagement(selected.id);
        if(root.isConnected)renderList(root,management);
      }
    }catch(err){setStatus(root,friendly(err),'error');}
    finally{state.refreshing=false;}
  }
  function mount(){
    const block=document.querySelector('#accountSyncBlock');if(!block||block.querySelector(selector))return;
    const root=node('section');root.dataset.familySharingUi='1';root.className='family-share-panel';
    root.innerHTML=`
      <h3>👨‍👩‍👧‍👦 家庭共編</h3>
      <p class="helper" data-family-status role="status">正在確認家庭空間…</p>
      <p data-family-login hidden>各自使用自己的 Google 帳號登入，不必交換密碼。</p>
      <div data-family-controls hidden>
        <div class="family-share-current"><span>目前家庭</span><strong data-family-current>讀取中</strong></div>
        <div class="family-share-lines">
          <label>切換家庭<select data-family-workspace aria-label="選擇家庭"></select></label>
          <button type="button" class="btn" data-family-action="switch">切換</button>
        </div>
        <button type="button" class="btn ghost small" data-family-action="personal">回到我的私人家庭</button>
        <div data-family-owner hidden class="family-share-box">
          <h4>邀請家人</h4><p class="helper">輸入對方的 Google 帳號 Email，建立一次性邀請碼（24 小時有效）。對方加入後會看到並能編輯這個家庭的資料。</p>
          <label>家人的 Google Email<input type="email" data-family-email placeholder="name@gmail.com" autocomplete="off" maxlength="254"></label>
          <button type="button" class="btn primary full" data-family-action="create">建立邀請碼</button>
          <div data-family-code-box hidden class="family-share-code">
            <label>邀請碼（只給指定家人）<input data-family-code readonly aria-label="家庭邀請碼"></label>
            <button type="button" class="btn primary" data-family-action="copy">複製邀請碼</button>
          </div>
          <details open><summary>家庭成員</summary><div data-family-list="members"></div></details>
          <details><summary>待使用的邀請</summary><div data-family-list="invites"></div></details>
        </div>
        <div class="family-share-box">
          <h4>加入家人的家庭</h4><p class="helper">請確認已登入被邀請的 Google 帳號。切換前會保留本機資料，不會直接把兩個家庭資料混在一起。</p>
          <label>家人給的邀請碼<input data-family-token placeholder="貼上邀請碼" autocomplete="off" maxlength="50"></label>
          <button class="btn primary full" type="button" data-family-action="join">加入家庭</button>
        </div>
        <div data-family-member hidden><button type="button" class="btn danger small" data-family-action="leave">離開這個共編家庭</button></div>
      </div>`;
    block.append(root);active.set(root,{refreshing:false,busy:false,current:null,token:''});void refresh(root);
  }
  async function act(root,b){
    const api=window.TwinCloudSync,state=active.get(root),action=b.dataset.familyAction;if(!api||!state||state.busy)return;
    const q=x=>root.querySelector(x);
    state.busy=true;b.disabled=true;
    try{
      if(action==='copy'){
        const code=q('[data-family-code]').value;if(!code)return;
        try{await navigator.clipboard.writeText(code);setStatus(root,'已複製邀請碼，可以私下傳給指定家人。','success');}
        catch{q('[data-family-code]').select();setStatus(root,'請長按或手動複製邀請碼。','success');}
        return;
      }
      if(action==='create'){
        const email=q('[data-family-email]').value.trim();
        if(!q('[data-family-email]').checkValidity()||!email)throw Error('invite email invalid');
        if(!confirm('這個帳號加入後，可查看與共編本家庭的收藏、行程、外出包、日誌與照片。確定建立邀請？'))return;
        const result=await api.createFamilyInvite(email,24);if(!result?.token)throw Error('invite_token_missing');
        q('[data-family-code]').value=result.token;q('[data-family-code-box]').hidden=false;
        q('[data-family-email]').value='';setStatus(root,'邀請碼已建立，只能由指定 Google 帳號使用。','success');
        state.busy=false;await refresh(root);return;
      }
      if(action==='join'){
        const token=q('[data-family-token]').value.trim();if(!token)throw Error('invite_token_invalid');
        if(!confirm('確認加入家人的家庭並切換？目前家庭資料會先備份，不會混在一起。'))return;
        setStatus(root,'核對邀請身分與家庭資料…');switchingLocally=true;
        await api.redeemFamilyInvite(token);q('[data-family-token]').value='';location.reload();return;
      }
      if(action==='switch'||action==='personal'){
        if(!confirm('切換前會先同步並保存現在家庭的資料，不會混合兩份資料。確定切換？'))return;
        switchingLocally=true;setStatus(root,'正在確認兩個家庭的資料…');
        const result=action==='personal'?await api.switchPersonalWorkspace():await api.switchWorkspace(q('[data-family-workspace]').value);
        if(result?.status==='already_active'){setStatus(root,'已在這個家庭。','success');return;}location.reload();return;
      }
      if(action==='revoke'){
        if(!confirm('撤銷這組邀請碼？'))return;await api.revokeFamilyInvite(b.dataset.familyId);
        q('[data-family-code]').value='';q('[data-family-code-box]').hidden=true;
      }
      if(action==='remove'){
        if(!confirm('移除後，對方將不能再存取或更新家庭雲端資料。已經存到對方裝置的內容無法遠端刪除。確定移除？'))return;
        await api.removeFamilyMember(state.current.id,b.dataset.familyId);
      }
      if(action==='leave'){
        if(!confirm('離開後不能存取共編家庭，將先安全切回自己的家庭。確定離開？'))return;
        switchingLocally=true;await api.leaveFamilyWorkspace(state.current.id);location.reload();return;
      }
      state.busy=false;await refresh(root);
    }catch(err){switchingLocally=false;setStatus(root,friendly(err),'error');}
    finally{state.busy=false;if(b.isConnected)b.disabled=false;}
  }
  document.addEventListener('click',ev=>{const b=ev.target.closest?.('[data-family-action]'),root=b?.closest(selector);if(root){ev.preventDefault();void act(root,b);}});
  function stale(){
    if(switchingLocally||document.querySelector('[data-family-stale]'))return;
    const overlay=node('div',null,'family-share-stale');overlay.dataset.familyStale='1';overlay.setAttribute('role','alertdialog');overlay.setAttribute('aria-modal','true');
    const box=node('div');box.append(node('h2','家庭空間已切換'),node('p','另一個分頁已經切換家庭。為了避免改到不同家庭的資料，這個分頁暫停儲存。'));
    const b=node('button','重新載入','btn primary full');b.type='button';b.onclick=()=>location.reload();box.append(b);overlay.append(box);document.body.append(overlay);b.focus();
  }
  window.addEventListener('family-workspace-stale',stale);
  window.addEventListener('family-workspace-switched',()=>{channel?.postMessage('changed');});
  if(channel)channel.onmessage=ev=>{if(ev.data==='changed')stale();};
  const observer=new MutationObserver(()=>mount());observer.observe(document.documentElement,{childList:true,subtree:true});
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
