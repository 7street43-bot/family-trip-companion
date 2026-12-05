import test from 'node:test';
import assert from 'node:assert/strict';
import {scopedCloudConfig} from '../netlify/shared/cloud-config-isolation.mjs';
const prod='https://comfy-heliotrope-475c71.netlify.app';
const preview='https://fixture-preview.example.test';
const target={url:'https://productionfixture.supabase.co',publishableKey:'sb_publishable_publicfixture'};
const allowed={CONTEXT:'deploy-preview',PREVIEW_APP_SITE_URL:preview,PREVIEW_SUPABASE_URL:'https://isolatedfixture.supabase.co',PREVIEW_SUPABASE_PUBLISHABLE_KEY:'sb_publishable_previewfixture'};
const pick=(site,env)=>scopedCloudConfig(new Request(site+'/api/cloud-config'),env,target);
test('preview fails closed for missing scope, wrong host, production origins or inherited configuration',()=>{
 for(const [site,env] of [[preview,{}],[preview,{CONTEXT:'deploy-preview',SUPABASE_URL:target.url,SUPABASE_PUBLISHABLE_KEY:target.publishableKey}],
 ['https://wrong.example.test',allowed],[prod,{...allowed,PREVIEW_APP_SITE_URL:prod}],
 [preview,{...allowed,PREVIEW_SUPABASE_URL:'https://edjnwbticmkajwdqbgjz.supabase.co'}],
 [preview,{...allowed,JOURNAL_SUPABASE_URL:allowed.PREVIEW_SUPABASE_URL}],
 [preview,{...allowed,JOURNAL_SUPABASE_PUBLISHABLE_KEY:allowed.PREVIEW_SUPABASE_PUBLISHABLE_KEY}]]) {
  assert.deepEqual(pick(site,env),{configured:false,url:'',publishableKey:'',siteOrigin:''});
 }
});
test('explicit preview stays isolated and the canonical production origin stays compatible',()=>{
 assert.equal(pick(preview,allowed).url,allowed.PREVIEW_SUPABASE_URL);
 assert.equal(pick(prod,{CONTEXT:'production'}).url,target.url);
 assert.equal(pick(prod,{}).url,target.url);
 assert.equal(pick(preview,{}).configured,false);
 assert.equal(pick(prod,{CONTEXT:'branch-deploy'}).configured,false);
 assert.equal(pick('https://comfy-heliotrope-475c71.netlify.app.invalid',{}).configured,false);
 assert.equal(pick(preview,{CONTEXT:'production'}).configured,false);
});

test('personal Journal uses the existing cloud configuration without a second login',async()=>{
 const app=await import('../netlify/functions/cloud-config.mjs');
 const journal=await import('../netlify/functions/journal-config.mjs');
 assert.equal(journal.default,app.default);
 assert.equal(journal.config.path,'/api/journal-config');
});
