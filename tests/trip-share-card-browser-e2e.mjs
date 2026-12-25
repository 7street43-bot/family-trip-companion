import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(x=>x!=='--single-process'):['--no-sandbox']});
try{for(const phone of [false,true]){
 const ctx=await browser.newContext({viewport:phone?{width:390,height:844}:{width:1108,height:871},isMobile:phone,hasTouch:phone,acceptDownloads:true});
 await ctx.route(u=>u.origin!==base,r=>r.abort());await ctx.route('**/api/cloud-config',r=>r.fulfill({json:{configured:false}}));
 const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(base);await p.waitForFunction(()=>window.TwinDB&&window.TwinItineraryV2);
 await p.evaluate(async()=>{
 const {makeDay,makeStop,projectFlex}=await import('/trip-flex-core.mjs');
 const s=(title,time,alternative=false,note='')=>makeStop(title,{time,alternative,note});
 const days=[makeDay('2026-12-29',[s('接啵啵下課','12:00'),s('買麥當勞車上午餐',''),s('咩咩上樹萌寵樂園','14:30'),s('入住棒棒積木飯店','16:00',false,'3樓遊戲室玩1小時'),s('蘊味・臺菜嘉餚','晚餐'),s('故宮至美橋夜景','晚餐後',true),s('彩虹夜市','晚餐後',true),s('三樓遊戲室','晚餐後',true)]),makeDay('2026-12-30',[s('飯店早餐吃完',''),s('故宮南院','早餐後',true),s('築日食堂','午餐',false,'有烏龍麵／唐揚雞／豆腐他們可吃'),s('好想兔樂園',''),s('返程','最晚 16:00'),s('到富春居','18:30 前')])];
 await TwinDB.put('itineraries',projectFlex({id:'share-test',title:'嘉義兩天一夜',date:'2026-12-29'},days));
 await TwinDB.put('itineraries',projectFlex({id:'share-five',title:'五天四夜',date:'2026-12-29'},Array.from({length:5},(_,i)=>makeDay('2027-01-0'+(i+1),[s('景點'+i,'上午')]))));
 });
 const before=await p.evaluate(()=>TwinDB.get('itineraries','share-test'));
 await p.getByRole('button',{name:'行程',exact:true}).click();await p.locator('[data-it2-open="share-test"]').click();await p.getByRole('button',{name:'產生分享圖卡'}).click();
 const dialog=p.locator('.flex-share-dialog');await dialog.waitFor();
 await p.waitForFunction(()=>[...document.querySelectorAll('.flex-share-dialog img')].every(i=>i.complete&&i.naturalWidth>0));
 assert.equal(await dialog.locator('img').count(),1);
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
 const dl=p.waitForEvent('download');await dialog.getByRole('link',{name:'下載圖片 1'}).click();const d=await dl;let fname='/tmp/chiayi-share-'+(phone?'mobile':'desktop')+'.png';await d.saveAs(fname);const data=await readFile(fname);assert.equal(data.subarray(1,4).toString(),'PNG');assert.equal(data.readUInt32BE(16),900);assert.ok(data.readUInt32BE(20)<=2200);
 await p.screenshot({path:'/tmp/share-dialog-'+(phone?'mobile':'desktop')+'.png'});
 await dialog.getByRole('button',{name:'關閉'}).click();await dialog.waitFor({state:'detached'});assert.deepEqual(await p.evaluate(()=>TwinDB.get('itineraries','share-test')),before);
 await p.getByRole('button',{name:'我的行程'}).click();await p.locator('[data-it2-open="share-five"]').click();await p.getByRole('button',{name:'產生分享圖卡'}).click();await dialog.waitFor();assert.equal(await dialog.locator('img').count(),3);
 await dialog.getByRole('button',{name:'關閉'}).click();await dialog.waitFor({state:'detached'});assert.deepEqual(errors,[]);
 console.log('PASS',phone?'mobile':'desktop','two-day PNG download, 5-day split, unchanged plan and close dialog');
 await ctx.close();
}}finally{await browser.close();}
