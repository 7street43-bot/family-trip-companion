import {test} from 'node:test';import assert from 'node:assert/strict';
import {layoutCardPages,wrapCardText} from '../public/trip-share-card.mjs';
const ctx={font:'',measureText:t=>({width:Array.from(t).length*30})};
const stop=(title,opts={})=>({title,time:'12:00',...opts});
const day=(i,stops)=>({date:'2026-12-'+(20+i),stops});
test('two normal days on one card, alternatives and notes preserved in order',()=>{
 const days=[day(1,[stop('飯店'),stop('晚餐',{alternative:true,note:'用餐備案'})]),day(2,[stop('樂園'),stop('返程')])];
 const snapshot=JSON.stringify(days);const {pages}=layoutCardPages(ctx,'嘉義兩天一夜',days);assert.equal(pages.length,1);assert.equal(pages[0].sections.length,2);assert.equal(pages[0].sections[0].rows[1].alternative,true);assert.deepEqual(pages[0].sections[0].rows[1].notes,['用餐備案']);assert.equal(JSON.stringify(days),snapshot);
});
test('five dates separate into readable cards, no lost stops',()=>{
 const days=Array.from({length:5},(_,i)=>day(i,[stop('景點'+i)]));const {pages}=layoutCardPages(ctx,'五天四夜',days);assert.deepEqual(pages.map(p=>p.sections.length),[2,2,1]);assert.deepEqual(pages.flatMap(p=>p.sections.flatMap(s=>s.rows.flatMap(r=>r.names))),['景點0','景點1','景點2','景點3','景點4']);
});
test('dense day continues rather than cuts or shrinks rows',()=>{
 const days=[day(1,Array.from({length:75},(_,i)=>stop('站點'+i)))];const {pages,header,footer}=layoutCardPages(ctx,'長行程',days);assert.ok(pages.length>2);assert.ok(pages.every(p=>p.height+header+footer<=2200));assert.equal(pages.flatMap(p=>p.sections.flatMap(s=>s.rows)).length,75);assert.ok(pages[1].sections[0].continued);
});
test('wrap preserves unicode and explicit newlines',()=>{assert.deepEqual(wrapCardText(ctx,'甲乙丙\n丁',60),['甲乙','丙','丁']);});
