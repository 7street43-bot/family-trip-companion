import {createTrip} from '../public/itinerary-v2-core.mjs';
import {parseFlexText,actualFromPlan,projectFlex} from '../public/trip-flex-core.mjs';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const {PGlite}=await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const db=new PGlite();
const [owner,member,outsider]=[1,2,3].map(n=>`00000000-0000-4000-a000-00000000000${n}`);
const migrations=[
 '20260831_001_cloud_sync_foundation.sql','20260831_002_private_rls_helpers.sql',
 '20260831_003_fk_indexes.sql','20261001_001_family_workspace_invites.sql',
 '20261205_001_family_workspace_bootstrap.sql'
];
const query=(q,args=[])=>db.query(q,args);
const as=async uid=>{await db.exec('reset role');await query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);await db.exec('set role authenticated');};
const one=async(q,args)=>(await query(q,args)).rows[0]?.value;
const cloudScript=await readFile(new URL('../public/cloud-sync.js',import.meta.url),'utf8');
function device(uid){
 const stores=new Map();
 const values=s=>{if(!stores.has(s))stores.set(s,new Map());return stores.get(s);};
 const key=(store,row)=>store==='meta'||store==='settings'?row.key:store==='packState'?row.itemId:row.id;
 const local={
  get:async(s,id)=>structuredClone(values(s).get(id)),
  getAll:async s=>structuredClone([...values(s).values()]),
  put:async(s,row)=>{values(s).set(key(s,row),structuredClone(row));},
  remove:async(s,id)=>{values(s).delete(id);},
  replaceStore:async(s,rows)=>{stores.set(s,new Map(rows.map(r=>[key(s,r),structuredClone(r)])));},
  snapshot:async()=>structuredClone([...stores].map(([name,records])=>[name,[...records.values()]]))
 };
 let pendingReplace=null;
 const safe=async work=>{try{await as(uid);return {data:await work(),error:null};}catch(error){return {data:null,error};}};
 const rpcMap={
  ensure_personal_family_workspace:['workspace_name'],
  family_create_invite:['p_workspace_id','p_valid_hours'],
  family_redeem_invite:['p_token'],
  family_sync_push:['p_workspace_id','p_store_name','p_record_id','p_expected_version','p_payload','p_deleted','p_client_updated_at']
 };
 const tables=['family_workspaces','family_workspace_members','family_sync_records'];
 const fields=['id','workspace_id','user_id','store_name','change_seq','created_at'];
 const sdk={
   auth:{getSession:async()=>({data:{session:{user:{id:uid,email:'fixture@example.test'}}},error:null})},
   rpc:async(name,args)=>{
    if(name==='family_sync_push'&&pendingReplace){const before=pendingReplace;pendingReplace=null;await before();}
    return safe(()=>{assert.ok(Object.hasOwn(rpcMap,name));const p=rpcMap[name].map(k=>args[k]);return one(`select public.${name}(${p.map((_,i)=>'$'+(i+1)).join(',')}) value`,p);});},
   from(table){
     assert.ok(tables.includes(table));const wh=[],p=[];let order='',limit='';
     const test=(k,op,v)=>{assert.ok(fields.includes(k));p.push(v);wh.push(`${k}${op}$${p.length}`);};
     const b={select:()=>b,eq:(k,v)=>{test(k,'=',v);return b;},gt:(k,v)=>{test(k,'>',v);return b;},
      order:k=>{assert.ok(fields.includes(k));order=' order by '+k;return b;},limit:n=>{limit=' limit '+Math.min(1000,Number(n));return b;},
      then:(yes,no)=>safe(async()=>(await query('select * from public.'+table+(wh.length?' where '+wh.join(' and '):'')+order+limit,p)).rows).then(yes,no)};
     return b;
   }
 };
 const sand={window:{TwinDB:local},TwinDB:local,location:{origin:'https://family.test'},TextEncoder,crypto,
  fetch:async url=>{assert.equal(url,'/api/cloud-config');return {ok:true,json:async()=>({configured:true,url:'https://isolatedfixture.supabase.co',publishableKey:'sb_publishable_fixture',siteOrigin:'https://family.test'})};}};
 // Replace only the SDK import seam. Sync logic and the database RPCs are unchanged.
 const seam='await import(CLIENT_MODULE)';
 assert.equal(cloudScript.split(seam).length,2);
 sand.testSdkModule=async()=>({createClient:()=>sdk});
 vm.runInNewContext(cloudScript.replace(seam,'await testSdkModule()'),sand);
 return {local,cloud:sand.window.TwinCloudSync,beforeNextPush:callback=>{pendingReplace=callback;}};
}
try{
 await db.exec(`create role anon;
 create role authenticated;
 create schema auth;
 create table auth.users(id uuid primary key);
 create function auth.uid() returns uuid language sql stable as $$
 select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
 grant usage on schema auth to authenticated;
 create publication supabase_realtime;`);
 for(const uid of [owner,member,outsider])await query('insert into auth.users values ($1)',[uid]);
 for(const f of migrations)await db.exec(await readFile(new URL('../supabase/migrations/'+f,import.meta.url),'utf8'));
 await as(owner);
 const primary=()=>one("select public.ensure_personal_family_workspace('測試家庭') value");
 const ws=await primary();
 assert.equal(await primary(),ws);
 const put=(ver,title)=>one("select public.family_sync_push($1,'itineraries','test-trip',$2,$3::jsonb) value",[ws,ver,JSON.stringify({id:'test-trip',title})]);
 const get=()=>one("select jsonb_build_object('version',version,'payload',payload) value from public.family_sync_records where workspace_id=$1 and record_id='test-trip'",[ws]);
 assert.equal((await put(0,'木柵隔離行程')).status,'applied');
 const invite=await one('select public.family_create_invite($1,24) value',[ws]);
 await as(outsider);
 assert.equal(await get(),undefined);
 await assert.rejects(()=>put(1,'其他家庭'),/workspace access denied/);
 await as(member);
 await assert.rejects(()=>one('select public.family_create_invite($1,24) value',[ws]),/workspace owner required/);
 assert.equal((await one('select public.family_redeem_invite($1) value',[invite.token])).status,'joined');
 assert.equal((await get()).payload.title,'木柵隔離行程');
 await as(outsider);
 await assert.rejects(()=>one('select public.family_redeem_invite($1) value',[invite.token]),/already used/);
 await as(owner);
 const ownerVersion=(await get()).version;
 await as(member);
 const memberVersion=(await get()).version;
 assert.equal(ownerVersion,memberVersion);
 assert.equal((await put(memberVersion,'已補雨天備案')).status,'applied');
 await as(owner);
 assert.equal((await put(ownerVersion,'同時間另一份修改')).status,'conflict');
 assert.equal((await get()).payload.title,'已補雨天備案');
 await as(member);
 await assert.rejects(()=>one("update public.family_sync_records set payload='{}'::jsonb returning payload value"),/permission denied/);
 await as(owner);
 await one('select public.family_remove_member($1,$2) value',[ws,member]);
 await as(member); assert.equal(await get(),undefined);
 const a=device(owner),b=device(member);
 await a.cloud.syncNow();
 await a.local.put('itineraries',{id:'device-trip',title:'木柵裝置同步'});
 await a.cloud.syncNow();
 const deviceInvite=await a.cloud.createFamilyInvite();
 await b.cloud.redeemFamilyInvite(deviceInvite.token);
 assert.equal((await b.local.get('itineraries','device-trip')).title,'木柵裝置同步');
 await b.local.put('itineraries',{id:'device-trip',title:'B 補雨天備案'});
 await b.cloud.syncNow();
 await a.cloud.syncNow();
 assert.equal((await a.local.get('itineraries','device-trip')).title,'B 補雨天備案');
 await a.local.put('itineraries',{id:'device-trip',title:'A 先存的改動'});
 await b.local.put('itineraries',{id:'device-trip',title:'B 未同步的改動'});
 await a.local.put('entities',{id:'unrelated-server',name:'A 的其他收藏'});
 await a.cloud.syncNow();
 await b.local.put('entities',{id:'unrelated-local',name:'B 的其他收藏'});
 const bLast=(await b.cloud.getStatus()).lastSyncAt;
 await assert.rejects(()=>b.cloud.syncNow(),/cloud_sync_conflict:itineraries:device-trip/);
 assert.equal((await b.local.get('itineraries','device-trip')).title,'B 未同步的改動');
 assert.equal((await b.local.get('entities','unrelated-server')).name,'A 的其他收藏');
 assert.equal((await b.cloud.getStatus()).lastSyncAt,bLast,'partial sync must not report full success');
 assert.equal((await b.cloud.getStatus()).conflicts.length,1);
 await as(owner);
 assert.equal((await one("select payload->>'name' value from public.family_sync_records where workspace_id=$1 and record_id='unrelated-local'",[ws])),'B 的其他收藏');
 await assert.rejects(()=>b.cloud.syncNow(),/cloud_sync_conflict:itineraries:device-trip/);
 assert.equal((await b.local.get('itineraries','device-trip')).title,'B 未同步的改動');
 console.log('PASS: same-row conflict preserves both versions, applies unrelated pull/push, retains cursor and last full sync status');
 const newPhone=device(member);
 const family=(await newPhone.cloud.listWorkspaces()).find(w=>w.id===ws);
 assert.equal(family?.role,'member');
 await newPhone.cloud.switchWorkspace(family.id);
 assert.equal((await newPhone.local.get('itineraries','device-trip')).title,'A 先存的改動');
 await a.local.put('itineraries',{id:'outbound',title:'A 準備同步'});
 a.beforeNextPush(async()=>{
  await as(member);
  assert.equal((await one("select public.family_sync_push($1,'itineraries','between-pull-and-push',0,$2::jsonb) value",[ws,JSON.stringify({id:'between-pull-and-push',title:'另一裝置在中間寫入'})])).status,'applied');
 });
 await a.cloud.syncNow();
 await a.cloud.syncNow();
 assert.equal((await a.local.get('itineraries','between-pull-and-push'))?.title,'另一裝置在中間寫入','the client must not skip an unseen remote row when its own push receives a newer sequence');
 const desktop=device(owner), phone=device(owner);
 await desktop.cloud.syncNow();await phone.cloud.syncNow();
 // v1.5: new lists use individual settings records, old day stores remain unchanged.
 const profile={key:'packProfile:multi',value:{name:'多日遊'}},item={key:'packProfileItem:pack-multi-x',value:{id:'pack-multi-x',profileId:'multi',label:'睡衣',cat:'住宿',order:1}},check={key:'packProfileCheck:pack-multi-x',value:{itemId:'pack-multi-x',checked:true}};
 await desktop.local.put('packItems',{id:'legacy-day-item',label:'水壺',order:1});
 await desktop.local.put('packState',{itemId:'legacy-day-item',checked:true});
 for(const row of [profile,item,check])await desktop.local.put('settings',row);
 await desktop.cloud.syncNow();await phone.cloud.syncNow();
 assert.deepEqual(await phone.local.get('settings',profile.key),profile);
 assert.deepEqual(await phone.local.get('settings',item.key),item);
 assert.deepEqual(await phone.local.get('settings',check.key),check);
 assert.equal((await phone.local.get('packState','legacy-day-item')).checked,true);
 // Old app resetting only packState cannot clear multi list; simultaneous edits to different lists remain independent.
 await phone.local.put('packState',{itemId:'legacy-day-item',checked:false});
 await desktop.local.put('settings',{...item,value:{...item.value,label:'換洗睡衣'}});
 await phone.cloud.syncNow();await desktop.cloud.syncNow();await phone.cloud.syncNow();
 assert.equal((await desktop.local.get('packState','legacy-day-item')).checked,false);
 assert.equal((await phone.local.get('settings',item.key)).value.label,'換洗睡衣');
 assert.equal((await phone.local.get('settings',check.key)).value.checked,true);
 console.log('PASS: actual sync client + isolated PostgreSQL, legacy day and multi settings independent; same-account roundtrip');
 const plan=parseFlexText('Day 1\n14:30 動物園\nDay 2\n上午 遊樂園','2030-06-15');
 const trip=projectFlex(createTrip({title:'雙日測試',date:'2030-06-15'}),plan);
 await desktop.local.put('itineraries',trip);await desktop.cloud.syncNow();await phone.cloud.syncNow();
 assert.deepEqual(JSON.parse(JSON.stringify((await phone.local.get('itineraries',trip.id)).flex)),trip.flex);
 const actual=actualFromPlan(plan);actual[0].stops[0].status='skipped';actual[1].stops[0].status='done';
 const edited=projectFlex(trip,plan,actual);await phone.local.put('itineraries',edited);await phone.cloud.syncNow();await desktop.cloud.syncNow();
 const mirrored=await desktop.local.get('itineraries',trip.id);
 assert.deepEqual(JSON.parse(JSON.stringify(mirrored.flex.planDays)),plan);
 assert.equal(mirrored.flex.actualDays[0].stops[0].status,'skipped');
 assert.equal(mirrored.flex.actualDays[1].stops[0].status,'done');
 // A confirmed itinerary deletion is synchronized as one tombstone, not a cascade.
 const unrelated={id:'keep-trip',title:'保留的旅遊'};
 await desktop.local.put('itineraries',unrelated);await desktop.cloud.syncNow();await phone.cloud.syncNow();
 await desktop.local.remove('itineraries',trip.id);
 const deleted=await desktop.cloud.syncNow();assert.equal(deleted.deleted,1);
 await phone.cloud.syncNow();assert.equal(await phone.local.get('itineraries',trip.id),undefined);
 assert.equal((await phone.local.get('itineraries',unrelated.id)).title,unrelated.title);
 const fresh=device(owner);await fresh.cloud.syncNow();
 assert.equal(await fresh.local.get('itineraries',trip.id),undefined);
 assert.equal((await fresh.local.get('itineraries',unrelated.id)).title,unrelated.title);
 await as(owner);
 assert.equal(await one("select (deleted_at is not null and payload is null) value from public.family_sync_records where workspace_id=$1 and store_name='itineraries' and record_id=$2",[ws,trip.id]),true);
 console.log('PASS confirmed itinerary deletion reaches second and fresh devices via existing tombstone semantics.');
 console.log('PASS same Email owner device pair with full flex plan and actual snapshot stored separately.');
 console.log('PASS two isolated actual browser sync client instances + fresh device simulation against local PostgreSQL (session/API transport harness; no hosted auth).');
 console.log('PASS local PostgreSQL: idempotent bootstrap, invite, membership isolation, reads both ways, version conflict, fresh sign-in read, and removal.');
}finally{await db.close();}
