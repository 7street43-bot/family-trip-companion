import test from 'node:test';
import assert from 'node:assert/strict';
import {makeJournalComposer,composeJournal,newJournalStop,nextJournalDay} from '../public/journal-compose-core.mjs';
import {journalReadingSections} from '../public/journal-reader-core.mjs';
import {createJournalOutbox,checkJournalPhotos} from '../public/journal-pending.mjs';
const input={entryDate:'2026-12-29',title:'嘉義兩天一夜（測試）',summary:'2026-12-29\n14:30｜咩咩上樹｜介紹：https://example.com/park｜回憶\n\n2026-12-30\n好想兔樂園',places:['咩咩上樹','好想兔樂園'],tags:['行程日誌']};
test('daily cards preserve original historical content; edits round trip',()=>{
 const m=makeJournalComposer(input);assert.equal(m.days.length,2);assert.equal(composeJournal(m).summary,input.summary);
 m.days[0].items[0].url='https://example.com/new';m.days[1].items.push({...newJournalStop(),title:'築日食堂',note:'午餐'});m.dirty=true;
 const result=composeJournal(m);const parsed=journalReadingSections(result.summary,result.places,true);
 assert.equal(parsed[0].items[0].url,'https://example.com/new');assert.equal(parsed[1].items[1].title,'築日食堂');assert.equal(nextJournalDay('2026-12-31'),'2027-01-01');
 m.days[0].items[0].url='javascript:alert(1)';assert.throws(()=>composeJournal(m),/網址/);
});
test('untouched manual entries preserve prose and extra places',()=>{
 const m=makeJournalComposer({entryDate:'2026-12-29',summary:'今天很開心\n沒有日期標題',places:['舊景點']});
 assert.deepEqual(composeJournal(m).places,['舊景點']);assert.equal(composeJournal(m).summary,m.originalSummary);
});
function harness(){
 const data=new Map(),scopes={value:'u:w',online:false},calls=[],db={getMetaPrefix:async p=>[...data.values()].filter(r=>r.key.startsWith(p)).map(r=>structuredClone(r)),get:async(_,k)=>data.has(k)?structuredClone(data.get(k)):null,compareJournalMeta:async(k,rev,next)=>{if((data.get(k)?.revision??null)!==rev)return false;if(next)data.set(k,structuredClone(next));else data.delete(k);return true;}};
 let fail=true;const binding={queueScope:async()=>scopes.value,listEntries:async()=>scopes.existing||[],createEntry:async(input,opts)=>{calls.push(['create',opts]);return {ok:true,targetId:'created'}},uploadPhoto:async(id,f,opts)=>{calls.push(['upload',id,f.name,opts]);if(f.name==='b.png'&&fail){fail=false;throw Error('network');}return {result:{status:'applied'}}}};
 const make=()=>createJournalOutbox({db:()=>db,binding,online:()=>scopes.online});
 return {make,scopes,calls,data};
}
const file=n=>new File(['fixture'],n,{type:'image/png',lastModified:Date.UTC(2026,11,29)});
test('offline originals survive reload and partial retry; stable per-photo operation IDs',async()=>{
 const {make,scopes,calls}=harness();const out=make();await out.enqueue({scope:'u:w',input,files:[file('a.png'),file('b.png')]});
 assert.equal((await out.flush()).pending,1);assert.equal(calls.length,0);
 scopes.online=true;const restarted=make();assert.equal((await restarted.flush()).pending,1);
 const row=(await restarted.list('u:w'))[0];assert.equal(row.photos.length,1);assert.equal(row.photos[0].name,'b.png');assert.equal(row.entryId,'created');
 assert.equal(await restarted.removeUnattempted('u:w',row.key),false);
 scopes.value='different:w';assert.equal((await restarted.flush()).pending,0);assert.equal(calls.length,3);
 scopes.value='u:w';assert.equal((await make().flush()).pending,0);
 assert.equal(calls.filter(x=>x[0]==='create').length,1);assert.equal(calls.filter(x=>x[2]==='a.png').length,1);
 const b=calls.filter(x=>x[2]==='b.png');assert.equal(b.length,2);assert.deepEqual(b[0][3],b[1][3]);
});
test('photo-only jobs removable before first network attempt and scoped',async()=>{
 const {make,scopes}=harness(),o=make();const row=await o.enqueue({scope:'u:w',entryId:'existing',files:[file('a.png')]});
 scopes.value='other:w';assert.equal(await o.removeUnattempted('u:w',row.key),false);await assert.rejects(o.enqueue({scope:'u:w',entryId:'existing',files:[file('a.png')]}));
 scopes.value='u:w';assert.equal(await o.removeUnattempted('u:w',row.key),true);
 assert.throws(()=>checkJournalPhotos(Array.from({length:21},(_,i)=>file(i+'.png'))),/20 張/);
});

test('an existing remote trip journal prevents a second offline-created entry',async()=>{
 const {make,scopes,calls}=harness(),o=make();
 await o.enqueue({scope:'u:w',input:{...input,tripRef:'trip1'},files:[file('a.png')]});
 scopes.existing=[{id:'already'}];scopes.online=true;
 assert.equal((await o.flush()).pending,1);assert.equal(calls.length,0);
 const rows=await o.list('u:w');assert.match(rows[0].lastError,/已有雲端日誌/);assert.equal(rows[0].photos.length,1);assert.equal(rows[0].attempted,false);
});
