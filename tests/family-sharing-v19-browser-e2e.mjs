import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const output=process.env.FAMILY_QA_OUTPUT||'/tmp';
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(a=>a!=='--single-process'):['--no-sandbox']});
const errors=[],remoteCalls=[];
async function context(width){
 const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
 await ctx.route(u=>u.origin!==base,r=>r.abort());await ctx.route('**/api/cloud-config',r=>r.fulfill({contentType:'application/json',body:JSON.stringify({configured:false})}));
 return ctx;
}
async function start(ctx){const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(base);await p.waitForFunction(()=>!!window.TwinDB&&document.querySelector('#app').children.length);return p;}
async function stub(p,role='owner'){
 await p.evaluate(role=>{
  const isOwner=role==='owner';
  window.fixtureCalls=[];
  const workspaces=[{id:'family-owner',name:'雙寶家庭',role,isPrimary:isOwner,active:true},{id:'my-personal',name:'我的私人家庭',role:'owner',isPrimary:true,active:false}];
  window.TwinCloudSync={getStatus:async()=>({configured:true,authenticated:true,user:{id:'fixture',email:isOwner?'owner@example.test':'member@example.test'},workspaceId:'family-owner',originMatch:true}),ensureWorkspace:async()=> 'family-owner',listWorkspaces:async()=>workspaces,
   listFamilyManagement:async()=>({members:[{userId:'owner',email:'owner@example.test',role:'owner'},{userId:'member',email:'member@example.test',role:'member'}],invites:[]}),
   createFamilyInvite:async(email,hours)=>{window.fixtureCalls.push({email,hours});return {token:'11111111-1111-4111-8111-111111111111'};},
   revokeFamilyInvite:async()=>{},removeFamilyMember:async()=>{},switchPersonalWorkspace:async()=>({status:'already_active'}),switchWorkspace:async()=>({status:'already_active'}),redeemFamilyInvite:async()=>{throw Error('invite account mismatch');},leaveFamilyWorkspace:async()=>{}};
 },role);
}
async function settings(p){await p.getByRole('button',{name:'設定',exact:true}).click();await p.locator('[data-family-controls]').waitFor();await p.locator('[data-family-current]').waitFor();await p.locator('[data-family-current]').filter({hasText:'雙寶家庭'}).waitFor();}
try{
 // Production databases and actual recipients are never touched. Test API
 // fixture drives the real settings UI, not a screenshot mock.
 for(const width of [390,1440]){
  const ctx=await context(width),p=await start(ctx);await stub(p);await settings(p);
  assert.equal(await p.locator('[data-family-owner]').isVisible(),true);
  await p.locator('[data-family-email]').fill('member@example.test');
  p.once('dialog',d=>d.accept());
  await p.locator('[data-family-action=create]').click();
  await p.locator('[data-family-code-box]').waitFor();
  assert.equal(await p.locator('[data-family-code]').inputValue(),'11111111-1111-4111-8111-111111111111');
  assert.deepEqual(await p.evaluate(()=>window.fixtureCalls),[{email:'member@example.test',hours:24}]);
  assert.equal(await p.locator('[data-family-owner] [data-family-list=members] .family-share-row').count(),2);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  if(width===390)await p.locator('[data-family-sharing-ui]').scrollIntoViewIfNeeded();else await p.locator('[data-family-sharing-ui]').scrollIntoViewIfNeeded();
  await p.screenshot({path:output+'/family-sharing-v19-'+width+'.png'});
  // Settings modal is destroyed and rebuilt; controls must mount again.
  await p.getByRole('button',{name:'關閉',exact:true}).click();await p.locator('#modalRoot').waitFor({state:'hidden'});
  await p.getByRole('button',{name:'設定',exact:true}).click();await p.locator('[data-family-controls]').waitFor();
  assert.equal(await p.locator('[data-family-sharing-ui]').count(),1);
  await ctx.close();
 }
 const member=await context(390),p=await start(member);await stub(p,'member');await settings(p);
 assert.equal(await p.locator('[data-family-owner]').isVisible(),false);
 assert.equal(await p.locator('[data-family-member]').isVisible(),true);
 await p.locator('[data-family-token]').fill('11111111-1111-4111-8111-111111111111');p.once('dialog',d=>d.accept());await p.locator('[data-family-action=join]').click();
 await p.getByText('邀請碼只適用於指定且已驗證的 Google 帳號。請確認登入身份。',{exact:true}).waitFor();
 await member.close();
 // Actual IndexedDB transactions in two pages under the same browser origin.
 // A staged switch cannot erase an edit made after the stable snapshot.
 const ctx=await context(1280),a=await start(ctx),b=await start(ctx);
 // Wait for both pages' pre-existing deferred startup migrations before staging CAS.
 for(const tab of [a,b])await tab.waitForFunction(async()=>{const r=await TwinDB.get('settings','decisionCatalogMigrated:v4.3.3-20260816');return r?.value===true;});
 let stable=0,priorDirty=null;for(let i=0;i<30&&stable<4;i++){const token=await a.evaluate(()=>TwinDB.pendingSyncToken());stable=token===priorDirty?stable+1:0;priorDirty=token;await new Promise(r=>setTimeout(r,250));}assert.ok(stable>=4,'background startup must settle');
 await a.evaluate(async()=>{await TwinDB.put('meta',{key:'cloudSyncV1',value:{workspaceId:'personal-a',userId:'user-a',initialized:true}});await TwinDB.put('itineraries',{id:'personal-original',title:'自己的行程'});});
 const dirty=await a.evaluate(()=>TwinDB.pendingSyncToken());
 await b.evaluate(()=>TwinDB.put('itineraries',{id:'late-edit',title:'另一個分頁剛修改'}));
 await assert.rejects(()=>a.evaluate(d=>TwinDB.atomicWorkspaceSwitch({rows:{entities:[],packItems:[],packState:[],itineraries:[{id:'shared-trip',title:'共同旅行'}],settings:[]},meta:{workspaceId:'shared-a',userId:'user-a',initialized:true},expectedWorkspace:'personal-a',expectedUser:'user-a',expectedDirty:d,backupKey:'test-shared-backup'}),dirty),/workspace_local_changed/);
 assert.equal(await a.evaluate(async()=> (await TwinDB.get('itineraries','late-edit')).title),'另一個分頁剛修改');
 const finalDirty=await a.evaluate(()=>TwinDB.pendingSyncToken());
 await a.evaluate(d=>TwinDB.atomicWorkspaceSwitch({rows:{entities:[],packItems:[],packState:[],itineraries:[{id:'shared-trip',title:'共同旅行'}],settings:[]},meta:{workspaceId:'shared-a',userId:'user-a',initialized:true},expectedWorkspace:'personal-a',expectedUser:'user-a',expectedDirty:d,backupKey:'test-shared-backup'}),finalDirty);
 assert.equal(await a.evaluate(async()=> (await TwinDB.get('itineraries','shared-trip')).title),'共同旅行');
 assert.equal(await a.evaluate(async()=> (await TwinDB.get('meta','test-shared-backup')).value.itineraries.find(x=>x.id==='late-edit').title),'另一個分頁剛修改');
 await assert.rejects(()=>b.evaluate(()=>TwinDB.put('itineraries',{id:'stale',title:'不可跨家庭寫入'})),/workspace_scope_changed_reload/);
 assert.equal(await a.evaluate(async()=>await TwinDB.get('itineraries','stale')),undefined);
 await b.locator('[data-family-stale]').waitFor();
 await ctx.close();
 console.log('PASS: 390/1440 family settings actual UI, verified owner/member controls, remount, invite and wrong-account feedback. Actual IndexedDB atomic switch rollback, backup, stale-tab rejection. No hosted login, invite or data writes.');
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
