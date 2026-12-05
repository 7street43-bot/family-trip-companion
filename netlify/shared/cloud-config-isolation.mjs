const productionSite = 'https://comfy-heliotrope-475c71.netlify.app';
const productionProjects = new Set([
  'iaecgwitsxghsovdkotw.supabase.co',
  'edjnwbticmkajwdqbgjz.supabase.co'
]);

function origin(value) {
  try {
    const u=new URL(String(value||'').trim());
    if(u.protocol!=='https:'||u.username||u.password||u.pathname!=='/'||u.search||u.hash)return '';
    return u.origin;
  } catch {return '';}
}

export function scopedCloudConfig(request, env, production) {
  const disabled={configured:false,url:'',publishableKey:'',siteOrigin:''};
  let actual;
  try {actual=new URL(request.url).origin;} catch {return disabled;}
  // Netlify's CONTEXT is a build variable, not guaranteed in a Function.
  // Only the exact canonical HTTPS origin may use production configuration.
  const live=actual===productionSite&&(!env.CONTEXT||env.CONTEXT==='production');
  const siteOrigin=origin(live?env.APP_SITE_URL||productionSite:env.PREVIEW_APP_SITE_URL);
  const url=origin(live?production.url:env.PREVIEW_SUPABASE_URL);
  const publishableKey=String(live?production.publishableKey:env.PREVIEW_SUPABASE_PUBLISHABLE_KEY||'').trim();
  if(!url||!siteOrigin||actual!==siteOrigin||!/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey))return disabled;
  if(!/^https:\/\/[a-z0-9]+\.supabase\.co$/i.test(url))return disabled;
  if(live&&siteOrigin!==productionSite)return disabled;
  if(!live&&(siteOrigin===productionSite||productionProjects.has(new URL(url).hostname)||
    [env.SUPABASE_URL,env.JOURNAL_SUPABASE_URL].some(v=>origin(v)===url)||
    [env.SUPABASE_PUBLISHABLE_KEY,env.JOURNAL_SUPABASE_PUBLISHABLE_KEY].includes(publishableKey)))return disabled;
  return {configured:true,url,publishableKey,siteOrigin};
}
