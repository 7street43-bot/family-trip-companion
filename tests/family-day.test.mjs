import test from 'node:test';
import assert from 'node:assert/strict';
import {createTrip,withCandidates,moveStop} from '../public/itinerary-v2-core.mjs';
import {candidateFromEntity,candidateFromCustom} from '../public/itinerary-candidates-core.mjs';

test('family day retains the full address, notes and progress by stable stop ID after editing and reordering',()=>{
 const zoo=candidateFromEntity({id:'zoo',name:'木柵動物園',googlePlaceId:'test-zoo',address:'臺北市文山區新光路二段30號',county:'臺北市',district:'文山區'});
 const lunch=candidateFromCustom('園內午餐');
 const trip=withCandidates(createTrip({dayBackup:'雨天改室內'}),[zoo,lunch],[zoo.key,lunch.key]);
 const [first]=trip.stops;
 first.note='停車看園區指示';first.dayDone=true;
 const changed=moveStop(trip,0,1);
 assert.equal(changed.dayBackup,'雨天改室內');
 assert.equal(changed.stops[1].id,first.id);
 assert.equal(changed.stops[1].address,'臺北市文山區新光路二段30號');
 assert.equal(changed.stops[1].placeId,'test-zoo');
 assert.equal(changed.stops[1].note,'停車看園區指示');
 assert.equal(changed.stops[1].dayDone,true);
 assert.equal(changed.stops[0].dayDone,false);
});
