import test from 'node:test';import assert from 'node:assert/strict';
import {journalReadingSections} from '../public/journal-reader-core.mjs';
test('converts actual dated itinerary to ordered timeline, preserving notes and time-free stops',()=>{
 const s='2026-12-29\n12:00｜動物園｜車程 2 小時\n飯店\n\n2026-12-30\n早餐後｜樂園\n很開心！';
 assert.deepEqual(journalReadingSections(s,['動物園','飯店','樂園'],true),[
 {date:'2026-12-29',items:[{kind:'stop',title:'動物園',time:'12:00',note:'車程 2 小時'},{kind:'stop',title:'飯店',time:'',note:''}]},
 {date:'2026-12-30',items:[{kind:'stop',title:'樂園',time:'早餐後',note:''},{kind:'note',text:'很開心！'}]}]);
});
test('legacy and edited free text never gets fabricated as a place',()=>{
 const s='2026-12-29\n不是去過的地方｜心得\n第二行';
 assert.equal(journalReadingSections(s,['別處'],true)[0].items[0].text,'不是去過的地方｜心得\n第二行');
 assert.equal(journalReadingSections(s,['別處'],false)[0].items[0].text,s);
 assert.equal(journalReadingSections('2026-02-31\n自由文字',[],true)[0].date,null);
});
import {journalStopLine,journalIntroUrl,journalEntityIntro} from '../public/journal-reader-core.mjs';
test('copies an exact valid introduction into the named stop even with multiline notes and title separators',()=>{
 const url='https://example.test/park?ref=a&b=2';
 const summary='2030-06-15\n'+journalStopLine({time:'14:30',title:'樂園｜南區',note:'車程2小時\n帶襪子',url});
 const [stop,note]=journalReadingSections(summary,['樂園｜南區'],true)[0].items;
 assert.deepEqual(stop,{kind:'stop',title:'樂園｜南區',time:'14:30',note:'車程2小時',url});
 assert.equal(note.text,'帶襪子');
});
test('no introduced link if absent, unsafe, or contains credentials; existing free text preserved',()=>{
 for(const url of ['javascript:alert(1)','data:text/html,hi','https://user:pass@example.com/'])assert.equal(journalIntroUrl(url),'');
 assert.equal(journalStopLine({title:'景點',url:'javascript:alert(1)'}),'景點');
 const invalid=journalReadingSections('2030-06-15\n景點｜介紹：javascript:alert(1)',['景點'],true)[0].items[0];
 assert.equal(invalid.url,undefined);assert.equal(invalid.note,'介紹：javascript:alert(1)');
 assert.equal(journalEntityIntro({originalUrl:'',sourceUrls:['https://example.test/intro']}),'https://example.test/intro');
 assert.equal(journalEntityIntro({googleMapsUrl:'https://maps.example.test/'}),'');
});
