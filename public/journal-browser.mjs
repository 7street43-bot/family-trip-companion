import { createJournalClient, JournalClientError } from './lib/journal-client.mjs';
import { createSupabaseJournalTransport } from './lib/journal-supabase-transport.mjs';
import { createJournalMediaClient } from './lib/journal-media-client.mjs';
import { createSupabaseJournalMediaTransport } from './lib/journal-media-supabase-transport.mjs';

const CLIENT_MODULE = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';

export function detectBrowserJournalSource(env = globalThis) {
  const width = Number(env?.innerWidth || 0);
  let finePointer = false;
  try { finePointer = !!env?.matchMedia?.('(pointer:fine)')?.matches; } catch (_) {}
  return finePointer && width >= 900 ? 'desktop' : 'mobile';
}

function originOf(env) {
  try { return String(env?.location?.origin || '').replace(/\/$/, ''); } catch (_) { return ''; }
}

export function createBrowserJournalBinding({
  fetchImpl = globalThis.fetch?.bind(globalThis),
  loadSupabase = () => import(CLIENT_MODULE),
  env = globalThis
} = {}) {
  const state = {
    initPromise: null,
    configured: false,
    config: null,
    supabase: null,
    session: null,
    workspaceId: null,
    personalUserId: null,
    journalClient: null,
    mediaClient: null,
    source: null,
    mediaSource: null,
    lastError: null
  };

  async function fetchConfig() {
    if (typeof fetchImpl !== 'function') throw new JournalClientError('fetch unavailable', { code:'journal_browser_fetch_unavailable', category:'transport', retryable:true });
    const res = await fetchImpl('/api/journal-config', { cache:'no-store' });
    if (!res?.ok) throw new JournalClientError(`cloud config HTTP ${res?.status || 0}`, { code:'journal_cloud_config_failed', category:'transport', retryable:true });
    const data = await res.json();
    if (!data?.configured || !data?.url || !data?.publishableKey || !data?.siteOrigin) {
      throw new JournalClientError('Journal cloud config incomplete', { code:'journal_cloud_config_incomplete', category:'server' });
    }
    return {
      url: String(data.url),
      publishableKey: String(data.publishableKey),
      siteOrigin: String(data.siteOrigin).replace(/\/$/, '')
    };
  }

  async function init() {
    if (state.initPromise) return state.initPromise;
    state.initPromise = (async () => {
      const cfg = await fetchConfig();
      state.configured = true;
      state.config = cfg;
      const mod = await loadSupabase();
      if (!mod?.createClient) throw new JournalClientError('Supabase browser client unavailable', { code:'journal_supabase_client_unavailable', category:'server' });
      state.supabase = mod.createClient(cfg.url, cfg.publishableKey, {
        auth: { persistSession:true, autoRefreshToken:true, detectSessionInUrl:true }
      });
      const { data, error } = await state.supabase.auth.getSession();
      if (error) throw error;
      state.session = data?.session || null;
      state.source = detectBrowserJournalSource(env);
      const currentOrigin = originOf(env);
      return {
        configured:true,
        authenticated:!!state.session,
        user:state.session?.user || null,
        originMatch:!!currentOrigin && currentOrigin === cfg.siteOrigin,
        siteOrigin:cfg.siteOrigin,
        currentOrigin,
        source:state.source,
        workspaceId:state.workspaceId,
        error:null
      };
    })().catch(err => {
      state.lastError = err?.message || String(err);
      state.initPromise = null;
      throw err;
    });
    return state.initPromise;
  }

  async function refreshSession() {
    if (!state.supabase) await init();
    const { data, error } = await state.supabase.auth.getSession();
    if (error) throw error;
    state.session = data?.session || null;
    return state.session;
  }

  async function getStatus() {
    if (!state.configured || !state.config) {
      return { configured:false, authenticated:false, originMatch:false, source:detectBrowserJournalSource(env), workspaceId:null, error:state.lastError };
    }
    const session = state.supabase ? await refreshSession().catch(() => state.session) : state.session;
    const currentOrigin = originOf(env);
    return {
      configured:true,
      authenticated:!!session,
      user:session?.user || null,
      originMatch:!!currentOrigin && currentOrigin === state.config.siteOrigin,
      siteOrigin:state.config.siteOrigin,
      currentOrigin,
      source:detectBrowserJournalSource(env),
      workspaceId:state.workspaceId,
      error:state.lastError
    };
  }

  async function requireReady() {
    await init();
    const currentOrigin = originOf(env);
    if (!currentOrigin || currentOrigin !== state.config.siteOrigin) {
      throw new JournalClientError('Journal browser origin mismatch', {
        code:'journal_origin_mismatch', category:'access', details:{ currentOrigin, siteOrigin:state.config.siteOrigin }
      });
    }
    const session = await refreshSession();
    if (!session) throw new JournalClientError('Journal sign-in required', { code:'journal_not_authenticated', category:'auth' });
    return state.supabase;
  }

  async function ensureWorkspace(name = '我的家庭') {
    const supabase = await requireReady();
    const cloud=env.TwinCloudSync;
    const uid=String(state.session?.user?.id||'');
    const sync=await cloud?.getStatus?.();
    if(sync?.authenticated&&sync.workspaceId){
      const origin=v=>String(v||'').replace(/\/$/,'');
      if(origin(sync.dataOrigin)===origin(state.config.url)){
        if(!uid||uid!==String(sync.user?.id||''))throw new JournalClientError('日誌與行程的登入帳號不同。',{code:'journal_account_mismatch',category:'access'});
        return String(sync.workspaceId);
      }
      const workspaces=await cloud.listWorkspaces();
      const active=workspaces.find(w=>w.id===sync.workspaceId);
      if(!active||active.role!=='owner'||!active.isPrimary)throw new JournalClientError('家庭與日誌尚未連到同一個資料環境，已停止存取。',{code:'journal_workspace_backend_mismatch',category:'access'});
    }
    if(state.workspaceId&&state.personalUserId===uid)return state.workspaceId;
    const { data, error } = await supabase.rpc('ensure_personal_family_workspace', { workspace_name:name });
    if (error) throw error;
    const id = String(data || '').trim();
    if (!id) throw new JournalClientError('Workspace bootstrap failed', { code:'journal_workspace_bootstrap_failed', category:'server' });
    state.workspaceId = id;
    state.personalUserId = uid;
    return id;
  }

  async function getClient() {
    const supabase = await requireReady();
    const source = detectBrowserJournalSource(env);
    if (!state.journalClient || state.source !== source) {
      state.source = source;
      state.journalClient = createJournalClient({
        source,
        transport:createSupabaseJournalTransport(supabase),
        workspaceProvider:() => ensureWorkspace()
      });
    }
    return state.journalClient;
  }

  async function getMediaClient() {
    const supabase = await requireReady();
    const source = detectBrowserJournalSource(env);
    if (!state.mediaClient || state.mediaSource !== source) {
      state.mediaSource = source;
      state.mediaClient = createJournalMediaClient({
        source,
        transport:createSupabaseJournalMediaTransport(supabase)
      });
    }
    return state.mediaClient;
  }

  async function call(method, ...args) {
    try {
      const client = await getClient();
      if (typeof client[method] !== 'function') throw new JournalClientError(`Unknown Journal client method: ${method}`, { code:'journal_method_invalid', category:'validation' });
      return await client[method](...args);
    } catch (err) {
      state.lastError = err?.message || String(err);
      throw err;
    }
  }

  async function mediaCall(method, entryId, payload = {}) {
    try {
      const client = await getMediaClient();
      const workspaceId = await ensureWorkspace();
      const {expectedScope,...safePayload}=payload;
      if(expectedScope&&expectedScope!==`${state.session?.user?.id||''}:${workspaceId}`)throw new JournalClientError('家庭已切換，未送出照片。',{code:'journal_queue_scope_changed',category:'access'});
      if (typeof client[method] !== 'function') throw new JournalClientError(`Unknown Journal media method: ${method}`, { code:'journal_media_method_invalid', category:'validation' });
      return await client[method]({ ...safePayload, workspaceId, entryId });
    } catch (err) {
      state.lastError = err?.message || String(err);
      throw err;
    }
  }

  const api = {
    init,
    getStatus,
    ensureWorkspace,
    async queueScope(){const id=await ensureWorkspace();return `${state.session.user.id}:${id}`;},
    getClient,
    createEntry:async(input,opts={})=>{if(opts.expectedScope){const id=await ensureWorkspace();if(opts.expectedScope!==`${state.session?.user?.id||''}:${id}`)throw new JournalClientError('家庭已切換，未送出日誌。',{code:'journal_queue_scope_changed',category:'access'});}return call('createEntry',input,opts);},
    updateEntry:async(id,version,patch,opts={})=>{if(opts.expectedScope){const wid=await ensureWorkspace();if(opts.expectedScope!==`${state.session?.user?.id||''}:${wid}`)throw new JournalClientError('家庭已切換，未送出修改。',{code:'journal_queue_scope_changed',category:'access'});}return call('updateEntry',id,version,patch,opts);},
    archiveEntry:(id, version, opts) => call('archiveEntry', id, version, opts),
    restoreEntry:(id, version, opts) => call('restoreEntry', id, version, opts),
    createBlock:(entryId, input, opts) => call('createBlock', entryId, input, opts),
    updateBlock:(entryId, input, opts) => call('updateBlock', entryId, input, opts),
    reorderBlock:(entryId, input, opts) => call('reorderBlock', entryId, input, opts),
    deleteBlock:(entryId, input, opts) => call('deleteBlock', entryId, input, opts),
    restoreBlock:(entryId, input, opts) => call('restoreBlock', entryId, input, opts),
    listEntries:(opts) => call('listEntries', opts),
    getEntry:(id, opts) => call('getEntry', id, opts),
    uploadPhoto:(entryId, file, opts = {}) => mediaCall('uploadPhoto', entryId, { file, ...opts }),
    updateMedia:(entryId, mediaId, expectedVersion, patch, opts = {}) => mediaCall('update', entryId, { mediaId, expectedVersion, patch, mutationId:opts.mutationId, expectedScope:opts.expectedScope }),
    archiveMedia:(entryId, mediaId, expectedVersion, opts = {}) => mediaCall('archive', entryId, { mediaId, expectedVersion, mutationId:opts.mutationId, expectedScope:opts.expectedScope }),
    restoreMedia:(entryId, mediaId, expectedVersion, opts = {}) => mediaCall('restore', entryId, { mediaId, expectedVersion, mutationId:opts.mutationId, expectedScope:opts.expectedScope }),
    mediaSignedUrl:async(storagePath, expiresIn = 900) => {
      const id=await ensureWorkspace();
      if(!String(storagePath).startsWith(id+'/'))throw new JournalClientError('照片不屬於目前家庭。',{code:'journal_media_workspace_mismatch',category:'access'});
      const client = await getMediaClient();
      return client.signedUrl({ storagePath, expiresIn });
    },
    mediaSignedUrls:async(storagePaths, expiresIn = 900) => {
      const id=await ensureWorkspace();
      if(!Array.isArray(storagePaths)||storagePaths.some(path=>!String(path).startsWith(id+'/')))throw new JournalClientError('照片不屬於目前家庭。',{code:'journal_media_workspace_mismatch',category:'access'});
      const client = await getMediaClient();
      return client.signedUrls({ storagePaths, expiresIn });
    },
    listMediaForEntries:async(entryIds, {limit=240} = {}) => {
      const supabase = await requireReady();
      const workspaceId = await ensureWorkspace();
      const ids=[...new Set((Array.isArray(entryIds)?entryIds:[]).map(String).filter(Boolean))];
      const max=Math.max(1,Math.min(Number(limit)||240,500));
      if(!ids.length)return [];
      const out=[];
      for(let i=0;i<ids.length&&out.length<max;i+=75){
        const chunk=ids.slice(i,i+75);
        const remaining=max-out.length;
        const {data,error}=await supabase
          .from('journal_media')
          .select('id,entry_id,storage_path,mime_type,width,height,caption,taken_at,sort_order,created_at,version,upload_state,deleted_at')
          .eq('workspace_id',workspaceId)
          .in('entry_id',chunk)
          .eq('upload_state','ready')
          .is('deleted_at',null)
          .order('taken_at',{ascending:true,nullsFirst:false})
          .order('created_at',{ascending:true})
          .limit(remaining);
        if(error)throw error;
        out.push(...(Array.isArray(data)?data:[]));
      }
      return out.slice(0,max);
    }
  };
  return Object.freeze(api);
}

const defaultBinding = createBrowserJournalBinding();
if (typeof window !== 'undefined') window.TwinJournal = defaultBinding;
export default defaultBinding;
