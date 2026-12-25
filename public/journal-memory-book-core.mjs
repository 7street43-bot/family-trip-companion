// Annual family memory book: original diary stays immutable. Only the local
// book draft selects/edits presentation fields. No external rendering service.
import {journalReadingSections} from './journal-reader-core.mjs';
const text=x=>String(x??'');
const validDate=x=>/^\d{4}-\d{2}-\d{2}$/.test(text(x))&&Number.isFinite(Date.parse(text(x)+'T12:00:00Z'))&&new Date(text(x)+'T12:00:00Z').toISOString().slice(0,10)===text(x);
const uniq=a=>[...new Set(a.filter(Boolean))];
export const BOOK_PAGE={width:2480,height:3508,ptWidth:595.2756,ptHeight:841.8898,dpi:300};
export function diaryPlaces(entry){return uniq((entry.tags||[]).map(String).filter(t=>t.startsWith('@place:')).map(t=>t.slice(7).trim()));}
export function bookEntries(entries,year){
 const y=String(year),seen=new Set();
 return (entries||[]).filter(e=>e?.id&&!e.deleted_at&&validDate(e.entry_date)&&e.entry_date.startsWith(y+'-'))
   .sort((a,b)=>a.entry_date.localeCompare(b.entry_date)||text(a.id).localeCompare(text(b.id)))
   .filter(e=>!seen.has(e.id)&&seen.add(e.id))
   .map(e=>({id:text(e.id),date:e.entry_date,title:text(e.title).trim()||text(e.summary).trim().slice(0,32)||'旅遊日誌',
    note:text(e.summary),places:diaryPlaces(e),tripRef:e.trip_ref||null,participants:(e.participants||[]).map(String),version:Number(e.version)||1}));
}
export function diaryDates(entry,year){
 const sections=journalReadingSections(entry.sourceNote??entry.note,entry.places,!!entry.tripRef);
 return uniq([entry.date,...sections.filter(s=>s.date&&s.items.length).map(s=>s.date)]).filter(d=>validDate(d)&&d.startsWith(String(year)+'-'));
}
export function bookStats(entries,year){
 const dates=uniq(entries.flatMap(e=>diaryDates(e,year))).sort(),places=uniq(entries.flatMap(e=>e.places)),months=new Map();
 for(const d of dates){const k=d.slice(0,7);months.set(k,(months.get(k)||0)+1);}
 return {entries:entries.length,days:dates.length,places:places.length,months:[...months].map(([month,count])=>({month,count})),dates,placeNames:places};
}
export function normalizePhotos(rows,entryId){
 const seen=new Set();
 return (rows||[]).filter(m=>m?.id&&text(m.entry_id)===text(entryId)&&m.upload_state==='ready'&&!m.deleted_at&&m.storage_path)
 .filter(m=>!seen.has(m.id)&&seen.add(m.id))
 .sort((a,b)=>Number(a.sort_order||0)-Number(b.sort_order||0)||text(a.taken_at||a.created_at).localeCompare(text(b.taken_at||b.created_at)))
 .map(m=>({id:text(m.id),entryId:text(entryId),path:text(m.storage_path),caption:text(m.caption),width:Number(m.width)||null,height:Number(m.height)||null,date:text(m.taken_at||'').slice(0,10)}));
}
export function makeBookDraft(entries,photosByEntry,year,prior={}){
 const previous=new Map((Array.isArray(prior.entries)?prior.entries:[]).map(e=>[e.id,e]));
 const records=entries.map(e=>{
   const photos=photosByEntry[e.id]||[],old=previous.get(e.id);
   const selected=old&&Array.isArray(old.photoIds)?old.photoIds.filter(id=>photos.some(p=>p.id===id)):photos.slice(0,1).map(p=>p.id);
   return {...e,included:old?.included!==false,bookTitle:old?.bookTitle??e.title,bookNote:old?.bookNote??e.note,photos,
      photoIds:selected,captions:Object.fromEntries(photos.map(p=>[p.id,old?.captions?.[p.id]??p.caption]))};
 });
 const priorOrder=new Map((Array.isArray(prior.entries)?prior.entries:[]).map((e,i)=>[e.id,i]));
 records.sort((a,b)=>(priorOrder.get(a.id)??Number.MAX_SAFE_INTEGER)-(priorOrder.get(b.id)??Number.MAX_SAFE_INTEGER)||a.date.localeCompare(b.date)||a.id.localeCompare(b.id));
 const eligible=records.filter(e=>e.included).flatMap(e=>e.photoIds);
 return {year:Number(year),title:prior.title??'雙寶的家庭回憶錄',subtitle:prior.subtitle??'一起探索，一起長大',coverPhotoId:prior.coverPhotoId===''?'':eligible.includes(prior.coverPhotoId)?prior.coverPhotoId:(eligible[0]||''),entries:records};
}
export function draftForSave(draft){return {year:draft.year,title:draft.title,subtitle:draft.subtitle,coverPhotoId:draft.coverPhotoId,entries:draft.entries.map(e=>({id:e.id,included:e.included,bookTitle:e.bookTitle,bookNote:e.bookNote,photoIds:e.photoIds.slice(),captions:{...e.captions}}))};}
export function selectedEntries(draft){return draft.entries.filter(e=>e.included).map(e=>({...e,sourceNote:e.note,title:e.bookTitle,note:e.bookNote,selectedPhotos:e.photoIds.map(id=>e.photos.find(p=>p.id===id)).filter(Boolean).map(p=>({...p,caption:e.captions[p.id]??p.caption}))}));}
export function moveItem(rows,from,to){if(!Number.isInteger(from)||!Number.isInteger(to)||from<0||to<0||from>=rows.length||to>=rows.length)return rows.slice();const out=rows.slice();out.splice(to,0,...out.splice(from,1));return out;}
export function wrapText(ctx,input,maxWidth){
 const lines=[];for(const para of text(input).replace(/\r\n?/g,'\n').split('\n')){
  if(!para){lines.push('');continue;}let line='';
  for(const cp of Array.from(para)){if(line&&ctx.measureText(line+cp).width>maxWidth){lines.push(line);line=cp;}else line+=cp;}
  lines.push(line);
 }return lines;
}
const colors={ink:'#203f35',green:'#28594a',soft:'#dcebe1',muted:'#537169',paper:'#fdfbf5',gold:'#c59151',line:'#d4e0d4'};
const font=(size,weight=400)=>weight+' '+size+'px "Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif';
export function planBookPages(draft,measureCanvas){
 const ctx=measureCanvas.getContext('2d'),selected=selectedEntries(draft),stats=bookStats(selected,draft.year);
 if(!selected.length)throw Error('book_no_entries');
 const allPhotos=selected.flatMap(e=>e.selectedPhotos),cover=allPhotos.find(p=>p.id===draft.coverPhotoId)||null;
 const pages=[{kind:'cover',title:draft.title||'雙寶的家庭回憶錄',subtitle:draft.subtitle,year:draft.year,stats,photo:cover}];
 const tocRows=selected.map(e=>({date:e.date,title:e.title,places:e.places}));
 for(let i=0;i<tocRows.length;i+=12)pages.push({kind:'contents',year:draft.year,stats: i===0?stats:null,rows:tocRows.slice(i,i+12)});
 // Text gets its own pages rather than being clipped under the photographs.
 // Every user-authored character is represented in the selected book draft.
 for(const e of selected){
   ctx.font=font(52);
   const lines=wrapText(ctx,(e.places.length?'足跡｜'+e.places.join('、')+'\n\n':'')+e.note,2060);
   // 35 lines on an entry content page; long diary entries continue on
   // numbered pages. Empty note still retains entry and actual places.
   const chunks=[];for(let i=0;i<Math.max(lines.length,1);i+=34)chunks.push(lines.slice(i,i+34));
   ctx.font=font(44);
   const first=e.selectedPhotos[0],firstCaption=first?wrapText(ctx,first.caption,2120):[];
   const combined=chunks.length===1&&lines.length<=12&&first&&firstCaption.length<=2?{...first,captionLines:firstCaption}:null;
   for(let i=0;i<chunks.length;i++)pages.push({kind:'entry',entry:e,part:i+1,total:chunks.length,lines:chunks[i],photo:i===0?combined:null});
   let short=[];
   const flush=()=>{if(short.length){pages.push({kind:'photos',entry:e,photos:short});short=[];}};
   for(const p of e.selectedPhotos.filter(p=>!combined||p.id!==combined.id)){const lines=wrapText(ctx,p.caption,2120);const photo={...p,captionLines:lines};
     if(lines.length<=2){short.push(photo);if(short.length===2)flush();continue;}
     flush();pages.push({kind:'photos',entry:e,photos:[{...photo,captionLines:lines.slice(0,7)}]});
     for(let i=7;i<lines.length;i+=35)pages.push({kind:'caption',entry:e,lines:lines.slice(i,i+35)});
   }
   flush();
 }
 if(pages.length>160)throw Error('book_page_limit');
 return pages.map((p,i)=>({...p,number:i+1}));
}
function box(ctx,x,y,w,h,fill){ctx.fillStyle=fill;ctx.fillRect(x,y,w,h);}
function line(ctx,x,y,w,fill=colors.line){box(ctx,x,y,w,3,fill);}
function write(ctx,s,x,y,size,weight=400,fill=colors.ink){ctx.font=font(size,weight);ctx.fillStyle=fill;ctx.fillText(text(s),x,y);}
function wrapBound(ctx,s,x,y,w,size,weight=400,fill=colors.ink,max=Infinity){
 ctx.font=font(size,weight);const out=wrapText(ctx,s,w);const lines=out.slice(0,max);
 if(out.length>max&&lines.length){let end=lines.at(-1);while(end&&ctx.measureText(end+'…').width>w)end=Array.from(end).slice(0,-1).join('');lines[lines.length-1]=end+'…';}
 lines.forEach((l,i)=>write(ctx,l,x,y+i*Math.round(size*1.42),size,weight,fill));return lines.length*Math.round(size*1.42);
}
function fitText(ctx,s,x,y,w,maxLines,startSize,minSize=42,weight=700,fill=colors.ink){
 let size=startSize;for(;size>minSize;size-=4){ctx.font=font(size,weight);if(wrapText(ctx,s,w).length<=maxLines)break;}
 return wrapBound(ctx,s,x,y,w,Math.max(size,minSize),weight,fill,maxLines);
}
function contain(ctx,img,x,y,w,h){const iw=img.naturalWidth||img.width,ih=img.naturalHeight||img.height;const scale=Math.min(w/iw,h/ih),dw=iw*scale,dh=ih*scale;box(ctx,x,y,w,h,colors.soft);ctx.drawImage(img,x+(w-dw)/2,y+(h-dh)/2,dw,dh);img.close?.();}
function footer(ctx,p){line(ctx,180,3320,2120);write(ctx,'雙寶出遊 · 家庭回憶錄',180,3380,38,500,colors.muted);write(ctx,String(p.number).padStart(2,'0'),2220,3380,38,700,colors.muted);}
export async function renderBookPage(canvas,p,loadImage){
 canvas.width=BOOK_PAGE.width;canvas.height=BOOK_PAGE.height;
 const ctx=canvas.getContext('2d',{alpha:false});box(ctx,0,0,2480,3508,colors.paper);ctx.textBaseline='top';
 if(p.kind==='cover'){
   box(ctx,0,0,2480,860,colors.green);
   write(ctx,String(p.year),180,160,120,700,'#d7e9da');fitText(ctx,p.title,180,350,2120,3,110,50,800,'#fffdf7');
   fitText(ctx,p.subtitle,180,895,2120,2,62,42,500,colors.muted);
   if(p.photo){const img=await loadImage(p.photo);contain(ctx,img,180,1110,2120,1650);}
   else{box(ctx,180,1110,2120,1650,colors.soft);ctx.strokeStyle=colors.green;ctx.lineWidth=12;ctx.beginPath();ctx.arc(1240,1800,350,0,Math.PI*2);ctx.stroke();write(ctx,'一起長大',970,1760,115,700,colors.green);}
   line(ctx,180,2880,2120,colors.gold);write(ctx,p.stats.days+' 個紀錄日　'+p.stats.entries+' 篇日誌　'+p.stats.places+' 個足跡',180,2940,58,700,colors.green);write(ctx,'把每一次小小的出遊，留成一輩子的回憶。',180,3100,54,400,colors.ink);footer(ctx,p);return canvas;
 }
 write(ctx,p.kind==='contents'?'這一年的足跡':p.kind==='photos'?'旅行相簿':'旅行日誌',180,150,48,700,colors.green);line(ctx,180,215,2120);
 if(p.kind==='contents'){
   let y=290;write(ctx,'目錄 · '+p.year+' 年',180,y,96,800);y+=165;
   if(p.stats){write(ctx,p.stats.days+' 個紀錄日　'+p.stats.entries+' 篇日誌',180,y,65,700,colors.green);y+=105;
     const months=p.stats.months.map(m=>m.month.slice(-2)+' 月 '+m.count+' 日').join('　');
     y+=wrapBound(ctx,months||'沒有月份紀錄',180,y,2120,50,500,colors.muted,3)+75;}
   for(const r of p.rows){line(ctx,180,y,2120);write(ctx,r.date,190,y+25,48,700,colors.green);fitText(ctx,r.title,740,y+25,1550,2,52,26,700,colors.ink);y+=170;}
 }else if(p.kind==='entry'){
   const e=p.entry;write(ctx,e.date+(p.total>1?' · '+p.part+'/'+p.total:''),180,290,63,650,colors.muted);
   const titleY=395;fitText(ctx,e.title,180,titleY,2120,3,86,42,800,colors.ink);
   let y=p.photo?800:985;line(ctx,180,y-40,2120,colors.gold);
   if(p.photo){
      const noteHeight=64*p.lines.length+70;
      box(ctx,180,y-17,2120,noteHeight, '#f0f4eb');
      for(const value of p.lines){write(ctx,value,210,y+10,52,400);y+=64;}
      const photoY=Math.max(1580,y+100),height=2965-photoY;
      const img=await loadImage(p.photo);contain(ctx,img,180,photoY,2120,height);
      let cy=3000;for(const c of p.photo.captionLines||[]){write(ctx,c,180,cy,44,500,colors.muted);cy+=62;}
   }else{
      for(const value of p.lines){write(ctx,value,180,y,52,400);y+=64;}
   }
 }else if(p.kind==='caption'){
   const e=p.entry;write(ctx,e.date,180,290,56,650,colors.muted);fitText(ctx,e.title,180,385,2120,2,76,34,800,colors.ink);write(ctx,'照片說明（續）',180,650,58,700,colors.green);let y=765;for(const v of p.lines){write(ctx,v,180,y,44,400);y+=62;}
 }else{
   const e=p.entry;write(ctx,e.date,180,290,56,650,colors.muted);
   fitText(ctx,e.title,180,385,2120,2,76,34,800,colors.ink);
   let y=650;
   if(p.photos.length===1){
     const photo=p.photos[0],img=await loadImage(photo);contain(ctx,img,180,y,2120,2100);let y2=2790;for(const value of photo.captionLines||[]){write(ctx,value,180,y2,44,500,colors.muted);y2+=62;}
   }else{
     for(const photo of p.photos){const img=await loadImage(photo);contain(ctx,img,180,y,2120,1100);let y2=y+1125;for(const value of photo.captionLines||[]){write(ctx,value,180,y2,44,500,colors.muted);y2+=61;}y+=1320;}
   }
 }
 footer(ctx,p);return canvas;
}
// Browser-native JPEG page assembler. Offsets count actual bytes, not characters.
export function assembleBookPdf(jpegPages){
 if(!jpegPages.length)throw Error('book_no_pages');
 const enc=new TextEncoder(),parts=[],offsets=[0];let len=0;
 const add=x=>{let a=typeof x==='string'?enc.encode(x):x;parts.push(a);len+=a.byteLength;};
 const obj=(n,body)=>{offsets[n]=len;add(n+' 0 obj\n');body();add('\nendobj\n');};
 add('%PDF-1.4\n%');add(new Uint8Array([226,227,207,211]));add('\n');
 obj(1,()=>add('<< /Type /Catalog /Pages 2 0 R >>'));
 const kids=jpegPages.map((_,i)=>3+i*3+' 0 R').join(' ');
 obj(2,()=>add('<< /Type /Pages /Kids ['+kids+'] /Count '+jpegPages.length+' >>'));
 for(let i=0;i<jpegPages.length;i++){
  const p=jpegPages[i],page=3+i*3,img=page+1,content=page+2,cmd='q\n'+BOOK_PAGE.ptWidth+' 0 0 '+BOOK_PAGE.ptHeight+' 0 0 cm\n/Im0 Do\nQ\n';
  obj(page,()=>add('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+BOOK_PAGE.ptWidth+' '+BOOK_PAGE.ptHeight+'] /Resources << /XObject << /Im0 '+img+' 0 R >> >> /Contents '+content+' 0 R >>'));
  obj(img,()=>{add('<< /Type /XObject /Subtype /Image /Width '+BOOK_PAGE.width+' /Height '+BOOK_PAGE.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+p.byteLength+' >>\nstream\n');add(p);add('\nendstream');});
  obj(content,()=>add('<< /Length '+enc.encode(cmd).byteLength+' >>\nstream\n'+cmd+'endstream'));
 }
 const xref=len;add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
 for(let i=1;i<offsets.length;i++)add(String(offsets[i]).padStart(10,'0')+' 00000 n \n');
 add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
 return new Blob(parts,{type:'application/pdf'});
}
