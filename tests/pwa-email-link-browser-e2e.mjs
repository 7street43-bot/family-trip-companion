import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const localChromium=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:localChromium?await localChromium.executablePath():process.env.CHROMIUM_PATH||undefined,args:localChromium?localChromium.args.filter(a=>a!=='--single-process'):['--no-sandbox']});
const fixtureEmail='fixture@example.test',fixtureUser='fixture-user', errors=[];
let fixturePassword=null;const testPassword='synthetic-test-password-2027!';
const loginLink=(token='good'.repeat(16),type='magiclink',host='https://fixture.supabase.co',redirect=base+'/')=>host+'/auth/v1/verify?'+new URLSearchParams({token,type,redirect_to:redirect});
const sdk=`
export function createClient(url,key,options){
 const user={id:'fixture-user',email:'fixture@example.test'};
 let temporary=null;const persisted=()=>options.auth.persistSession?JSON.parse(localStorage.getItem('fixture-auth-session')||'null'):temporary;
 const counters=()=>JSON.parse(sessionStorage.getItem('fixture-auth-counts')||'{}');
 const increment=k=>{const n=counters();n[k]=(n[k]||0)+1;sessionStorage.setItem('fixture-auth-counts',JSON.stringify(n));};
 const ok=(data)=>({data,error:null});
 return {
  auth:{
   getSession:async()=>ok({session:persisted()}),
   getUser:async()=>ok({user:persisted()?.user||null}),
   signInWithOAuth:async({provider,options:opts})=>{
    if(provider!=='google'||opts.redirectTo!==location.origin+'/'||opts.queryParams.prompt!=='select_account')throw new Error('unexpected OAuth request');
    increment('google');const selected=sessionStorage.getItem('fixture-google-wrong')==='1'?{id:'other-user',email:'other@example.test'}:user;
    if(sessionStorage.getItem('fixture-google-disabled')==='1')return {error:{code:'provider_disabled',message:'Unsupported provider: provider is not enabled'}};
    localStorage.setItem('fixture-auth-session',JSON.stringify({user:selected,access_token:'fixture-google-access',refresh_token:'fixture-google-refresh'}));
    location.assign(opts.redirectTo);return ok({provider,url:'https://fixture.supabase.co/auth/v1/authorize'});
   },
   updateUser:async({password})=>{
    if(!persisted()||!options.auth.persistSession)throw new Error('unauthenticated update');
    if(sessionStorage.getItem('fixture-reauth')==='1')return {error:{code:'reauthentication_needed',message:'reauthenticate'}};
    await window.fixtureSetPassword(password);increment('passwordSet');return ok({user});
   },
   signInWithPassword:async({email,password})=>{
    if(email!==user.email||!(await window.fixtureCheckPassword(password)))return {error:{code:'invalid_credentials',message:'Invalid login credentials'}};
    const session={user,access_token:'fixture-access',refresh_token:'fixture-refresh'};
    localStorage.setItem('fixture-auth-session',JSON.stringify(session));increment('passwordSignIn');return ok({session,user});
   },
   signInWithOtp:async({email,options:opts})=>{
    increment('send');
    if(email!==user.email||!opts.emailRedirectTo.startsWith(location.origin+'/')||!options.auth.persistSession)throw new Error('unexpected fixture call');
    if(sessionStorage.getItem('fixture-rate-limit')==='1')return {error:{status:429,message:'For security purposes, you can only request this after 23 seconds'}};
    return ok({});
   },
   verifyOtp:async({token_hash,type})=>{
    increment('verify');
    if(type!=='email'||options.auth.persistSession)throw new Error('wrong verification parameters');
    if(token_hash==='bad'.repeat(20))return {error:{code:'otp_expired',message:'Token has expired or is invalid'}};
    const selected=token_hash==='wrong'.repeat(12)?{id:'other-user',email:'other@example.test'}:user;
    if(token_hash!=='good'.repeat(16)&&token_hash!=='wrong'.repeat(12))throw new Error('unexpected test token');
    temporary={user:selected,access_token:'fixture-access',refresh_token:'fixture-refresh'};
    return ok({session:temporary,user:selected});
   },
   setSession:async({access_token,refresh_token})=>{
    if(!options.auth.persistSession||access_token!=='fixture-access'||refresh_token!=='fixture-refresh')throw new Error('wrong persistence');
    increment('persist');const session={user};localStorage.setItem('fixture-auth-session',JSON.stringify(session));return ok({session,user});
   },
   signOut:async()=>{if(options.auth.persistSession)localStorage.removeItem('fixture-auth-session');else temporary=null;return ok(null);}
  },
  rpc:async(name,params)=>{
   if(name==='ensure_personal_family_workspace')return ok('fixture-workspace');
   if(name==='family_sync_push')return ok({status:'applied',version:params.p_expected_version+1});
   return ok(null);
  },
  from(table){let q={select:()=>q,eq:()=>q,gt:()=>q,order:()=>q,limit:()=>q,then:(resolve,reject)=>Promise.resolve(ok(table==='family_workspaces'?[{id:'fixture-workspace',name:'fixture'}]:[])).then(resolve,reject)};return q;},
  channel:()=>({on(){return this;},subscribe(){return this;}}),removeChannel:async()=>{}
 };
}
`;
async function device({phone=false,rate=false,existing=false,wrongOrigin=false}={}){
 const context=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1280,height:900},isMobile:phone,hasTouch:phone,serviceWorkers:'block'});
 await context.route(u=>u.origin!==base,r=>r.abort());
 await context.route('**/api/cloud-config',r=>r.fulfill({json:{configured:true,url:'https://fixture.supabase.co',publishableKey:'fixture',siteOrigin:wrongOrigin?'https://other.example.test':base}}));
 await context.route('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm',r=>r.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:sdk}));
 const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));
 await page.exposeFunction('fixtureSetPassword',p=>{fixturePassword=p;return true;});
 await page.exposeFunction('fixtureCheckPassword',p=>fixturePassword!==null&&p===fixturePassword);
 await page.addInitScript(({rate,existing,email,id})=>{
  if(rate)sessionStorage.setItem('fixture-rate-limit','1');
  if(existing&&!sessionStorage.getItem('fixture-init-done')){localStorage.setItem('fixture-auth-session',JSON.stringify({user:{id,email}}));sessionStorage.setItem('fixture-init-done','1');}
 },{rate,existing,email:fixtureEmail,id:fixtureUser});
 await page.goto(base);
 await page.waitForFunction(()=>!!window.TwinDB&&!!window.TwinCloudSync);
 await page.getByRole('button',{name:'設定'}).click();
 await page.waitForFunction(()=>{const s=document.querySelector('#cloudSyncStatus');return s&&!s.textContent.includes('正在檢查');});
 return {page,context};
}
try{
 // A login in a regular browser must not imply a login in a different storage context.
 const browserDevice=await device({existing:true});
 await browserDevice.page.locator('#cloudSyncStatus').getByText(fixtureEmail,{exact:true}).waitFor();
 const app=await device({phone:true,rate:true}),p=app.page;
 await p.locator('#cloudSyncStatus').getByText(/尚未登入/).waitFor();
 await p.locator('#cloudEmailLogin').fill(fixtureEmail);
 await p.locator('[data-email-fallback] summary').click();
 await p.getByRole('button',{name:'寄送 Email 登入信'}).click();
 await p.locator('[data-email-login-status]').getByText(/再等 23 秒/).waitFor();
 assert.equal(await p.locator('[data-cloud-login]').isDisabled(),true);
 assert.equal(await p.locator('[data-cloud-verify-link]').isEnabled(),true);
 await p.locator('#cloudEmailLink').fill(loginLink('good'.repeat(16),'recovery'));
 await p.getByRole('button',{name:'驗證並登入'}).click();
 await p.locator('[data-email-login-status]').getByText(/原始連結/).waitFor();
 assert.equal(await p.evaluate(()=>JSON.parse(sessionStorage.getItem('fixture-auth-counts')).verify),undefined);
 await p.locator('#cloudEmailLink').fill(loginLink('bad'.repeat(20)));
 await p.getByRole('button',{name:'驗證並登入'}).click();
 await p.locator('[data-email-login-status]').getByText(/已使用或過期/).waitFor();
 assert.equal(await p.evaluate(async()=> (await TwinCloudSync.getStatus()).authenticated),false);
 // Untrusted origin, wrong redirect, duplicate token, and another account fail closed.
 for(const bad of [loginLink('good'.repeat(16),'magiclink','https://other.example.test'),loginLink('good'.repeat(16),'magiclink','https://fixture.supabase.co','https://other.example.test/'),loginLink()+'&token=extra',loginLink()+'#secret']){
  await assert.rejects(p.evaluate(link=>TwinCloudSync.verifyEmailLoginLink('fixture@example.test',link),bad),/email_link_invalid/);
 }
 await p.locator('#cloudEmailLink').fill(loginLink('wrong'.repeat(12)));
 await p.getByRole('button',{name:'驗證並登入'}).click();
 await p.locator('[data-email-login-status]').getByText(/Email 不一致/).waitFor();
 assert.equal(await p.evaluate(async()=> (await TwinCloudSync.getStatus()).authenticated),false);
 assert.equal(await p.evaluate(()=>JSON.parse(sessionStorage.getItem('fixture-auth-counts')).persist),undefined);
 // Existing offline data from the same account must survive verification.
 await p.evaluate(async()=>{await TwinDB.put('meta',{key:'cloudSyncV1',value:{userId:'fixture-user',cursor:0,records:{},initialized:false}});await TwinDB.put('meta',{key:'otp-test-local-marker',value:'keep'});});
 await p.locator('#cloudEmailLink').fill(loginLink());
 await p.getByRole('button',{name:'驗證並登入'}).click();
 await p.locator('#cloudSyncStatus').getByText(fixtureEmail,{exact:true}).waitFor({timeout:15000});
 assert.equal(await p.evaluate(async()=> (await TwinCloudSync.getStatus()).user.id),fixtureUser);
 assert.equal(await p.evaluate(async()=> (await TwinDB.get('meta','otp-test-local-marker')).value),'keep');
 assert.equal(await p.locator('#cloudEmailLink').isVisible(),false);
 await p.getByRole('button',{name:'立即同步'}).waitFor();
 await p.reload();
 await p.getByRole('button',{name:'設定'}).click();
 await p.locator('#cloudSyncStatus').getByText(fixtureEmail,{exact:true}).waitFor();
 assert.equal(await p.evaluate(async()=> (await TwinCloudSync.getStatus()).authenticated),true);
 const second=await device();
 await second.page.locator('#cloudSyncStatus').getByText(/尚未登入/).waitFor();
 await second.page.locator('#cloudEmailLogin').fill(fixtureEmail);
 await second.page.locator('[data-email-fallback] summary').click();
 await second.page.getByRole('button',{name:'寄送 Email 登入信'}).click();
 await second.page.locator('[data-email-login-status]').getByText(/登入信已寄出/).waitFor();
 await second.page.locator('#cloudEmailLink').fill(loginLink('good'.repeat(16),'signup'));
 await second.page.getByRole('button',{name:'驗證並登入'}).click();
 await second.page.locator('#cloudSyncStatus').getByText(fixtureEmail,{exact:true}).waitFor();
 const preview=await device({wrongOrigin:true});
 assert.equal(await preview.page.locator('[data-cloud-login]').isVisible(),false);
 await assert.rejects(preview.page.evaluate(()=>TwinCloudSync.sendEmailLoginLink('fixture@example.test')),/cloud_site_origin_mismatch/);
 await assert.rejects(preview.page.evaluate(()=>TwinCloudSync.verifyEmailLoginLink('fixture@example.test','placeholder')),/cloud_site_origin_mismatch/);
 await assert.rejects(preview.page.evaluate(()=>TwinCloudSync.signInWithAppPassword('fixture@example.test','placeholder')),/cloud_site_origin_mismatch/);
 await assert.rejects(preview.page.evaluate(()=>TwinCloudSync.setAppPassword('synthetic-password')),/cloud_site_origin_mismatch/);
 const desk=browserDevice.page;
 await desk.locator('[data-password-setup-ui] summary').click();
 await desk.locator('#cloudNewPassword').fill(testPassword);
 await desk.locator('#cloudConfirmPassword').fill('mismatched-password');
 await desk.getByRole('button',{name:'設定 App 專用密碼',exact:true}).click();
 await desk.locator('[data-password-setup-status]').getByText(/不一致/).waitFor();
 assert.equal(fixturePassword,null);
 await desk.locator('#cloudConfirmPassword').fill(testPassword);
 await desk.evaluate(()=>sessionStorage.setItem('fixture-reauth','1'));
 await desk.getByRole('button',{name:'設定 App 專用密碼',exact:true}).click();
 await desk.locator('[data-password-setup-status]').getByText(/重新用登入信登入/).waitFor();
 assert.equal(fixturePassword,null);
 await desk.evaluate(()=>sessionStorage.removeItem('fixture-reauth'));
 await desk.locator('#cloudNewPassword').fill(testPassword);
 await desk.locator('#cloudConfirmPassword').fill(testPassword);
 await desk.getByRole('button',{name:'設定 App 專用密碼',exact:true}).click();
 await desk.locator('[data-password-setup-status]').getByText(/設定完成/).waitFor();
 assert.equal(fixturePassword,testPassword);
 const phone=await device({phone:true}),q=phone.page;
 await assert.rejects(q.evaluate(()=>TwinCloudSync.setAppPassword('synthetic-password')),/cloud_sync_not_authenticated/);
 await q.locator('#cloudEmailLogin').fill(fixtureEmail);
 await q.locator('#cloudAppPassword').fill('wrong-password!');
 await q.getByRole('button',{name:'密碼登入',exact:true}).click();
 await q.locator('[data-email-login-status]').getByText(/不正確/).waitFor();
 assert.equal(await q.evaluate(async()=> (await TwinCloudSync.getStatus()).authenticated),false);
 await q.locator('#cloudAppPassword').fill(testPassword);
 await q.getByRole('button',{name:'密碼登入',exact:true}).click();
 await q.locator('#cloudSyncStatus').getByText(fixtureEmail,{exact:true}).waitFor();
 assert.equal(await q.evaluate(async()=> (await TwinCloudSync.getStatus()).user.id),fixtureUser);
 assert.equal(await q.evaluate(p=>JSON.stringify({...localStorage,...sessionStorage}).includes(p),testPassword),false);
 await q.reload();await q.getByRole('button',{name:'設定'}).click();
 await q.locator('#cloudSyncStatus').getByText(fixtureEmail,{exact:true}).waitFor();
 assert.equal(await q.evaluate(async()=> (await TwinCloudSync.getStatus()).user.id),fixtureUser);

 // Google is the primary sign-in path, never sends an email, and persists the
 // same verified account across reload. A different pre-existing owner is rejected.
 const google=await device(),gp=google.page;
 await gp.evaluate(async()=>{await TwinDB.put('meta',{key:'cloudSyncV1',value:{userId:'fixture-user',cursor:0,records:{},initialized:false}});await TwinDB.put('meta',{key:'google-local-marker',value:'keep'});});
 await gp.getByRole('button',{name:'使用 Google 帳號登入'}).click();
 await gp.locator('#cloudSyncStatus').getByText(fixtureEmail,{exact:true}).waitFor({timeout:15000});
 assert.equal(await gp.evaluate(async()=> (await TwinCloudSync.getStatus()).user.id),fixtureUser);
 assert.equal(await gp.evaluate(()=>JSON.parse(sessionStorage.getItem('fixture-auth-counts')).send),undefined);
 assert.equal(await gp.evaluate(async()=> (await TwinDB.get('meta','google-local-marker')).value),'keep');
 await gp.reload();await gp.getByRole('button',{name:'設定'}).click();await gp.locator('#cloudSyncStatus').getByText(fixtureEmail,{exact:true}).waitFor();
 const wrong=await device(),wp=wrong.page;
 await wp.evaluate(async()=>{await TwinDB.put('meta',{key:'cloudSyncV1',value:{userId:'fixture-user',cursor:0,records:{},initialized:false}});await TwinDB.put('entities',{id:'google-keep',name:'keep',type:'attraction',updatedAt:'2027-01-01T00:00:00Z'});sessionStorage.setItem('fixture-google-wrong','1');});
 await wp.getByRole('button',{name:'使用 Google 帳號登入'}).click();
 await wp.locator('[data-email-login-status]').getByText(/不是原本同步帳號/).waitFor({timeout:15000});
 assert.equal(await wp.evaluate(async()=> (await TwinCloudSync.getStatus()).authenticated),false);
 assert.equal(await wp.evaluate(async()=> (await TwinDB.get('entities','google-keep')).name),'keep');
 assert.equal(await wp.evaluate(async()=> (await TwinDB.get('meta','cloudSyncV1')).value.userId),fixtureUser);
 const disabled=await device(),dp=disabled.page;
 await dp.evaluate(()=>sessionStorage.setItem('fixture-google-disabled','1'));
 await dp.getByRole('button',{name:'使用 Google 帳號登入'}).click();
 await dp.locator('[data-email-login-status]').getByText(/Google 登入尚未啟用/).waitFor();
 assert.equal(await dp.evaluate(async()=> (await TwinCloudSync.getStatus()).authenticated),false);
 assert.equal(await preview.page.getByRole('button',{name:'使用 Google 帳號登入'}).isVisible(),false);
 await assert.rejects(preview.page.evaluate(()=>TwinCloudSync.signInWithGoogle()),/cloud_site_origin_mismatch/);
 assert.deepEqual(errors,[]);
 console.log('PASS: separate browser/PWA contexts, own-context email link, resend cooldown, invalid/expired links, wrong account, malicious redirect, persisted reload, no preview login, same-account local metadata preserved.');
}finally{await browser.close();}
