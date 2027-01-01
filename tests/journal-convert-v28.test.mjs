import assert from 'node:assert/strict';
import {test} from 'node:test';
import {makeDay,makeStop,actualFromPlan,journalDraftForReview} from '../public/trip-flex-core.mjs';
import {makeJournalComposer,composeJournal} from '../public/journal-compose-core.mjs';
const trip={id:'fixture',title:'嘉義二日'};
const days=()=>[makeDay('2026-12-29',[makeStop('樂園',{time:'14:30',url:'https://example.com/park'}),makeStop('飯店'),makeStop('備選',{alternative:true})]),makeDay('2026-12-30',[makeStop('早餐'),makeStop('好想兔')]),makeDay('2026-12-31',[makeStop('未來站點')])];
test('past plan imports editable stops; future, unused alternatives excluded; source unchanged',()=>{
 const plan=days(),baseline=JSON.stringify(plan);const draft=journalDraftForReview(trip,plan,null,'2026-12-30');
 assert.equal(draft.requiresReview,true);assert.equal(draft.tripRef,'fixture');assert.deepEqual(draft.places,['樂園','飯店','早餐','好想兔']);
 assert.match(draft.summary,/https:\/\/example.com\/park/);assert.equal(JSON.stringify(plan),baseline);
 assert.equal(journalDraftForReview(trip,plan,null,'2026-12-28'),null);
 const model=makeJournalComposer(draft);model.days[0].items.splice(0,1);model.days[0].items.push({kind:'stop',title:'故宮南院兒童創藝中心',time:'15:30',url:'https://example.com/museum',note:'孩子玩得很開心'});model.days[1].items.push({kind:'note',text:'幸福的回憶'});model.dirty=true;
 const v=composeJournal(model);assert.doesNotMatch(v.summary,/樂園/);assert.match(v.summary,/故宮南院兒童創藝中心[\s\S]*孩子玩得很開心[\s\S]*幸福的回憶/);assert.ok(v.places.includes('故宮南院兒童創藝中心'));assert.equal(JSON.stringify(plan),baseline);
});
test('actual takes priority, includes elapsed unmarked for review, keeps completed and skips explicit cancellations',()=>{
 const plan=days(),actual=actualFromPlan(plan);actual[0].stops[0].status='skipped';actual[0].stops.splice(1,0,makeStop('臨時景點',{status:'done'}));actual[1].stops[0].status='done';
 const before=JSON.stringify(actual);const draft=journalDraftForReview(trip,plan,actual,'2026-12-30');
 assert.deepEqual(draft.places,['臨時景點','飯店','早餐','好想兔']);assert.equal(draft.unconfirmed,2);assert.equal(JSON.stringify(actual),before);
});
