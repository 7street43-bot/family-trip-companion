import assert from 'node:assert/strict';
import { webkit } from 'playwright';

const base=process.env.J1K_BASE_URL||'http://127.0.0.1:4173';
const cases=[
  {name:'mobile-webkit',viewport:{width:430,height:932},isMobile:true},
  {name:'desktop-webkit',viewport:{width:1280,height:900},isMobile:false}
];
const browser=await webkit.launch({headless:true});
try{
  for(const c of cases){
    const context=await browser.newContext({viewport:c.viewport,isMobile:c.isMobile,hasTouch:c.isMobile});
    const page=await context.newPage();
    const pageErrors=[];
    page.on('pageerror',e=>pageErrors.push(String(e?.message||e)));
    await page.goto(base,{waitUntil:'domcontentloaded',timeout:20000});
    await page.waitForFunction(()=>document.querySelector('#app')?.textContent?.trim().length>10,{timeout:15000});
    await page.waitForFunction(()=>window.TwinJournalShell&&document.getElementById('journalOverlay'),{timeout:10000});
    assert.deepEqual(await page.locator('#bottomNav .nav-item').evaluateAll(xs=>xs.map(x=>x.getAttribute('aria-label'))),['首頁','收藏','行程','日誌'],`${c.name}: current four navigation items`);

    await page.locator('[data-view="trips"]').click();
    await page.waitForFunction(()=>document.querySelector('[data-view="trips"]')?.classList.contains('active'));

    for(let round=0;round<8;round++){
      await page.locator('#journalNavBtn').click();
      await page.waitForFunction(()=>!document.getElementById('journalOverlay')?.hidden);
      assert.equal(await page.locator('#bottomNav').isVisible(),true,`${c.name}: nav remains visible in Journal`);
      assert.equal(await page.locator('#app').evaluate(el=>el.inert),true,`${c.name}: underlying app inert while journal active`);
      await page.locator('[data-journal-live-search]').fill('隔離測試');
      await page.locator('[data-journal-live-search]').fill('');
      await page.locator('[data-journal-new]').click();
      await page.locator('#journalQuickForm').waitFor();
      await page.locator('[data-journal-cancel-new]').click();
      await page.locator('[data-journal-live-search]').waitFor();
      const lag=await page.evaluate(async()=>{const a=performance.now();await new Promise(r=>setTimeout(r,40));return performance.now()-a;});
      assert.ok(lag<700,`${c.name}: event loop responsive after search and draft: ${lag}ms`);
      await page.locator('[data-view="home"]').click();
      await page.waitForFunction(()=>document.getElementById('journalOverlay')?.hidden===true);assert.equal(await page.locator('#app').evaluate(el=>el.inert),false);
      await page.waitForFunction(()=>document.querySelector('[data-view="home"]')?.classList.contains('active'));
    }
    assert.deepEqual(pageErrors,[],`${c.name}: no uncaught page errors`);
    await context.close();
  }
  console.log('J1K WEBKIT NAV + JOURNAL INTERACTION = PASS');
} finally {
  await browser.close();
}
