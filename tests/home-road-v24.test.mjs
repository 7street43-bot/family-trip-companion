import test from 'node:test';
import assert from 'node:assert/strict';
import {buildAnchorPlan,fetchRoadEstimates,routeNode} from '../public/anchor-plan-v23.mjs';
const home={kind:'home',address:'測試住家地址',latitude:24.81,longitude:121.01,placeId:'test-home'};
const venue={id:'a',name:'模擬景點',entityType:'attraction',county:'嘉義縣',address:'嘉義縣模擬地址',latitude:23.46,longitude:120.29,toddlerFit:'good',visitDuration:'1-2h'};
const options={date:'2027-01-09',days:1,departure:'09:00',returnTime:'18:30',ageMonths:30,origin:'新竹市',originLocation:home,anchors:[{id:'a'}]};
test('home is actual origin, not city, and never leaked into shareable departure stop',()=>{
 const r=buildAnchorPlan([venue],options);
 assert.equal(r.origin.address,home.address);assert.equal(r.origin.latitude,home.latitude);
 assert.equal(r.plan[0].stops[0].title,'從家出發');
 assert(!JSON.stringify(r.plan).includes(home.address));
 assert.equal(r.routeDays[0].origin.id,'__anchor_origin__');
 const city=buildAnchorPlan([venue],{...options,originLocation:null});
 assert.equal(city.origin.source,'city-center');
});
test('existing route service uses selected places and saved address only, validates current ordered legs, and recalculates schedule',async()=>{
 const r=buildAnchorPlan([venue],options);
 let n=0;
 const road=await fetchRoadEstimates(r,async(url,req)=>{
  ++n;assert.equal(url,'/api/itinerary-route-matrix');const q=JSON.parse(req.body);
  assert.equal(q.origin.placeId,home.placeId);assert.equal(q.origin.address,home.address);
  assert.equal(q.destination.address,home.address);assert.equal(q.stops.length,1);
  return {ok:true,json:async()=>({provider:'google-routes',routingPreference:'TRAFFIC_UNAWARE',current:{legs:[{fromKey:'origin',toKey:'a',durationSeconds:3600,distanceMeters:86000},{fromKey:'a',toKey:'origin',durationSeconds:3900,distanceMeters:87000}]}})};
 });
 assert.equal(n,1);assert.equal(road.issues.length,0);
 const plan=buildAnchorPlan([venue],{...options,roadLegs:road.roadLegs,fixedDays:r.routeDays.map(d=>d.stops.map(e=>e.id))});
 assert.equal(plan.plan[0].stops.find(s=>s.entityId==='a').time,'10:00');
 assert.equal(plan.plan[0].stops.find(s=>s.title==='返程').time,'17:25');
 assert.equal(plan.roadDisplay[0].minutes,60);
 assert.equal(plan.roadDisplay[1].minutes,65);
 assert(!JSON.stringify(plan.plan).includes('86 km'));
 assert(!JSON.stringify(plan.plan).includes(home.address));
});
test('unknown location stays unknown; valid saved address without coordinates is routable; provider failure not false Google success',async()=>{
 assert.equal(routeNode({name:'未知'},'x'),null);
 assert.equal(routeNode({address:'新竹市某地址'},'x').address,'新竹市某地址');
 const result=buildAnchorPlan([venue],options);
 const road=await fetchRoadEstimates(result,async()=>({ok:false,status:503}));
 assert.equal(Object.keys(road.roadLegs).length,0);assert(road.issues.length>0);
 const bad=await fetchRoadEstimates(result,async()=>({ok:true,json:async()=>({provider:'google-routes',routingPreference:'TRAFFIC_UNAWARE',current:{legs:[{fromKey:'wrong',toKey:'a',durationSeconds:1,distanceMeters:3},{fromKey:'a',toKey:'destination',durationSeconds:2,distanceMeters:4}]}})}));
 assert.equal(Object.keys(bad.roadLegs).length,0);
});
