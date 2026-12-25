import test from 'node:test';
import assert from 'node:assert/strict';
import {parseFlexText,validateDays,projectFlex,actualFromPlan,completePlan,journalDraft,safeLink} from '../public/trip-flex-core.mjs';
import {createTrip,splitTrips} from '../public/itinerary-v2-core.mjs';
const text='1200 接小孩-->買午餐-->1430 萌寵樂園(車程約2小時22分)：https://example.com/park\n1600 入住飯店\n晚餐：餐館 https://example.com/meal\n晚餐後：1、夜景。2、夜市。3、遊戲室。\n第二日\n早餐後 測試兒童樂園\n午餐：測試午餐餐廳 https://example.com/food (可吃烏龍麵) 或樂園餐廳\n午後最晚玩到1600要返程。1830前到家\n備選：測試點心商店 https://example.com/shop';
test('paste real-world itinerary with times, days, travel notes and independently selectable alternatives',()=>{
 const days=parseFlexText(text,'2030-06-15');
 assert.deepEqual(days.map(d=>d.date),['2030-06-15','2030-06-16']);
 assert.equal(days[0].stops[0].time,'12:00');
 assert.equal(days[0].stops[2].title,'萌寵樂園');
 assert.match(days[0].stops[2].note,/2小時22分/);
 assert.equal(days[0].stops[2].url,'https://example.com/park');
 assert.equal(days[0].stops.filter(s=>s.alternative).length,3);
 assert.equal(days[1].stops.find(s=>s.title==='樂園餐廳').alternative,true);
 assert.equal(days[1].stops.find(s=>s.title==='返程').time,'最晚 16:00');
 assert.equal(days[1].stops.find(s=>s.title==='到家').time,'18:30 前');
 assert.ok(validateDays(days));
});
test('plan remains unchanged when actual travel changes; journal has only confirmed places and day headings',()=>{
 const plan=parseFlexText(text,'2030-06-15'), raw=JSON.stringify(plan);
 const actual=actualFromPlan(plan);
 actual[0].stops[0].status='skipped';
 actual[0].stops[2].status='done';actual[0].stops[2].title='臨時改去公園';
 const done=completePlan(actual);
 const trip=projectFlex(createTrip({title:'家庭出遊',date:'2030-06-15'}),plan,done);
 assert.equal(JSON.stringify(trip.flex.planDays),raw);
 assert.equal(trip.endDate,'2030-06-16');
 assert.equal(splitTrips([trip],'2030-06-16').upcoming.length,1);
 const j=journalDraft(trip,done);
 assert.equal(j.tripRef,trip.id);
 assert.match(j.summary,/2030-06-15[\s\S]*臨時改去公園[\s\S]*2030-06-16/);
 assert.ok(!j.places.includes('接小孩')&&!j.places.includes('夜市。')&&!j.places.includes('測試點心商店'));
 assert.equal(journalDraft(trip,actualFromPlan(plan)),null);
});
test('unsafe URLs and invalid date fail validation, legacy record unaffected',()=>{
 assert.equal(safeLink('javascript:alert(1)'),'');
 assert.equal(validateDays([{date:'2026-02-30',stops:[{title:'x',url:''}]}]),false);
 const old=createTrip({date:'2030-06-15',title:'普通行程'});
 assert.equal(old.flex,undefined);
 assert.equal(splitTrips([old],'2030-06-16').past.length,1);
});
test('journal copies only actual visited introductions while plan and skipped inputs remain unchanged',()=>{
 const plan=parseFlexText('12:00 動物園 https://example.test/park\n14:00 飯店 https://example.test/hotel\n備選：其他 https://example.test/other','2030-06-15');
 const actual=actualFromPlan(plan);actual[0].stops[0].status='skipped';actual[0].stops[1].status='done';
 const draft=journalDraft({id:'test',title:'test'},actual);
 assert.match(draft.summary,/飯店｜介紹：https:\/\/example.test\/hotel/);
 assert.doesNotMatch(draft.summary,/example.test\/park|example.test\/other/);
 assert.equal(plan[0].stops[0].status,'pending');
});

test('single-day LINE paste parses four stops and exact link/booking note',()=>{
 const days=parseFlexText('早餐後出發，預計1000\n1130測試動物園 (車程1h30min)\n午餐：測試午餐餐廳：https://example.test/lunch  提前訂位\n1730 測試晚餐 Brasserie (https://example.test/dinner/)','2030-01-27');
 assert.equal(days.length,1);const stops=days[0].stops;
 assert.deepEqual(stops.map(s=>[s.title,s.time]),[['出發','10:00'],['測試動物園','11:30'],['測試午餐餐廳','午餐'],['測試晚餐 Brasserie','17:30']]);
 assert.equal(stops[0].note,'早餐後');assert.match(stops[1].note,/1h30min/);
 assert.equal(stops[2].url,'https://example.test/lunch');assert.match(stops[2].note,/提前訂位/);
 assert.equal(stops[3].url,'https://example.test/dinner/');
 assert.ok(validateDays(days));
});
test('zero-stop legacy note conversion prepares the existing ID and original notes without writing',async()=>{
 const {legacyNotesFlex}=await import('../public/trip-flex-ui.mjs');
 const legacy={id:'trip-fixture',title:'舊行程',date:'2030-01-27',startTime:'10:00',mode:'day',notes:'1000 出發\n1130 動物園',stops:[],createdAt:'2029-01-01T00:00:00Z',updatedAt:'2029-01-02T00:00:00Z',participants:['fixture']};
 const draft=legacyNotesFlex(legacy);
 assert.equal(draft.base,legacy.updatedAt);
 assert.equal(draft.text,legacy.notes);
 assert.throws(()=>legacyNotesFlex({...legacy,stops:[{id:'old'}]}));
 assert.throws(()=>legacyNotesFlex({...legacy,notes:''}));
 assert.equal(draft.trip.id,legacy.id);
 assert.equal(draft.start,legacy.date);
 assert.deepEqual(draft.trip.participants,legacy.participants);
 assert.equal(legacy.stops.length,0);
});

test('untouched outing preview follows revised plan without overwriting real progress', async()=>{
 const {makeDay,makeStop,copy,refreshUntouchedActual,outingStatus}=await import('../public/trip-flex-core.mjs');
 const old=[makeDay('2030-01-01',[makeStop('早餐'),makeStop('舊景點')]),makeDay('2030-01-02',[makeStop('飯店')])];
 const newer=copy(old);newer[0].stops[1].title='新景點';newer[0].stops.push(makeStop('新備案',{alternative:true}));
 const originalActual=actualFromPlan(old);
 const refreshed=refreshUntouchedActual(old,newer,originalActual);
 assert.equal(refreshed[0].stops[1].title,'新景點');assert.equal(refreshed[0].stops.length,3);
 const progress=actualFromPlan(old);progress[0].stops[0].status='done';
 assert.deepEqual(refreshUntouchedActual(old,newer,progress),progress);
 const manuallyChanged=actualFromPlan(old);manuallyChanged[0].stops[1].title='臨時改站';
 assert.deepEqual(refreshUntouchedActual(old,newer,manuallyChanged),manuallyChanged);
 assert.equal(outingStatus(progress,'2030-01-01').current.title,'舊景點');assert.equal(outingStatus(progress,'2030-01-02').current.title,'飯店');
 assert.equal(outingStatus(refreshed,'2030-01-01').total,2);
});
