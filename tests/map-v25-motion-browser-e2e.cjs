const {chromium}=require('playwright');
const optionalChromium=()=>{try{return require('@sparticuz/chromium');}catch{}try{return require('../qa/node_modules/@sparticuz/chromium');}catch{}return null;};
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const fixture=[
{id:'demo-hotel',name:'棒棒積木飯店（測試）',county:'嘉義縣',latitude:23.461,longitude:120.297,entityType:'hotel'},
{id:'demo-museum',name:'故宮南院（測試）',county:'嘉義縣',latitude:23.473,longitude:120.292,entityType:'attraction'},
{id:'demo-rabbit',name:'好想兔樂園（測試）',county:'嘉義縣',latitude:23.464,longitude:120.286,entityType:'attraction'},
{id:'demo-same',name:'重疊景點（測試）',county:'嘉義縣',latitude:23.464,longitude:120.286,entityType:'attraction'},
{id:'demo-city',name:'嘉義市親子飯店（測試）',county:'嘉義市',latitude:23.481,longitude:120.436,entityType:'hotel'},
{id:'demo-none',name:'位置待查景點（測試）',county:'嘉義縣',entityType:'attraction'},
...Array.from({length:78},(_,i)=>({id:'demo-extra-'+i,name:'其他測試收藏 '+i,county:'桃園市',latitude:24.80+i*.003,longitude:121.04+i*.001,entityType:i%3?'attraction':'hotel'}))
].map(e=>({...e,originalUrl:'https://example.com/'+e.id,sourceUrls:['https://example.com/'+e.id],captureStatus:'ready',createdAt:'2026-12-26T00:00:00Z',updatedAt:'2026-12-26T00:00:00Z'}));
const baseline=process.env.QA_BASELINE==='1',width=Number(process.env.QA_WIDTH||390),ver=baseline?'v2.4':'v2.5';
const root=process.env.QA_PUBLIC_DIR||path.join(__dirname,'../public');
const mockTile=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a9QAAAABJRU5ErkJggg==','base64');
(async()=>{
const binary=optionalChromium(),browser=await chromium.launch({...(process.env.QA_CHROMIUM_PATH?{executablePath:process.env.QA_CHROMIUM_PATH,args:['--no-sandbox']}:binary?{executablePath:await binary.executablePath(),args:binary.args}:{}),headless:true});
const ctx=await browser.newContext({viewport:{width,height:width===390?844:960},hasTouch:width===390,isMobile:width===390,serviceWorkers:'block',deviceScaleFactor:1});
const page=await ctx.newPage();const errors=[];page.on('pageerror',e=>errors.push(e.message));let requests=0,tileFail=false;
await page.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='family.test'){if(u.hostname==='wmts.nlsc.gov.tw'||u.hostname==='tile.openstreetmap.org'){requests++;if(tileFail)return route.abort();await new Promise(r=>setTimeout(r,Number(process.env.QA_TILE_DELAY||120)));return route.fulfill({status:200,contentType:'image/png',headers:{'cache-control':'public,max-age=300'},body:mockTile});}return route.abort();}if(process.env.QA_LEAFLET_FAIL==='1'&&u.pathname.endsWith('/vendor/leaflet/leaflet.js'))return route.abort();if(u.pathname.startsWith('/api/')||u.pathname.startsWith('/.netlify/'))return route.fulfill({status:503,contentType:'application/json',body:'{}'});if(u.pathname==='/seed-data.json')return route.fulfill({contentType:'application/json',body:JSON.stringify({attractions:[],hotels:[],checkItems:[]})});const file=path.join(root,u.pathname==='/'?'index.html':u.pathname.slice(1));const mime={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webmanifest':'application/manifest+json'}[path.extname(file)]||'application/octet-stream';return fs.existsSync(file)?route.fulfill({status:200,contentType:mime,body:fs.readFileSync(file)}):route.fulfill({status:404,body:'not found'});});
await page.goto('https://family.test');await page.waitForFunction(v=>!!window.TwinDB&&document.title.includes(v),ver);await page.waitForTimeout(800);
await page.evaluate(async rows=>{await TwinDB.replaceStore('entities',rows);},fixture);
await page.reload();await page.waitForFunction(v=>document.title.includes(v),ver);await page.waitForTimeout(900);
await page.locator('[data-view="explore"]').click();assert.equal(await page.locator('script[src*="vendor/leaflet/leaflet.js"]').count(),0,'map library must be lazy');
await page.locator('[data-c22-open-map]').click();
if(process.env.QA_LEAFLET_FAIL==='1'){
 await page.locator('.c25-fallback-map .c22-map').waitFor({timeout:8000});assert((await page.locator('.c24-map-status').innerText()).includes('未能載入'));
 assert.equal(await page.locator('[data-c22-roads]').isEnabled(),false);await page.locator('#c22County').selectOption('嘉義');await page.locator('[data-c22-select="demo-hotel"]').click();
 assert((await page.locator('.c22-anchor').innerText()).includes('棒棒積木'));assert(await page.locator('.c25-fallback-map [data-c22-pin]').count()>0);assert.equal(requests,0);console.log('PASS: missing local map dependency produces working offline fallback and zero tile requests');await browser.close();return;
}
if(!baseline)await page.locator('.c25-map-canvas.leaflet-container').waitFor({timeout:8000});
await page.locator('#c22County').selectOption('嘉義');await page.locator('[data-c22-select="demo-hotel"]').click();await page.locator('#c22Radius').selectOption('10');await page.waitForTimeout(500);
assert((await page.locator('.c22-anchor').innerText()).includes('棒棒積木'));
assert((await page.locator('.c22-map-list').innerText()).includes('故宮南院'));assert(!(await page.locator('.c22-map-list').innerText()).includes('嘉義市親子'));
assert((await page.locator('.c22-missing summary').innerText()).includes('1'));
const pinSel=baseline?'.c22-map [data-c22-pin]':'.c25-map-canvas [data-c22-pin]';
await page.locator(pinSel).first().waitFor();
await page.evaluate(sel=>{window.__testMapNode=document.querySelector('.c22-map');window.__testSheet=document.querySelector('.modal-sheet');window.__testPin=document.querySelector(sel);window.__testPinRect=window.__testPin.getBoundingClientRect().x;},pinSel);
await page.locator('.c22-map').evaluate(el=>el.scrollIntoView({block:'center'}));const mapBox=await page.locator('.c22-map').boundingBox();const x=mapBox.x+mapBox.width*.20,y=mapBox.y+mapBox.height*.55;
console.log('map box',mapBox,'hit',await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.outerHTML.slice(0,180),{x,y}));
let touchSession;
if(width===390){
 touchSession=await ctx.newCDPSession(page);
 await touchSession.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:Math.round(x),y:Math.round(y),id:1}]});
 for(let i=1;i<=8;i++){await touchSession.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:Math.round(x+55*i/8),y:Math.round(y+35*i/8),id:1}]});await page.waitForTimeout(12);}
}else{await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+55,y+35,{steps:8});}
await page.waitForTimeout(60);
const movement=await page.evaluate(()=>Math.abs(window.__testPin.getBoundingClientRect().x-window.__testPinRect));
if(touchSession)await touchSession.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});else await page.mouse.up();
await page.waitForTimeout(350);
const retained=await page.evaluate(()=>window.__testMapNode===document.querySelector('.c22-map')&&window.__testSheet===document.querySelector('.modal-sheet'));
console.log(JSON.stringify({version:ver,width,dragDuringPointerPx:Math.round(movement),sameMapAndModalAfterDrag:retained,requestsBeforeMoreGestures:requests}));
if(baseline){assert(movement<5,'v2.4 expected no motion during drag');assert(!retained,'v2.4 expected modal replaced after drag');await browser.close();return;}
assert(movement>25,'map should track pointer during drag, before release');assert(retained,'stable map and modal after drag');
await page.locator('[data-c22-reset]').click();await page.locator('[data-c22-zoom="in"]').click();await page.waitForTimeout(300);
assert(await page.evaluate(()=>window.__testMapNode===document.querySelector('.c22-map')));
const canvas=page.locator('.c25-map-canvas'),box=await canvas.boundingBox();
if(width!==390){await page.mouse.move(box.x+box.width*.5,box.y+box.height*.4);const beforeScroll=await canvas.locator('.leaflet-tile-container').first().getAttribute('style');await page.mouse.wheel(0,-360);await page.waitForTimeout(450);
assert(await page.evaluate(()=>window.__testMapNode===document.querySelector('.c22-map')));
const afterScroll=await canvas.locator('.leaflet-tile-container').first().getAttribute('style');assert.notEqual(beforeScroll,afterScroll,'wheel zoom should change tile transform/level');}
if(width===390){
 await canvas.evaluate(el=>el.scrollIntoView({block:'center'}));const session=touchSession||await ctx.newCDPSession(page),m=await canvas.boundingBox(),cx=Math.round(m.x+m.width*.5),cy=Math.round(m.y+m.height*.55);
 const points=(distance)=>[{x:cx-distance,y:cy,id:1},{x:cx+distance,y:cy,id:2}];
 const z0=await canvas.locator('.leaflet-tile-container').first().getAttribute('style');
 await session.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:points(30)});
 for(const d of [42,55,75,95]){await session.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:points(d)});await page.waitForTimeout(15);}
 await session.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await page.waitForTimeout(500);
 const z1=await canvas.locator('.leaflet-tile-container').first().getAttribute('style');
 console.log('pinch tile transforms',z0,z1);assert.notEqual(z0,z1,'two-finger pinch should zoom');assert(await page.evaluate(()=>window.__testMapNode===document.querySelector('.c22-map')));
}
await page.locator('#c22County').selectOption('嘉義');await page.locator('[data-c22-select="demo-hotel"]').click();await page.waitForTimeout(450);
assert(await page.evaluate(()=>window.__testMapNode===document.querySelector('.c22-map')));
await canvas.evaluate(el=>el.scrollIntoView({block:'center'}));
const cluster=canvas.locator('[data-c22-cluster]').filter({hasText:/^[2-9]/}).first();
if(await cluster.count()){
 const reqBeforeCluster=requests;
 const rect=await cluster.boundingBox();console.log('cluster rect',rect,'hit',await page.evaluate(r=>document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML.slice(0,180),rect));
 if(width===390)await cluster.tap();else await cluster.click();await canvas.locator('.c25-cluster-popup').waitFor({timeout:6000});const same=canvas.locator('.c25-cluster-option').filter({hasText:'重疊景點'});if(await same.count()){await same.click();assert((await page.locator('.c22-anchor').innerText()).includes('重疊景點'));}else await canvas.locator('.c25-cluster-option').first().click();
 await page.waitForTimeout(180);assert.equal(requests,reqBeforeCluster,'marker selection must not reload base tiles');console.log('marker selection extra requests',requests-reqBeforeCluster);
}
await page.locator('[data-c22-roads]').click();assert.equal(await canvas.locator('img.leaflet-tile').count(),0);assert((await page.locator('.c24-map-status').innerText()).includes('離線'));
tileFail=true;await page.locator('[data-c22-roads]').click();await page.waitForTimeout(600);assert((await page.locator('.c24-map-status').innerText()).includes('無法載入'));
assert(await canvas.locator('[data-c22-pin]').count()>0);assert(await page.evaluate(()=>window.__testMapNode===document.querySelector('.c22-map')));assert((await page.evaluate(()=>TwinDB.getAll('entities'))).length===fixture.length);
await page.locator('[data-close-modal]').click();await page.locator('[data-c22-open-map]').click();await page.locator('.c25-map-canvas.leaflet-container').waitFor();assert(await page.evaluate(()=>window.__testMapNode!==document.querySelector('.c22-map')));
assert.deepEqual(errors,[]);assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
console.log(width+' PASS: lazy library, real drag motion, persistent viewport and modal, zoom, cluster, network failure, offline toggle, clean reopen, no data writes. Total visible tile requests='+requests);
await browser.close();
})().catch(e=>{console.error(e);process.exit(1);});
