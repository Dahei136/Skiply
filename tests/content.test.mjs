import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
test('injected monitor reads actual fixture video, clamps seek and logs changes',async()=>{
  const js=await readFile(new URL('../dist/content.js',import.meta.url),'utf8');
  class Video{
    currentTime=20;duration=25;paused=false;ended=false;readyState=4;playbackRate=1;currentSrc='blob:test-one';srcObject=null;
    seekable={length:1,start:()=>0,end:()=>25};
    getBoundingClientRect(){return {width:640,height:360};}getAttribute(){return null;}querySelectorAll(){return [];}
  }
  const v=new Video(),events=[],log=[];let tick;
  const context=vm.createContext({
    HTMLVideoElement:Video,location:{href:'http://localhost/test',origin:'http://localhost',pathname:'/test'},
    document:{querySelectorAll:()=>[v],addEventListener:(n,f)=>events.push([n,f]),removeEventListener(){}},
    getComputedStyle:()=>({visibility:'visible'}),setInterval:f=>{tick=f;return 1;},clearInterval(){},
    chrome:{runtime:{sendMessage:async x=>log.push(x)}}
  });
  vm.runInContext(js,context);
  const monitor=context.__skiply;
  assert.equal(monitor.snapshot().video.currentTime,20);assert.equal(monitor.snapshot().count,1);
  context.document.title='Episode 01';assert.equal(monitor.snapshot().video.title,'Episode 01');
  v.title='Episode 02';assert.equal(monitor.snapshot().video.title,'Episode 02');
  context.navigator={mediaSession:{metadata:{title:'Episode 03'}}};assert.equal(monitor.snapshot().video.title,'Episode 03');
  assert.equal(monitor.seek().target,25);assert.equal(v.currentTime,25);
  assert.equal(monitor.seek(-5,true).target,20);
  v.currentTime=2;assert.equal(monitor.seek(-5,true).target,0);
  assert.equal(monitor.seek(5).target,5);
  v.seekable.start=()=>4;assert.equal(monitor.seek(-5,true).target,4);
  v.currentTime=23;assert.equal(monitor.seek(5).target,25);
  v.currentSrc='blob:test-two';v.currentTime=0;context.location.href+='?episode=2';tick();
  for(const kind of ['ATTACH','VIDEO','SEEK','URL','SOURCE','EPISODE?'])assert.ok(log.some(x=>x.kind===kind),kind);
  monitor.dispose();assert.equal(context.__skiply,undefined);
});
