// Personal annual material export: create a UTF-8, store-only ZIP in this
// device. No upload, no photo decode/resample, no external dependencies.
import {journalReadingSections} from './journal-reader-core.mjs';
const enc=new TextEncoder(), txt=v=>String(v??'');
const valid=s=>/^\d{4}-\d{2}-\d{2}$/.test(txt(s))&&Number.isFinite(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
export const SOURCE_LIMIT_DESKTOP=240*1024*1024;
export const SOURCE_LIMIT_MOBILE=100*1024*1024;
export function sourceRange(year,from='',to=''){
 const y=Number(year);if(!Number.isInteger(y)||y<2000||y>2100)throw Error('source_range');
 const start=from||y+'-01-01',end=to||y+'-12-31';
 if(!valid(start)||!valid(end)||!start.startsWith(y+'-')||!end.startsWith(y+'-')||start>end)throw Error('source_range');
 return {year:y,from:start,to:end};
}
const safeName=s=>Array.from(txt(s).normalize('NFC').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g,'_').replace(/^\.+|[.\s]+$/g,'').trim()||'旅遊日誌').slice(0,48).join('');
export function sourceFolder(entry,index){return '旅行/'+entry.date+'_'+String(index+1).padStart(3,'0')+'_'+safeName(entry.title);}
const table=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
async function crc32(blob,check){
 let c=0xffffffff;
 for(let i=0;i<blob.size;i+=1024*1024){check?.();const a=new Uint8Array(await blob.slice(i,i+1024*1024).arrayBuffer());for(const b of a)c=table[(c^b)&255]^(c>>>8);}
 check?.();return (c^0xffffffff)>>>0;
}
function header(size,write){const a=new Uint8Array(size),v=new DataView(a.buffer);const w=(at,n)=>v.setUint16(at,n,true),d=(at,n)=>v.setUint32(at,n>>>0,true);write(w,d);return a;}
export class SourceZip {
 constructor(limit=SOURCE_LIMIT_DESKTOP){this.limit=limit;this.parts=[];this.central=[];this.offset=0;this.centralSize=0;this.names=new Set();}
 async add(name,input,check){
  if(typeof name!=='string'||name.startsWith('/')||name.includes('\\')||name.split('/').some(x=>!x||x==='.'||x==='..')||this.names.has(name))throw Error('source_path');
  const b=input instanceof Blob?input:new Blob([input]),n=enc.encode(name);
  if(n.length>65535||this.names.size>=65534||this.offset+30+n.length+b.size+this.centralSize+46+n.length+22>this.limit||b.size>0xffffffff)throw Error('source_limit');
  check?.();const crc=await crc32(b,check),offset=this.offset;
  // Constant valid DOS date; actual capture/date metadata is in manifest and
  // file path. ZIP members have exact byte lengths and UTF-8 filename flag.
  const local=header(30,(w,d)=>{d(0,0x04034b50);w(4,20);w(6,0x0800);w(12,33);d(14,crc);d(18,b.size);d(22,b.size);w(26,n.length);});
  const central=header(46,(w,d)=>{d(0,0x02014b50);w(4,20);w(6,20);w(8,0x0800);w(14,33);d(16,crc);d(20,b.size);d(24,b.size);w(28,n.length);d(42,offset);});
  this.parts.push(local,n,b);this.central.push(central,n);this.offset+=30+n.length+b.size;this.centralSize+=46+n.length;this.names.add(name);
 }
 finish(){const n=this.names.size,tail=header(22,(w,d)=>{d(0,0x06054b50);w(8,n);w(10,n);d(12,this.centralSize);d(16,this.offset);});return new Blob([...this.parts,...this.central,tail],{type:'application/zip'});}
}
export async function photoFormat(blob,declared=''){
 const a=new Uint8Array(await blob.slice(0,20).arrayBuffer()),s=String.fromCharCode(...a);
 if(a[0]===255&&a[1]===216&&a[2]===255)return {ext:'jpg',mime:'image/jpeg'};
 if(a[0]===137&&s.slice(1,4)==='PNG')return {ext:'png',mime:'image/png'};
 if(s.startsWith('RIFF')&&s.slice(8,12)==='WEBP')return {ext:'webp',mime:'image/webp'};
 if(s.startsWith('GIF8'))return {ext:'gif',mime:'image/gif'};
 if(s.startsWith('BM'))return {ext:'bmp',mime:'image/bmp'};
 if(s.slice(0,2)==='II'&&a[2]===42&&a[3]===0||s.slice(0,2)==='MM'&&a[2]===0&&a[3]===42)return {ext:'tif',mime:'image/tiff'};
 if(s.slice(4,8)==='ftyp'){
  const brand=s.slice(8,12);if(['avif','avis'].includes(brand))return {ext:'avif',mime:'image/avif'};
  if(['heic','heix','hevc','hevx'].includes(brand))return {ext:'heic',mime:'image/heic'};
  if(['mif1','msf1'].includes(brand))return {ext:'heif',mime:'image/heif'};
 }
 // Never package an HTTP-200 login/error page as a photo. The app's
 // accepted image formats are recognized by signature, with no re-encoding.
 throw Error('source_photo');
}
function photoDay(timestamp){
 if(!timestamp||!Number.isFinite(Date.parse(timestamp)))return null;
 try{return new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(timestamp));}catch{return null;}
}
const readme=(m)=>`# 雙寶出遊｜年度回憶錄素材包

期間：${m.from} ～ ${m.to}（依日誌起始日）
包含 ${m.journals.length} 篇已同步日誌、${m.photo_count} 張可用照片。跨年或跨月的多日日誌保留完整內容。原始日誌未被修改。

## 怎麼使用
1. 將整個 ZIP 交給 AI 作為素材；如上傳介面不接受 ZIP，先解壓縮，再上傳「旅遊日誌總表.md」與「資料索引.json」，照片可依旅程分批提供。
2. 「資料索引.json」保存每篇完整原始文字、日期、到訪站點、標籤、照片說明及檔名對照。各旅程資料夾內有自己的文字及照片。
3. 照片直接取自雲端已保存的檔案，未重新轉檔、裁切或壓縮。畫質取決於原先保存的檔案；照片記錄時間沿用 App 保存欄位（可能取自檔案修改時間，不保證是實際拍攝日時），未知日期不會推定為某天。
4. 這是含家庭照片的私人資料。請自行選擇分享對象，App 不會自動上傳給 AI 或印刷廠。

## 可交給 AI 的製作指令
請使用這些真實記錄，製作精緻年度家庭回憶錄：依時間與主題編排封面、目錄、旅遊故事、成長片段、圖文跨頁與相簿。只使用資料中明確可見的事實及照片；不得編造事件、人物、拍攝日期或孩子的發言。保留日期、地點及照片與日誌的正確配對；缺資料請標示或詢問。先提出整體版型，再製作適合印刷的 PDF；送印規格依選定廠商確認。
`;
function diaryMarkdown(j){
 return `# ${j.title||'旅遊日誌'}\n\n日期：${j.date}\n\n${j.places.length?'足跡：'+j.places.join('、')+'\n\n':''}## 原始日誌\n\n${j.summary}\n\n## 照片索引\n\n${j.photos.length?j.photos.map(p=>'- '+p.file+'｜'+(p.taken_at?'照片記錄時間 '+p.taken_at:'照片記錄時間未填')+'｜'+(p.caption||'無說明')).join('\n'):'（沒有照片）'}\n`;
}
// readPhoto returns the exact stored blob. All failure paths abort the
// complete download, never emit a misleading successful partial package.
export async function buildSourceArchive({range,entries,media,readPhoto,check,progress,limit=SOURCE_LIMIT_DESKTOP}){
 if(!entries.length)throw Error('source_empty');
 const zip=new SourceZip(limit), journals=[], raws=new Map();
 for(const row of media||[]){if(row?.id&&!raws.has(txt(row.id)))raws.set(txt(row.id),row);}
 const expected=entries.reduce((a,e)=>a+(e.photos?.length||0),0);let done=0;
 for(let i=0;i<entries.length;i++){
  const e=entries[i],folder=sourceFolder(e,i), raw=e.raw||{}, summary=txt(e.note);
  const j={sequence:i+1,date:e.date,title:txt(raw.title??e.title),summary,places:e.places||[],tags:Array.isArray(raw.tags)?raw.tags.map(txt):[],participants:Array.isArray(e.participants)?e.participants.map(txt):[],sections:journalReadingSections(summary,e.places||[],!!e.tripRef),blocks:Array.isArray(e.blocks)?e.blocks:[],folder,photos:[]};
  for(let k=0;k<(e.photos||[]).length;k++){
   check?.();const p=e.photos[k],r=raws.get(p.id)||{};progress?.(done+1,expected);
   const blob=await readPhoto(p);check?.();if(!(blob instanceof Blob)||!blob.size)throw Error('source_photo');
   // Reject over-limit before reading bytes to compute checksum.
   if(zip.offset+blob.size+zip.centralSize+2048>limit)throw Error('source_limit');
   const f=await photoFormat(blob,r.mime_type),day=photoDay(r.taken_at);
   const name=String(k+1).padStart(3,'0')+(day?'_'+day:'')+'.'+f.ext,file=folder+'/照片/'+name;
   await zip.add(file,blob,check);done++;
   j.photos.push({sequence:k+1,file,caption:txt(p.caption),taken_at:r.taken_at||null,taken_date:day,created_at:r.created_at||null,width:p.width,height:p.height,mime_type:f.mime,byte_length:blob.size});
  }
  await zip.add(folder+'/旅遊日誌.md',diaryMarkdown(j),check);journals.push(j);
 }
 if(done!==expected)throw Error('source_photo');
 const manifest={format:'family-trip-materials-v1',year:range.year,from:range.from,to:range.to,timezone:'Asia/Taipei',photo_time_note:'taken_at 是原 App 保存的照片記錄時間，可能來自檔案修改時間，非經證實的拍攝日期。',photo_count:done,journals};
 await zip.add('資料索引.json',JSON.stringify(manifest,null,2),check);
 await zip.add('旅遊日誌總表.md','期間：'+range.from+' ～ '+range.to+'（依日誌起始日）\n\n'+journals.map(diaryMarkdown).join('\n---\n\n'),check);
 await zip.add('使用說明.md',readme(manifest),check);
 check?.();return {zip:zip.finish(),manifest};
}
