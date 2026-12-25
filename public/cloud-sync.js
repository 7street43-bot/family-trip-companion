(() => {
  'use strict';

  const STATE = {
    configured: false,
    config: null,
    client: null,
    workspaceId: null,
    userId: null,
    lastChangeSeq: 0,
    initPromise: null,
    subscription: null,
    syncing: false, switching:false,
    lastSyncAt: null,
    lastError: null, conflicts: []
  };

  const CLIENT_MODULE = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
  const LOCAL_STORES = ['entities','packItems','packState','itineraries','settings'];
  const ALLOWED_STORES = new Set([...LOCAL_STORES,'journals']);
  const META_KEY = 'cloudSyncV1';
  const GOOGLE_PENDING_KEY='twinGoogleLoginPending', GOOGLE_ERROR_KEY='twinGoogleLoginError';
  const BACKUP_KEY = 'preCloudSyncBackup';
  const ACCOUNT_BACKUP_PREFIX = 'cloudAccountSwitchBackup';
  const WORKSPACE_BACKUP_PREFIX = 'cloudWorkspaceSwitchBackup';

  async function loadSdk() {return await import(CLIENT_MODULE);}

  async function fetchConfig() {
    const res = await fetch('/api/cloud-config', { cache:'no-store' });
    if (!res.ok) throw new Error(`cloud_config_http_${res.status}`);
    const data = await res.json();
    if (!data?.configured) return { configured:false };
    if (!data.url || !data.publishableKey || !data.siteOrigin) throw new Error('cloud_config_incomplete');
    return { configured:true, url:String(data.url), publishableKey:String(data.publishableKey), siteOrigin:String(data.siteOrigin).replace(/\/$/,'') };
  }

  async function init() {
    if (STATE.initPromise) return STATE.initPromise;
    STATE.initPromise = (async () => {
      const cfg = await fetchConfig();
      STATE.configured = !!cfg.configured;
      STATE.config = cfg;
      if (!STATE.configured) return { configured:false, authenticated:false };

      const mod = await loadSdk();
      STATE.client = mod.createClient(cfg.url, cfg.publishableKey, {
        auth: { persistSession:true, autoRefreshToken:true, detectSessionInUrl:true }
      });
      const { data, error } = await STATE.client.auth.getSession();
      if (error) throw error;
      await loadMeta();
      let session=data?.session||null;
      // A Google redirect may return a different account. Verify against the
      // device's established owner before any local data boundary or sync runs.
      let googlePending=null;
      try { googlePending=JSON.parse(sessionStorage.getItem(GOOGLE_PENDING_KEY)||'null'); } catch (_) {}
      if(googlePending){
        try{sessionStorage.removeItem(GOOGLE_PENDING_KEY);}catch(_){}
        const expected=googlePending.userId;
        if(session?.user && expected && String(session.user.id)!==String(expected)){
          const signedOut=await STATE.client.auth.signOut({scope:'local'});
          if(signedOut.error)throw signedOut.error;
          session=null;
          try{sessionStorage.setItem(GOOGLE_ERROR_KEY,'google_account_mismatch');}catch(_){}
        }
      }
      if (session?.user) await enforceAccountBoundary(session.user);
      return { configured:true, authenticated:!!session, user:session?.user || null, siteOrigin:cfg.siteOrigin, originMatch:location.origin===cfg.siteOrigin };
    })().catch(err => {
      STATE.initPromise = null;
      STATE.lastError = err?.message || String(err);
      throw err;
    });
    return STATE.initPromise;
  }

  async function client() {
    await init();
    if (!STATE.configured || !STATE.client) throw new Error('cloud_sync_not_configured');
    return STATE.client;
  }

  async function getStatus() {
    let status;
    try { status = await init(); }
    catch (err) { return { configured:false, authenticated:false, workspaceId:null, error:err?.message||String(err) }; }
    if (!status.configured) return { configured:false, authenticated:false, workspaceId:null };
    const c = await client();
    const { data } = await c.auth.getSession();
    const meta=await loadMeta();
    const pending=!!(await TwinDB.pendingSyncToken?.());
    return {
      configured:true,
      pending, conflicts:meta.conflicts||STATE.conflicts||[],
      authenticated:!!data?.session,
      user:data?.session?.user || null,
      workspaceId:STATE.workspaceId,
      lastChangeSeq:STATE.lastChangeSeq,
      lastSyncAt:STATE.lastSyncAt,
      syncing:STATE.syncing,
      error:STATE.lastError,
      dataOrigin:STATE.config?.url || '',
      siteOrigin:STATE.config?.siteOrigin || '',
      originMatch:!!STATE.config?.siteOrigin && location.origin===STATE.config.siteOrigin
    };
  }

  async function signInWithGoogle(redirectTo = null) {
    const c = await client();
    const siteOrigin=String(STATE.config?.siteOrigin||'').replace(/\/$/,'');
    if(!siteOrigin) throw new Error('cloud_site_origin_missing');
    if(location.origin!==siteOrigin) throw new Error(`cloud_site_origin_mismatch:${location.origin}`);
    const target=new URL(redirectTo || `${siteOrigin}${location.pathname}`);
    if(target.origin!==siteOrigin||target.username||target.password||target.hash)throw new Error('cloud_redirect_origin_rejected');
    const before=await c.auth.getSession();if(before.error)throw before.error;
    if(before.data?.session)throw new Error('cloud_auth_already_signed_in');
    const meta=await loadMeta();
    // No auth token, password or Google secret is stored here, only the
    // expected prior account ID and the existing settings re-open flag.
    try{sessionStorage.setItem(GOOGLE_PENDING_KEY,JSON.stringify({userId:meta.userId||null}));sessionStorage.setItem('twinReopenSyncSettings','1');sessionStorage.removeItem(GOOGLE_ERROR_KEY);}catch(_){throw new Error('google_session_storage_unavailable');}
    try{
      const { data, error } = await c.auth.signInWithOAuth({
        provider:'google', options:{redirectTo:target.href,queryParams:{prompt:'select_account'}}
      });
      if(error)throw error;
      return data;
    }catch(error){try{sessionStorage.removeItem(GOOGLE_PENDING_KEY);sessionStorage.removeItem('twinReopenSyncSettings');}catch(_){}throw error;}
  }

  function emailLoginInput(rawEmail) {
    const email=String(rawEmail||'').trim().toLowerCase();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('email_invalid');
    return email;
  }

  async function personalEmailAuthClient() {
    const c=await client();
    const siteOrigin=String(STATE.config?.siteOrigin||'').replace(/\/$/,'');
    if(!siteOrigin||location.origin!==siteOrigin) throw new Error('cloud_site_origin_mismatch');
    return {c,siteOrigin};
  }

  async function sendEmailLoginLink(rawEmail) {
    const email=emailLoginInput(rawEmail);
    const {c,siteOrigin}=await personalEmailAuthClient();
    const {error}=await c.auth.signInWithOtp({
      email,options:{emailRedirectTo:siteOrigin+(location.pathname||'/'),shouldCreateUser:true}
    });
    if(error)throw error;
    return {email};
  }

  function parseEmailLoginLink(rawLink, siteOrigin) {
    let parsed, redirect;
    try {
      const value=String(rawLink||'').trim();
      if(value.length>2048)throw new Error();
      parsed=new URL(value);
      redirect=new URL(parsed.searchParams.get('redirect_to')||'');
    }catch(_){throw new Error('email_link_invalid');}
    // Accept only the canonical Auth confirmation URL issued for this App.
    // The pasted URL is never navigated, fetched, logged, or stored.
    const token=parsed.searchParams.get('token');
    const type=parsed.searchParams.get('type');
    if(parsed.protocol!=='https:'||parsed.origin!==new URL(STATE.config.url).origin||
       parsed.pathname!=='/auth/v1/verify'||parsed.username||parsed.password||parsed.hash||
       parsed.searchParams.getAll('token').length!==1||parsed.searchParams.getAll('type').length!==1||
       parsed.searchParams.getAll('redirect_to').length!==1||
       !['magiclink','signup','email'].includes(type)||
       !/^[A-Za-z0-9_-]{32,200}$/.test(token||'')||
       redirect.origin!==siteOrigin||redirect.username||redirect.password||redirect.hash)
      throw new Error('email_link_invalid');
    return token;
  }

  async function verifyEmailLoginLink(rawEmail, rawLink) {
    const email=emailLoginInput(rawEmail);
    const {c,siteOrigin}=await personalEmailAuthClient();
    const token_hash=parseEmailLoginLink(rawLink,siteOrigin);
    const before=await c.auth.getSession();
    if(before.error)throw before.error;
    if(before.data?.session)throw new Error('cloud_auth_already_signed_in');
    // Verify without persisting an unconfirmed account in the App. If the
    // email does not match the user's explicit choice, refuse the session.
    const mod=await loadSdk();
    const transient=mod.createClient(STATE.config.url,STATE.config.publishableKey,{
      auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false,storageKey:'twin-link-verification'}
    });
    const {data,error}=await transient.auth.verifyOtp({token_hash,type:'email'});
    if(error)throw error;
    const session=data?.session, verified=session?.user;
    if(!verified?.id||!session?.access_token||!session?.refresh_token||
       String(verified.email||'').toLowerCase()!==email){
      if(session)await transient.auth.signOut({scope:'local'}).catch(()=>{});
      throw new Error('cloud_auth_email_mismatch');
    }
    // Use only the SDK's normal session API; tokens never enter App storage,
    // clipboard, URL, logs or network destinations apart from Supabase Auth.
    const concurrent=await c.auth.getSession();
    if(concurrent.error||concurrent.data?.session){
      await transient.auth.signOut({scope:'local'}).catch(()=>{});
      throw new Error('cloud_auth_already_signed_in');
    }
    const live=await c.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
    if(live.error)throw live.error;
    if(live.data?.session?.user?.id!==verified.id) {
      await c.auth.signOut({scope:'local'}).catch(()=>{});
      throw new Error('cloud_auth_session_unverified');
    }
    await enforceAccountBoundary(verified);
    const current=await c.auth.getSession();
    if(current.error||current.data?.session?.user?.id!==verified.id)throw new Error('cloud_auth_session_unverified');
    return {email};
  }

  async function signInWithAppPassword(rawEmail, password) {
    const email=emailLoginInput(rawEmail);
    if(typeof password!=='string'||!password.length||password.length>256)throw new Error('app_password_invalid');
    const {c}=await personalEmailAuthClient();
    const before=await c.auth.getSession();
    if(before.error)throw before.error;
    if(before.data?.session)throw new Error('cloud_auth_already_signed_in');
    const result=await c.auth.signInWithPassword({email,password});
    if(result.error)throw result.error;
    const verified=result.data?.session?.user;
    if(!verified?.id||String(verified.email||'').toLowerCase()!==email){
      if(result.data?.session)await c.auth.signOut({scope:'local'}).catch(()=>{});
      throw new Error('cloud_auth_email_mismatch');
    }
    await enforceAccountBoundary(verified);
    const current=await c.auth.getSession();
    if(current.error||current.data?.session?.user?.id!==verified.id)throw new Error('cloud_auth_session_unverified');
    return {email};
  }

  async function setAppPassword(password) {
    if(typeof password!=='string'||password.length<12||password.length>128)throw new Error('app_password_strength');
    const {c}=await personalEmailAuthClient();
    // Confirm the existing signed-in identity on the server; never create a new user.
    const {data:current,error:sessionError}=await c.auth.getSession();
    if(sessionError)throw sessionError;
    const sessionUser=current?.session?.user;
    if(!sessionUser?.id)throw new Error('cloud_sync_not_authenticated');
    const {data:server,error:userError}=await c.auth.getUser();
    if(userError)throw userError;
    if(!server?.user?.id||server.user.id!==sessionUser.id||!server.user.email)throw new Error('cloud_auth_session_unverified');
    const {data,error}=await c.auth.updateUser({password});
    if(error)throw error;
    if(data?.user?.id!==server.user.id)throw new Error('cloud_auth_session_unverified');
    return {email:server.user.email};
  }

  async function signOut() {
    const c = await client();
    if(STATE.syncing||STATE.switching)throw Error('workspace_sync_busy');
    let meta=await loadMeta(),clearedShared=false;
    if(meta.workspaceRole==='member'&&meta.workspaceId){
      if(await TwinDB.pendingSyncToken?.()){
        const current=await accessibleWorkspace(c,meta.workspaceId);
        if(current){const result=await syncNow();if(result.status!=='ok'||result.pending)throw Error('workspace_pre_switch_sync_failed');}
        else throw Error('workspace_shared_unsynced_signout');
      }
      meta=await loadMeta();
      if(await TwinDB.pendingSyncToken?.())throw Error('workspace_pre_switch_sync_failed');
      const reset={cursor:0,records:{},initialized:false,workspaceId:null,userId:meta.userId||null};
      // Shared member data should not remain visible to a signed-out user.
      // The cloud household remains unchanged. Personal cached data is not
      // mixed in; the next account will explicitly pick its own workspace.
      await TwinDB.atomicWorkspaceSwitch({rows:Object.fromEntries(LOCAL_STORES.map(k=>[k,[]])),meta:reset,
        expectedWorkspace:meta.workspaceId,expectedUser:meta.userId,expectedDirty:'',backupKey:null});
      clearedShared=true;
    }
    if(STATE.subscription){try{await c.removeChannel(STATE.subscription);}catch(_){}STATE.subscription=null;}
    STATE.workspaceId=null;STATE.userId=null;STATE.lastChangeSeq=0;
    const {error}=await c.auth.signOut();
    if(clearedShared)window.dispatchEvent?.(new Event('family-workspace-switched'));
    window.dispatchEvent?.(new Event('journal-scope-changed'));
    if(error)throw error;
    return {clearedShared};
  }

  async function requireSession() {
    const c = await client();
    const { data, error } = await c.auth.getSession();
    if (error) throw error;
    if (!data?.session) throw new Error('cloud_sync_not_authenticated');
    STATE.userId = String(data.session.user?.id || '');
    return { c, session:data.session };
  }

  async function accessibleWorkspace(c, workspaceId) {
    const id = String(workspaceId || '');
    if (!id) return null;
    const { data, error } = await c.from('family_workspaces')
      .select('id,name,created_by,is_primary,created_at')
      .eq('id', id)
      .limit(1);
    if (error) throw error;
    return data?.[0] || null;
  }

  async function ensureWorkspace(name='我的家庭') {
    const { c, session } = await requireSession();
    if (STATE.workspaceId) {
      const current = await accessibleWorkspace(c, STATE.workspaceId);
      if (current) return STATE.workspaceId;
      // Losing membership is not a reason to silently bootstrap personal
      // storage from cached family records. An explicit switch is required.
      throw new Error('workspace_access_denied');
    }
    const { data, error } = await c.rpc('ensure_personal_family_workspace', { workspace_name:name });
    if (error) throw error;
    STATE.workspaceId = String(data || '');
    STATE.userId = String(session.user?.id || '');
    if (!STATE.workspaceId) throw new Error('workspace_bootstrap_failed');
    const meta = await loadMeta();
    meta.workspaceId = STATE.workspaceId;
    meta.workspaceRole='owner';
    meta.userId = STATE.userId;
    await saveMeta(meta);
    return STATE.workspaceId;
  }

  async function listWorkspaces() {
    const { c, session } = await requireSession();
    const uid = String(session.user?.id || '');
    const { data:workspaces, error:wErr } = await c.from('family_workspaces')
      .select('id,name,created_by,is_primary,created_at')
      .order('created_at', { ascending:true });
    if (wErr) throw wErr;
    const { data:memberships, error:mErr } = await c.from('family_workspace_members')
      .select('workspace_id,user_id,role,created_at')
      .eq('user_id', uid);
    if (mErr) throw mErr;
    const roleByWorkspace = new Map((memberships || []).map(row => [String(row.workspace_id), String(row.role || 'member')]));
    return (workspaces || []).map(row => ({
      id:String(row.id),
      name:String(row.name || '我的家庭'),
      role:roleByWorkspace.get(String(row.id)) || (String(row.created_by)===uid ? 'owner' : 'member'),
      isPrimary:!!row.is_primary,
      active:String(row.id)===String(STATE.workspaceId || '')
    }));
  }

  async function createFamilyInvite(email, validHours=24) {
    const { c } = await requireSession();
    const workspaceId = STATE.workspaceId || await ensureWorkspace();
    const hours = Math.max(1, Math.min(Number(validHours)||24, 168));
    const { data, error } = await c.rpc('family_create_invite', {
      p_workspace_id:workspaceId,
      p_invited_email:emailLoginInput(email),
      p_valid_hours:hours
    });
    if (error) throw error;
    return data;
  }

  async function redeemFamilyInvite(token) {
    if(STATE.switching||STATE.syncing)throw new Error('workspace_sync_busy');
    const { c } = await requireSession();
    const normalized = String(token || '').trim();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(normalized)) {
      throw new Error('invite_token_invalid');
    }
    const { data, error } = await c.rpc('family_redeem_invite', { p_token:normalized });
    if (error) throw error;
    const workspaceId = String(data?.workspaceId || '');
    if (!workspaceId) throw new Error('invite_workspace_missing');
    const switched = await switchWorkspace(workspaceId, { reason:'invite_redeem' });
    return { ...data, switchResult:switched };
  }

  async function listFamilyManagement(workspaceId){
    const {c}=await requireSession();
    const id=String(workspaceId||STATE.workspaceId||'');if(!id)throw Error('workspace_required');
    const [invites,members]=await Promise.all(['family_list_invites','family_list_members'].map(name=>c.rpc(name,{p_workspace_id:id})));
    if(invites.error)throw invites.error;if(members.error)throw members.error;
    return {invites:invites.data||[],members:members.data||[]};
  }

  async function revokeFamilyInvite(inviteId) {
    const { c } = await requireSession();
    const { data, error } = await c.rpc('family_revoke_invite', { p_invite_id:String(inviteId || '') });
    if (error) throw error;
    return data;
  }

  async function removeFamilyMember(workspaceId, userId) {
    const { c } = await requireSession();
    const { data, error } = await c.rpc('family_remove_member', {
      p_workspace_id:String(workspaceId || ''),
      p_user_id:String(userId || '')
    });
    if (error) throw error;
    return data;
  }

  async function switchPersonalWorkspace() {
    const {c}=await requireSession();
    const {data,error}=await c.rpc('ensure_personal_family_workspace',{workspace_name:'我的家庭'});
    if(error)throw error;
    return switchWorkspace(String(data||''),{reason:'personal_workspace'});
  }

  async function leaveFamilyWorkspace(workspaceId=null) {
    const { c } = await requireSession();
    const id = String(workspaceId || STATE.workspaceId || '');
    if (!id) throw new Error('workspace_required');
    if(id===STATE.workspaceId)await switchPersonalWorkspace();
    const { data, error } = await c.rpc('family_leave_workspace', { p_workspace_id:id });
    if (error) throw error;
    return data;
  }


  function requireStore(storeName) {
    const s = String(storeName || '');
    if (!ALLOWED_STORES.has(s)) throw new Error(`invalid_sync_store:${s}`);
    return s;
  }

  async function queryWorkspaceRows(c,workspaceId,changeSeq=0,{storeName=null,limit=1000}={}){
    let q=c.from('family_sync_records')
      .select('workspace_id,store_name,record_id,payload,version,deleted_at,client_updated_at,updated_at,change_seq')
      .eq('workspace_id',workspaceId).gt('change_seq',Number(changeSeq)||0)
      .order('change_seq',{ascending:true}).limit(Math.max(1,Math.min(Number(limit)||1000,5000)));
    if(storeName)q=q.eq('store_name',requireStore(storeName));
    const {data,error}=await q;if(error)throw error;return data||[];
  }

  async function pullSince(changeSeq=0,opts={}) {
    const {c}=await requireSession();
    const workspaceId=STATE.workspaceId||await ensureWorkspace();
    const rows=await queryWorkspaceRows(c,workspaceId,changeSeq,opts);
    if(rows.length)STATE.lastChangeSeq=Math.max(STATE.lastChangeSeq,...rows.map(x=>Number(x.change_seq)||0));
    return rows;
  }

  async function allPages(fetchPage,cursor=0){
    const all=[];let after=Number(cursor)||0;
    for(let page=0;page<100;page++){
      const rows=await fetchPage(after);
      if(!rows.length)return all;
      for(const row of rows){const n=Number(row.change_seq)||0;if(n<=after)throw Error('cloud_sync_invalid_cursor');after=n;all.push(row);}
    }
    throw Error('cloud_sync_page_limit');
  }
  async function pullComplete(cursor=0){return allPages(after=>pullSince(after,{limit:500}),cursor);}

  async function pushRecord(storeName, recordId, payload, expectedVersion=0, opts={}) {
    const { c } = await requireSession();
    const workspaceId = STATE.workspaceId || await ensureWorkspace();
    const store = requireStore(storeName);
    const deleted = !!opts.deleted;
    const { data, error } = await c.rpc('family_sync_push', {
      p_workspace_id:workspaceId,
      p_store_name:store,
      p_record_id:String(recordId),
      p_expected_version:Number(expectedVersion)||0,
      p_payload:deleted ? null : payload,
      p_deleted:deleted,
      p_client_updated_at:opts.clientUpdatedAt || new Date().toISOString()
    });
    if (error) throw error;
    if (data?.changeSeq) STATE.lastChangeSeq = Math.max(STATE.lastChangeSeq, Number(data.changeSeq)||0);
    return data;
  }

  function canonical(value) {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    return `{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }

  async function digest(value) {
    const bytes = new TextEncoder().encode(canonical(value));
    const buf = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(buf)].map(b=>b.toString(16).padStart(2,'0')).join('');
  }

  function recordId(store, row) {
    if (store === 'settings') return String(row?.key || '');
    if (store === 'packState') return String(row?.itemId || '');
    return String(row?.id || '');
  }

  function metaKey(store, id) { return `${store}::${id}`; }

  async function loadMeta() {
    if (!window.TwinDB) return { cursor:0, records:{} };
    const row = await TwinDB.get('meta', META_KEY).catch(()=>null);
    const meta = row?.value && typeof row.value === 'object' ? row.value : { cursor:0, records:{} };
    meta.cursor = Number(meta.cursor)||0;
    meta.records = meta.records && typeof meta.records === 'object' ? meta.records : {};
    STATE.lastChangeSeq = Math.max(STATE.lastChangeSeq, meta.cursor);
    STATE.lastSyncAt = meta.lastSyncAt || null;
    if (meta.workspaceId) STATE.workspaceId = String(meta.workspaceId);
    if (meta.userId) STATE.userId = String(meta.userId);
    return meta;
  }

  async function saveMeta(meta,{complete=true}={}) {
    meta.cursor = Number(meta.cursor)||0;
    meta.workspaceId = STATE.workspaceId || meta.workspaceId || null;
    meta.userId = STATE.userId || meta.userId || null;
    meta.lastAttemptAt = new Date().toISOString();
    if(complete)meta.lastSyncAt=meta.lastAttemptAt;
    STATE.lastChangeSeq = Math.max(STATE.lastChangeSeq, meta.cursor);
    STATE.lastSyncAt = meta.lastSyncAt||null;
    await TwinDB.put('meta', { key:META_KEY, value:meta, savedAt:meta.lastAttemptAt });
  }

  async function localRows() {
    const out = {};
    for (const store of LOCAL_STORES) out[store] = await TwinDB.getAll(store);
    return out;
  }

  async function clearLocalSyncStores() {
    const pending=await TwinDB.pendingSyncToken?.();
    for (const store of LOCAL_STORES) await TwinDB.replaceStore(store, [],{remote:true});
    if(pending)await TwinDB.clearSyncDirty?.(pending);
  }

  async function backupLocal(key) {
    if (!window.TwinDB) return null;
    const value = await TwinDB.snapshot();
    const savedAt = new Date().toISOString();
    await TwinDB.put('meta', { key, value, savedAt });
    return { key, savedAt };
  }

  async function backupLocalOnce() {
    const prior = await TwinDB.get('meta', BACKUP_KEY).catch(()=>null);
    if (prior?.value) return false;
    await backupLocal(BACKUP_KEY);
    return true;
  }

  async function enforceAccountBoundary(user) {
    if (!window.TwinDB || !user?.id) return;
    const uid = String(user.id);
    const meta = await loadMeta();
    if (meta.userId && String(meta.userId) !== uid) {
      if(!TwinDB.atomicWorkspaceSwitch)throw Error('workspace_atomic_switch_unavailable');
      const stamp=Date.now(),rows=Object.fromEntries(LOCAL_STORES.map(k=>[k,[]]));
      const reset={cursor:0,records:{},initialized:false,workspaceId:null,userId:uid,accountSwitchedAt:new Date().toISOString()};
      await TwinDB.atomicWorkspaceSwitch({rows,meta:reset,expectedWorkspace:meta.workspaceId,expectedUser:meta.userId,
        expectedDirty:await TwinDB.pendingSyncToken(),backupKey:`${ACCOUNT_BACKUP_PREFIX}:${meta.userId}:${stamp}`});
      STATE.workspaceId=null;STATE.lastChangeSeq=0;STATE.lastSyncAt=null;STATE.conflicts=[];STATE.lastError=null;STATE.userId=uid;
      window.dispatchEvent?.(new Event('journal-scope-changed'));
      return;
    }
    STATE.userId = uid;
    if (!meta.userId) {
      meta.userId = uid;
      await TwinDB.put('meta', { key:META_KEY, value:meta, savedAt:new Date().toISOString() });
    }
  }

  async function applyRemoteRow(row, meta) {
    const store = String(row.store_name||'');
    if (!LOCAL_STORES.includes(store)) return;
    const id = String(row.record_id||'');
    if (!id) return;
    const key = metaKey(store,id);
    const m = meta.records[key] || {};
    // Pull can now see our own acknowledged pushes. Do not clobber a newer
    // local edit when the echoed server version was already acknowledged.
    if(Number(m.version)>0&&Number(row.version)<=Number(m.version)){
      meta.cursor=Math.max(Number(meta.cursor)||0,Number(row.change_seq)||0);
      return;
    }
    const local = await TwinDB.get(store, id);
    const localHash = local ? await digest(local) : null;
    const knownHash = m.hash || null;
    const remoteHash=row.deleted_at?null:await digest(row.payload);
    const localChanged=(Number(m.version)>0&&localHash!==knownHash)||(!m.version&&meta.initialized&&!!local);
    // If the server already holds exactly the same bytes, this is an
    // acknowledgement (e.g. a prior request succeeded before disconnect).
    if(localChanged&&localHash!==remoteHash&&Number(row.version||0)>Number(m.version||0))
      throw new Error(`cloud_sync_conflict:${store}:${id}`);
    if(!row.deleted_at&&(!row.payload||typeof row.payload!=='object'))throw new Error(`cloud_payload_invalid:${store}:${id}`);
    if(localHash!==remoteHash){
      if(TwinDB.applyRemote){
        if(!await TwinDB.applyRemote(store,id,local,row.payload,!!row.deleted_at))throw new Error(`cloud_sync_conflict:${store}:${id}`);
      }else if(row.deleted_at){if(local)await TwinDB.remove(store,id,{remote:true});}
      else await TwinDB.put(store,row.payload,{remote:true});
    }
    meta.records[key]={version:Number(row.version)||0,hash:remoteHash,deleted:!!row.deleted_at,changeSeq:Number(row.change_seq)||0,updatedAt:row.updated_at||null};
    meta.cursor = Math.max(Number(meta.cursor)||0, Number(row.change_seq)||0);
  }

  async function bootstrap() {
    if (!window.TwinDB) throw new Error('local_db_unavailable');
    const { session } = await requireSession();
    await enforceAccountBoundary(session.user);
    const workspaceId = await ensureWorkspace();
    let meta = await loadMeta();
    meta.workspaceId = workspaceId;
    meta.userId = String(session.user?.id || '');
    if (meta.initialized && String(meta.workspaceId || '') === workspaceId) return { initialized:false, reason:'already_initialized' };

    await backupLocalOnce();
    const remote = await pullComplete();
    const local = await localRows();
    let pulled=0, pushed=0;

    if (remote.length) {
      for (const row of remote) { await applyRemoteRow(row,meta); pulled++; }
      const afterRemote = await localRows();
      for (const store of LOCAL_STORES) {
        const remoteIds = new Set(remote.filter(r=>r.store_name===store).map(r=>String(r.record_id)));
        for (const row of afterRemote[store]) {
          const id=recordId(store,row); if(!id || remoteIds.has(id)) continue;
          const res=await pushRecord(store,id,row,0,{clientUpdatedAt:row.updatedAt||row.savedAt||null});
          if(res?.status!=='applied') throw new Error(`cloud_bootstrap_push_${res?.status||'failed'}:${store}:${id}`);
          const key=metaKey(store,id);
          meta.records[key]={version:Number(res.version)||1,hash:await digest(row),deleted:false,changeSeq:Number(res.changeSeq)||0,updatedAt:res.updatedAt||null};
          pushed++;
        }
      }
    } else {
      for (const store of LOCAL_STORES) {
        for (const row of local[store]) {
          const id=recordId(store,row); if(!id) continue;
          const res=await pushRecord(store,id,row,0,{clientUpdatedAt:row.updatedAt||row.savedAt||null});
          if(res?.status!=='applied') throw new Error(`cloud_bootstrap_push_${res?.status||'failed'}:${store}:${id}`);
          const key=metaKey(store,id);
          meta.records[key]={version:Number(res.version)||1,hash:await digest(row),deleted:false,changeSeq:Number(res.changeSeq)||0,updatedAt:res.updatedAt||null};
          pushed++;
        }
      }
    }
    meta.initialized=true;
    await saveMeta(meta);
    return { initialized:true, remoteWasEmpty:!remote.length, pulled, pushed, workspaceId };
  }

  function emitSync(detail){if(window.dispatchEvent&&typeof CustomEvent!=='undefined')window.dispatchEvent(new CustomEvent('twin-cloud-sync-result',{detail}));}
  async function syncNow(){if(STATE.switching)return {status:'busy'};return runSync();}
  async function runSync() {
    if (STATE.syncing) return { status:'busy' };
    STATE.syncing=true; STATE.lastError=null;
    try {
      const { session } = await requireSession();
      await enforceAccountBoundary(session.user);
      STATE.workspaceId = await ensureWorkspace();
      const dirtyToken=await TwinDB.pendingSyncToken?.();
      let meta=await loadMeta();
      if(!meta.initialized) await bootstrap();
      meta=await loadMeta();
      let pulled=0,pushed=0,deleted=0;
      const conflicts=new Map(),startCursor=Number(meta.cursor)||0;
      let earliestConflict=Infinity;
      const remember=(store,id,kind,seq=null)=>{
        conflicts.set(metaKey(store,id),{store,id,kind});
        if(Number.isFinite(seq)&&seq>startCursor)earliestConflict=Math.min(earliestConflict,seq);
      };
      // Retain the first conflicted pull in the cursor window, while processing
      // all unrelated rows. A later retry can never skip the conflicted row.
      const remote=await pullComplete(startCursor);
      for(const row of remote){
        try{await applyRemoteRow(row,meta);pulled++;}
        catch(err){if(!String(err?.message||err).startsWith('cloud_sync_conflict:'))throw err;remember(String(row.store_name),String(row.record_id),'pull',Number(row.change_seq));}
      }
      const rows=await localRows(),present=new Set();
      for(const store of LOCAL_STORES){
        for(const row of rows[store]){
          const id=recordId(store,row);if(!id)continue;
          const k=metaKey(store,id);present.add(k);
          if(conflicts.has(k))continue;
          const h=await digest(row),m=meta.records[k];
          if(m&&!m.deleted&&h===m.hash)continue;
          const res=await pushRecord(store,id,row,Number(m?.version)||0,{clientUpdatedAt:row.updatedAt||row.savedAt||null});
          if(res?.status==='conflict'){remember(store,id,'push');continue;}
          if(res?.status!=='applied')throw new Error(`cloud_sync_push_failed:${store}:${id}`);
          meta.records[k]={version:Number(res.version)||(Number(m?.version)||0)+1,hash:h,deleted:false,changeSeq:Number(res.changeSeq)||0,updatedAt:res.updatedAt||null};
          pushed++;
        }
      }
      for(const [k,m] of Object.entries(meta.records)){
        if(m?.deleted||present.has(k)||conflicts.has(k))continue;
        const sep=k.indexOf('::');if(sep<1)continue;
        const store=k.slice(0,sep),id=k.slice(sep+2);if(!LOCAL_STORES.includes(store))continue;
        // Do not delete a record re-created locally while this sync was running.
        if(await TwinDB.get(store,id))continue;
        const res=await pushRecord(store,id,null,Number(m.version)||0,{deleted:true});
        if(res?.status==='conflict'){remember(store,id,'delete');continue;}
        if(res?.status!=='applied')throw new Error(`cloud_sync_delete_failed:${store}:${id}`);
        meta.records[k]={version:Number(res.version)||Number(m.version)+1,hash:null,deleted:true,changeSeq:Number(res.changeSeq)||0,updatedAt:res.updatedAt||null};deleted++;
      }
      if(Number.isFinite(earliestConflict))meta.cursor=Math.max(startCursor,Math.min(Number(meta.cursor)||0,earliestConflict-1));
      meta.conflicts=[...conflicts.values()];STATE.conflicts=meta.conflicts;
      await saveMeta(meta,{complete:conflicts.size===0});
      if(conflicts.size){
        const first=meta.conflicts[0],err=new Error(`cloud_sync_conflict:${first.store}:${first.id}`);
        err.partial={pulled,pushed,deleted,conflicts:meta.conflicts};throw err;
      }
      if(dirtyToken)await TwinDB.clearSyncDirty?.(dirtyToken);
      const result={status:'ok',pulled,pushed,deleted,cursor:meta.cursor,lastSyncAt:meta.lastSyncAt,pending:!!(await TwinDB.pendingSyncToken?.())};
      emitSync(result);return result;
    }catch(err){STATE.lastError=err?.message||String(err);emitSync({status:'error',error:STATE.lastError,conflicts:STATE.conflicts,...(err.partial||{})});throw err;}
    finally{STATE.syncing=false;}
  }

  async function switchWorkspace(workspaceId, { reason='manual' }={}) {
    if(!window.TwinDB?.atomicWorkspaceSwitch)throw Error('workspace_atomic_switch_unavailable');
    if(STATE.switching||STATE.syncing)throw Error('workspace_sync_busy');
    STATE.switching=true;
    try{
      const {c,session}=await requireSession();
      await enforceAccountBoundary(session.user);
      const uid=String(session.user?.id||'');
      const target=await accessibleWorkspace(c,workspaceId);
      if(!target)throw Error('workspace_access_denied');
      const targetId=String(target.id);
      let meta=await loadMeta(),currentId=String(meta.workspaceId||'');
      if(currentId===targetId&&meta.initialized)return {status:'already_active',workspaceId:targetId,workspaceName:target.name};
      if(currentId&&meta.initialized){
        const current=await accessibleWorkspace(c,currentId);
        if(current){
          const result=await runSync();
          if(result.status!=='ok'||result.pending)throw Error('workspace_pre_switch_sync_failed');
        }else if(String(target.created_by)!==uid||!target.is_primary){
          // Revoked access can only recover to the caller's own workspace.
          throw Error('workspace_access_denied');
        }
      }
      meta=await loadMeta();currentId=String(meta.workspaceId||'');
      const dirty=await TwinDB.pendingSyncToken();
      // For initialized authorized workspaces, unacknowledged changes cannot
      // be discarded by switching. For a new local account the backup is
      // kept, never uploaded automatically into another family's space.
      if(meta.initialized&&dirty&&await accessibleWorkspace(c,currentId))throw Error('workspace_pre_switch_sync_failed');
      const remote=await allPages(after=>queryWorkspaceRows(c,targetId,after,{limit:500}));
      const rows=Object.fromEntries(LOCAL_STORES.map(k=>[k,[]])),records={},seen=new Set();let cursor=0;
      for(const row of remote){
        if(String(row.workspace_id)!==targetId)throw Error('workspace_snapshot_scope');
        const store=String(row.store_name),id=String(row.record_id||''),key=metaKey(store,id);
        cursor=Math.max(cursor,Number(row.change_seq)||0);
        if(seen.has(key)||!id||!Number.isSafeInteger(Number(row.version))||Number(row.version)<1)throw Error('workspace_snapshot_invalid');
        seen.add(key);
        if(!LOCAL_STORES.includes(store)){if(store==='journals')continue;throw Error('workspace_snapshot_invalid');}
        if(!row.deleted_at){
          if(!row.payload||typeof row.payload!=='object'||recordId(store,row.payload)!==id)throw Error('workspace_snapshot_invalid');
          rows[store].push(row.payload);
        }
        records[key]={version:Number(row.version),hash:row.deleted_at?null:await digest(row.payload),
          deleted:!!row.deleted_at,changeSeq:Number(row.change_seq)||0,updatedAt:row.updated_at||null};
      }
      const verified=await accessibleWorkspace(c,targetId);
      const finalSession=await c.auth.getSession();
      if(!verified||finalSession.error||String(finalSession.data?.session?.user?.id||'')!==uid)throw Error('workspace_access_denied');
      const stamp=new Date().toISOString();
      const next={cursor,records,initialized:true,workspaceId:targetId,userId:uid,workspaceRole:String(target.created_by)===uid?'owner':'member',
        switchedAt:stamp,switchReason:String(reason),lastSyncAt:stamp,lastAttemptAt:stamp,conflicts:[]};
      const backup=await TwinDB.atomicWorkspaceSwitch({rows,meta:next,expectedWorkspace:currentId,expectedUser:meta.userId,
        expectedDirty:dirty,backupKey:`${WORKSPACE_BACKUP_PREFIX}:${currentId||'none'}:${Date.now()}:${crypto.randomUUID()}`});
      STATE.workspaceId=targetId;STATE.userId=uid;STATE.lastChangeSeq=cursor;STATE.lastSyncAt=stamp;STATE.conflicts=[];STATE.lastError=null;
      if(STATE.subscription){try{await c.removeChannel(STATE.subscription);}catch(_){}STATE.subscription=null;}
      window.dispatchEvent?.(new Event('journal-scope-changed'));
      window.dispatchEvent?.(new Event('family-workspace-switched'));
      return {status:'switched',workspaceId:targetId,workspaceName:String(target.name||'我的家庭'),backup,pulled:remote.length};
    }finally{STATE.switching=false;}
  }

  async function cloudGate() {
    const status=await init();
    const results=[];
    results.push({id:'config',status:status.configured?'PASS':'FAIL',detail:status.configured?'Supabase config OK':'Cloud config 尚未設定'});
    if(!status.configured)return results;
    const originMatch=location.origin===String(status.siteOrigin||'');
    results.push({id:'site-origin',status:originMatch?'PASS':'FAIL',detail:originMatch?`正式 Site OK｜${location.origin}`:`目前 ${location.origin}｜應為 ${status.siteOrigin||'未設定'}`});
    if(!originMatch)return results;
    const s=await getStatus();
    results.push({id:'auth',status:s.authenticated?'PASS':'WAIT',detail:s.authenticated?`已登入 ${s.user?.email||''}`:'請先使用 Email 登入'});
    if(!s.authenticated)return results;
    const wid=await ensureWorkspace();
    results.push({id:'workspace',status:wid?'PASS':'FAIL',detail:wid?'Family Workspace OK':'Workspace 建立失敗'});
    const rows=await pullSince(0,{limit:1});
    results.push({id:'rls-read',status:'PASS',detail:`RLS read OK｜sample=${rows.length}`});
    return results;
  }

  async function subscribe(onChange) {
    if (typeof onChange !== 'function') throw new Error('onChange_required');
    const { c } = await requireSession();
    const workspaceId = STATE.workspaceId || await ensureWorkspace();
    if (STATE.subscription) { try { await c.removeChannel(STATE.subscription); } catch (_) {} }
    STATE.subscription = c.channel(`family-sync:${workspaceId}`)
      .on('postgres_changes', {event:'*',schema:'public',table:'family_sync_records',filter:`workspace_id=eq.${workspaceId}`}, payload=>onChange(payload))
      .subscribe();
    return STATE.subscription;
  }

  window.TwinCloudSync = {
    init,getStatus,signInWithGoogle,sendEmailLoginLink,verifyEmailLoginLink,signInWithAppPassword,setAppPassword,signOut,ensureWorkspace,listWorkspaces,
    createFamilyInvite,redeemFamilyInvite,revokeFamilyInvite,removeFamilyMember,leaveFamilyWorkspace,switchWorkspace,switchPersonalWorkspace,listFamilyManagement,
    pullSince,pushRecord,bootstrap,syncNow,cloudGate,subscribe,
    get configured(){return STATE.configured;},
    get workspaceId(){return STATE.workspaceId;}
  };
})();
