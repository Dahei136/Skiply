// A mocked Web Audio/Chrome integration test. No actual audio or protected media.
import {test} from 'node:test';
import assert from 'node:assert/strict';
test('audio lifecycle: output remains connected during pause, resumes, fully stops',async()=>{
  let handler,node;
  const video={currentTime:0,rate:1,doc:'a',element:1,source:'s',url:'u',duration:100};
  const moves=[];
  globalThis.AudioWorkletNode=class{port={};constructor(){node=this} connect(){} disconnect(){}};
  const track={stopped:false,stop(){this.stopped=true;},addEventListener(){}};
  const stream={get active(){return !track.stopped;},getTracks:()=>[track],getAudioTracks:()=>[track]};
  const source={connections:new Set(),connect(x){this.connections.add(x);},disconnect(x){this.connections.delete(x);}};
  const destination={speaker:true};
  let closed=false;
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{mediaDevices:{getUserMedia:async c=>{
    assert.equal(c.audio.mandatory.chromeMediaSource,'tab');assert.equal(c.video,false);return stream;
  }}}});
  globalThis.AudioContext=class {
    sampleRate=48000;audioWorklet={addModule:async()=>{}};state='suspended';destination=destination;
    createMediaStreamSource(){return source;}
    createAnalyser(){return {fftSize:1024,getFloatTimeDomainData(b){b.fill(.25);}};}
    async resume(){this.state='running';}
    async close(){closed=true;this.state='closed';}
  };
  globalThis.chrome={runtime:{getURL:x=>x,sendMessage:async m=>{
    if(m.op==='move'){moves.push(m);return {ok:true,data:{before:3.1,target:90}}}
    return {ok:true,data:video}
  },onMessage:{addListener:f=>handler=f}}};
  await import('../dist/offscreen.js');
  function send(op,extra={}){
    return new Promise((resolve,reject)=>handler({target:'audio',op,...extra},{},r=>r.ok?resolve(r.data):reject(new Error(r.error))));
  }
  try{
    const nativeTimer=globalThis.setInterval;
    let poll;
    globalThis.setInterval=fn=>{poll=fn;return null};
    let position={...video,currentTime:1200,duration:2700};
    const original=chrome.runtime.sendMessage;
    chrome.runtime.sendMessage=async m=>m.op==='position'?{ok:true,data:{...position}}:original(m);
    try{
      await send('start',{streamId:'mock',tabId:7,video:{...position},rules:[],quietRange:[300,2280]});
      const check=async state=>{
        const a=await send('status');assert.equal(a.state,state);assert.equal(a.detecting,state==='DETECTING');
      };
      const step=async fields=>{Object.assign(position,fields);await poll()};
      await check('EXCLUDED');
      await step({currentTime:299});await check('DETECTING');
      await step({currentTime:300});await check('EXCLUDED');
      await step({currentTime:2280});await check('DETECTING');
      await step({doc:'b',url:'b',currentTime:800});await check('EXCLUDED');
      await step({currentTime:2300});await check('DETECTING');
      await step({doc:'next',url:'next',currentTime:800});await check('EXCLUDED');
      await step({currentTime:2280});await check('DETECTING');
      await send('range',{quietRange:[300,300,'end']});await check('EXCLUDED');
      await step({currentTime:2399});await check('EXCLUDED');
      await step({currentTime:2400});await check('DETECTING');
      await step({currentTime:2300,duration:2400});await check('DETECTING');
      await step({currentTime:2099});await check('EXCLUDED');
      await step({currentTime:2100});await check('DETECTING');
      await send('range',{quietRange:[100,2400]});await check('EXCLUDED');
      await send('range');await check('DETECTING');
      await step({doc:'d',url:'d',currentTime:600,duration:2700});await check('DETECTING');
      await send('stop');track.stopped=false;closed=false;source.connections.clear();
    }finally{globalThis.setInterval=nativeTimer;chrome.runtime.sendMessage=original}
    await send('start',{streamId:'mock',tabId:7,video,rules:[]});node.port.onmessage({data:new Float32Array(4800).fill(.25)});
    await new Promise(r=>setTimeout(r,150));
    let a=await send('status');
    assert.equal(a.capturing,true);assert.equal(a.detecting,true);assert.equal(a.rms,.25);
    assert.ok(a.scans>=1);assert.equal(source.connections.size,2);assert.ok(source.connections.has(destination));
    await send('range',{quietRange:[0,50,'end']});a=await send('status');const scans=a.scans;
    assert.equal(a.detecting,false);assert.equal(a.capturing,true);assert.equal(source.connections.size,1);assert.ok(source.connections.has(destination));
    await new Promise(r=>setTimeout(r,150));assert.equal((await send('status')).scans,scans);
    await send('range');assert.equal((await send('status')).detecting,true);assert.equal(source.connections.size,2);
    const samples=Array.from({length:50},(_,k)=>Float32Array.from({length:4800},(_,i)=>.002*Math.sin(i*(.03+(k*17%23)*.009))));
    const feed=p=>node.port.onmessage?.({data:p});
    await send('sample');samples.forEach(feed);
    const fp=await send('getDraft');assert.equal(fp.length,50);
    await send('sync',{rules:[{name:'test',on:true,seconds:90,fp}]});
    samples.forEach(p=>feed(p.map(x=>x*10)));
    await new Promise(r=>setTimeout(r,10));
    assert.equal(moves.length,1);assert.ok(Math.abs(moves[0].delta-86.9)<.01);
    assert.equal((await send('status')).state,'DETECTING');
    assert.equal(moves.length,1);
    assert.deepEqual((await send('status')).blocked,[0]);
    await send('stop');a=await send('status');assert.equal(a.capturing,false);assert.equal(track.stopped,true);assert.equal(closed,true);
  }finally{await send('stop');}
});
