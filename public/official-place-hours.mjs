/*
 * Narrow, dated venue notices. This is not a timetable scraper and absence
 * from the list must never imply open. Match the exact venue, not a substring.
 * Public source: https://www.gondola.taipei/cp.aspx?n=BFE4B2ABA0D9FB61
 * The station and service use the actual published closure dates.
 */
const gondolaClosed = new Set(['2026-12-14','2026-12-28','2027-01-11','2027-01-25','2027-02-05','2027-02-22','2027-03-08','2027-03-22','2027-03-29']);
function strip(value){
  return String(value||'').normalize('NFKC').replace(/[臺]/g,'台').replace(/[\s・·()]+/g,'');
}
export function venueNotice(place,date){
  const name=strip(place?.title||place?.displayName?.text||place?.displayName||place?.name||'');
  const address=strip(place?.address||place?.formattedAddress||'');
  const gondola=(name==='貓空纜車動物園站'||name==='貓纜動物園站')&&address.includes('文山區')&&/新光路(?:二|2)段8號/.test(address);
  if(!gondola)return null;
  if(gondolaClosed.has(date))return {date,source:'official',closed:true};
  if(date==='2027-01-10')return {date,source:'official',windows:[{from:'09:00',to:'22:00'}]};
  return null;
}
