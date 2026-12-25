import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=process.env.FAMILY_DAY_BASE||'http://127.0.0.1:4186';
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--no-sandbox']});
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+kT/sAAAAASUVORK5CYII=','base64');
const title='木柵一日驗收';
const errors=[];
async function device(account){
 const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
 context.setDefaultTimeout(12000);
 await context.route(u=>u.origin!==new URL(base).origin,r=>r.abort());
 const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(base+'/?fixture='+account);
 await page.locator('#isolated-build-banner').waitFor();
 await page.waitForFunction(()=>!!window.TwinCloudSync);
 return {context,page};
}
async function retrySync(page){
 return page.evaluate(async()=>{for(let i=0;i<60;i++){const r=await TwinCloudSync.syncNow();if(r.status==='ok')return r;await new Promise(x=>setTimeout(x,80));}throw Error('sync busy');});
}
try{
 const a=await device('a'),b=await device('b'),c=await device('c');
 await retrySync(a.page);
 const invite=await a.page.evaluate(()=>TwinCloudSync.createFamilyInvite());
 await b.page.evaluate(token=>TwinCloudSync.redeemFamilyInvite(token),invite.token);
 await a.page.getByRole('button',{name:'行程',exact:true}).click();
 await a.page.getByRole('button',{name:'建立第一個行程'}).click();
 await a.page.locator('#it2Title').fill(title);
 await a.page.locator('[data-it2-to-pick]').click();
 for(const stop of ['臺北市立動物園','園內午餐','午睡']){await a.page.locator('#it2Custom').fill(stop);await a.page.locator('[data-it2-add-custom]').click();}
 await a.page.locator('[data-it2-to-arrange]').click();
 await a.page.locator('[data-it2-day-backup]').fill('雨天改室內');
 await a.page.locator('[data-it2-save]').click();
 await a.page.locator('[data-it2-day-open]').click();
 const tripRef=await a.page.evaluate(async()=>(await TwinDB.getAll('itineraries')).find(x=>x.title==='木柵一日驗收').id);
 await a.page.locator('[data-it2-day-journal]').click();
 await a.page.locator('#journalQuickForm').waitFor();
 await a.page.getByRole('button',{name:'進階文字編輯'}).click();
 assert.equal(await a.page.locator('#journalQuickForm [name=tripRef]').inputValue(),tripRef);
 assert.equal(await a.page.locator('#journalQuickForm [name=title]').inputValue(),title);
 await a.page.locator('#journalQuickForm [name=summary]').fill('超棒的園內午餐，回程先睡一下。');
 await a.page.locator('#journalQuickForm [type=submit]').click();
 await a.page.locator('#journalReadView').waitFor().catch(async e=>{console.error((await a.page.locator('#journalOverlay').innerText()).slice(0,800));throw e;});
 await a.page.locator('[data-journal-edit]').click();
 await a.page.locator('#journalEditForm').waitFor();
 await a.page.locator('[data-journal-media-files]').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:png});
 await a.page.locator('[data-journal-media-upload]').click();
 await a.page.getByText('已加入 1 張照片。').waitFor();
 const picture=a.page.getByRole('img',{name:'旅遊日誌照片'});
 await picture.waitFor();
 await a.page.waitForFunction(()=>Array.from(document.querySelectorAll('.journal-media-photo img')).some(i=>i.naturalWidth>0));
 await retrySync(a.page);await retrySync(b.page);
 const bTrip=await b.page.evaluate(async()=>(await TwinDB.getAll('itineraries')).find(x=>x.title==='木柵一日驗收'));
 assert.equal(bTrip.id,tripRef);
 for(const page of [b.page]){
   await page.getByRole('button',{name:'日誌',exact:true}).click();
   await page.locator('[data-journal-live-search]').fill('園內午餐');
   await page.locator('[data-journal-select]').filter({hasText:title}).click();
   await page.getByRole('img',{name:'旅遊日誌照片'}).waitFor();
   assert.match(await page.locator('#journalReadView').innerText(),/超棒的園內午餐/);
 }
 const saved=await a.page.evaluate(async()=>{
  const binding=(await import('/journal-browser.mjs')).default;
  const e=(await binding.listEntries({limit:20})).find(x=>x.title==='木柵一日驗收');
  const d=await binding.getEntry(e.id);return {tripRef:e.trip_ref,path:d.media[0].storage_path,workspace:e.workspace_id};
 });
 assert.equal(saved.tripRef,tripRef);
 await a.page.reload();
 await a.page.getByRole('button',{name:'日誌',exact:true}).click();
 await a.page.locator('[data-journal-live-search]').fill(title);
 await a.page.locator('[data-journal-select]').filter({hasText:title}).click();
 await a.page.getByRole('img',{name:'旅遊日誌照片'}).waitFor();
 await c.page.getByRole('button',{name:'日誌',exact:true}).click();
 await c.page.locator('[data-journal-live-search]').waitFor();
 await c.page.locator('#journalOverlay.journal-loading').waitFor({state:'hidden'});
 await c.page.locator('[data-journal-live-search]').fill(title);
 await c.page.getByText('找不到符合的日誌。',{exact:true}).waitFor().catch(async e=>{console.error(await c.page.locator('#journalOverlay').innerText());throw e;});
 const rejected=await c.page.evaluate(async({path,workspace})=>{
  const access=async body=>fetch('/acceptance/api',{method:'POST',headers:{'content-type':'application/json','x-test-account':'c'},body:JSON.stringify(body)});
  const sign=await access({kind:'sign',path});
  const entries=await access({kind:'query',table:'journal_entries',filters:[['workspace_id','eq',workspace]]}).then(r=>r.json());
  return [sign.status,entries.data.length];
 },saved);
 assert.deepEqual(rejected,[400,0]);
 if(process.env.JOURNAL_SCREENSHOT)await a.page.screenshot({path:process.env.JOURNAL_SCREENSHOT,fullPage:true});
 assert.deepEqual(errors,[]);
 console.log('PASS: itinerary → Journal draft → save → photo → same-family second account → reload/search; unrelated household gets no journal records or photo access; local SQL policies activated.');
}finally{await browser.close();}
