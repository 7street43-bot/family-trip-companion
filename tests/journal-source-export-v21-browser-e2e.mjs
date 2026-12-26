import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
const local=process.env.CHROMIUM_MODULE?(await import(process.env.CHROMIUM_MODULE)).default:null;
const base=process.env.FLEX_QA_BASE||'http://127.0.0.1:8770',out=process.env.SOURCE_EXPORT_OUT||'/tmp/family-source-export';
fs.mkdirSync(out,{recursive:true});
const photo=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aD1kAAAAASUVORK5CYII=','base64');
const heic=Buffer.from([0,0,0,24,102,116,121,112,104,101,105,99,0,0,0,0,109,105,102,49,104,101,105,99]);
const fixture=process.env.SOURCE_FIXTURE_JSON?JSON.parse(fs.readFileSync(process.env.SOURCE_FIXTURE_JSON,'utf8')):null;
const entries=fixture?.journals||[
 {id:'a',entry_date:'2027-01-03',title:'一日親子遊（測試）',summary:'2027-01-03\n10:00｜公園\n原始心得 A',tags:['行程日誌','@place:公園'],trip_ref:'t1',version:1},
 {id:'b',entry_date:'2027-04-10',title:'兩日家庭遊（測試）',summary:'2027-04-10\n10:00｜動物園\n\n2027-04-11\n11:00｜飯店\n原始心得 B',tags:['行程日誌','@place:動物園','@place:飯店'],trip_ref:'t2',version:1},
 {id:'c',entry_date:'2027-10-09',title:'三日旅行（測試）',summary:'2027-10-09\n09:00｜湖畔\n\n2027-10-10\n10:00｜步道\n\n2027-10-11\n午餐｜餐廳\n原始心得 C',tags:['行程日誌','@place:湖畔','@place:步道','@place:餐廳'],trip_ref:'t3',version:1}
];
const photos=fixture?.photos||entries.flatMap((e,i)=>[0,1].map(j=>({id:e.id+j,entry_id:e.id,storage_path:e.id+j,upload_state:'ready',mime_type:j?'image/heic':'image/png',caption:'原始照片說明 '+i+'-'+j,taken_at:j?null:e.entry_date+'T14:30:00Z',width:1,height:1,sort_order:j})));
const fileBytes=p=>fixture?fs.readFileSync(path.join(process.env.SOURCE_FIXTURE_PHOTOS,p.storage_path)):p.mime_type==='image/heic'?heic:photo;
let failPhoto=false,pending=false,mutations=0,downloaded=0,errors=[];
const before=JSON.stringify([entries,photos]);
const browser=await chromium.launch({executablePath:local?await local.executablePath():process.env.CHROMIUM_PATH||undefined,args:local?local.args.filter(a=>a!=='--single-process'):['--no-sandbox']});
try{
 const ctx=await browser.newContext({viewport:{width:1440,height:960},acceptDownloads:true,serviceWorkers:'block'});
 await ctx.route('**/*',r=>{const u=new URL(r.request().url());if(u.hostname==='fixture.invalid'&&u.pathname.startsWith('/photo/')){
  const p=photos.find(x=>x.storage_path===decodeURIComponent(u.pathname.slice(7)));
  if(!p||failPhoto)return r.fulfill({status:503,body:'test failure'});return r.fulfill({contentType:p.mime_type||'image/jpeg',headers:{'Access-Control-Allow-Origin':'*'},body:fileBytes(p)});}
  if(u.origin!==base||r.request().method()!=='GET'){if(r.request().method()!=='GET')mutations++;return r.abort();}return r.continue();});
 await ctx.route('**/journal-browser.mjs',r=>r.fulfill({contentType:'application/javascript',body:`const st={configured:true,authenticated:true,originMatch:true};const b={init:async()=>st,getStatus:async()=>st,queueScope:async()=>window.fixtureScope||'user:fixture-family',listEntries:async(o={})=>window.fixtureList(o),listMediaForEntries:async(ids,o)=>window.fixtureMedia(ids,o?.limit||500),getEntry:async(id)=>window.fixtureDetail(id),mediaSignedUrl:async(p)=>'https://fixture.invalid/photo/'+encodeURIComponent(p)};window.TwinJournal=b;export default b;`}));
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.on('download',()=>downloaded++);
 await p.exposeFunction('fixtureList',o=>entries.filter(e=>(!o.from||e.entry_date>=o.from)&&(!o.to||e.entry_date<=o.to)));
 await p.exposeFunction('fixtureMedia',(ids,limit)=>photos.filter(ph=>ids.includes(ph.entry_id)).slice(0,limit));
 await p.exposeFunction('fixtureDetail',id=>({entry:entries.find(e=>e.id===id),media:[...photos.filter(ph=>ph.entry_id===id),...(pending&&id===entries[0].id?[{id:'not-ready',entry_id:id,upload_state:'reserved'}]:[])],blocks:[]}));
 await p.goto(base);await p.waitForFunction(()=>!!window.TwinJournalShell&&!!window.TwinDB&&!!window.TwinCloudSync);
 await p.evaluate(()=>{window.TwinCloudSync={...window.TwinCloudSync,listWorkspaces:async()=>[{id:'fixture-family'}]};});
 await p.getByRole('button',{name:'日誌',exact:true}).click();await p.locator('[data-book-open]').click();await p.locator('[data-book-year]').fill('2027');
 await p.screenshot({path:out+'/desktop.png'});
 async function exportZip(file){const dl=p.waitForEvent('download',{timeout:60000});await p.locator('[data-book-action=source-export]').click();const d=await dl;await d.saveAs(out+'/'+file);await p.getByText('素材包已產生：',{exact:false}).waitFor();return d.suggestedFilename();}
 // No PDF load or photo selection necessary; source export uses all journals.
 const full=await exportZip('annual.zip');assert.match(full,/2027雙寶年度回憶素材包.zip/);assert.match(await p.locator('.book-status').innerText(),/3 篇日誌、6 張原存照片/);
 function extractStored(f){const a=fs.readFileSync(f),r=new Map();let at=0;while(a.readUInt32LE(at)===0x04034b50){const size=a.readUInt32LE(at+18),n=a.readUInt16LE(at+26),extra=a.readUInt16LE(at+28),name=a.subarray(at+30,at+30+n).toString('utf8'),pos=at+30+n+extra;r.set(name,a.subarray(pos,pos+size));at=pos+size;}return r;}
 const archive=extractStored(out+'/annual.zip'),manifest=JSON.parse(archive.get('資料索引.json').toString());
 assert.equal(manifest.journals.length,3);assert.equal(manifest.photo_count,6);assert.equal(manifest.journals[0].summary,entries[0].summary);
 for(const j of manifest.journals){const row=entries.find(e=>e.entry_date===j.date);for(const f of j.photos){const original=photos.filter(x=>x.entry_id===row.id).find(x=>x.caption===f.caption);assert.deepEqual(archive.get(f.file),fileBytes(original));}}
 assert(!archive.get('資料索引.json').toString().includes('fixture.invalid'));
 await p.setViewportSize({width:390,height:844});assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await p.locator('.book-scroll').evaluate(el=>el.scrollTop=0);await p.screenshot({path:out+'/mobile.png'});
 await p.locator('.book-source-period summary').click();await p.locator('[data-source-from]').fill('2027-04-01');await p.locator('[data-source-to]').fill('2027-04-30');
 assert.match(await exportZip('april.zip'),/2027-04-01至2027-04-30/);const sub=JSON.parse(extractStored(out+'/april.zip').get('資料索引.json'));assert.equal(sub.journals.length,1);assert.equal(sub.photo_count,2);assert.equal(sub.journals[0].date,'2027-04-10');
 await p.locator('[data-source-from]').fill('');await p.locator('[data-source-to]').fill('');
 // Existing unsynced local/remote media and photo download failures must stop.
 await p.evaluate(async()=>TwinDB.put('meta',{key:'journalJ1FQueue:user:fixture-family',value:[{id:'pending'}]}));
 await p.locator('[data-book-action=source-export]').click();await p.getByText('仍有日誌或照片待同步',{exact:false}).waitFor();assert.equal(downloaded,2);
 await p.evaluate(async()=>TwinDB.put('meta',{key:'journalJ1FQueue:user:fixture-family',value:[]}));
 pending=true;await p.locator('[data-book-action=source-export]').click();await p.getByText('仍有日誌或照片待同步',{exact:false}).waitFor();assert.equal(downloaded,2);pending=false;
 failPhoto=true;await p.locator('[data-book-action=source-export]').click();await p.getByText('有照片未能完整下載',{exact:false}).waitFor();assert.equal(downloaded,2);failPhoto=false;
 await p.evaluate(()=>window.fixtureScope='user:other');await p.locator('[data-book-action=source-export]').click();await p.getByText('家庭空間已變更或權限不足',{exact:false}).waitFor();assert.equal(downloaded,2);
 assert.equal(JSON.stringify([entries,photos]),before);assert.deepEqual(errors,[]);
 console.log('PASS actual app source-export: 3 diaries, 6 exact original photo files, annual/monthly date range, desktop/mobile, no incomplete download, local/remote pending and scope rejection, unchanged original fixtures. Non-GET blocked:',mutations);
 await ctx.close();
}finally{await browser.close();}
