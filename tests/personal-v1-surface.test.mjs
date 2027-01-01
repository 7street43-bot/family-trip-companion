import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';

const get = path => readFileSync(new URL('../public/'+path, import.meta.url), 'utf8');
// v1.9 deliberately enabled authenticated family co-editing. Assert the
// current contract rather than the obsolete pre-v1.9 absence requirement.
test('personal app includes role-gated family co-editing', () => {
  assert.match(get('index.html'), /family-sharing\.js/);
  assert.match(get('sw.js'), /family-sharing\.js/);
  const sharing=get('family-sharing.js');
  assert.match(sharing,/\[data-family-controls\]'\)\.hidden=!st\.authenticated/);
  assert.match(sharing,/\[data-family-owner\]'\)\.hidden=selected\?\.role!==['"]owner['"]/);
  assert.match(get('index.html'), /cloud-sync\.js/);
  assert.match(get('index.html'), /email-auth\.js/);
});
test('personal settings expose account and backup controls without developer gates', () => {
  const settings = get('app.js').split('function settingsModal()')[1].split('async function exportJson()')[0];
  for (const control of ['cloud-login','cloud-sync','cloud-signout','export-json','import-json']) {
    assert.ok(settings.includes('data-'+control), control);
  }
  assert.doesNotMatch(settings, /data-v44-auto-gate|data-cloud-gate|persistenceGateHtml|data-evidence-v2-acceptance/);
  assert.match(settings, /日誌照片不包含/);
});
