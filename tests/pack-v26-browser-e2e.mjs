import assert from 'node:assert/strict';
const pw=await import(process.env.PLAYWRIGHT_MODULE||'playwright');const {chromium}=pw.default||pw;
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(x=>x!=='--single-process'):['--no-sandbox']});
try{
 for(const width of [320,390,1280]){
 const ctx=await browser.newContext({viewport:{width,height:width<500?844:900},isMobile:width<500,hasTouch:width<500});
 await ctx.route(u=>u.origin!==base,r=>r.abort());await ctx.route('**/api/cloud-config',r=>r.fulfill({json:{configured:false}}));
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.goto(base);await page.getByRole('heading',{name:'下一趟去哪玩？'}).waitFor();
 // Startup deliberately migrates non-pack metadata after rendering; wait for completion before exact comparison.
 await page.waitForFunction(async()=>{const rows=await TwinDB.getAll('settings');return rows.some(x=>x.key==='decisionCatalogMigrated:v4.3.3-20260816'&&x.value===true)});
 await page.waitForTimeout(1200);
 const baseline=await page.evaluate(async()=>({items:await TwinDB.getAll('packItems'),checks:await TwinDB.getAll('packState'),trips:await TwinDB.getAll('itineraries'),entities:await TwinDB.getAll('entities')}));
 await page.getByRole('button',{name:/外出包/}).click();await page.getByRole('button',{name:'多日遊',exact:true}).click();
 const overnight=page.locator('.pack-list[data-pack-group="住宿與過夜"]');
 await page.getByRole('button',{name:'新增至住宿與過夜'}).click();
 assert.equal(await page.locator('#simplePackCat').inputValue(),'住宿與過夜');assert.equal(await page.locator('#simplePackCat option').count(),6);
 await page.locator('#simplePackLabel').fill('沐浴乳');await page.getByRole('button',{name:'儲存項目'}).click();await overnight.getByText('沐浴乳',{exact:true}).waitFor();
 const itemRow=page.locator('.pack-row').filter({hasText:'沐浴乳'});await itemRow.getByRole('checkbox').check();await page.waitForFunction(()=>document.querySelector('.pack-row [aria-label="沐浴乳"]')?.checked);
 await itemRow.getByRole('button',{name:'維護 沐浴乳'}).click();await page.locator('#simplePackCat').selectOption({label:'衛生'});await page.locator('#simplePackLabel').fill('沐浴乳與洗髮乳');await page.getByRole('button',{name:'儲存項目'}).click();
 await page.locator('.pack-list[data-pack-group="衛生"]').getByText('沐浴乳與洗髮乳',{exact:true}).waitFor();assert.equal(await page.locator('[aria-label="沐浴乳與洗髮乳"][type=checkbox]').isChecked(),true);
 await page.getByRole('button',{name:'維護 沐浴乳與洗髮乳'}).click();await page.getByRole('button',{name:'刪除這個項目'}).click();await page.getByRole('button',{name:'取消',exact:true}).click();assert.equal(await page.getByText('沐浴乳與洗髮乳',{exact:true}).count(),1);
 await page.getByRole('button',{name:'維護 沐浴乳與洗髮乳'}).click();await page.getByRole('button',{name:'刪除這個項目'}).click();await page.getByRole('button',{name:'確認刪除',exact:true}).click();await page.getByText('沐浴乳與洗髮乳',{exact:true}).waitFor({state:'detached'});await page.getByRole('button',{name:'復原',exact:true}).click();await page.getByText('沐浴乳與洗髮乳',{exact:true}).waitFor();assert.equal(await page.locator('[aria-label="沐浴乳與洗髮乳"][type=checkbox]').isChecked(),true);
 await page.getByRole('button',{name:'＋ 新增項目',exact:true}).click();await page.locator('#simplePackLabel').fill('頭燈');await page.locator('#simplePackCat').selectOption({label:'＋ 自訂新分類'});await page.locator('#packCustomCategory').fill('露營用品');await page.getByRole('button',{name:'儲存項目'}).click();await page.locator('.pack-list[data-pack-group="露營用品"]').getByText('頭燈',{exact:true}).waitFor();
 await page.getByRole('button',{name:'編輯清單'}).click();await page.getByRole('button',{name:'複製此清單'}).click();assert.equal(await page.locator('#packProfileCopy').inputValue(),'multi');await page.locator('#packProfileName').fill('露營測試');await page.getByRole('button',{name:'儲存清單'}).click();await page.getByRole('button',{name:'露營測試',exact:true}).waitFor();assert.equal(await page.locator('#app .pack-row.checked').count(),0);assert.ok(await page.getByText('頭燈',{exact:true}).count());
 await page.getByRole('button',{name:'修改清單名稱'}).click();await page.locator('#packProfileName').fill('露營過夜');await page.getByRole('button',{name:'儲存清單'}).click();await page.getByRole('button',{name:'露營過夜',exact:true}).waitFor();
 await page.getByRole('button',{name:'刪除自訂清單'}).click();await page.getByRole('button',{name:'取消',exact:true}).click();assert.ok(await page.getByRole('button',{name:'露營過夜',exact:true}).count());
 await page.getByRole('button',{name:'刪除自訂清單'}).click();await page.getByRole('button',{name:'確認刪除清單'}).click();await page.getByRole('button',{name:'露營過夜',exact:true}).waitFor({state:'detached'});
 await page.getByRole('button',{name:'多日遊',exact:true}).click();assert.equal(await page.locator('[aria-label="沐浴乳與洗髮乳"][type=checkbox]').isChecked(),true);assert.ok(await page.getByText('頭燈',{exact:true}).count());
 // Saving other list and reloading does not alter day, itinerary or favorites or re-create deleted data.
 const after=await page.evaluate(async()=>({items:await TwinDB.getAll('packItems'),checks:await TwinDB.getAll('packState'),trips:await TwinDB.getAll('itineraries'),entities:await TwinDB.getAll('entities')}));
 assert.deepEqual(after.items,baseline.items);assert.deepEqual(after.checks,baseline.checks);assert.deepEqual(after.trips,baseline.trips);
 // Existing deferred geography/catalog migrations can fill derived metadata; check all user-managed content exactly.
 const userFields=rows=>rows.map(x=>Object.fromEntries(['id','name','originalUrl','sourceUrls','address','note','visited','favorite','coverImage','sourceCoverUrl','familyNote','familyRating','familyTags','revisitIntent','createdAt','updatedAt'].map(k=>[k,x[k]])));assert.deepEqual(userFields(after.entities),userFields(baseline.entities));await page.reload();await page.getByRole('button',{name:/外出包/}).click();await page.getByRole('button',{name:'多日遊',exact:true}).click();assert.equal(await page.locator('[aria-label="沐浴乳與洗髮乳"][type=checkbox]').isChecked(),true);
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:'/tmp/pack-v26-'+width+'.png',fullPage:true});
 await page.getByRole('button',{name:'新增至住宿與過夜'}).click();await page.screenshot({path:'/tmp/pack-v26-modal-'+width+'.png'});await page.getByRole('button',{name:'關閉'}).click();
 assert.deepEqual(errors,[]);await ctx.close();console.log('PASS',width,'category add / all choices / custom / move / safe cancel / delete+undo / copy+rename+delete / reload / original stores');
 }
}finally{await browser.close()}
