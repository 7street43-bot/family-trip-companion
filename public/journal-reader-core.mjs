// Shared journal conversion/read helpers. URLs are copied, not discovered.
export function journalIntroUrl(input=''){
 try{const u=new URL(String(input||'').trim());return ['http:','https:'].includes(u.protocol)&&u.hostname&&!u.username&&!u.password?u.href:'';}catch{return '';}
}
export function journalStopLine({time='',title='',note='',url=''}={}){
 const link=journalIntroUrl(url);
 return [time,title,link?'介紹：'+link:'',note].filter(Boolean).join('｜');
}
export function journalEntityIntro(entity={}){
 return [entity.originalUrl,...(Array.isArray(entity.sourceUrls)?entity.sourceUrls:[]),entity.placeWebsiteUrl].map(journalIntroUrl).find(Boolean)||'';
}
// Presentation-only interpretation of the existing journal text.
// Never modifies the persisted summary, tags, dates or trip progress.
export function journalReadingSections(summary='',places=[],isTrip=false){
 const source=String(summary??'').replace(/\r\n?/g,'\n');
 const known=new Set(places.map(p=>String(p).trim()).filter(Boolean));
 const sections=[];let group=null;
 const validDay=s=>/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s+'T12:00:00Z'))&&new Date(s+'T12:00:00Z').toISOString().slice(0,10)===s;
 const note=line=>{if(!group){group={date:null,items:[]};sections.push(group)};const last=group.items.at(-1);if(last?.kind==='note')last.text+='\n'+line;else group.items.push({kind:'note',text:line});};
 if(!isTrip)return source.trim()?[{date:null,items:[{kind:'note',text:source}]}]:[];
 for(const line of source.split('\n')){
  const trimmed=line.trim();
  if(validDay(trimmed)){group={date:trimmed,items:[]};sections.push(group);continue}
  if(!trimmed){if(group?.items.at(-1)?.kind==='note')note('');continue}
  const parts=trimmed.split('｜');
  // Longest exact known title, including a title containing the separator itself.
  let match=null;
  for(let at=0;at<Math.min(2,parts.length);at++){
   for(let end=parts.length;end>at;end--){
    const title=parts.slice(at,end).join('｜');
    if(known.has(title.trim())&&(!match||title.length>match.title.length))match={at,end,title};
   }
  }
  if(group?.date&&match){
   const tail=parts.slice(match.end);let url='';
   // Our explicit marker comes directly after the saved title. Invalid or
   // arbitrary text remains visible, never turned into a hyperlink.
   if(tail[0]?.startsWith('介紹：')){url=journalIntroUrl(tail[0].slice(3));if(url)tail.shift();}
   group.items.push({kind:'stop',title:match.title,time:match.at?parts[0]:'',note:tail.join('｜'),...(url?{url}:{})});continue;
  }
  note(line);
 }
 return sections.filter(x=>x.items.length||x.date);
}
