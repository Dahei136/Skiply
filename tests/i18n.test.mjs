import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {t,message,setLanguage} from '../dist/i18n.js';
test('English UI and logs preserve user text and switch back to Chinese',()=>{
 globalThis.document={documentElement:{},querySelectorAll:()=>[]};
 const html=readFileSync(new URL('../dist/panel.html',import.meta.url),'utf8');
 assert.match(html,/id="pin".*id="language".*id="state"/);
 setLanguage('en');
 for(const [,key] of html.matchAll(/(?:data-i18n|aria-label|placeholder|title)="([^"]+)"/g)){
  assert.doesNotMatch(t(key),/[一-龥]/);
 }
 assert.equal(t('收起侧栏'),'Unpin');
 assert.equal(message('Error: 没有音轨'),'Error: No audio track');
 assert.equal(message('片尾 · 20.0 → 70.0 秒'),'片尾 · 20.0 → 70.0 s');
 setLanguage('zh');
 assert.equal(t('语言'),'语言');
});
