import {test} from 'node:test';
import assert from 'node:assert/strict';
test('mock UI: cancel preserves rule, save edits rule, range button reflects edits',async()=>{
 class El{
  children=[];classList={toggle:(k,v)=>this[k]=v};value='';open=false;
  set textContent(s){this.text=s;this.children=[]}
  setAttribute(k,v){this[k]=v}
  append(...items){this.children.push(...items)}
  replaceChildren(...items){this.children=items}
  addEventListener(k,cb){this[k]=cb}
  showModal(){this.open=true}close(){this.open=false}focus(){}
  getContext(){return new Proxy({},{get:()=>()=>{}})}
 }
 const ids={},el=id=>ids[id]??=new El();
 globalThis.document={documentElement:{},getElementById:el,body:new El(),querySelectorAll:()=>[],createElement:()=>new El()};
 globalThis.location={pathname:'/popup.html'};globalThis.Option=class{constructor(t){this.text=t}};
 const fp=Array.from({length:50},(_,i)=>Array.from({length:24},(_,j)=>j===i%24?95:0));
 let library={version:2,selected:0,shows:[{name:'A',rules:[{name:'Intro',seconds:30,on:true,fp}],quietRange:[300,300,'end']}]};
 let changed;
 globalThis.chrome={tabs:{query:async()=>[{id:1}]},runtime:{sendMessage:async()=>({ok:true,data:{audio:{},logs:[]}})},storage:{local:{get:async()=>({library:structuredClone(library)}),set:async x=>library=structuredClone(x.library)},onChanged:{addListener(cb){changed=cb}}}};
 const timer=globalThis.setInterval;
 try{
  globalThis.setInterval=()=>0;await import('../dist/popup.js');await new Promise(r=>setImmediate(r));
  const edit=()=>el('list').children[0].children[2].onclick();
  await edit();assert.equal(el('editor').open,true);el('name').value='different';await el('cancel').onclick();
  assert.equal(el('editor').open,false);await edit();assert.equal(el('name').value,'Intro');
  el('name').value='Changed';await el('save').onclick();assert.equal(library.shows[0].rules[0].name,'Changed');
  assert.equal(el('editor').open,false);assert.equal(el('applyRange').hidden,true);
  el('remainMin').value='4';el('rangeRow').input();assert.equal(el('applyRange').hidden,false);
  await el('applyRange').onclick();assert.equal(el('applyRange').hidden,true);
  assert.equal(library.shows[0].quietRange[1],240);
  let active=false;
  chrome.runtime.sendMessage=async({op})=>{
    if(op==='start')active=true;
    if(op==='disconnect')active=false;
    return {ok:true,data:{title:'测试剧集 02',logs:[],audio:{tabId:1,capturing:active,state:'DETECTING',detecting:true,rms:.001,peak:.002,peakMax:.004,samples:[0,1,-1,0]}}};
  };
  await el('power').onclick();
  assert.equal(el('deck').running,true);assert.equal(el('power').text,'关闭 跳过检测');
  assert.equal(el('playing').text,'当前播放： 测试剧集 02');
  assert.equal(el('state').detecting,true);
  const before=structuredClone(library);
  chrome.storage.local.set=async update=>changed({language:{newValue:update.language}},'local');
  el('remainMin').value='3';
  el('language').value='en';await el('language').onchange();
  await new Promise(r=>setImmediate(r));
  assert.equal(el('pin').text,'Pin');
  assert.equal(el('state').text,'Detecting');
  assert.equal(el('state').detecting,true);
  assert.equal(el('playing').text,'Now playing: 测试剧集 02');
  assert.equal(el('remainMin').value,'3');
  assert.deepEqual(library,before);
  await el('power').onclick();
  assert.equal(el('state').text,'Off');
  assert.equal(el('state').detecting,false);
  changed({language:{newValue:'zh'}},'local');
  await new Promise(r=>setImmediate(r));
  assert.equal(el('state').text,'已关闭');
  assert.equal(el('deck').running,false);assert.equal(el('power').text,'开启 跳过检测');
 }finally{globalThis.setInterval=timer}
});
