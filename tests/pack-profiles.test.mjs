import test from 'node:test';
import assert from 'node:assert/strict';
await import('../public/pack-profiles.js');
const P=globalThis.TwinPackProfiles;
const legacy=[{id:'original',label:'水壺',cat:'外出',order:1},{id:'tooth',label:'牙刷、牙膏',cat:'個人',order:2}];
test('legacy day is preserved and multi defaults use disjoint stable IDs with no duplicate extras',()=>{
 const multi=P.itemsFor(legacy,{},'multi');assert.deepEqual(P.itemsFor(legacy,{},'day'),legacy);
 assert.ok(multi.some(x=>x.label==='換洗衣物'));assert.equal(multi.filter(x=>x.label==='牙刷、牙膏').length,1);assert.ok(multi.every(x=>x.profileId==='multi'&&!legacy.some(y=>y.id===x.id)));
 assert.deepEqual(P.itemsFor(legacy,{},'multi'),multi);
 assert.deepEqual(P.itemsFor(legacy,{[P.metaKey('multi')]:{name:'多日遊'}},'multi'),[]);
});
test('trip picks appropriate list or explicit custom assignment and scopes stale check independently',()=>{
 const t={id:'t',date:'2030-01-01',endDate:'2030-01-02'};
 assert.equal(P.profileForTrip({},t),'multi');assert.equal(P.profileForTrip({}, {...t,endDate:t.date}),'day');
 const custom='pack-list-example';const conf={[P.metaKey(custom)]:{name:'露營'},[P.tripKey(t.id)]:custom};
 assert.equal(P.profileForTrip(conf,t),custom);
 const check=[{itemId:'original',checked:true}];
 assert.equal(P.progress(legacy,check,{packContextTripId:'old'},'day',t).stale,true);
 assert.equal(P.progress(legacy,check,{packContextTripId:'t'},'day',t).stale,false);
 assert.equal(P.progress(legacy,check,{},'multi',t).done,0);
 assert.equal(P.progress(legacy,check,{},'multi',t).stale,false);
});

test('new list settings are separate from legacy stores and per-item round trip',()=>{
 const item={id:'multi-x',profileId:'multi',label:'睡衣',cat:'住宿'},row={itemId:'multi-x',checked:true};
 const settings={[P.metaKey('multi')]:{name:'多日遊'},[P.itemKey(item.id)]:item,[P.checkKey(item.id)]:row};
 const restored=JSON.parse(JSON.stringify(settings));
 assert.deepEqual(P.mergeItems(legacy,restored),[...legacy,item]);
 assert.deepEqual(P.mergeChecks([],restored),[row]);
 assert.equal(P.progress(P.mergeItems(legacy,restored),P.mergeChecks([],restored),restored,'multi').done,1);
 assert.equal(P.progress(legacy,[],restored,'day').done,0);
});

test('all categories selectable, original labels retained and overnight available even when empty',()=>{
 const cats=P.categories([{cat:'露營用品'},{cat:'其他'},{cat:'露營用品'},{cat:'住宿與過夜'}],P.MULTI);
 assert.deepEqual(cats,['露營用品','其他','住宿與過夜','衛生','衣物','飲食']);
 assert.ok(P.categories([],P.MULTI).includes('住宿與過夜'));assert.ok(!P.categories([],P.DAY).includes('住宿與過夜'));
 assert.equal(P.itemCategory({cat:''}),'其他');assert.equal(P.itemCategory({}),'其他');
});
