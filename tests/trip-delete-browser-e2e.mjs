import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const b=await chromium.launch({executablePath:local?await local.executablePath():undefined,args:local?local.args.filter(x=>x!=='--single-process'):['--no-sandbox']});
try{
 for(const phone of [false,true]){
 const ctx=await b.newContext({viewport:phone?{width:390,height:844}:{width:1053,height:751},isMobile:phone,hasTouch:phone});
 await ctx.route(u=>u.origin!==base,r=>r.abort());
 await ctx.route('**/api/cloud-config',r=>r.fulfill({json:{configured:false}}));
 const p=await ctx.newPage();
 await p.goto(base);await p.waitForFunction(()=>window.TwinDB&&window.TwinItineraryV2);
 await p.evaluate(async()=>{
  const t=await import('/itinerary-v2-core.mjs');
  const rows=[t.createTrip({id:'test-0910',title:'9/10 一日遊',date:'2020-09-10'}),t.createTrip({id:'keep',title:'嘉義2天1夜～棒棒積木/好想兔',date:'2030-12-29'}),{id:'legacy',title:'舊版行程',date:'2020-09-09',notes:'舊備註',stops:[]}];
  for(const row of rows)await TwinDB.put('itineraries',row);
  await TwinDB.put('entities',{id:'keep-entity',name:'保留收藏',entityType:'attraction'});
 });
 await p.getByRole('button',{name:'行程',exact:true}).click();
 const del=p.getByRole('button',{name:'刪除行程：9/10 一日遊',exact:true});
 await del.waitFor();
 assert.equal(await del.isVisible(),true);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1));
 await p.screenshot({path:'/tmp/family-delete-'+(phone?'mobile':'desktop')+'.png'});
 p.once('dialog',async d=>{assert.match(d.message(),/9\/10 一日遊/);assert.match(d.message(),/旅遊日誌和收藏不會被刪除/);await d.dismiss();});
 await del.click();
 assert.equal(await del.count(),1);
 assert.ok(await p.evaluate(async()=>Boolean(await TwinDB.get('itineraries','test-0910'))));
 p.once('dialog',d=>d.accept());await del.click();
 await p.getByText('已刪除「9/10 一日遊」',{exact:true}).waitFor();
 assert.equal(await del.count(),0);
 assert.ok(await p.evaluate(async()=>!(await TwinDB.get('itineraries','test-0910'))&&!!(await TwinDB.get('itineraries','keep'))&&!!(await TwinDB.get('entities','keep-entity'))));
 const legacy=p.getByRole('button',{name:'刪除行程：舊版行程',exact:true});await legacy.waitFor();
 p.once('dialog',d=>d.accept());await legacy.click();await p.getByText('已刪除「舊版行程」',{exact:true}).waitFor();
 await p.reload();await p.getByRole('button',{name:'行程',exact:true}).click();
 await p.getByRole('button',{name:'刪除行程：嘉義2天1夜～棒棒積木/好想兔',exact:true}).waitFor();
 assert.equal(await del.count(),0);assert.equal(await legacy.count(),0);
 await ctx.close();
 console.log('PASS',phone?'mobile':'desktop','explicit delete, cancel, correct record only, legacy, persisted reload, no horizontal overflow');
 }
}finally{await b.close();}
