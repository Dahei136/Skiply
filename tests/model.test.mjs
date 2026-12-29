import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir} from 'node:fs/promises';
import {remainingSkip,seekTarget,emptyAudio} from '../dist/model.js';
import {spawnSync} from 'node:child_process';
test('skip duration accounts for matched audio offset',()=>{
  assert.equal(remainingSkip(90,3),87);assert.equal(remainingSkip(90,100),0);
});
test('seek target clamps to playable range and rejects live/nonseekable',()=>{
  assert.equal(seekTarget(20,100,[[0,100]]),30);
  assert.equal(seekTarget(95,100,[[0,100]]),100);
  assert.equal(seekTarget(20,100,[[0,25],[40,100]]),25);
  assert.equal(seekTarget(50,100,[[0,25]]),null);
  assert.equal(seekTarget(20,Infinity,[[0,60]]),null);
});
test('manifest points at files, all built JS parses, no broad site permissions',async()=>{
  const base=new URL('../dist/',import.meta.url);
  const m=JSON.parse(await readFile(new URL('manifest.json',base),'utf8'));
  assert.equal(m.manifest_version,3);
  assert.equal(m.host_permissions,undefined);
  for(const f of [m.background.service_worker,m.action.default_popup,'offscreen.html','content.js'])assert.ok((await readFile(new URL(f,base))).length);
  for(const name of (await readdir(base)).filter(x=>x.endsWith('.js'))){
    const result=spawnSync(process.execPath,['--check',new URL(name,base).pathname]);
    assert.equal(result.status,0,String(result.stderr));
  }
  assert.equal(emptyAudio().capturing,false);
});
test('panel and popup share a name-only editor and sky-blue controls',async()=>{
 const base=new URL('../dist/',import.meta.url);
 const manifest=JSON.parse(await readFile(new URL('manifest.json',base),'utf8'));
 assert.ok(manifest.permissions.includes('sidePanel'));
 for(const name of [manifest.side_panel.default_path,manifest.action.default_popup]){
  const html=await readFile(new URL(name,base),'utf8');
  assert.ok(html.includes('+ 添加剧名')&&html.includes('id="pin"'));
  assert.ok(!html.includes('id="type"')&&!html.includes('id="score"'));
  assert.ok(html.includes('重命名当前剧')&&html.includes('导入规则.JSON'));
  assert.match(html,/id="rewind"[\s\S]*id="bar"[\s\S]*id="forward"/);
  const js=await readFile(new URL('popup.js',base),'utf8');
  for(const [,id] of js.matchAll(/\$\('([a-zA-Z]+)'\)/g))assert.ok(html.includes('id="'+id+'"'),id);
 }
 assert.ok((await readFile(new URL('popup.css',base),'utf8')).includes('#87cefa'));
});

test('one interval per show, seconds and boundaries',async()=>{
 const {parseTime,inRange,validate}=await import('../dist/core.js');
 const q=[parseTime('05:00'),parseTime('38:00')];
 assert.equal(inRange(q,299.9),false);assert.equal(inRange(q,300),true);
 assert.equal(inRange(q,2280),false);assert.equal(inRange(undefined,1200),false);
 assert.throws(()=>parseTime('05:60'));assert.equal(parseTime('101:45'),6105);
 const lib={version:2,selected:0,shows:[{name:'a',quietRange:q,rules:[]},{name:'b',rules:[]}]};
 assert.equal(validate(lib).shows[0].quietRange,undefined);lib.shows[0].quietRange=[200,19];assert.throws(()=>validate(lib));
});
test('relative end persists, invalid and short intervals never hide endings',async()=>{
 const {inRange,validate}=await import('../dist/core.js');
 const q=[300,300,'end'];
 const lib={version:2,selected:0,shows:[{name:'a',quietRange:q,rules:[]}]};
 assert.deepEqual(validate(JSON.parse(JSON.stringify(lib))),lib);
 for(const d of [null,undefined,Infinity,599,600])assert.equal(inRange(q,300,d),false);
 assert.equal(inRange(q,300,2700),true);
 assert.equal(inRange(q,2400,2700),false);
 q[2]='other';assert.throws(()=>validate(lib));
});

test('digit-only time fields, add dialog, layout and PNG icons',async()=>{
 const {readDigits}=await import('../dist/core.js');
 assert.equal(readDigits('5',''),300);assert.equal(readDigits('05','3'),303);
 assert.equal(readDigits('','7'),7);assert.throws(()=>readDigits('5','60'));
 const dir=new URL('../dist/',import.meta.url);
 const m=JSON.parse(await readFile(new URL('manifest.json',dir),'utf8'));
 for(const n of [16,32,48,128]){
  const b=await readFile(new URL(m.icons[n],dir));
  assert.equal(b.readUInt32BE(16),n);assert.equal(b.readUInt32BE(20),n);
  assert.equal(m.action.default_icon[n],m.icons[n]);
 }
 const html=await readFile(new URL('popup.html',dir),'utf8');
 assert.ok(html.indexOf('id="list"')<html.indexOf('id="rangeBox"'));
 assert.ok(html.includes('剧集名称')&&!html.includes('fixedEnd'));
 assert.equal(html.split('<b>:</b>').length,4);
});
test('saved ranges hide save until a time value changes',async()=>{
 const {rangeChanged}=await import('../dist/core.js');
 const q=[300,125,'end'];
 assert.ok(rangeChanged(undefined,['','','','']));
 assert.equal(rangeChanged(q,['5','','02','05']),false);
 assert.ok(rangeChanged(q,['05','00','02','06']));
 assert.ok(rangeChanged(q,['06','00','02','05']));
 assert.equal(rangeChanged(q,['05','00','02','05']),false);
});

test('both views always show interval fields for a selected series without a checkbox',async()=>{
 for(const name of ['popup','panel']){
  const html=await readFile(new URL('../dist/'+name+'.html',import.meta.url),'utf8');
  assert.doesNotMatch(html,/id="useRange"/);
  assert.match(html,/剧集中无需检测的时间段（可不填 则默认全程检测）/);
  assert.doesNotMatch(html,/<div id="rangeRow"[^>]*hidden/);
 }
});
