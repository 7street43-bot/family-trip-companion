import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(a=>a!=='--single-process'):['--no-sandbox']});
const entries=new Map(),albums=new Map(),calls=[],errors=[];
const input={entryDate:'2026-12-29',title:'嘉義親子小旅行（模擬驗收）',tripRef:'isolated-chiayi-fixture',tags:['行程日誌'],places:['咩咩上樹萌寵樂園','棒棒積木飯店','蘊味·臺菜嘉餚','好想兔樂園','築日食堂'],summary:'2026-12-29\n14:30｜咩咩上樹萌寵樂園｜介紹：https://example.com/animals\n16:00｜棒棒積木飯店｜介紹：https://example.com/hotel\n18:00｜蘊味·臺菜嘉餚\n\n2026-12-30\n10:00｜好想兔樂園\n12:00｜築日食堂｜介紹：https://example.com/lunch'};
const pic='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360"><rect width="600" height="360" fill="#dcecd9"/><circle cx="460" cy="72" r="48" fill="#f6d68a"/><path d="M0 260L130 110L260 250L390 155L600 300V360H0Z" fill="#86af88"/><path d="M0 320L190 240L390 310L600 230V360H0Z" fill="#527b59"/><text x="300" y="336" font-family="sans-serif" text-anchor="middle" font-size="25" fill="white">示意照片 · 測試</text></svg>');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1kAAAAASUVORK5CYII=','base64');
let fail=true;
async function until(fn,ms=12000){const start=Date.now();while(Date.now()-start<ms){if(await fn())return;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out awaiting persisted queue state');}
try{
 const ctx=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:2,isMobile:true,hasTouch:true,serviceWorkers:'allow'});
 await ctx.route(u=>u.origin!==base,r=>r.abort());
 await ctx.route('**/journal-browser.mjs',r=>r.fulfill({contentType:'application/javascript',body:`const s={configured:true,authenticated:true,originMatch:true};const b={init:async()=>s,getStatus:async()=>s,queueScope:async()=>window.fixtureScope||'user:family',listEntries:async(o)=>window.fixtureList(o),getEntry:async(id)=>window.fixtureDetail(id),createEntry:async(input,opts)=>window.fixtureCreate(input,opts),updateEntry:async(id,v,p)=>window.fixtureUpdate(id,v,p),uploadPhoto:async(id,f,o)=>window.fixtureUpload(id,f.name,o),mediaSignedUrl:async()=>window.fixturePic()};window.TwinJournal=b;export default b;`}));
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));
 await page.exposeFunction('fixturePic',()=>pic);
 await page.exposeFunction('fixtureList',o=>[...entries.values()].filter(e=>!o?.tripRef||e.trip_ref===o.tripRef));
 await page.exposeFunction('fixtureDetail',id=>({entry:entries.get(id),media:albums.get(id)||[],blocks:[]}));
 await page.exposeFunction('fixtureCreate',(input,opts)=>{const id=opts.mutationId;calls.push(['create',id,opts.expectedScope]);if(!entries.has(id))entries.set(id,{id,entry_date:input.entryDate,title:input.title,summary:input.summary,tags:input.tags,trip_ref:input.tripRef,version:1});return {ok:true,targetId:id};});
 await page.exposeFunction('fixtureUpdate',(id,v,p)=>{const e=entries.get(id);if(e?.version!==v)return {status:'conflict'};entries.set(id,{...e,title:p.title,summary:p.summary,tags:p.tags,entry_date:p.entryDate,version:v+1});return {status:'applied'}});
 await page.exposeFunction('fixtureUpload',(id,name,o)=>{calls.push(['upload',name,o]);if(name==='b.png'&&fail){fail=false;throw Error('simulated outage');}const arr=albums.get(id)||[];if(!arr.some(m=>m.id===o.mediaId))arr.push({id:o.mediaId,upload_state:'ready',storage_path:o.mediaId,taken_at:name==='a.png'?'2026-12-29T06:30:00Z':name==='b.png'?'2026-12-30T03:30:00Z':o.takenAt,version:1,sort_order:o.sortOrder});albums.set(id,arr);return {result:{status:'applied'}};});
 await page.goto(base);await page.waitForFunction(()=>!!window.TwinJournalShell&&!!window.TwinDB&&document.querySelector('#app').children.length>0);
 // Explicitly simulate a high-Z floating graphic inside the real home surface.
 await page.evaluate(()=>{const x=document.createElement('div');x.id='qa-home-float';x.style='position:fixed;z-index:999999;top:0;left:0;width:100px;height:100px;background:red';document.querySelector('#app').appendChild(x)});
 await page.getByRole('button',{name:'日誌',exact:true}).click();await page.locator('[data-journal-new]').waitFor();
 assert.equal(await page.locator('#app').evaluate(el=>getComputedStyle(el).visibility),'hidden');
 assert.equal(await page.locator('#qa-home-float').evaluate(el=>getComputedStyle(el).visibility),'hidden');
 await page.locator('[data-journal-close]').click();
 assert.equal(await page.locator('#app').evaluate(el=>getComputedStyle(el).visibility),'visible');
 await page.evaluate(input=>TwinJournalShell.openDraft(input),input);await page.locator('#journalQuickForm').waitFor();
 assert.equal(await page.locator('.journal-compose-day').count(),2);
 await page.locator('[data-compose-field=title][data-day="0"]').first().fill('咩咩上樹萌寵樂園');
 await page.locator('[data-journal-compose=add-note][data-day="0"]').click();
 await page.locator('[data-compose-field=text][data-day="0"]').last().fill('模擬回憶：跟雙寶一起看小動物，再到飯店玩積木。');
 await page.locator('[data-journal-compose=add-note][data-day="1"]').click();
 await page.locator('[data-compose-field=text][data-day="1"]').last().fill('模擬回憶：今天走得慢一點，午餐後再從容回家。');
 const first=page.locator('.journal-stop-edit').first();if(!await first.locator('details').evaluate(el=>el.open))await first.locator('summary').click();await first.locator('[data-compose-field=url]').fill('https://example.com/animals-updated');
 const files=page.locator('#journalQuickForm input[type=file]');await files.setInputFiles([{name:'a.png',mimeType:'image/png',buffer:png},{name:'b.png',mimeType:'image/png',buffer:png},{name:'remove.png',mimeType:'image/png',buffer:png}]);
 await page.locator('[data-journal-remove-file="2"]').click();assert.equal(await page.locator('.journal-queued-previews article').count(),2);
 await page.locator('.journal-body').evaluate(el=>el.scrollTop=0);await page.screenshot({path:'/tmp/v17-chiayi-editor.png'});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 // Offline: durably store original file bytes before touching server.
 await ctx.setOffline(true);
 await page.getByRole('button',{name:'儲存日誌',exact:true}).click();
 await page.getByText('文字與照片已保存在這個裝置', {exact:false}).first().waitFor();
 assert.equal(entries.size,0);
 let rows=await page.evaluate(()=>TwinDB.getMetaPrefix('journalV17Pending:user:family:'));
 assert.equal(rows.length,1);assert.equal(rows[0].photos.length,2);
 await page.screenshot({path:'/tmp/v17-chiayi-pending.png'});
 // Real browser storage survives a closed editor, not just memory state.
 await page.locator('[data-journal-close]').click();
 await page.getByRole('button',{name:'日誌',exact:true}).click();await page.locator('[data-journal-retry]').waitFor();
 assert.equal((await page.evaluate(()=>TwinDB.getMetaPrefix('journalV17Pending:user:family:')))[0].photos.length,2);
 await ctx.setOffline(false);
 await until(async()=>{const x=await page.evaluate(()=>TwinDB.getMetaPrefix('journalV17Pending:user:family:'));return entries.size===1&&x.length===1&&x[0].photos.length===1&&!!x[0].entryId;});
 assert.equal(entries.size,1);
 await page.locator('[data-journal-retry]').first().click({timeout:5000});
 await until(async()=> (await page.evaluate(()=>TwinDB.getMetaPrefix('journalV17Pending:user:family:'))).length===0);
 const [entry]=entries.values();assert.match(entry.summary,/模擬回憶/);assert.equal(albums.get(entry.id).length,2);
 assert.equal(calls.filter(c=>c[0]==='create').length,1);
 const b=calls.filter(c=>c[1]==='b.png');assert.equal(b.length,2);assert.equal(b[0][2].mediaId,b[1][2].mediaId);
 await page.evaluate(id=>TwinJournalShell.openEntry(id),entry.id);
 await page.locator('#journalReadView').waitFor();await page.locator('#journalCoverPhoto img').waitFor();
 assert.doesNotMatch(await page.locator('#journalReadView').innerText(),/連線後自動續傳/);
 assert.equal(await page.locator('.journal-memory-day').count(),2);
 assert.equal(await page.getByRole('link',{name:'咩咩上樹萌寵樂園，開啟介紹網頁'}).getAttribute('href'),'https://example.com/animals-updated');
 await page.locator('.journal-body').evaluate(el=>el.scrollTop=0);await page.screenshot({path:'/tmp/v17-chiayi-journal.png'});
 await page.locator('.journal-memory-content').scrollIntoViewIfNeeded();await page.screenshot({path:'/tmp/v17-chiayi-days.png'});
 await page.locator('#journalMediaSection').scrollIntoViewIfNeeded();await page.screenshot({path:'/tmp/v17-chiayi-album.png'});
 await page.getByRole('button',{name:'管理／加入照片',exact:false}).click();
 await page.locator('[data-journal-media-files]').setInputFiles({name:'c.png',mimeType:'image/png',buffer:png});
 await page.locator('[data-journal-media-upload]').click();await page.getByText('已加入 1 張照片。').waitFor();
 assert.equal(albums.get(entry.id).length,3);
 // Mobile small width and desktop: no homepage bleed or content overflow.
 for(const width of [320,1280]){await page.setViewportSize({width,height:900});assert.equal(await page.locator('#app').evaluate(el=>getComputedStyle(el).visibility),'hidden');assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 await page.locator('[data-journal-close]').click();assert.equal(await page.locator('#app').evaluate(el=>getComputedStyle(el).visibility),'visible');
 assert.deepEqual(errors,[]);
 console.log('PASS v1.7 daily editor, actual reader, offline originals, partial retry, photo management, homepage isolation, 320/390/1280 viewports');
 await ctx.close();
}finally{await browser.close();}
