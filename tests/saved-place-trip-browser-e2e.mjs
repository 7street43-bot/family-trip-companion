import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(x=>x!=='--single-process'):['--no-sandbox']});
try{
 for(const phone of [false,true]){
 const ctx=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1108,height:871},isMobile:phone,hasTouch:phone});
 await ctx.route(u=>u.origin!==base,r=>r.abort());
 await ctx.route('**/api/cloud-config',r=>r.fulfill({json:{configured:false}}));
 const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(base);await p.waitForFunction(()=>window.TwinDB&&window.TwinItineraryV2);
 await p.evaluate(async()=>{
  const {makeDay,makeStop,projectFlex}=await import('/trip-flex-core.mjs');
  const days=[makeDay('2030-12-29',[makeStop('棒棒積木飯店')]),makeDay('2030-12-30',[makeStop('好想兔樂園',{time:'早餐後'}),makeStop('返程',{time:'16:00'})])];
  await TwinDB.put('itineraries',projectFlex({id:'chiayi',title:'嘉義兩天一夜',date:'2030-12-29'},days));
 });
 await p.getByRole('button',{name:'收藏',exact:true}).click();
 await p.locator('#exploreSearch').fill('故宮南院');
 await p.locator('[data-open-entity]').filter({hasText:'故宮南院'}).first().click();
 await p.getByRole('button',{name:'加入行程',exact:true}).click();
 await p.locator('[data-pick-trip="chiayi"]').click();
 await p.locator('#savedAddDay').waitFor();
 await p.locator('#savedAddDay').selectOption({index:1});
 await p.locator('#savedAddBefore').selectOption({index:0});
 await p.locator('#savedAddTime').fill('早餐後');
 await p.locator('#savedAddKind').selectOption('alt');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.screenshot({path:'/tmp/family-add-'+(phone?'mobile':'desktop')+'.png'});
 await p.getByRole('button',{name:'確認加入並儲存'}).click();
 await p.getByText('已加入「故宮南院」・2030-12-30・備選',{exact:true}).waitFor();
 const saved=await p.evaluate(()=>TwinDB.get('itineraries','chiayi'));
 assert.equal(saved.flex.planDays[0].stops.length,1);
 assert.equal(saved.flex.planDays[1].stops[0].title,'故宮南院');assert.ok(saved.flex.planDays[1].stops[0].url.startsWith('https://'));assert.equal(saved.flex.planDays[1].stops[0].alternative,true);
 assert.equal(await p.locator('.flex-day').nth(1).locator('.flex-stop').first().locator('[data-flex-field="title"]').inputValue(),'故宮南院');
 await p.screenshot({path:'/tmp/family-added-'+(phone?'mobile':'desktop')+'.png'});
 await p.reload();await p.getByRole('button',{name:'行程',exact:true}).click();await p.locator('[data-it2-open="chiayi"]').click();
 await p.locator('.flex-day').nth(1).waitFor();
 assert.equal(await p.locator('.flex-day').nth(1).locator('.flex-stop').first().locator('[data-flex-field="title"]').inputValue(),'故宮南院');
 assert.deepEqual(errors,[]);
 console.log('PASS',phone?'mobile':'desktop','saved place detail → select existing trip → day 2 before park → alternate → saved + visible after reload');
 await ctx.close();
 }
}finally{await browser.close();}
