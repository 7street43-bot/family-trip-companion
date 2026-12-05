import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveVisitEvidence} from '../netlify/shared/places-visit-hours.mjs';
import {visitStatus,stopForStorage} from '../public/mobile-simple-plan.mjs';
import fn,{__test} from '../netlify/functions/itinerary-candidates.mjs';

const now=new Date('2026-12-05T07:00:00Z');
const point=(day,hour,minute,weekday)=>({date:{year:2026,month:12,day},hour,minute,day:weekday});
const period=(open,close)=>({open,close});
const place=(periods,extra={})=>({utcOffsetMinutes:480,currentOpeningHours:{openNow:true,periods},...extra});

test('Taiwan dated periods preserve lunch, overnight overlap and split schedules',()=>{
 const data=place([period(point(5,23,0,6),point(6,1,0,0)),period(point(6,11,undefined,0),point(6,14,undefined,0)),period(point(6,17,0,0),point(6,21,0,0))]);
 const got=deriveVisitEvidence(data,'2026-12-06',{now});
 assert.deepEqual(got,[{date:'2026-12-06',source:'provider',windows:[{from:'00:00',to:'01:00'},{from:'11:00',to:'14:00'},{from:'17:00',to:'21:00'}]}]);
 assert.equal(visitStatus({visitEvidence:got},'2026-12-06','12:00'),'open');
 assert.equal(visitStatus({visitEvidence:got},'2026-12-06','15:00'),'closed');
});
test('missing, undated, invalid or out-of-horizon is unknown, not an assumed open or closed',()=>{
 for(const [data,date] of [[place(undefined),'2026-12-06'],[place([{open:{day:0,hour:9},close:{day:0,hour:18}}]),'2026-12-06'],[place([]),'2026-12-12'],[place([]),'2026-12-04'],[place([],{utcOffsetMinutes:420}),'2026-12-06'],[place([]),'2026-02-30']]){
  assert.deepEqual(deriveVisitEvidence(data,date,{now}),[]);
 }
});
test('a confirmed covered day with no windows is closed, and local Taiwan date controls boundary',()=>{
 const afterMidnightTW=new Date('2026-12-05T16:05:00Z');
 assert.deepEqual(deriveVisitEvidence(place([]),'2026-12-05',{now:afterMidnightTW}),[]);
 assert.deepEqual(deriveVisitEvidence(place([]),'2026-12-06',{now:afterMidnightTW}),[{date:'2026-12-06',source:'provider',closed:true}]);
});
test('official source is venue-specific and overrides absent Google hours outside seven days',()=>{
 const g={title:'貓空纜車動物園站',address:'116 臺北市文山區新光路二段8號'};
 assert.equal(deriveVisitEvidence(g,'2027-01-10',{now})[0].windows[0].to,'22:00');
 assert.equal(deriveVisitEvidence(g,'2027-01-11',{now})[0].closed,true);
 assert.deepEqual(deriveVisitEvidence({...g,address:'臺北市文山區新光路二段30號'},'2027-01-11',{now}),[]);
});
test('provider business status and hours stay out of the saved/synced trip',()=>{
 const stop={id:'s',title:'餐廳',businessStatus:'OPERATIONAL',visitEvidence:[{date:'2026-12-06',source:'provider',closed:true},{date:'2026-12-07',source:'official',closed:true}]};
 assert.deepEqual(stopForStorage(stop),{id:'s',title:'餐廳',visitEvidence:[{date:'2026-12-07',source:'official',closed:true}]});
});
test('dated plan has fixed request budget and plausible Taiwan map radius',()=>{
 const q=__test.buildQueryPlan({anchor:'臺北市立動物園',date:'2026-12-06',anchorLatitude:24.99,anchorLongitude:121.58,anchorPlaceId:'place-id-test',duration:'half'});
 assert.equal(q.queries.length,2);
 assert.equal(q.input.date,'2026-12-06');
 assert.deepEqual(q.input.anchorPoint,{latitude:24.99,longitude:121.58});
 assert.equal(q.input.anchorPlaceId,'place-id-test');
});
test('real HTTP function adapter uses dated Google fields, keeps surviving results and matches only the exact anchor ID',async()=>{
 const oldFetch=globalThis.fetch,oldKey=process.env.GOOGLE_PLACES_API_KEY;
 process.env.GOOGLE_PLACES_API_KEY='synthetic-key';
 const calls=[];
 try{
  globalThis.fetch=async (url,opts)=>{
   const input=JSON.parse(opts.body);
   calls.push({url,input,mask:opts.headers['X-Goog-FieldMask']});
   if(input.textQuery.includes('附近'))return new Response('{ }',{status:503});
   return Response.json({places:[{id:'fixture-gondola-id',displayName:{text:'貓空纜車動物園站'},formattedAddress:'臺北市文山區新光路二段8號',location:{latitude:24.99,longitude:121.58},businessStatus:'OPERATIONAL'}]});
  };
  const req=new Request('https://fixture.test/api/itinerary-candidates',{method:'POST',body:JSON.stringify({date:'2027-01-11',anchor:'貓空纜車動物園站',anchorLatitude:24.99,anchorLongitude:121.58,anchorPlaceId:'fixture-gondola-id',duration:'half'}),headers:{'content-type':'application/json'}});
  const response=await fn(req);assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');
  const result=await response.json();assert.equal(result.anchor.placeId,'fixture-gondola-id');assert.equal(result.partial,true);
  assert.equal(result.candidates[0].visitEvidence[0].closed,true);
  assert.equal(calls.length,2);
  assert(calls.every(c=>c.url.startsWith('https://places.googleapis.com/')&&c.mask.includes('places.currentOpeningHours')&&c.mask.includes('places.utcOffsetMinutes')&&c.input.locationBias.circle.radius===5000));
 }finally{globalThis.fetch=oldFetch;if(oldKey===undefined)delete process.env.GOOGLE_PLACES_API_KEY;else process.env.GOOGLE_PLACES_API_KEY=oldKey;}
});
