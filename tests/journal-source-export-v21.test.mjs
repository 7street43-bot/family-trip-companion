import test from 'node:test';
import assert from 'node:assert/strict';
import {SourceZip,sourceRange,sourceFolder,photoFormat,buildSourceArchive} from '../public/journal-source-export.mjs';
const png=Uint8Array.from([137,80,78,71,13,10,26,10,17,99,13,42]);
const heic=Uint8Array.from([0,0,0,24,102,116,121,112,104,101,105,99,0,0,0,0,109,105,102,49,104,101,105,99]);
const a={id:'a',date:'2027-01-03',title:'../../旅行：甲',note:'2027-01-03\n10:00｜公園\n不改原文字。\n\n2027-01-04\n11:00｜飯店',places:['公園','飯店'],tripRef:'trip1',participants:['孩子'],raw:{title:'原始標題',tags:['行程日誌','@place:公園']},photos:[{id:'p1',caption:'第一張',width:10,height:20,path:'secret/signed'},{id:'p2',caption:'第二張',width:null,height:null,path:'secret/2'}]};
const b={id:'b',date:'2027-04-10',title:'第二趟',note:'原文保留',places:[],photos:[]};
const rawMedia=[{id:'p1',mime_type:'image/png',taken_at:'2027-01-03T17:30:00Z',created_at:'2027-01-05T01:00:00Z'},{id:'p2',mime_type:'image/heic'}];
test('range boundaries, invalid, and safe unique trip folder',()=>{
 assert.deepEqual(sourceRange(2027),{year:2027,from:'2027-01-01',to:'2027-12-31'});
 assert.deepEqual(sourceRange(2027,'2027-04-01','2027-04-30'),{year:2027,from:'2027-04-01',to:'2027-04-30'});
 for(const x of [[2027,'2027-02-30'],[2027,'2026-12-30'],[2027,'2027-05-01','2027-04-30']])assert.throws(()=>sourceRange(...x),/source_range/);
 assert(!sourceFolder(a,0).split('/').includes('..'));assert.notEqual(sourceFolder(a,0),sourceFolder(a,1));
});
test('raw archive keeps every photo including HEIC, text, day/missing dates',async()=>{
 const before=JSON.stringify([a,b,rawMedia]);
 const x=await buildSourceArchive({range:sourceRange(2027),entries:[a,b],media:rawMedia,readPhoto:async p=>new Blob([p.id==='p1'?png:heic])});
 assert.equal(x.manifest.journals.length,2);assert.equal(x.manifest.photo_count,2);
 const [j]=x.manifest.journals;assert.equal(j.summary,a.note);assert.equal(j.title,'原始標題');assert.equal(j.photos[0].taken_date,'2027-01-04');assert.equal(j.photos[1].taken_date,null);
 assert.equal(j.photos[1].mime_type,'image/heic');assert.match(j.photos[1].file,/\.heic$/);assert.equal(j.sections.length,2);
 assert.equal(JSON.stringify([a,b,rawMedia]),before);assert(!JSON.stringify(x.manifest).includes('secret/'));
 // Independently read local file headers; stored member bytes must be exact.
 const raw=new Uint8Array(await x.zip.arrayBuffer()),v=new DataView(raw.buffer),files=new Map(),dec=new TextDecoder();let at=0;
 while(v.getUint32(at,true)===0x04034b50){const flags=v.getUint16(at+6,true),length=v.getUint32(at+18,true),names=v.getUint16(at+26,true),extra=v.getUint16(at+28,true),n=dec.decode(raw.slice(at+30,at+30+names));assert.equal(flags,0x800);assert.equal(v.getUint16(at+8,true),0);const pos=at+30+names+extra;files.set(n,raw.slice(pos,pos+length));at=pos+length;}
 assert.deepEqual(files.get(j.photos[0].file),png);assert.deepEqual(files.get(j.photos[1].file),heic);
 assert.equal(JSON.parse(dec.decode(files.get('資料索引.json'))).photo_count,2);assert.match(dec.decode(files.get('旅遊日誌總表.md')),/原文保留/);assert.match(dec.decode(files.get('使用說明.md')),/不會自動上傳/);
 assert.equal(v.getUint32(at,true),0x02014b50);assert.equal(v.getUint32(raw.length-22,true),0x06054b50);assert.equal(v.getUint16(raw.length-12,true),files.size);
});
test('no partial result when file fails, empty, oversized, cancelled, or invalid type',async()=>{
 await assert.rejects(()=>buildSourceArchive({range:sourceRange(2027),entries:[],media:rawMedia,readPhoto:async()=>new Blob([png])}),/source_empty/);
 await assert.rejects(()=>buildSourceArchive({range:sourceRange(2027),entries:[a],media:rawMedia,readPhoto:async p=>{if(p.id==='p2')throw Error('source_photo');return new Blob([png]);}}),/source_photo/);
 await assert.rejects(()=>buildSourceArchive({range:sourceRange(2027),entries:[a],media:rawMedia,readPhoto:async()=>new Blob([png]),limit:35}),/source_limit/);
 await assert.rejects(()=>photoFormat(new Blob(['<html>not a photo</html>']), 'image/jpeg'),/source_photo/);
 const z=new SourceZip(1000);await assert.rejects(()=>z.add('../escape',new Blob(['x'])),/source_path/);await z.add('safe.txt','first');await assert.rejects(()=>z.add('safe.txt','second'),/source_path/);await assert.rejects(()=>z.add('safe2.txt','second',()=>{throw Error('cancelled')}),/cancelled/);
});
