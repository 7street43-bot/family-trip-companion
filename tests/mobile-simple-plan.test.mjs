import test from 'node:test';
import assert from 'node:assert/strict';
import { nearbyKm,makeSimpleDraft,makeSimpleSchedule,minutesLabel,visitStatus } from '../public/mobile-simple-plan.mjs';
import { candidateFromExternal,candidateFromStop,mergeCandidatePool } from '../public/itinerary-candidates-core.mjs';
import { createTrip,stopFromCandidate } from '../public/itinerary-v2-core.mjs';
const sunday='2027-01-10',monday='2027-01-11';
const hours=(date,from='09:00',to='17:00')=>({date,source:'official',windows:[{from,to}]});
const holiday=date=>({date,source:'official',closed:true});
const zoo={key:'zoo',title:'臺北市立動物園',placeId:'z1',entityType:'attraction',latitude:24.998,longitude:121.58};
const restaurant={key:'meal',title:'百味屋（河馬廣場）',entityType:'restaurant',latitude:24.997,longitude:121.584,visitEvidence:[hours(sunday,'11:00','14:00'),hours(monday,'11:00','14:00')]};
const gondola={key:'gondola',title:'貓空纜車動物園站',entityType:'attraction',latitude:24.9968,longitude:121.5764,visitEvidence:[hours(sunday,'09:00','22:00'),holiday(monday)]};
const unknown={key:'park',title:'未驗證的公園',entityType:'attraction',latitude:24.999,longitude:121.579,openNow:true};
const plan=(date,opts={})=>makeSimpleDraft({anchor:zoo,candidates:[restaurant,gondola,unknown],duration:'day',date,...opts});
test('1/10 verified gondola included with unsaved anchor, lunch and rest',()=>{
 const p=plan(sunday);
 assert.deepEqual(p.rows.map(x=>x.candidate?.key??x.role),['zoo','meal','午睡／休息','gondola']);
 assert.deepEqual(p.rows.map(x=>x.time),['09:30','12:00','13:15','14:30']);
 assert.deepEqual(p.pending.map(x=>x.candidate.key),['park']);
});
test('official 1/11 gondola maintenance is excluded, unverified park stays separate',()=>{
 const p=plan(monday);
 assert.deepEqual(p.rows.map(x=>x.candidate?.key??x.role),['zoo','meal','午睡／休息']);
 assert.deepEqual(p.pending.map(x=>x.candidate.key),['park']);
 assert.deepEqual(p.closed.map(x=>x.candidate.key),['gondola']);
});
test('no date evidence cannot inherit hours or openNow from another day',()=>{
 const p=plan('2027-01-12');
 assert.equal(visitStatus(unknown,sunday,'14:30'),'unknown');
 assert.ok(p.pending.some(x=>x.candidate.key==='gondola'));
 assert.deepEqual(p.rows.map(x=>x.candidate?.key??x.role),['zoo','午餐','午睡／休息']);
});
test('a restaurant outside published hours does not become a lunch stop',()=>{
 const p=plan(monday,{candidates:[{...restaurant,visitEvidence:[hours(monday,'15:00','20:00')]}]});
 assert.equal(p.rows[1].candidate,null);
 assert.equal(p.closed[0].candidate.key,'meal');
});
test('explicit selected anchor remains visible but cannot drive suggestions on closure',()=>{
 const p=plan(monday,{anchor:gondola});
 assert.equal(p.anchorStatus,'closed');
 assert.deepEqual(p.rows.map(x=>x.candidate?.key),['gondola']);
});
test('verified hours survive external adapter, pool, stop and reload; date change rechecks',()=>{
 const c=candidateFromExternal({...gondola,placeId:'fixture-gondola'});
 const stop=stopFromCandidate(mergeCandidatePool([c])[0]);
 assert.equal(visitStatus(candidateFromStop(createTrip({date:monday,stops:[stop]}).stops[0]),monday,'14:30'),'closed');
 assert.equal(visitStatus(stop,sunday,'14:30'),'open');
 assert.equal(visitStatus(stop,sunday,'22:00'),'closed');
});
test('invalid dates and ambiguous evidence do not count as open',()=>{
 assert.equal(visitStatus(gondola,'2027-02-30','14:30'),'unknown');
 assert.equal(visitStatus({...gondola,visitEvidence:[hours(sunday),hours(sunday,'16:00','22:00')]},sunday,'14:30'),'unknown');
});
test('known closure beats conflicting published hours',()=>assert.equal(visitStatus({...gondola,visitEvidence:[hours(monday),holiday(monday)]},monday,'14:30'),'closed'));
test('distant, duplicate and locations without coords are not passed as nearby',()=>{
 const p=plan(sunday,{candidates:[{...gondola,key:'distant',latitude:24},{...gondola,key:'duplicate',placeId:zoo.placeId},{...gondola,key:'no-geo',latitude:null}]});
 assert.deepEqual(p.rows.map(x=>x.candidate?.key??x.role),['zoo','午餐','午睡／休息']);
 assert.equal(nearbyKm({},zoo),Infinity);
});
test('half-day skips afternoon, and skips lunch when departing later',()=>{
 const input={anchor:zoo,candidates:[restaurant,gondola],date:sunday};
 assert.deepEqual(makeSimpleSchedule(input).map(x=>x.candidate?.key),['zoo','meal']);
 assert.deepEqual(makeSimpleSchedule({...input,departureTime:'14:00'}).map(x=>x.candidate?.key),['zoo']);
});
test('hotel is retained, scheduled after lunch; late time clamps safely',()=>{
 const hotel={...zoo,key:'hotel',title:'住宿',entityType:'hotel'};
 const p=plan(sunday,{anchor:hotel});
 assert.equal(p.rows.at(-1).candidate,hotel);
 assert.equal(p.rows.at(-1).time,'16:00');
 assert.equal(minutesLabel(1440),'23:59');
});
