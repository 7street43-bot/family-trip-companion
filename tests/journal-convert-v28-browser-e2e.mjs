import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const localChromium=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const launch=async()=>chromium.launch({executablePath:localChromium?await localChromium.executablePath():process.env.CHROMIUM_PATH||undefined,args:localChromium?localChromium.args.filter(a=>a!=='--single-process'):['--no-sandbox']});
let browser=await launch();
const data=new Map(), journals=new Map(), errors=[], uploaded=[];
const mockPhoto='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="360" height="300" viewBox="0 0 360 300"><rect width="360" height="300" fill="#d5ebea"/><circle cx="282" cy="74" r="36" fill="#f6df8a"/><path d="M0 213L112 96L197 211L257 143L360 236V300H0Z" fill="#739d86"/><path d="M0 252L110 179L240 256L360 187V300H0Z" fill="#355e50"/><text x="180" y="280" text-anchor="middle" font-size="19" fill="white">示意照片 · 測試</text></svg>');
async function device(width,height,phone){
 const ctx=await browser.newContext({viewport:{width,height},isMobile:phone,hasTouch:phone,serviceWorkers:'allow'});
 await ctx.route(u=>u.origin!==base,r=>r.abort());
 await ctx.route('**/journal-browser.mjs',r=>r.fulfill({contentType:'application/javascript',body:`const status={configured:true,authenticated:true,originMatch:true};const b={init:async()=>status,getStatus:async()=>status,queueScope:async()=>'fixture-user:fixture-workspace',listEntries:async(o={})=>window.fixtureJournalList(o),createEntry:async(input,opts)=>window.fixtureJournalCreate(input,opts),getEntry:async(id)=>({entry:(await window.fixtureJournalList({})).find(r=>r.id===id),media:[{id:'fixture-media',upload_state:'ready',storage_path:'fixture',version:1,sort_order:1,taken_at:'2030-06-15T02:00:00Z'},{id:'fixture-media-2',upload_state:'ready',storage_path:'fixture2',version:1,sort_order:2,taken_at:'2030-06-16T02:00:00Z'},{id:'fixture-media-3',upload_state:'ready',storage_path:'fixture3',version:1,sort_order:3}],blocks:[]}),uploadPhoto:async(id,file,opts)=>window.fixtureUpload(id,file.name,file.size,opts),mediaSignedUrl:async()=>window.fixturePhoto(),updateEntry:async(id,version,patch)=>window.fixtureJournalUpdate(id,version,patch)};window.TwinJournal=b;export default b;`}));

 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(String(e)));
 await page.exposeFunction('fixturePhoto',()=>mockPhoto);
 await page.exposeFunction('fixtureUpload',(id,name,size,opts)=>{uploaded.push({id,name,size,opts});return {result:{status:'applied'}};});
 await page.exposeFunction('fixtureJournalUpdate',(id,version,patch)=>{const r=journals.get(id);if(!r||r.version!==version)return {status:'conflict'};journals.set(id,{...r,entry_date:patch.entryDate,title:patch.title,summary:patch.summary,tags:patch.tags,version:version+1});return {status:'applied'}});
 await page.exposeFunction('fixturePush', val=>{data.set(val.id,val);return true;});
 await page.exposeFunction('fixturePull',()=>[...data.values()]);
 await page.exposeFunction('fixtureJournalList',o=>[...journals.values()].filter(r=>!o.tripRef||r.trip_ref===o.tripRef));
 await page.exposeFunction('fixtureJournalCreate',(input,opts)=>{const id=opts.mutationId;journals.set(id,{id,entry_date:input.entryDate,title:input.title,summary:input.summary,tags:input.tags,trip_ref:input.tripRef,version:1});return {ok:true,targetId:id};});

 await page.goto(base);
 await page.getByRole('button',{name:'行程',exact:true}).waitFor();
 await page.waitForFunction(()=>!!window.TwinDB&&!!window.TwinItineraryV2);
 await page.evaluate(()=>{
  const stub={owner:'fixture',getStatus:async()=>({configured:false,originMatch:true,authenticated:false}),syncNow:async()=>({status:'offline',pending:true}),subscribe:async()=>{}};
  window.TwinCloudSync=stub;
 });
 return {ctx,page};
}
try{
 for(const width of [390,1280]){
 const {ctx,page:p}=await device(width,844,width<500);
 const beforeCount=journals.size, title='嘉義回程測試 '+width;
 await p.getByRole('button',{name:'行程',exact:true}).click();
 await p.getByRole('button',{name:'貼上文字／單日或多日',exact:true}).click();
 await p.locator('#flexTitle').fill(title);
 await p.locator('#flexStart').fill('2026-12-29');
 await p.locator('#flexText').fill('14:30 萌寵樂園 https://example.com/park\n16:00 飯店 https://example.com/hotel\n第二日\n早餐後 好想兔樂園\n午餐：舊餐廳');
 await p.getByRole('button',{name:'整理成行程卡'}).click();
 await p.getByRole('button',{name:'儲存行程',exact:true}).click();
 await p.locator('[data-flex-sync-status]').filter({hasText:/已存本機|已同步/}).waitFor();
 let trip;for(let attempt=0;attempt<20&&!trip;attempt++){trip=await p.evaluate(async(title)=>(await TwinDB.getAll('itineraries')).find(x=>x.title===title),title);if(!trip)await new Promise(r=>setTimeout(r,100));}
 if(!trip)console.log('DEBUG',await p.evaluate(async()=>await TwinDB.getAll('itineraries')),await p.locator('[data-flex-sync-status]').allTextContents());
 assert.ok(trip);
 await p.getByRole('button',{name:'預覽旅遊日誌'}).click();
 await p.locator('#journalReadView').waitFor();
 assert.match(await p.locator('#journalReadView').innerText(),/待核對|待確認/);
 assert.equal(journals.size,beforeCount);
 await p.screenshot({path:'/tmp/family-v28-preview-'+width+'.png'});
 await p.getByRole('button',{name:'編輯並轉成日誌'}).click();
 await p.locator('#journalQuickForm').waitFor();
 const form=p.locator('#journalQuickForm');
 assert.equal(await form.locator('[data-compose-field=title]').count(),4);
 assert.match(await form.innerText(),/尚|未勾選/);
 await form.locator('.journal-stop-edit').filter({has:p.locator('[data-compose-field=title][value="舊餐廳"]')}).getByRole('button',{name:'移除',exact:true}).click();
 const day=form.locator('.journal-compose-day').nth(1);
 await day.getByRole('button',{name:'＋ 到訪地點',exact:true}).click();
 await day.locator('[data-compose-field=title]').last().fill('故宮南院兒童創藝中心');
 await day.getByRole('button',{name:'＋ 回憶',exact:true}).click();
 await day.locator('[data-compose-field=text]').fill('雙寶玩得開心');
 await form.locator('#simpleJournalPhoto').setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jM1sAAAAASUVORK5CYII=','base64')});
 await p.screenshot({path:'/tmp/family-v28-edit-'+width+'.png'});
 const save=form.getByRole('button',{name:'確認到訪並儲存日誌'});if(width>=500)await save.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));const b=await save.boundingBox();assert.ok(b);assert.ok(await save.evaluate(el=>el===document.elementFromPoint(el.getBoundingClientRect().x+el.getBoundingClientRect().width/2,el.getBoundingClientRect().y+el.getBoundingClientRect().height/2)));await p.mouse.click(b.x+b.width/2,b.y+b.height/2);
 await p.locator('#journalReadView').waitFor({timeout:8000}).catch(async(err)=>{console.log('SAVE DEBUG',await p.locator('#journalOverlay').innerText(),[...journals.values()],uploaded,errors,await p.evaluate(()=>[...document.querySelectorAll('#journalQuickForm input:invalid')].map(e=>[e.name,e.value,e.validationMessage])));await p.screenshot({path:'/tmp/family-v28-save-debug.png'});throw err;});
 const j=[...journals.values()].find(x=>x.trip_ref===trip.id);
 assert.ok(j);assert.match(j.summary,/故宮南院兒童創藝中心[\s\S]*雙寶玩得開心/);assert.doesNotMatch(j.summary,/舊餐廳/);assert.match(j.summary,/https:\/\/example.com\/hotel/);
 assert.ok(uploaded.some(x=>x.id===j.id&&x.name==='fixture.png'));
 const post=await p.evaluate(async(id)=>TwinDB.get('itineraries',id),trip.id);assert.deepEqual(post.flex,trip.flex);
 await p.locator('[data-journal-close]').click();
 await p.getByRole('button',{name:'行程',exact:true}).click();
 await p.locator('[data-it2-day-open="'+trip.id+'"]').click();
 const direct=p.getByRole('button',{name:'轉成旅遊日誌',exact:true});if(await direct.count()===0)await p.getByRole('button',{name:'原始計畫',exact:true}).click();
 await direct.click();
 await p.locator('#journalReadView').waitFor();assert.equal(journals.size,beforeCount+1);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
 await ctx.close();console.log('PASS',width,'preview→editable plan copy→add/remove stops, notes, photo upload, original plan unchanged, no duplicate');
 }
 const future=await device(390,844,true), fp=future.page;
 await fp.getByRole('button',{name:'行程',exact:true}).click();await fp.getByRole('button',{name:'貼上文字／單日或多日',exact:true}).click();
 await fp.locator('#flexTitle').fill('未來行程');await fp.locator('#flexStart').fill('2030-06-15');await fp.locator('#flexText').fill('10:00 未來站點');
 await fp.getByRole('button',{name:'整理成行程卡'}).click();await fp.getByRole('button',{name:'預覽旅遊日誌'}).click();await fp.locator('#journalReadView').waitFor();
 assert.equal(await fp.getByRole('button',{name:'編輯並轉成日誌'}).count(),0);assert.match(await fp.locator('#journalReadView').innerText(),/尚未實際到訪/);
 await fp.locator('[data-journal-preview-back]').click();await fp.locator('#journalReadView').waitFor({state:'hidden'});
 await fp.getByRole('button',{name:'儲存行程',exact:true}).click();await fp.locator('[data-flex-sync-status]').filter({hasText:/已存本機|已同步/}).waitFor();
 assert.equal(journals.size,2);await future.ctx.close();console.log('PASS future preview stays read-only and returns to save plan');
 assert.deepEqual(errors,[]);
}finally{await browser.close();}
