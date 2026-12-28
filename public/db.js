(() => {
  const DB_NAME = 'TwinTripV4';
  const DB_VERSION = 1;
  const STORES = ['entities','packItems','packState','itineraries','settings','meta'];
  const DIRTY='cloudSyncPendingV1',EPOCH='familyWorkspaceEpochV1',CLOUD='cloudSyncV1';
  let scopeEpoch=null,scopePromise=null;
  function scopeError(){window.dispatchEvent?.(new Event('family-workspace-stale'));return Error('workspace_scope_changed_reload');}
  async function guard(tx){
    if(((await reqP(tx.objectStore('meta').get(EPOCH)))?.value||'')!==scopeEpoch) {
      tx.db.close(); throw scopeError();
    }
  }
  function guardStores(store){return store==='meta'?['meta']:[store,'meta'];}
  async function bindScope(db){
    if(!scopePromise)scopePromise=(async()=>{
      const tx=db.transaction('meta','readonly');
      return (await reqP(tx.objectStore('meta').get(EPOCH)))?.value||'';
    })();
    if(scopeEpoch===null)scopeEpoch=await scopePromise;
    const tx=db.transaction('meta','readonly');
    const now=(await reqP(tx.objectStore('meta').get(EPOCH)))?.value||'';
    if(now!==scopeEpoch){db.close();throw scopeError();}
    return db;
  }
  const isLocal=(store,options)=>store!=='meta'&&!options?.remote;
  const scope=(store,options)=>guardStores(store);
  function stamp(tx) {
    const token=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    tx.objectStore('meta').put({key:DIRTY,value:token,savedAt:new Date().toISOString()});
  }
  function announce(){window.dispatchEvent?.(new CustomEvent('twin-local-data-changed'));}
  async function pendingSyncToken(){return (await get('meta',DIRTY))?.value||'';}
  async function clearSyncDirty(expected){
    if(!expected)return false;
    const db=await openDB(),tx=db.transaction('meta','readwrite'),done=txDone(tx),store=tx.objectStore('meta');
    try{await guard(tx);const row=await reqP(store.get(DIRTY));const match=row?.value===expected;if(match)store.delete(DIRTY);await done;return match;}finally{db.close();}
  }
  // Check-and-apply a downloaded row in a single local transaction. A change
  // made after the sync read is never overwritten by the remote read-back.
  async function applyRemote(store,key,expected,payload,deleted){
    const db=await openDB(),tx=db.transaction(guardStores(store),'readwrite'),done=txDone(tx),obj=tx.objectStore(store);
    try{
      await guard(tx);
      const current=await reqP(obj.get(key));
      if(JSON.stringify(current)!==JSON.stringify(expected)){await done;return false;}
      if(deleted){if(current!==undefined)obj.delete(key);}else obj.put(payload);
      await done;return true;
    }finally{db.close();}
  }

  function reqP(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function txDone(tx) {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
    });
  }

  async function openDB() {
    const db=await new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('entities')) {
          const s = db.createObjectStore('entities', { keyPath: 'id' });
          s.createIndex('entityType', 'entityType', { unique: false });
          s.createIndex('visited', 'visited', { unique: false });
        }
        if (!db.objectStoreNames.contains('packItems')) db.createObjectStore('packItems', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('packState')) db.createObjectStore('packState', { keyPath: 'itemId' });
        if (!db.objectStoreNames.contains('itineraries')) db.createObjectStore('itineraries', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    return bindScope(db);
  }

  async function getAll(store) {
    const db = await openDB();
    const tx = db.transaction(guardStores(store), 'readonly');
    await guard(tx);
    const out = await reqP(tx.objectStore(store).getAll());
    await txDone(tx);
    db.close();
    return out;
  }

  async function get(store, key) {
    const db = await openDB();
    const tx = db.transaction(guardStores(store), 'readonly');
    await guard(tx);
    const out = await reqP(tx.objectStore(store).get(key));
    await txDone(tx);
    db.close();
    return out;
  }

  async function put(store, value, options={}) {
    const db = await openDB();
    const tx = db.transaction(scope(store,options), 'readwrite');
    await guard(tx);
    tx.objectStore(store).put(value);
    if(isLocal(store,options))stamp(tx);
    await txDone(tx);
    db.close();if(isLocal(store,options))announce();
    return value;
  }

  async function remove(store, key, options={}) {
    const db = await openDB();
    const tx = db.transaction(scope(store,options), 'readwrite');
    await guard(tx);
    tx.objectStore(store).delete(key);
    if(isLocal(store,options))stamp(tx);
    await txDone(tx);
    db.close();if(isLocal(store,options))announce();
  }

  async function replaceStore(store, values, options={}) {
    const db = await openDB();
    const tx = db.transaction(scope(store,options), 'readwrite');
    await guard(tx);
    const s = tx.objectStore(store);
    s.clear();
    for (const v of values) s.put(v);
    if(isLocal(store,options))stamp(tx);
    await txDone(tx);
    db.close();if(isLocal(store,options))announce();
  }

  async function bulkPut(store, values, options={}) {
    const db = await openDB();
    const tx = db.transaction(scope(store,options), 'readwrite');
    await guard(tx);
    const s = tx.objectStore(store);
    for (const v of values) s.put(v);
    if(isLocal(store,options))stamp(tx);
    await txDone(tx);
    db.close();if(isLocal(store,options))announce();
  }

  async function snapshot() {
    const [entities, packItems, packState, itineraries, settings] = await Promise.all([
      getAll('entities'), getAll('packItems'), getAll('packState'), getAll('itineraries'), getAll('settings')
    ]);
    return {
      format: 'twin-trip-v4',
      schemaVersion: 3,
      exportedAt: new Date().toISOString(),
      entities, packItems, packState, itineraries, settings
    };
  }

  async function atomicImport(data) {
    const db = await openDB();
    const tx = db.transaction(STORES, 'readwrite');
    try {
      await guard(tx);
      const old = {
        format: 'twin-trip-v4-preimport',
        schemaVersion: 3,
        exportedAt: new Date().toISOString(),
        entities: await reqP(tx.objectStore('entities').getAll()),
        packItems: await reqP(tx.objectStore('packItems').getAll()),
        packState: await reqP(tx.objectStore('packState').getAll()),
        itineraries: await reqP(tx.objectStore('itineraries').getAll()),
        settings: await reqP(tx.objectStore('settings').getAll())
      };
      tx.objectStore('meta').put({ key: 'lastPreImportBackup', value: old, savedAt: new Date().toISOString() });
      for (const store of ['entities','packItems','packState','itineraries','settings']) tx.objectStore(store).clear();
      for (const v of (data.entities || [])) tx.objectStore('entities').put(v);
      for (const v of (data.packItems || [])) tx.objectStore('packItems').put(v);
      for (const v of (data.packState || [])) tx.objectStore('packState').put(v);
      for (const v of (data.itineraries || [])) tx.objectStore('itineraries').put(v);
      for (const v of (data.settings || [])) tx.objectStore('settings').put(v);
      tx.objectStore('meta').put({ key: 'importedAt', value: new Date().toISOString() });
      stamp(tx);
      await txDone(tx);
      db.close();announce();
    } catch (err) {
      try { tx.abort(); } catch (_) {}
      db.close();
      throw err;
    }
  }

  // Atomic, additive profile creation; concurrent first-use does not overwrite existing lists.
  async function initPackProfile(profile, items) {
    const db=await openDB(),tx=db.transaction(['settings','meta'],'readwrite'),done=txDone(tx);
    try{
      await guard(tx);
      let changed=false;const settings=tx.objectStore('settings');
      if(!await reqP(settings.get(profile.key))){
        for(const item of items){const key='packProfileItem:'+item.id;if(!await reqP(settings.get(key)))settings.put({key,value:item});}
        settings.put(profile);stamp(tx);changed=true;
      }
      await done;if(changed)announce();
    }catch(err){try{tx.abort();}catch(_){}await done.catch(()=>{});throw err;}finally{db.close();}
  }
  async function writePackChecks(rows, context=null, profileId='day'){
    const db=await openDB(),tx=db.transaction(['settings','packState','meta'],'readwrite'),done=txDone(tx);
    try{await guard(tx);for(const row of rows){if(profileId==='day')tx.objectStore('packState').put(row);else tx.objectStore('settings').put({key:'packProfileCheck:'+row.itemId,value:row});}if(context)tx.objectStore('settings').put(context);stamp(tx);await done;announce();}
    catch(err){try{tx.abort();}catch(_){}await done.catch(()=>{});throw err;}finally{db.close();}
  }

  // Delete an item and its checked state together. Confirmed details are compared
  // inside the transaction, and an undo never overwrites a newer item or check.
  async function deletePackItem(profileId,id,expected){
    const db=await openDB(),tx=db.transaction(['packItems','packState','settings','meta'],'readwrite'),done=txDone(tx);
    try{
      await guard(tx);
      const day=profileId==='day',settings=tx.objectStore('settings'),items=day?tx.objectStore('packItems'):settings,checks=day?tx.objectStore('packState'):settings;
      const itemKey=day?id:'packProfileItem:'+id,checkKey=day?id:'packProfileCheck:'+id;
      const row=await reqP(items.get(itemKey)),item=day?row:row?.value;
      if(!item||(item.profileId||'day')!==profileId||item.label!==expected?.label||String(item.cat||'')!==String(expected?.cat||'')||String(item.updatedAt||'')!==String(expected?.updatedAt||'')){await done;return {status:'changed'};}
      const checkRow=await reqP(checks.get(checkKey)),check=day?checkRow:checkRow?.value;
      items.delete(itemKey);checks.delete(checkKey);stamp(tx);await done;announce();return {status:'deleted',item,check};
    }catch(err){try{tx.abort();}catch(_){}await done.catch(()=>{});throw err;}finally{db.close();}
  }
  async function restorePackItem(profileId,item,check){
    const db=await openDB(),tx=db.transaction(['packItems','packState','settings','meta'],'readwrite'),done=txDone(tx);
    try{
      await guard(tx);
      const day=profileId==='day',settings=tx.objectStore('settings'),items=day?tx.objectStore('packItems'):settings,checks=day?tx.objectStore('packState'):settings;
      if((item?.profileId||'day')!==profileId||!item?.id||(!day&&!await reqP(settings.get('packProfile:'+profileId)))){await done;return {status:'changed'};}
      const itemKey=day?item.id:'packProfileItem:'+item.id,checkKey=day?item.id:'packProfileCheck:'+item.id;
      if(await reqP(items.get(itemKey))||await reqP(checks.get(checkKey))){await done;return {status:'changed'};}
      items.put(day?item:{key:itemKey,value:item});if(check)checks.put(day?check:{key:checkKey,value:check});
      stamp(tx);await done;announce();return {status:'restored'};
    }catch(err){try{tx.abort();}catch(_){}await done.catch(()=>{});throw err;}finally{db.close();}
  }
  async function deleteCustomPackProfile(profileId){
    if(!profileId||['day','multi'].includes(profileId))throw Error('builtin_profile');
    const db=await openDB(),tx=db.transaction(['settings','itineraries','meta'],'readwrite'),done=txDone(tx);
    try{
      await guard(tx);
      const s=tx.objectStore('settings'),rows=await reqP(s.getAll()),trips=await reqP(tx.objectStore('itineraries').getAll());
      const assigned=rows.filter(x=>x.key.startsWith('packTripProfile:')&&x.value===profileId&&trips.some(t=>t.id===x.key.slice('packTripProfile:'.length)));
      if(assigned.length){await done;return {status:'assigned',tripIds:assigned.map(x=>x.key.slice('packTripProfile:'.length))};}
      const ids=new Set(rows.filter(x=>x.key.startsWith('packProfileItem:')&&x.value?.profileId===profileId).map(x=>x.value.id));
      for(const row of rows)if(row.key==='packProfile:'+profileId||row.key==='packContextTripId:'+profileId||
        (row.key.startsWith('packProfileItem:')&&ids.has(row.value?.id))||
        (row.key.startsWith('packProfileCheck:')&&ids.has(row.value?.itemId))||
        (row.key.startsWith('packTripProfile:')&&row.value===profileId))s.delete(row.key);
      stamp(tx);await done;announce();return {status:'deleted'};
    }catch(err){try{tx.abort();}catch(_){}await done.catch(()=>{});throw err;}finally{db.close();}
  }
  async function countMetaPrefix(prefix){
    const db=await openDB(),tx=db.transaction('meta','readonly'),done=txDone(tx);
    try{await guard(tx);const n=await reqP(tx.objectStore('meta').count(IDBKeyRange.bound(prefix,prefix+'\uffff')));await done;return n;}finally{db.close();}
  }
  async function getMetaPrefix(prefix){
    const db=await openDB(),tx=db.transaction('meta','readonly'),done=txDone(tx);
    try{await guard(tx);const rows=await reqP(tx.objectStore('meta').getAll(IDBKeyRange.bound(prefix,prefix+'\uffff')));await done;return rows.filter(r=>typeof r.key==='string'&&r.key.startsWith(prefix));}finally{db.close();}
  }
  // CAS revision rather than serializing the potentially large Blob fields.
  async function compareJournalMeta(key,expectedRevision,next){
    if(!String(key).startsWith('journalV17Pending:'))throw Error('journal_meta_key_invalid');
    const db=await openDB(),tx=db.transaction('meta','readwrite'),done=txDone(tx),s=tx.objectStore('meta');
    try{await guard(tx);const old=await reqP(s.get(key));const match=expectedRevision===null?!old:old?.revision===expectedRevision;if(match){if(next)s.put(next);else s.delete(key);}await done;return match;}finally{db.close();}
  }

  async function atomicWorkspaceSwitch({rows,meta,expectedWorkspace,expectedUser,expectedDirty,backupKey}){
    const db=await openDB(),tx=db.transaction(STORES,'readwrite'),done=txDone(tx),ms=tx.objectStore('meta');
    const nextEpoch=globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    let savedAt;
    try{
      await guard(tx);
      const current=(await reqP(ms.get(CLOUD)))?.value||{};
      const dirty=(await reqP(ms.get(DIRTY)))?.value||'';
      if(String(current.workspaceId||'')!==String(expectedWorkspace||'')||
         String(current.userId||'')!==String(expectedUser||'')||dirty!==String(expectedDirty||''))throw Error('workspace_local_changed');
      const old={format:'twin-trip-v4',schemaVersion:3,exportedAt:new Date().toISOString()};
      const localStores=STORES.filter(k=>k!=='meta');
      for(const store of localStores)old[store]=await reqP(tx.objectStore(store).getAll());
      savedAt=old.exportedAt;
      if(backupKey){
        if(await reqP(ms.get(backupKey)))throw Error('workspace_backup_key_exists');
        ms.put({key:backupKey,value:old,workspaceId:expectedWorkspace||null,userId:expectedUser||null,savedAt});
      }
      for(const store of localStores){
        if(!Array.isArray(rows[store]))throw Error('workspace_snapshot_invalid');
        const obj=tx.objectStore(store);obj.clear();for(const v of rows[store])obj.put(v);
      }
      ms.put({key:CLOUD,value:meta,savedAt});
      ms.put({key:EPOCH,value:nextEpoch,savedAt});
      ms.delete(DIRTY);
      await done;
      scopeEpoch=nextEpoch;
      return {key:backupKey,savedAt};
    }catch(err){try{tx.abort();}catch(_){}await done.catch(()=>{});throw err;}finally{db.close();}
  }
  window.TwinDB = { atomicWorkspaceSwitch, openDB, getAll, get, put, remove, replaceStore, bulkPut, snapshot, atomicImport, initPackProfile, writePackChecks,pendingSyncToken,clearSyncDirty,applyRemote,deletePackItem,restorePackItem,deleteCustomPackProfile,getMetaPrefix,countMetaPrefix,compareJournalMeta };
})();
