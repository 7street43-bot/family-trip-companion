// Render only the visible plan. No cloud request, saved-data mutation, or private account fields.
const W=900, MAX_H=2200, M=44, BODY=W-2*M;
const font=(size,bold=false)=>(bold?'700 ':'400 ')+size+'px "PingFang TC","Microsoft JhengHei","Noto Sans CJK TC",sans-serif';
const clean=v=>String(v??'').trim();
export function wrapCardText(ctx,value,width){
 const lines=[];for(const paragraph of clean(value).split(/\r?\n/)){
  let line='';for(const ch of Array.from(paragraph)){if(line&&ctx.measureText(line+ch).width>width){lines.push(line);line=ch;}else line+=ch;}lines.push(line);
 }return lines;
}
// At most two dates per image; unusually long days continue on a new image.
export function layoutCardPages(ctx,title,days){
 ctx.font=font(54,true);const headings=wrapCardText(ctx,title||'家庭出遊',BODY-24);
 const header=146+headings.length*66, footer=66, maxBody=Math.max(420,MAX_H-header-footer), pages=[];
 let page={sections:[],height:0};
 function flush(){if(page.sections.length){pages.push(page);page={sections:[],height:0};}}
 days.forEach((day,index)=>{
  const rows=(day.stops||[]).map(s=>{
   ctx.font=font(35,true);const names=wrapCardText(ctx,s.title||'未命名地點',BODY-210);
   ctx.font=font(27);const notes=s.note?wrapCardText(ctx,s.note,BODY-210):[];
   ctx.font=font(29,true);const times=wrapCardText(ctx,s.time||'彈性',158);
   const h=Math.max(52,times.length*38,names.length*44+notes.length*36+(s.alternative?33:0))+18;
   return {names,notes,times,alternative:!!s.alternative,h};
  });
  if(!rows.length)rows.push({names:['尚未安排站點'],notes:[],times:['—'],alternative:false,h:70});
  let sec=null;
  for(const row of rows){
   // A single exceptionally long note may itself span pages, without truncating.
   let chunks=[row];
   if(row.h>maxBody-100){
    const cap=Math.max(1,Math.floor((maxBody-150)/44));
    const combined=[...row.names.map(t=>({t,kind:'names'})),...row.notes.map(t=>({t,kind:'notes'}))];chunks=[];
    for(let n=0;n<combined.length;n+=cap){const part=combined.slice(n,n+cap);let names=part.filter(x=>x.kind==='names').map(x=>x.t),notes=part.filter(x=>x.kind==='notes').map(x=>x.t);if(!names.length)names=['（續）'];chunks.push({...row,names,notes,times:n?['續']:row.times,h:Math.max(row.times.length*38,names.length*44+notes.length*36+(row.alternative?33:0),52)+18});}
   }
   for(const chunk of chunks){
    if(!sec||page.height+chunk.h>maxBody){
     if(sec||page.sections.length>=2||page.height+90+chunk.h>maxBody)flush();
     sec={label:'Day '+(index+1)+'  ·  '+day.date,continued:rows.indexOf(row)>0||chunk!==chunks[0],rows:[]};page.sections.push(sec);page.height+=90;
    }
    sec.rows.push(chunk);page.height+=chunk.h;
   }
  }
  if(page.sections.length>=2)flush();
 });flush();
 return {pages,headings,header,footer};
}
function box(ctx,x,y,w,h,r,fill){ctx.fillStyle=fill;ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();ctx.fill();}
function label(ctx,text,x,y,size,color,bold=false){ctx.font=font(size,bold);ctx.fillStyle=color;ctx.fillText(text,x,y);}
export function renderCardCanvases(title,days){
 const measure=document.createElement('canvas').getContext('2d');
 const {pages,headings,header,footer}=layoutCardPages(measure,title,days);
 return pages.map((page,i)=>{
  const c=document.createElement('canvas');c.width=W;c.height=header+page.height+footer;const ctx=c.getContext('2d');ctx.textBaseline='top';
  ctx.fillStyle='#f6f4ed';ctx.fillRect(0,0,c.width,c.height);
  box(ctx,24,24,W-48,header-34,26,'#244c40');
  label(ctx,'雙寶出遊  /  旅遊行程',M+12,43,25,'#d5e8d8',true);
  headings.forEach((t,n)=>label(ctx,t,M+12,84+n*66,54,'#ffffff',true));
  const dateRange=days[0].date+(days.length>1?' ～ '+days.at(-1).date:'');
  label(ctx,dateRange+'  ·  '+days.length+' 天',M+12,89+headings.length*66,26,'#d5e8d8');
  let y=header;
  for(const sec of page.sections){
   box(ctx,M,y+7,BODY,62,17,'#dcece0');label(ctx,sec.label+(sec.continued?'（續）':''),M+18,y+20,35,'#244c40',true);y+=90;
   for(const row of sec.rows){
    if(row.alternative)box(ctx,M,y-4,BODY,row.h-6,12,'#fff5df');
    row.times.forEach((t,n)=>label(ctx,t,M+15,y+n*38,29,'#52776a',true));
    let ty=y;const x=M+190;
    row.names.forEach(t=>{label(ctx,t,x,ty,35,'#253c34',true);ty+=44;});
    if(row.alternative){label(ctx,'備選 · 視情況安排',x,ty,25,'#9a631c',true);ty+=33;}
    row.notes.forEach(t=>{label(ctx,t,x,ty,27,'#60776c');ty+=36;});
    y+=row.h;
   }
  }
  ctx.fillStyle='#d4ded4';ctx.fillRect(M,c.height-footer+8,BODY,2);
  label(ctx,'彈性安排行程 · 依實際狀況調整',M,c.height-footer+22,24,'#64796d');
  const count=(i+1)+' / '+pages.length;ctx.font=font(25,true);label(ctx,count,W-M-ctx.measureText(count).width,c.height-footer+22,25,'#355c49',true);
  return c;
 });
}
const toBlob=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('圖片生成失敗，請再試一次。')),'image/png'));
export async function showTripShareCard(title,days){
 if(!days.length||!days.some(d=>d.stops.length))throw Error('先安排至少一個地點，再產生分享圖卡。');
 const canvases=renderCardCanvases(title,days), blobs=await Promise.all(canvases.map(toBlob));
 const name=(clean(title)||'家庭出遊').replace(/[\\/:*?"<>|]/g,'-').slice(0,90);
 const files=blobs.map((b,i)=>new File([b],name+'-行程'+(blobs.length>1?'-'+(i+1):'')+'.png',{type:'image/png'}));
 const panel=document.createElement('dialog');panel.className='flex-share-dialog';
 const urls=blobs.map(b=>URL.createObjectURL(b));
 let cleaned=false;const cleanup=()=>{if(cleaned)return;cleaned=true;urls.forEach(u=>URL.revokeObjectURL(u));panel.remove();};
 panel.addEventListener('close',cleanup,{once:true});
 const head=document.createElement('header'), h=document.createElement('h2');h.textContent='行程分享圖卡';head.append(h);
 const close=document.createElement('button');close.type='button';close.textContent='關閉';close.className='it2-btn';close.addEventListener('click',()=>panel.close());head.append(close);panel.append(head);
 const desc=document.createElement('p');desc.textContent='已產生 '+files.length+' 張 PNG 圖片，按日期分區。可分享給親友或下載保存。';panel.append(desc);
 const status=document.createElement('p');status.setAttribute('role','status');status.className='flex-share-status';
 if(navigator.share&&navigator.canShare?.({files})){
  const share=document.createElement('button');share.className='it2-btn it2-btn-primary';share.textContent='分享全部圖片';share.addEventListener('click',async()=>{try{await navigator.share({files});status.textContent='已開啟分享。';}catch(err){if(err.name!=='AbortError')status.textContent='無法直接分享，可下載圖片後轉傳。';}});panel.append(share);
 }
 panel.append(status);
 urls.forEach((url,i)=>{const group=document.createElement('section'),img=document.createElement('img'),download=document.createElement('a');img.src=url;img.alt='行程圖卡 '+(i+1)+' / '+urls.length;download.href=url;download.download=files[i].name;download.textContent='下載圖片 '+(i+1)+(urls.length>1?' / '+urls.length:'');download.className='it2-btn';group.append(img,download);panel.append(group);});
 document.body.append(panel);try{panel.showModal();}catch(err){cleanup();throw err;}
}
