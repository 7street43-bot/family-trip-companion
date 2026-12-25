import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(x=>x!=='--single-process'):['--no-sandbox']});
try{
for (const width of [320,390,1280]){
 const ctx=await browser.newContext({viewport:{width,height:width===320?568:width===390?844:900},isMobile:width<500,hasTouch:width<500});
 await ctx.route(u=>u.origin!==base,r=>r.abort());await ctx.route('**/api/cloud-config',r=>r.fulfill({json:{configured:false}}));
 const p=await ctx.newPage();let errors=[];p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(base);await p.waitForFunction(()=>window.TwinDB&&window.TwinItineraryV2);
 const date=await p.evaluate(()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date()));
 await p.getByRole('button',{name:'建立新行程',exact:false}).first().click();
 await p.locator('#flexTitle').fill('嘉義兩天一夜｜測試');await p.locator('#flexStart').fill(date);
 await p.locator('#flexText').fill('0900 早餐\n1000 咩咩上樹萌寵樂園\n1200 午餐\n1600 棒棒積木飯店\n備選：故宮南院\n第二日\n早餐後 好想兔樂園\n1600 返程');
 await p.getByRole('button',{name:'整理成行程卡'}).click();
 assert.equal(await p.locator('.flex-read-stop').count(),7);
 assert.equal(await p.locator('[data-flex-field="title"]:visible').count(),0);
 // Save is visible without scrolling, including a small phone.
 let save=await p.getByRole('button',{name:'儲存行程'}).boundingBox();assert.ok(save.y+save.height<= (width===320?568:width===390?844:900));
 await p.getByRole('button',{name:'儲存行程'}).click();
 await p.locator('.flex-read-stop').first().waitFor();await p.evaluate(()=>window.scrollTo(0,0));await p.screenshot({path:'/tmp/v14-read-'+width+'.png'});
 await p.getByRole('button',{name:'出遊模式',exact:true}).click();
 assert.equal(await p.locator('.flex-outing-day:visible').count(),1);
 assert.match(await p.locator('.flex-focus-stop:visible').innerText(),/早餐/);
 // Look at the outing mode and return to edit, without marking any visits.
 await p.getByRole('button',{name:'原始計畫',exact:true}).click();
 await p.locator('.flex-read-stop').filter({hasText:'咩咩上樹萌寵樂園'}).locator('summary').click();
 await p.locator('.flex-read-stop').filter({hasText:'咩咩上樹萌寵樂園'}).locator('[data-flex-field="title"]').fill('咩咩上樹｜新計畫');
 await p.getByRole('button',{name:'儲存行程'}).click();
 await p.getByRole('button',{name:'出遊模式',exact:true}).click();
 assert.match(await p.locator('.flex-next:visible').innerText(),/咩咩上樹｜新計畫/);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.evaluate(()=>window.scrollTo(0,0));await p.screenshot({path:'/tmp/v14-outing-'+width+'.png'});
 await p.locator('.flex-focus-stop:visible').getByRole('button',{name:'完成這站'}).click();
 await p.getByRole('button',{name:'首頁',exact:true}).click();
 assert.match(await p.locator('.home-next-card').innerText(),/現在這站\s*咩咩上樹｜新計畫/);
 assert.doesNotMatch(await p.locator('.home-next-card').innerText(),/早餐/);
 await p.screenshot({path:'/tmp/v14-home-'+width+'.png'});
 await p.getByRole('button',{name:'繼續出遊',exact:false}).click();
 await p.locator('.flex-backup-picker:visible > summary').click();
 await p.locator('.flex-backup-picker:visible').getByRole('button',{name:/故宮南院/}).click();
 await p.locator('.flex-focus-stop:visible .flex-visit-label strong').filter({hasText:'故宮南院'}).waitFor();
 assert.match(await p.locator('.flex-focus-stop:visible').innerText(),/故宮南院/);
 const data=await p.evaluate(async()=>{const t=(await TwinDB.getAll('itineraries')).find(t=>t.title==='嘉義兩天一夜｜測試');return t.flex});
 assert.equal(data.planDays[0].stops[0].status,'pending');
 assert.equal(data.actualDays[0].stops.find(s=>s.title==='早餐').status,'done');
 assert.equal(data.actualDays[0].stops.find(s=>s.title==='咩咩上樹｜新計畫').status,'skipped');
 assert.equal(data.actualDays[0].stops.find(s=>s.title==='故宮南院').status,'pending');
 assert.equal(data.planDays[0].stops.find(s=>s.title==='故宮南院').alternative,true);
 // Actual changes are not overwritten by subsequent changes to original plan.
 await p.getByRole('button',{name:'原始計畫',exact:true}).click();
 await p.locator('.flex-read-stop').filter({hasText:'午餐'}).locator('summary').click();
 await p.locator('.flex-read-stop').filter({hasText:'午餐'}).locator('[data-flex-field="title"]').fill('午餐改名（原始）');
 await p.getByRole('button',{name:'儲存行程'}).click();
 await p.evaluate(()=>window.scrollTo(0,0));await p.screenshot({path:'/tmp/v14-plan-'+width+'.png'});
 await p.getByRole('button',{name:'出遊模式',exact:true}).click();
 await p.locator('.flex-focus-stop:visible .flex-visit-label strong').filter({hasText:'故宮南院'}).waitFor();
 assert.match(await p.locator('.flex-focus-stop:visible').innerText(),/故宮南院/);
 await p.getByRole('button',{name:/第 2 天/}).click();
 assert.match(await p.locator('.flex-focus-stop:visible').innerText(),/好想兔樂園/);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.getByRole('button',{name:'我的行程',exact:false}).click();
 await p.evaluate(async()=>{const {makeDay,makeStop,projectFlex,actualFromPlan,copy}=await import('/trip-flex-core.mjs');const plan=[makeDay('2030-01-01',[makeStop('新版地點')])],stale=actualFromPlan(plan);stale[0].stops[0].title='舊版地點';await TwinDB.put('itineraries',projectFlex({id:'legacy-drift',title:'舊版草稿',date:'2030-01-01'},plan,stale));});
 await p.getByRole('button',{name:'首頁',exact:true}).click();await p.getByRole('button',{name:'行程',exact:true}).click();await p.locator('[data-it2-day-open="legacy-drift"]').click();
 await p.getByRole('button',{name:'套用最新版計畫'}).waitFor();
 p.once('dialog',d=>d.dismiss());await p.getByRole('button',{name:'套用最新版計畫'}).click();assert.match(await p.locator('.flex-focus-stop:visible').innerText(),/舊版地點/);
 p.once('dialog',d=>d.accept());await p.getByRole('button',{name:'套用最新版計畫'}).click();await p.locator('.flex-focus-stop:visible .flex-visit-label strong').filter({hasText:'新版地點'}).waitFor();
 assert.deepEqual(errors,[]);
 await ctx.close();console.log('PASS',width,'read/edit, fixed save, preview rebase, immediate home, alternate pending, exact visit preservation, day switch');
}
}finally{await browser.close()}
