import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(x=>x!=='--single-process'):['--no-sandbox']});
try{
 for(const width of [320,390,1280]){
 const ctx=await browser.newContext({viewport:{width,height:width===320?568:width===390?844:900},isMobile:width<500,hasTouch:width<500});
 await ctx.route(u=>u.origin!==base,r=>r.abort());await ctx.route('**/api/cloud-config',r=>r.fulfill({json:{configured:false}}));
 const p=await ctx.newPage(),errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(base);await p.getByRole('heading',{name:'下一趟去哪玩？'}).waitFor();
 const original=await p.evaluate(async()=>({items:await TwinDB.getAll('packItems'),checks:await TwinDB.getAll('packState')}));
 assert.ok(original.items.length>0);
 await p.getByRole('button',{name:/外出包/}).click();await p.getByRole('button',{name:'一日遊',exact:true}).waitFor();
 await p.getByRole('button',{name:'多日遊',exact:true}).click();assert.equal(await p.locator('[data-pack-check]:checked').count(),0);
 assert.ok(await p.locator('.pack-row').filter({hasText:'換洗衣物'}).count());
 await p.screenshot({path:'/tmp/v15-pack-'+width+'.png'});
 const first=p.locator('[data-pack-check]').first();const id=await first.getAttribute('data-pack-check');await first.check();
 await p.waitForFunction(async id=>!!(await TwinDB.get('settings',TwinPackProfiles.checkKey(id)))?.value?.checked,id);
 await p.getByRole('button',{name:'一日遊',exact:true}).click();
 assert.equal(await p.locator('[data-pack-check]:checked').count(),original.checks.filter(x=>x.checked&&original.items.some(i=>i.id===x.itemId)).length);
 await p.getByRole('button',{name:'多日遊',exact:true}).click();await p.waitForFunction(()=>document.querySelectorAll('[data-pack-check]:checked').length===1);assert.equal(await p.locator('[data-pack-check]:checked').count(),1);
 // Custom profile clone starts empty of checks, resize, rename item/category and keep day/multi unchanged.
 await p.getByRole('button',{name:'新增清單'}).click();await p.locator('#packProfileName').fill('露營');await p.locator('#packProfileCopy').selectOption('multi');await p.getByRole('button',{name:'儲存清單'}).click();
 await p.getByRole('button',{name:'露營',exact:true}).waitFor();assert.equal(await p.locator('[data-pack-check]:checked').count(),0);
 await p.getByRole('button',{name:'新增項目'}).click();await p.locator('#simplePackLabel').fill('露營燈');await p.locator('#simplePackCat').selectOption({label:'＋ 自訂新分類'});await p.locator('#packCustomCategory').fill('露營用品');await p.getByRole('button',{name:'儲存項目'}).click();await p.getByText('露營燈',{exact:true}).waitFor();
 await p.getByRole('button',{name:'編輯清單'}).click();await p.getByRole('button',{name:'編輯 露營燈'}).click();await p.locator('#simplePackLabel').fill('頭燈');await p.getByRole('button',{name:'儲存項目'}).click();await p.getByText('頭燈',{exact:true}).waitFor();
 await p.getByRole('button',{name:'修改清單名稱'}).click();await p.locator('#packProfileName').fill('露營過夜');await p.getByRole('button',{name:'儲存清單'}).click();await p.getByRole('button',{name:'露營過夜',exact:true}).waitFor();await p.getByRole('button',{name:'完成編輯'}).click();
 await p.locator('.pack-row').filter({hasText:'頭燈'}).getByRole('checkbox').check();await p.waitForFunction(async()=>{const s=Object.fromEntries((await TwinDB.getAll('settings')).map(x=>[x.key,x.value])),item=TwinPackProfiles.mergeItems([],s).find(x=>x.label==='頭燈');return item&&s[TwinPackProfiles.checkKey(item.id)]?.checked;});
 await p.getByRole('button',{name:'重新勾選'}).click();await p.getByRole('button',{name:'開始重勾'}).click();await p.waitForFunction(()=>document.querySelectorAll('[data-pack-check]:checked').length===0);
 // Switch to original and multi; strict DB equality for original, multi check unchanged.
 const after=await p.evaluate(async()=>({items:await TwinDB.getAll('packItems'),checks:await TwinDB.getAll('packState'),settings:Object.fromEntries((await TwinDB.getAll('settings')).map(x=>[x.key,x.value]))}));
 assert.deepEqual(after.items,original.items);
 assert.deepEqual(after.checks,original.checks);
 assert.equal(after.settings['packProfileCheck:'+id].checked,true);
 // Trip with 2 days defaults to multi; custom assignment persists and is visible at home.
 await p.evaluate(async()=>{const {makeDay,makeStop,projectFlex}=await import('/trip-flex-core.mjs');const d=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei'}).format(new Date(Date.now()+86400000*3));const day2=new Date(d+'T12:00:00Z');day2.setUTCDate(day2.getUTCDate()+1);await TwinDB.put('itineraries',projectFlex({id:'v15-two-day',title:'兩天測試',date:d},[makeDay(d,[makeStop('公園')]),makeDay(day2.toISOString().slice(0,10),[makeStop('返程')])]));});
 await p.reload();await p.getByRole('button',{name:/外出包/}).waitFor();assert.match(await p.getByRole('button',{name:/外出包/}).innerText(),/多日遊/);
 await p.getByRole('button',{name:/外出包/}).click();await p.getByRole('button',{name:'露營過夜',exact:true}).click();await p.getByRole('button',{name:'套用本趟'}).click();await p.getByText('本趟使用此清單',{exact:false}).waitFor();
 await p.getByRole('button',{name:'首頁',exact:true}).click();assert.match(await p.getByRole('button',{name:/外出包/}).innerText(),/露營過夜/);
 // Backup schema round trip to new isolated device retains profile definitions and checks.
 const snap=await p.evaluate(()=>TwinDB.snapshot());const ctx2=await browser.newContext({viewport:{width:390,height:844}});await ctx2.route(u=>u.origin!==base,r=>r.abort());await ctx2.route('**/api/cloud-config',r=>r.fulfill({json:{configured:false}}));const p2=await ctx2.newPage();await p2.goto(base);await p2.getByRole('heading',{name:'下一趟去哪玩？'}).waitFor();await p2.evaluate(x=>TwinDB.atomicImport(x),snap);await p2.reload();await p2.getByRole('button',{name:/外出包/}).click();assert.match(await p2.locator('[data-pack-profile][aria-pressed=true]').innerText(),/露營過夜/);await p2.getByText('頭燈',{exact:true}).waitFor();await ctx2.close();
 // Favorites: direct type, region, known indoor, clear and search.
 await p.getByRole('button',{name:'收藏',exact:true}).click();await p.locator('#collectionRegion').selectOption({label:'嘉義'});await p.getByRole('button',{name:'住宿',exact:true}).click();assert.ok(await p.locator('.entity-card').count()>0);
 assert.ok((await p.locator('.entity-card .entity-meta').allTextContents()).every(t=>t.includes('嘉義')));
 await p.getByRole('button',{name:'清除篩選'}).click();await p.getByRole('button',{name:'室內',exact:true}).click();assert.ok(await p.locator('.entity-card').count()>0);assert.ok((await p.locator('.entity-card .badges').allTextContents()).every(t=>t.includes('室內')));
 await p.getByRole('button',{name:'清除篩選'}).click();await p.locator('#exploreSearch').fill('故宮南院');await p.locator('.entity-card').filter({hasText:'故宮南院'}).waitFor();await p.getByRole('button',{name:'搜尋外部地點'}).waitFor();await p.getByRole('button',{name:'清除篩選'}).waitFor();assert.ok(await p.locator('#exploreSearch').evaluate(e=>e===document.activeElement));await p.screenshot({path:'/tmp/v15-collection-'+width+'.png'});
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 await p.getByRole('button',{name:'設定',exact:true}).click();await p.locator('#accountSyncBlock').waitFor();assert.equal(await p.locator('[data-cloud-bootstrap]').count(),0);assert.equal(await p.locator('[data-cloud-sync]').count(),1);assert.deepEqual(errors,[]);await ctx.close();console.log('PASS',width,'legacy, independent lists, custom copy/rename/edit/reset, assignment, backup cross-context, quick filters');
 }
}finally{await browser.close()}
