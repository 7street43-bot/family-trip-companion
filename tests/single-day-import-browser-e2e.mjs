import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const localChromium=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:localChromium?await localChromium.executablePath():process.env.CHROMIUM_PATH||undefined,args:localChromium?localChromium.args.filter(a=>a!=='--single-process'):['--no-sandbox']});
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const source='早餐後出發，預計1000\n1130測試動物園 (車程1h30min)\n午餐：測試午餐餐廳：https://example.test/lunch  提前訂位\n1730 測試晚餐 Brasserie (https://example.test/dinner/)';
try{
 for(const phone of [false,true]){
  const ctx=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1280,height:900},isMobile:phone,hasTouch:phone});
  await ctx.route(u=>u.origin!==base,r=>r.abort());
  const p=await ctx.newPage();await p.goto(base);await p.waitForFunction(()=>!!window.TwinDB&&!!window.TwinItineraryV2);
  await p.getByRole('button',{name:'行程',exact:true}).click();
  await p.getByRole('button',{name:'貼上文字／單日或多日',exact:true}).click();
  await p.locator('#flexTitle').fill('新單日測試');await p.locator('#flexStart').fill('2030-01-27');await p.locator('#flexText').fill(source);
  await p.getByRole('button',{name:'整理成行程卡'}).click();assert.equal(await p.locator('.flex-stop').count(),4);
  await p.getByRole('button',{name:'儲存行程',exact:true}).click();
  await p.waitForFunction(async()=> (await TwinDB.getAll('itineraries')).some(t=>t.title==='新單日測試'&&t.stops.length===4));
  const legacy={id:'trip-legacy-fixture',title:'舊單日測試',date:'2030-01-28',startTime:'10:00',mode:'day',notes:source,stops:[],createdAt:'2029-01-01T00:00:00Z',updatedAt:'2029-01-02T00:00:00Z',participants:['fixture']};
  await p.evaluate(t=>TwinDB.put('itineraries',t),legacy);
  await p.getByRole('button',{name:'行程',exact:true}).click();
  await p.getByRole('button',{name:'將既有備註整理成站點',exact:true}).click();
  assert.equal(await p.locator('#flexText').inputValue(),source);assert.equal(await p.locator('#flexStart').inputValue(),legacy.date);
  await p.getByRole('button',{name:'整理成行程卡'}).click();assert.equal(await p.locator('.flex-stop').count(),4);
  await p.getByRole('button',{name:'儲存行程',exact:true}).click();
  const saved=await p.evaluate(async()=>{
    for(let i=0;i<100;i++){
      const row=await TwinDB.get('itineraries','trip-legacy-fixture');
      if(row?.flex?.planDays?.[0]?.stops?.length===4)return row;
      await new Promise(r=>setTimeout(r,50));
    }
    throw Error('legacy conversion not saved');
  });
  assert.equal(saved.id,legacy.id);assert.equal(saved.createdAt,legacy.createdAt);assert.equal(saved.notes,source);assert.deepEqual(saved.participants,legacy.participants);
  assert.deepEqual(await p.locator('[data-flex-field="title"]').evaluateAll(els=>els.map(e=>e.value)),['出發','測試動物園','測試午餐餐廳','測試晚餐 Brasserie']);
  assert.equal(saved.flex.planDays[0].stops[2].url,'https://example.test/lunch');assert.match(saved.flex.planDays[0].stops[2].note,/提前訂位/);
  await p.getByRole('button',{name:'行程',exact:true}).click();await p.locator('[data-it2-open="trip-legacy-fixture"]').waitFor();
  assert.match(await p.locator('[data-it2-open="trip-legacy-fixture"]').innerText(),/4 個地點/);
  await p.locator('[data-it2-open="trip-legacy-fixture"]').click();await p.locator('.flex-stop').first().waitFor();assert.equal(await p.locator('.flex-stop').count(),4);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await ctx.close();
 }
 console.log('PASS: desktop and phone single-day new + in-place legacy notes import; 4 stops, no duplicate and metadata preserved.');
}finally{await browser.close();}
