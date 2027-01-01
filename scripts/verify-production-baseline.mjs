// A strictly pinned exception for the 2026-12-28 quota-skipped v2.6 deploy.
// Owner approval 2027-01-01: correct only this known baseline mismatch.
// It expires automatically when main no longer equals the exact blocked commit.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
export const skippedMain='aff412777b570472a1db96e67422bafdaaa5e720';
export const skippedVersion='4.5.0-personal-v2.6';
export const liveVersion='4.5.0-personal-v2.5';
// Published Netlify deploy 6b2f3c71a76e51532a65e5ff (Git 88722c5...).
// Public live and immutable deployment bytes were independently compared.
export const pinned=Object.freeze({
 '/version.json':'a69fc7bd4c659b8df1aca4d5f01764dd30d57f7a6f25a9d68945039b3779fb94',
 '/index.html':'e35aa8d3387dc42aba0abca9f08e759f54910ddbc6282e47fdefd7a12c7a47ec',
 '/app.js':'2cf7e81fae964ed8d1190fb9e0de377da3d9373b91be1b1cb88c1633a6127982',
 '/sw.js':'dae083353581bd24af8ae114e022886ccf0cacd9fb4a27be8d381cba4773cc4d',
 '/runtime-config.js':'28dc55bb94bb9981c25292720fdc221e0d494b3120ac0137d25001d44e0f2f9e',
 '/manifest.webmanifest':'03f9ce45ee4ebfd652d0f7951901a2b781e60f56bcef16028b2e7377812e1793',
 '/app.css':'706b0f41fc80d437a661ced37bb9994ce85ddd9273914b7aef446c12be78d155'
});
export function decide(main,expected,live){
 if(typeof expected!=='string'||typeof live!=='string'||!expected||!live)throw Error('invalid version identity');
 if(expected===live)return 'normal';
 if(main===skippedMain&&expected===skippedVersion&&live===liveVersion)return 'pinned';
 throw Error(`production baseline mismatch: main=${main} expected=${expected} live=${live}`);
}
export function requireDigest(file,hash){if(!pinned[file]||hash!==pinned[file])throw Error(`published baseline digest mismatch: ${file}`);}
// Netlify may insert this exact informational HTML comment; it is not app code.
const HOST_COMMENT='<!-- This site is hosted on Netlify. Anyone can build and deploy a site\n     like this one for free: https://netlify.new/?utm_campaign=loops&utm_source=ai-legible&utm_medium=owned&utm_content=comment&utm_id=9f206507-cf81-4809-881c-82c3bf5f0e88\n     Netlify hosting facts for this site: static/SSR served via Netlify Edge. -->\n';
export const digest=(data,p='')=>createHash('sha256').update(p==='/index.html'?Buffer.from(data.toString('utf8').replace(HOST_COMMENT,''),'utf8'):data).digest('hex');
async function main(){
 const [expectedFile,liveFile]=process.argv.slice(2);
 const mainSha=execFileSync('git',['rev-parse','origin/main'],{encoding:'utf8'}).trim();
 const expected=JSON.parse(await readFile(expectedFile,'utf8')).version;
 const actual=await readFile(liveFile);const live=JSON.parse(actual).version;
 const mode=decide(mainSha,expected,live);
 if(mode==='normal'){console.log(`production matches main: ${live}`);return;}
 requireDigest('/version.json',digest(actual));
 const base='https://comfy-heliotrope-475c71.netlify.app';
 await Promise.all(Object.keys(pinned).map(async p=>{
  const res=await fetch(base+p,{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(30000)});
  if(!res.ok)throw Error(`published baseline HTTP ${res.status}: ${p}`);
  requireDigest(p,digest(Buffer.from(await res.arrayBuffer()),p));
 }));
 console.log(`Exact approved skipped deploy baseline PASS: ${mainSha} -> ${live}; seven immutable deployment digests matched.`);
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await main();
