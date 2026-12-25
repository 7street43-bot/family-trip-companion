import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const output=process.env.FAMILY_DESKTOP_SCREENSHOTS||'/tmp';
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(a=>a!=='--single-process'):['--no-sandbox']});
const errors=[],results=[];
const sample={id:'qa-journal',entry_date:'2026-12-29',title:'嘉義親子小旅行（測試示意）',summary:'2026-12-29\n14:30｜咩咩上樹萌寵樂園\n16:00｜棒棒積木飯店\n\n2026-12-30\n10:00｜好想兔樂園\n12:00｜築日食堂',tags:[],version:1};
async function make(width,old=false){
 const ctx=await browser.newContext({viewport:{width,height:900},serviceWorkers:'block'});
 await ctx.route(u=>u.origin!==base,r=>r.abort());
 if(old)await ctx.route('**/mobile-simple.css',r=>r.fulfill({path:process.env.FAMILY_V17_BASELINE_CSS,contentType:'text/css'}));
 await ctx.route('**/journal-browser.mjs',r=>r.fulfill({contentType:'application/javascript',body:`const s={configured:true,authenticated:true,originMatch:true}; const b={init:async()=>s,getStatus:async()=>s,queueScope:async()=>'user:family-fixture',listEntries:async()=>[${JSON.stringify(sample)}],getEntry:async()=>({entry:${JSON.stringify(sample)},media:[],blocks:[]})};window.TwinJournal=b;export default b;`}));
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base);await page.waitForFunction(()=>document.querySelector('#app').children.length>0 && !!window.TwinJournalShell&& !!window.TwinItineraryV2);
 return {page,ctx};
}
async function geom(page){
 return await page.evaluate(()=>{
  let box=s=>{let e=document.querySelector(s);if(!e)return null;let r=e.getBoundingClientRect();return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}};
  return {vw:innerWidth,overflow:document.documentElement.scrollWidth>innerWidth+1,main:box('#app'),nav:box('#bottomNav'),hero:box('.home-trip-hero,.home-welcome'),capture:box('.home-capture'),cards:box('.card-grid'),journal:box('.journal-overlay:not([hidden])'),panel:box('.journal-overlay:not([hidden]) .journal-panel')};
 });
}
async function click(page,name){await page.getByRole('button',{name,exact:true}).click();}
try{
 if(process.env.FAMILY_V17_BASELINE_CSS){const baseline=await make(390,true),next=await make(390);
 let bb=await geom(baseline.page),nn=await geom(next.page);
 assert.deepEqual(nn,bb,'mobile baseline geometry unchanged');
 await click(baseline.page,'收藏');await click(next.page,'收藏');await baseline.page.locator('.card-grid').waitFor();await next.page.locator('.card-grid').waitFor();
 assert.deepEqual(await geom(next.page),await geom(baseline.page),'mobile collections unchanged');
 await baseline.ctx.close();await next.ctx.close();}
 for(const width of [1000,1280,1440,1920]){
  const {page,ctx}=await make(width);
  let home=await geom(page);
  assert.ok(home.nav.x===0&&home.nav.h===900&&home.nav.w<250);
  assert.ok(home.main.w>760||width===1000);
  assert.ok(home.hero.x<home.capture.x);
  assert.ok(!home.overflow);
  if(width===1440)await page.screenshot({path:output+'/desktop-home.png'});
  await click(page,'收藏');await page.locator('.card-grid').waitFor();
  let cols=await page.locator('.card-grid').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').filter(Boolean).length);
  assert.ok(cols>=2);assert.ok(!(await geom(page)).overflow);
  if(width===1440)await page.screenshot({path:output+'/desktop-collections.png'});
  await click(page,'行程');await page.getByRole('button',{name:'貼上文字／單日或多日',exact:true}).waitFor();
  await page.getByRole('button',{name:'貼上文字／單日或多日',exact:true}).click();
  await page.locator('#flexTitle').fill('嘉義兩天一夜（測試示意）');
  await page.locator('#flexStart').fill('2026-12-29');
  await page.locator('#flexText').fill('1200 接雙寶\n1430 咩咩上樹萌寵樂園\n1600 入住棒棒積木飯店\n晚餐：蘊味臺菜嘉餚\n第二日\n早餐後 好想兔樂園\n午餐：築日食堂\n1600 返程');
  await page.getByRole('button',{name:'整理成行程卡'}).click();
  assert.equal(await page.locator('.flex-day').count(),2);
  assert.ok(!(await geom(page)).overflow,'trip overflow '+width);
  if(width===1440)await page.screenshot({path:output+'/desktop-trip.png'});
  await page.getByRole('button',{name:'儲存行程',exact:true}).click(); await page.waitForFunction(()=>!document.body.innerText.includes('有尚未儲存的調整')); await page.once('dialog',d=>d.accept());await click(page,'日誌'); await page.locator('[data-journal-new]').waitFor({timeout:5000});
  let j=await geom(page);assert.ok(j.journal.x>=j.nav.w-1&&j.panel.h>=890);assert.ok(!j.overflow);
  assert.equal(await page.locator('#app').evaluate(el=>getComputedStyle(el).visibility),'hidden');
  await page.locator('[data-journal-select]').first().click();await page.locator('#journalReadView').waitFor();assert.ok(await page.getByText('咩咩上樹萌寵樂園',{exact:false}).count());if(width===1440)await page.screenshot({path:output+'/desktop-journal.png'});
  await click(page,'首頁');await page.locator('.home-capture').waitFor();
  assert.equal(await page.locator('#app').evaluate(el=>getComputedStyle(el).visibility),'visible');
  if(width===1440){await page.waitForTimeout(200);await page.screenshot({path:output+'/desktop-home-trip.png'});} await page.locator('[data-view-jump=pack]').first().click();await page.locator('.pack-profile-panel').waitFor();assert.equal(await page.locator('#app').evaluate(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length),2);assert.ok(!(await geom(page)).overflow);if(width===1440)await page.screenshot({path:output+'/desktop-pack.png'});
  results.push({width,home,cols,pass:true});
  await ctx.close();
 }
 for(const width of [320,390,768]){
   const {page,ctx}=await make(width);
   const g=await geom(page);assert.ok(g.nav.y>800&&g.nav.h<100);
   assert.ok(!g.overflow);if(width===390)await page.screenshot({path:output+'/mobile-home.png'});
   results.push({width,mobile:true,pass:true});await ctx.close()
 }
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify(results,null,2));
 console.log('PASS desktop 1000/1280/1440/1920, mobile 320/390/768; actual navigation, collections grid, multi-day planner, journal isolation and recovery; no live writes');
}finally{await browser.close()}
