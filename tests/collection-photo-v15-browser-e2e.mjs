import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(x=>x!=='--single-process'):['--no-sandbox']});
try{
 for(const phone of [true,false]){
 const ctx=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1280,height:900},isMobile:phone,hasTouch:phone});
 let calls=[],searchCalls=0,errors=[];
 await ctx.route(u=>u.origin!==base,r=>r.abort());
 await ctx.route('**/api/cloud-config',r=>r.fulfill({json:{configured:false}}));
 await ctx.route('**/api/place-search',r=>{searchCalls++;return r.fulfill({json:{candidates:[]}});});
 await ctx.route('**/api/place-photo?*',r=>{calls.push(new URL(r.request().url()).searchParams.get('w'));return r.fulfill({json:{photoUri:base+'/fixture-photo.svg',attributions:[{displayName:'測試作者一',uri:'https://example.com/a'},{displayName:'測試作者二'},{displayName:'測試作者三'}]}});});
 await ctx.route('**/fixture-photo.svg',r=>r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="250" height="250"><rect width="250" height="250" fill="#80bc91"/></svg>'}));
 await ctx.route('**/api/source-cover',r=>r.fulfill({json:{ok:false,reason:'fixture source temporarily failed'}}));
 await ctx.route('**/api/evidence-resolve',r=>r.fulfill({json:{evidenceVerified:false,reason:'fixture no evidence'}}));
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));await p.goto(base);await p.getByRole('heading',{name:'下一趟去哪玩？'}).waitFor();
 await p.evaluate(async()=>{const orig=(await TwinDB.getAll('entities'))[0];const common={...orig,entityType:'attraction',name:'封面回歸測試',sourceCoverUrl:'https://example.com/temporarily-unavailable.png',sourceCoverStatus:'found',sourceUrls:['https://example.com/place'],originalUrl:'https://example.com/place',coverImage:'',placeWebsiteUrl:'https://example.com/place',imageSource:'source-url',captureStatus:'ready'};await TwinDB.put('entities',{...common,id:'photo-v15-a',googlePlaceId:'ChIJFixturePhoto123456'});await TwinDB.put('entities',{...common,id:'photo-v15-b',name:'封面回歸測試無備援',googlePlaceId:''});});
 await p.reload();await p.getByRole('heading',{name:'下一趟去哪玩？'}).waitFor();const before=await p.evaluate(async()=>Promise.all(['photo-v15-a','photo-v15-b'].map(id=>TwinDB.get('entities',id))));
 await p.getByRole('button',{name:'收藏',exact:true}).click();await p.locator('#exploreSearch').fill('封面回歸測試');await p.locator('[data-open-entity="photo-v15-a"] img').waitFor();
 await p.waitForFunction(()=>document.querySelector('[data-open-entity="photo-v15-a"] img')?.naturalWidth>0);
 assert.match(await p.locator('[data-open-entity="photo-v15-a"]').innerText(),/測試作者一[\s\S]*測試作者二[\s\S]*測試作者三/);
 await p.locator('[data-open-entity="photo-v15-b"] .photo-placeholder').waitFor();assert.equal(searchCalls,0);assert.ok(calls.includes('240'));
 assert.deepEqual(await p.evaluate(async()=>Promise.all(['photo-v15-a','photo-v15-b'].map(id=>TwinDB.get('entities',id)))),before);
 // A failed manual refresh may update status metadata, but must not clear working source locator.
 await p.locator('[data-open-entity="photo-v15-a"] .entity-name').click();await p.getByRole('button',{name:'重新抓取封面'}).click();
 await p.waitForFunction(async()=> (await TwinDB.get('entities','photo-v15-a'))?.sourceCoverStatus==='fixture source temporarily failed');
 const after=await p.evaluate(()=>TwinDB.get('entities','photo-v15-a'));assert.equal(after.sourceCoverUrl,before[0].sourceCoverUrl);assert.equal(after.googlePlaceId,before[0].googlePlaceId);
 assert.deepEqual(errors,[]);await ctx.close();console.log('PASS',phone?'phone':'desktop','transient source failure non-destructive, no automatic place search, 240px thumbnail, all authors, explicit refresh preserves locator');
 }
}finally{await browser.close()}
