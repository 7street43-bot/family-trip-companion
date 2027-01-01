import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8765';
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(x=>x!=='--single-process'):['--no-sandbox']});
try{
 for(const width of [390,1280]){
  const ctx=await browser.newContext({viewport:{width,height:844},isMobile:width<500,hasTouch:width<500});await ctx.route(u=>u.origin!==base,r=>r.abort());await ctx.route('**/api/cloud-config',r=>r.fulfill({json:{configured:false}}));
  const title='嘉義行程隔離測試-'+width;const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(String(e)));await p.goto(base);await p.getByRole('heading',{name:'下一趟去哪玩？'}).waitFor();await p.getByRole('button',{name:'行程',exact:true}).click();await p.getByRole('button',{name:'貼上文字／單日或多日',exact:true}).click();await p.locator('#flexTitle').fill(title);await p.locator('#flexStart').fill('2030-06-15');await p.locator('#flexText').fill('14:30 萌寵樂園\n16:00 飯店\n18:00 晚餐\n第二天\n10:00 早餐');await p.getByRole('button',{name:'整理成行程卡'}).click();await p.getByRole('button',{name:'儲存行程',exact:true}).click();
  const getTrip=()=>p.evaluate(async(name)=> (await TwinDB.getAll('itineraries')).find(t=>t.title===name),title);
  await p.waitForFunction(async(name)=>!!(await TwinDB.getAll('itineraries')).find(t=>t.title===name),title);const prior=await getTrip(),plan=prior.flex.planDays;
  await p.getByRole('button',{name:'出遊模式',exact:true}).click();
  await p.locator('.flex-focus-stop:visible').getByRole('button',{name:'完成這站'}).click();
  await p.locator('.flex-focus-stop:visible').getByText('飯店',{exact:true}).waitFor();
  const day=p.locator('.flex-outing-day:visible');
  await day.getByRole('button',{name:'＋ 臨時插入站點'}).click();
  await day.locator('[data-flex-insert=title]').fill('取消測試');await day.getByRole('button',{name:'取消',exact:true}).click();
  await day.getByRole('button',{name:'＋ 臨時插入站點'}).click();
  assert.equal(await day.locator('[data-flex-insert=beforeId]').inputValue(),plan[0].stops[1].id);
  await day.locator('[data-flex-insert=title]').fill('故宮南院兒童創藝中心');await day.locator('[data-flex-insert=time]').fill('15:30');await day.locator('[data-flex-insert=done]').check();
  await p.screenshot({path:'/tmp/family27-insert-'+width+'.png'});await day.getByRole('button',{name:'插入並儲存'}).click();
  await p.getByText('已插入並儲存站點。').waitFor();
  const after=await getTrip();assert.deepEqual(after.flex.planDays,plan);assert.deepEqual(after.flex.actualDays[0].stops.map(s=>s.title),['萌寵樂園','故宮南院兒童創藝中心','飯店','晚餐']);assert.equal(after.flex.actualDays[0].stops[1].status,'done');
  await day.getByRole('button',{name:'≡ 調整順序'}).click();
  const handle=day.getByRole('button',{name:'拖曳 晚餐'});await handle.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await p.waitForTimeout(150);let a=await handle.boundingBox(),b=await day.locator('.flex-sort-row').filter({hasText:'飯店'}).boundingBox();assert.ok(a&&b);assert.equal(await p.evaluate(({x,y})=>!!document.elementFromPoint(x,y)?.closest('[data-flex-drag]'),{x:a.x+a.width/2,y:a.y+a.height/2}),true,'drag handle must be unobstructed');
  if(width<500){const cdp=await ctx.newCDPSession(p);const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});await touch('touchStart',a.x+a.width/2,a.y+a.height/2);await touch('touchMove',a.x+a.width/2,(a.y+b.y)/2+a.height/2);await touch('touchMove',b.x+a.width/2,b.y+b.height/2);await touch('touchEnd',0,0);}
  else{await p.mouse.move(a.x+a.width/2,a.y+a.height/2);await p.mouse.down();await p.mouse.move(b.x+a.width/2,b.y+b.height/2,{steps:12});await p.mouse.up();}
  await p.waitForFunction(async(id)=>{const t=await TwinDB.get('itineraries',id);return t.flex.actualDays[0].stops[2].title==='晚餐';},prior.id);
  await p.waitForFunction(()=>[...document.querySelectorAll('.flex-outing-day:not([hidden]) .flex-sort-row b')].map(x=>x.textContent)[2]==='晚餐');await p.screenshot({path:'/tmp/family27-sort-'+width+'.png'});await day.getByRole('button',{name:'完成排序'}).click();await day.locator('.flex-sort-panel').waitFor({state:'detached'});await p.waitForTimeout(300);
  await p.reload();await p.getByRole('button',{name:'行程',exact:true}).click();await p.locator('[data-it2-day-open="'+prior.id+'"]').click();
  const saved=await getTrip();assert.deepEqual(saved.flex.planDays,plan);assert.deepEqual(saved.flex.actualDays[0].stops.map(s=>s.title),['萌寵樂園','故宮南院兒童創藝中心','晚餐','飯店']);
  assert.equal(saved.flex.actualDays[0].stops[1].status,'done');assert.deepEqual(saved.flex.actualDays[1],plan[1]);
  await p.getByRole('button',{name:'原始計畫',exact:true}).click();
  const planDay=p.locator('.flex-timeline').first();await planDay.getByRole('button',{name:'≡ 調整順序'}).click();await planDay.getByRole('button',{name:'晚餐 往上'}).click();await planDay.getByRole('button',{name:'完成排序'}).click();await planDay.locator('.flex-sort-panel').waitFor({state:'detached'});
  const reordered=await getTrip();assert.deepEqual(reordered.flex.planDays[0].stops.map(s=>s.title),['萌寵樂園','晚餐','飯店']);assert.deepEqual(reordered.flex.actualDays,saved.flex.actualDays);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);assert.deepEqual(errors,[]);await ctx.close();console.log('PASS',width,'actual insertion, touch/mouse reorder, plan and next day unchanged, reload');
 }
}finally{await browser.close();}
