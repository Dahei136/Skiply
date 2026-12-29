import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inRange} from '../dist/core.js';

test('per-series interval survives switching, popup restart and the actual JSON download/import handlers',async()=>{
 class Element {
  classList={toggle(){}};value='';open=false;hidden=false;
  addEventListener(k,fn){this[k]=fn}
  setAttribute(){} append(){} replaceChildren(){} focus(){} close(){}
  click(){if(this.download)download=this.href}
  getContext(){return new Proxy({},{get:()=>()=>{}})}
 }
 let library={version:2,selected:0,shows:['A','B'].map(name=>({name,rules:[]}))};
 let download,ids,listener,writes=0;
 const el=id=>ids[id]??=new Element();
 globalThis.document={documentElement:{},getElementById:el,body:new Element(),querySelectorAll:()=>[],createElement:()=>new Element()};
 globalThis.location={pathname:'/popup.html'};
 globalThis.Option=class{};
 globalThis.confirm=()=>true;
 const calls=[];
 globalThis.chrome={tabs:{query:async()=>[{id:1}]},runtime:{sendMessage:async m=>{
  if(m.op==='range'||m.op==='sync')calls.push(m);
  return {ok:true,data:{audio:{tabId:1,capturing:true,state:'DETECTING',rms:0,peak:0,samples:[]},logs:[]}};
 }},storage:{local:{get:async()=>({library:structuredClone(library)}),set:async x=>{writes++;library=structuredClone(x.library)}},onChanged:{addListener(fn){listener=fn}}}};
 const interval=globalThis.setInterval,timeout=globalThis.setTimeout;
 const open=async n=>{
  ids={};await import('../dist/popup.js?session='+n);await new Promise(r=>setImmediate(r));
 };
 const select=async n=>{el('shows').value=String(n);await el('shows').onchange()};
 const type=(id,value)=>{el(id).value=value;el('rangeRow').input()};
 const save=()=>el('applyRange').onclick();
 const backup=async()=>{
  download=undefined;globalThis.setTimeout=()=>0;
  try{await el('export').onclick()}finally{globalThis.setTimeout=timeout}
  if(!download)return;
  const text=await (await fetch(download)).text();
  URL.revokeObjectURL(download);
  return JSON.parse(text);
 };
 try{
  globalThis.setInterval=()=>0;
  await open(1);
  assert.equal(el('rangeBox').hidden,false);
  assert.equal(el('applyRange').hidden,true);
  const empty=await backup();
  assert.ok(empty.shows.every(s=>!('quietRange' in s)));
  type('fromMin','5');
  await save();
  assert.equal(el('fromMin').value,'5');
  assert.equal(el('applyRange').hidden,false);
  type('remainMin','7');
  type('remainSec','65');
  await save();
  assert.equal(el('remainSec').value,'65');
  assert.equal(el('fromMin').value,'5');
  type('remainSec','0');type('remainSec','00');
  assert.equal(await backup(),undefined);
  assert.equal(el('applyRange').hidden,false);
  assert.equal(writes,0);assert.equal(calls.length,0);
  await save();
  assert.deepEqual(calls.at(-1).quietRange,[300,420,'end']);
  assert.equal(el('applyRange').hidden,true);
  assert.equal(el('fromMin').value,'05');
  type('remainMin','');type('remainMin','7');
  assert.equal(el('applyRange').hidden,false);
  type('remainMin','12');
  await listener({library:{newValue:structuredClone(library)}},'local');
  assert.equal(el('remainMin').value,'12');
  assert.equal(writes,1);
  await save();
  await select(1);
  assert.equal(el('remainMin').value,'');
  await select(0);await open(2);
  assert.equal(el('remainMin').value,'12');
  const saved=await backup();
  assert.deepEqual(saved.shows[0].quietRange,[300,720,'end']);
  assert.ok(!('quietRange' in saved.shows[1]));
  library={version:2,selected:0,shows:[]};await open(3);
  el('file').files=[new Blob([JSON.stringify(saved)])];await el('file').onchange();
  assert.deepEqual(library,saved);
  assert.equal(el('fromMin').value,'05');
  assert.equal(inRange(calls.at(-1).quietRange,500,2700),true);
  for(const id of ['fromMin','fromSec','remainMin','remainSec'])type(id,'');
  assert.equal(el('applyRange').hidden,false);
  await save();
  assert.equal(calls.at(-1).quietRange,undefined);
  await open(4);
  assert.deepEqual(await backup(),empty);
 }finally{globalThis.setInterval=interval;globalThis.setTimeout=timeout}
});
