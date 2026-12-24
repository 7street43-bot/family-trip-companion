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
