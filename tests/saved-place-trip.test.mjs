import test from 'node:test';
import assert from 'node:assert/strict';
import {makeDay,makeStop,addSavedPlace,actualFromPlan,journalDraft,completePlan,projectFlex} from '../public/trip-flex-core.mjs';
test('saved attraction inserts into selected day and position, retains URL and untouched days',()=>{
 const plan=[makeDay('2030-12-29',[makeStop('飯店')]),makeDay('2030-12-30',[makeStop('好想兔'),makeStop('返程')])];
 const entity={id:'museum',name:'故宮南院',originalUrl:'https://example.com/museum',county:'嘉義'};
 const opts={dayId:plan[1].id,beforeId:plan[1].stops[0].id,time:'早餐後',alternative:true};
 const r=addSavedPlace(plan,null,entity,opts);
 assert.deepEqual(r.plan[0],plan[0]);assert.equal(plan[1].stops.length,2);
 assert.equal(r.plan[1].stops[0].title,'故宮南院');assert.equal(r.stop.url,entity.originalUrl);assert.equal(r.stop.alternative,true);
 assert.throws(()=>addSavedPlace(r.plan,null,entity,opts),/已在這一天/);
 const projected=projectFlex({title:'嘉義'},r.plan);
 assert.equal(projected.flex.planDays[1].stops[0].id,r.stop.id);assert.ok(!projected.stops.some(x=>x.title==='故宮南院'));
});
test('existing progress stays unchanged, new stop pending and actual journal retains link',()=>{
 const plan=[makeDay('2030-12-30',[makeStop('早餐'),makeStop('好想兔')])],actual=actualFromPlan(plan);
 actual[0].stops[0].status='done';actual[0].stops[1].status='skipped';
 const r=addSavedPlace(plan,actual,{id:'museum',name:'故宮南院',placeWebsiteUrl:'https://example.com/museum'},{dayId:plan[0].id,beforeId:plan[0].stops[1].id});
 assert.equal(r.actual[0].stops[0].status,'done');assert.equal(r.actual[0].stops[2].status,'skipped');assert.equal(r.actual[0].stops[1].status,'pending');assert.equal(actual[0].stops.length,2);
 assert.match(journalDraft({title:'嘉義'},completePlan(r.actual)).summary,/故宮南院｜介紹：https:\/\/example.com\/museum/);
});
