const {chromium}=require('playwright');
const optionalChromium=()=>{try{return require('@sparticuz/chromium');}catch{}try{return require('../qa/node_modules/@sparticuz/chromium');}catch{}return null;};
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const output=process.env.QA_OUT||'/tmp/fam24';
const fixture=[
{id:'demo-hotel',name:'棒棒積木飯店（測試）',county:'嘉義縣',latitude:23.461,longitude:120.297,entityType:'hotel',environmentType:'mixed',toddlerFit:'good',visitDuration:'overnight',ageNote:'測試資料，非實際規定',parentPractical:{parking:'測試：停車資訊待查',facilities:'測試：室內遊戲室',sourceUrl:'https://example.com/official',checkedAt:'2026-12-26'}},
{id:'demo-museum',name:'故宮南院（測試）',county:'嘉義縣',latitude:23.473,longitude:120.292,entityType:'attraction',environmentType:'indoor',visitDuration:'1-2h'},
{id:'demo-rabbit',name:'好想兔樂園（測試）',county:'嘉義縣',latitude:23.464,longitude:120.286,entityType:'attraction',environmentType:'indoor',toddlerFit:'good'},
{id:'demo-city',name:'嘉義市親子飯店（測試）',county:'嘉義市',latitude:23.481,longitude:120.436,entityType:'hotel'},
{id:'demo-none',name:'位置待查景點（測試）',county:'嘉義縣',entityType:'attraction'},
{id:'demo-other',name:'桃園遊戲場（測試）',county:'桃園市',latitude:24.995,longitude:121.31,entityType:'attraction'}
].map(e=>({...e,originalUrl:'https://example.com/'+e.id,sourceUrls:['https://example.com/'+e.id],captureStatus:'ready',favorite:false,visited:false,createdAt:'2026-12-26T00:00:00Z',updatedAt:'2026-12-26T00:00:00Z'}));
(async()=>{
const binary=optionalChromium();const browser=await chromium.launch({...(process.env.QA_CHROMIUM_PATH?{executablePath:process.env.QA_CHROMIUM_PATH,args:['--no-sandbox']}:binary?{executablePath:await binary.executablePath(),args:binary.args}:{}),headless:true});
for(const width of [Number(process.env.QA_WIDTH||390)]){
 const ctx=await browser.newContext({viewport:{width,height:width===390?844:960},serviceWorkers:'block',deviceScaleFactor:1});
 const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 let external=0;
 await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='family.test'){external++;return route.abort();}if(u.pathname.startsWith('/api/')||u.pathname.startsWith('/.netlify/'))return route.fulfill({status:503,contentType:'application/json',body:'{}'});if(u.pathname==='/seed-data.json')return route.fulfill({contentType:'application/json',body:JSON.stringify({attractions:[],hotels:[],checkItems:[]})});const file=path.join(process.env.QA_PUBLIC_DIR||path.join(__dirname,'../public'),u.pathname==='/'?'index.html':u.pathname.slice(1));const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webmanifest':'application/manifest+json'}[path.extname(file)]||'application/octet-stream';return fs.existsSync(file)?route.fulfill({status:200,contentType:mime,body:fs.readFileSync(file)}):route.fulfill({status:404,body:'not found'});});
 await page.goto(process.env.QA_URL||'https://family.test');await page.waitForFunction(()=>!!window.TwinDB&&document.title.includes('v2.4'));await page.waitForTimeout(1300);
 await page.evaluate(async rows=>{await TwinDB.replaceStore('entities',rows);const {createTrip}=await import('/itinerary-v2-core.mjs');const {makeDay,makeStop,projectFlex}=await import('/trip-flex-core.mjs');const t=createTrip({title:'嘉義兩天一夜（隔離測試）',date:'2027-01-09'});await TwinDB.put('itineraries', {...t,...projectFlex(t,[makeDay('2027-01-09',[makeStop('出發')]),makeDay('2027-01-10',[makeStop('早餐')])])});},fixture);
 await page.reload();await page.waitForFunction(()=>document.title.includes('v2.4'));await page.waitForTimeout(1000);
 await page.locator('[data-view="explore"]').click();await page.locator('[data-c22-open-map]').click();await page.locator('#c22County').selectOption('嘉義');
 assert((await page.locator('.c22-map-heading').innerText()).includes('4 個有位置'));
 await page.locator('[data-c22-select="demo-hotel"]').click();await page.locator('#c22Radius').selectOption('10');
 assert((await page.locator('.c22-anchor').innerText()).includes('棒棒積木'));
 assert((await page.locator('.c22-map-list').innerText()).includes('故宮南院'));
 assert(!(await page.locator('.c22-map-list').innerText()).includes('嘉義市親子'));
 assert((await page.locator('.c22-missing summary').innerText()).includes('1'));
 assert(await page.locator('.c22-map svg path').count()>10);
 assert(await page.locator('.c22-tile').count()>0);assert(await page.locator('.c22-tile').count()<=48);assert(await page.locator('.c22-osm').isVisible());await page.waitForTimeout(300);assert(await page.locator('.c22-pin').count()>0);assert((await page.locator('.c24-map-status').innerText()).includes('無法載入'));const box=await page.locator('.c22-map').boundingBox();await page.mouse.move(box.x+box.width*.15,box.y+box.height*.15);await page.mouse.down();await page.mouse.move(box.x+box.width*.25,box.y+box.height*.25,{steps:6});await page.mouse.up();await page.waitForTimeout(80);assert(await page.locator('.c24-map-workspace').isVisible());await page.locator('[data-c22-roads]').click();assert.equal(await page.locator('.c22-tile').count(),0);
 await page.screenshot({path:output+'/v24-map-'+width+'.png'});
 await page.locator('.c22-anchor [data-c22-detail]').click();assert(await page.locator('.c22-practical').isVisible());assert((await page.locator('.c22-practical').innerText()).includes('待確認'));
 await page.locator('[data-c22-edit-facts]').click();await page.locator('#c22Facts input[name="parking"]').fill('隔離測試：有停車場');await page.locator('#c22Facts button[type="submit"]').click();await page.waitForFunction(()=>document.querySelector('.c22-practical')?.textContent.includes('隔離測試：有停車場'));
 await page.locator('.c22-practical').screenshot({path:output+'/v24-facts-'+width+'.png'});
 await page.locator('[data-back-explore]').click();await page.locator('[data-c22-import]').click();const sample={places:[{name:'故宮南院（測試）',type:'attraction',county:'嘉義縣',url:'https://example.com/demo-museum'},{name:'新親子景點（測試）',type:'attraction',county:'台中市',url:'https://example.com/fresh',reason:'室內放電，測試示意',ageHeight:'未確認',sourceUrl:'https://example.com/official',checkedAt:'2026-12-26'}]};await page.locator('#c22ImportText').fill(JSON.stringify(sample));await page.locator('[data-c22-preview]').click();assert.equal(await page.locator('[data-c22-choose]:disabled').count(),1);await page.screenshot({path:output+'/v24-import-'+width+'.png'});await page.locator('[data-c22-save-import]').click();await page.waitForFunction(()=>document.querySelector('#modalRoot')?.hidden);const rows=await page.evaluate(()=>TwinDB.getAll('entities'));assert.equal(rows.length,7);assert(rows.some(r=>r.name==='新親子景點（測試）'&&r.parentPractical.ageHeight==='未確認'));assert(rows.find(r=>r.id==='demo-hotel').parentPractical.parking.includes('隔離測試'));
 await page.locator('[data-c22-open-map]').click();await page.locator('[data-c22-add="demo-rabbit"]').first().click();await page.getByText('嘉義兩天一夜（隔離測試）',{exact:true}).last().click();await page.waitForSelector('[data-it2-screen="saved-add"]');assert((await page.locator('[data-it2-screen="saved-add"]').innerText()).includes('好想兔'));
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));assert.deepEqual(errors,[]);console.log(width+' PASS: map, regional + radius filter, missing coords, detail and edit, import selective de-dup, trip entry; external requests blocked '+external);
 await ctx.close();
}
await browser.close();
})().catch(e=>{console.error(e);process.exit(1)});
