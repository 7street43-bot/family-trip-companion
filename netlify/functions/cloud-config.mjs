import { scopedCloudConfig } from '../shared/cloud-config-isolation.mjs';
const DEFAULT_URL = 'https://iaecgwitsxghsovdkotw.supabase.co';
const DEFAULT_PUBLISHABLE_KEY = 'sb_publishable_6der9Hrl7J1KLrrzuXCdKQ_yl-IpYRe';
export default async request => {
  const cfg=scopedCloudConfig(request,process.env,{
    url:process.env.SUPABASE_URL || DEFAULT_URL,
    publishableKey:process.env.SUPABASE_PUBLISHABLE_KEY || DEFAULT_PUBLISHABLE_KEY
  });
  return Response.json(cfg,{headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
};

export const config = { path:'/api/cloud-config' };
