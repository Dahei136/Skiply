import {emptyAudio} from './model.js';
import type {AudioStatus} from './model.js';
let status=emptyAudio();
let stream:MediaStream|null=null;
let ctx:AudioContext|null=null;
let source:MediaStreamAudioSourceNode|null=null;


let recorder:MediaRecorder|null=null;
let recordTimer:ReturnType<typeof setTimeout>|null=null;
let recordingCancelled=false;
let generation=0;
const notify=(kind:string,detail:string,tabId=status.tabId)=> {
  if(tabId!==null)void chrome.runtime.sendMessage({target:'worker',op:'audioLog',tabId,kind,detail}).catch(()=>{});
};
import {feature,match,usable,threshold,episode,inRange} from './core.js';
import type {Rule} from './core.js';
let node:AudioWorkletNode|null=null;
let rules:Rule[]=[],live:number[][]=[],draft:number[][]|null=null;
let state='OFF',message='',score=0,last:any=null;
let pending=false,collect=false,blocked=new Set<number>(),cool=0;
let lastBlock=0,sampleStart=0,peakMax=0,quiet=0,watch:any,watching=false,lastHit=-1,streak=0;
function reset(){live=[];score=0;lastHit=-1;streak=0}
function note(s:string){message=s;notify('SMART',s)}
function mode(next:string){
 state=next;reset();
 if(next==='DETECTING')resumeAnalysis();else pauseAnalysis();
}
async function bridge(op:string,extra:object={}){
 const r=await chrome.runtime.sendMessage({target:'worker',op,tabId:status.tabId,...extra});
 if(!r?.ok)throw Error(r?.error||'页面未响应');return r.data;
}
function cancelSample(reason:string){
 if(collect){collect=false;draft=null;note(reason)}
}
let quietRange:import('./core.js').QuietRange|undefined;
function followPosition(time:number,force=false,duration=last?.duration){
 if(!force&&['OFF','SKIPPING'].includes(state))return;
 const next=inRange(quietRange,time,duration)?'EXCLUDED':'DETECTING';
 if(next===state)return;
 if(next==='EXCLUDED')cancelSample('进入无需检测时段，采样已中止');
 mode(next);
}
async function poll(){
 if(watching||!status.capturing)return;
 if(collect&&Date.now()-sampleStart>8500)cancelSample('采样超时，请检查音轨或播放状态');
 const token=generation;watching=true;
 try{
  const v=await bridge('position');if(token!==generation)return;
  if(!v){cancelSample('视频不可用，重新采样');reset();return}
  const changed=!pending&&episode(last,v);
  if(changed){
   cancelSample('换集时取消采样');blocked.clear();cool=0;
   message='';
  }
  if(!pending)followPosition(v.currentTime,changed,v.duration);
  if(!pending&&last&&(v.paused||v.seeking||Math.abs(v.currentTime-last.currentTime)>2||v.rate!==last.rate)){
   cancelSample('采样中断，请保持连续正常播放');reset();
  }
  last=v;

 }catch{if(token===generation){reset();cancelSample('页面暂时不可用')}}finally{watching=false}
}
async function jump(index:number,end:number){
 const r=rules[index],token=generation;
 if(pending||!last)return;
 pending=true;
 const old=state,anchor=last;mode('SKIPPING');
 try{
  const result=await bridge('move',{doc:anchor.doc,element:anchor.element,source:anchor.source,url:anchor.url,
    range:quietRange,delta:r.seconds-end,at:Date.now()});
  if(token!==generation||state!=='SKIPPING')return;
  blocked.add(index);
   followPosition(result.target,true);
   message='';notify('SMART',r.name+' · '+result.before.toFixed(1)+' → '+result.target.toFixed(1)+' 秒');
 }catch(e){
  if(token===generation&&state==='SKIPPING'){mode(old);note('跳转未确认 · '+String(e))}
 }finally{if(token===generation){pending=false;cool=Date.now()+1500}}
}
function block(p:Float32Array){
 if(!ctx||!status.detecting)return;lastBlock=Date.now();
 let sum=0,peak=0;for(const x of p){sum+=x*x;peak=Math.max(peak,Math.abs(x))}
 status.rms=Math.sqrt(sum/p.length);status.peak=peak;peakMax=Math.max(peakMax,peak);status.scans++;
 quiet=status.rms<1e-5?quiet+1:0;
 status.samples=Array.from({length:128},(_,i)=>p[i]/Math.max(.0001,peak));
 if(!last||last.paused||last.seeking||last.rate!==1||pending||status.recording)return;
 if(collect&&draft){
  draft.push(feature(p,ctx.sampleRate));
  if(draft.length===50){
   collect=false;
   if(!usable(draft)){draft=null;note('静音过多或变化不足，请重新采样')}
   else note('5 秒指纹已生成，请保存规则');
  }
  return;
 }
 if(draft||Date.now()<cool||!rules.length)return;
 live.push(feature(p,ctx.sampleRate));if(live.length>30)live.shift();
 if(live.length<30)return;
 let best=-1,end=0;score=0;
 rules.forEach((r,i)=>{
  if(!r.on||blocked.has(i))return;
  const m=match(live,r.fp);if(m.score>score){score=m.score;end=m.end;best=i}
 });
 streak=score>=threshold?(lastHit===best?streak+1:1):0;lastHit=best;
 if(streak>=2&&best>=0&&rules[best].seconds>end+.1)void jump(best,end);
}
function pauseAnalysis(){
 if(node&&source){try{source.disconnect(node);node.disconnect();node.port.onmessage=null}catch{}}
 node=null;status.detecting=false;status.samples=[];status.rms=0;status.peak=0;
}
function resumeAnalysis(){
 if(!source||!ctx||!stream?.active)throw Error('音频流已结束');
 if(node)return;
 node=new AudioWorkletNode(ctx,'blocks',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[1]});
 node.port.onmessage=e=>block(e.data);
 source.connect(node);node.connect(ctx.destination); // silent output, direct speaker path remains
 status.detecting=true;lastBlock=Date.now();
}
async function stop(reason='用户停止采集') {
  clearInterval(watch);state="OFF";pending=false;last=null;draft=null;collect=false;blocked.clear();reset();generation++;const previous=status.tabId;
  pauseAnalysis();
  if(recorder&&recorder.state!=='inactive'){recordingCancelled=true;recorder.stop();}
  if(recordTimer!==null)clearTimeout(recordTimer);recordTimer=null;
  const oldStream=stream,oldCtx=ctx;
  stream=null;ctx=null;source=null;recorder=null;status=emptyAudio();
  oldStream?.getTracks().forEach(t=>t.stop());
  if(oldCtx&&oldCtx.state!=='closed')await oldCtx.close();
  notify('AUDIO',reason,previous);
}
async function start(id:string,tabId:number) {
  if(stream)throw new Error('已有采集，请先停止');
  const token=++generation;
  status=emptyAudio();status.tabId=tabId;
  try {
    const constraints={audio:{mandatory:{chromeMediaSource:'tab',chromeMediaSourceId:id}},video:false};
    const acquired=await navigator.mediaDevices.getUserMedia(constraints as unknown as MediaStreamConstraints);
    if(token!==generation){acquired.getTracks().forEach(t=>t.stop());throw new Error('采集已取消');}
    stream=acquired;
    if(!stream.getAudioTracks().length)throw new Error('没有音轨');
    ctx=new AudioContext();source=ctx.createMediaStreamSource(stream);
    // tabCapture redirects tab audio; route it back to speakers exactly once.
    source.connect(ctx.destination);
    await ctx.resume();
    if(token!==generation)throw new Error('采集已取消');
    if(ctx.state!=='running')throw new Error('AudioContext 未运行');
    await ctx.audioWorklet.addModule(chrome.runtime.getURL('blocks.js'));
    if(token!==generation)throw Error('启动已取消');
    status.capturing=true;blocked.clear();pending=false;peakMax=quiet=cool=0;message='';followPosition(last?.currentTime,true);
    watch=setInterval(poll,500);
    stream.getTracks().forEach(t=>t.addEventListener('ended',()=>{if(token===generation)void stop('浏览器结束采集');}));
    notify('AUDIO','采集启动，音频已连接扬声器');
  } catch(e) {
    if(token===generation)await stop('采集启动失败');
    throw e;
  }
}
async function record():Promise<{url:string;filename:string;bytes:number}> {
  if(!stream?.active||!status.detecting)throw new Error('请先开启采集与检测');
  if(status.recording)throw new Error('正在录制');
  const preferred=['audio/webm;codecs=opus','audio/webm','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t));
  const mr=preferred?new MediaRecorder(stream,{mimeType:preferred}):new MediaRecorder(stream);
  recorder=mr;recordingCancelled=false;status.recording=true;
  const chunks:Blob[]=[];
  return new Promise((resolve,reject)=>{
    const cleanup=()=>{if(recordTimer!==null)clearTimeout(recordTimer);recordTimer=null; if(recorder===mr){recorder=null;status.recording=false;}};
    mr.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
    mr.onerror=()=>{cleanup();reject(new Error('MediaRecorder 录制失败'));};
    mr.onstop=()=>{
      const cancelled=recordingCancelled||recorder!==mr;
      cleanup();
      if(cancelled){reject(new Error('录制已取消'));return;}
      const blob=new Blob(chunks,{type:mr.mimeType||'audio/webm'});
      if(!blob.size){reject(new Error('录制文件为空'));return;}
      const reader=new FileReader();
      reader.onerror=()=>reject(new Error('音频导出失败'));
      reader.onload=()=>resolve({url:String(reader.result),filename:'Skiply-test-'+Date.now()+(blob.type.includes('mp4')?'.m4a':'.webm'),bytes:blob.size});
      reader.readAsDataURL(blob);
    };
    try { mr.start();recordTimer=setTimeout(()=>{if(mr.state!=='inactive')mr.stop();},5000); }
    catch(e){cleanup();reject(e);}
  });
}
chrome.runtime.onMessage.addListener((m:any,_sender:any,reply:(r:any)=>void)=>{
  if(m?.target!=='audio')return false;
  void (async()=>{
    switch(m.op){
      case 'status':return {...status,state,message,score,quiet,stalled:status.detecting&&Date.now()-lastBlock>2500,peakMax,collect,progress:draft?.length??0,ready:!!draft&&!collect,blocked:[...blocked],track:stream?.getAudioTracks()[0]?.muted?'muted':'live',context:ctx?.state??'none',capturing:!!stream?.active&&status.capturing};
      case 'start':quietRange=m.quietRange;rules=m.rules;last=m.video;await start(m.streamId,m.tabId);return true;
      case 'stop':await stop();return true;
      case 'range':quietRange=m.quietRange;followPosition(last?.currentTime);return true;
      case 'sync':if(pending)throw Error('正在跳转，请稍后再同步');quietRange=m.quietRange;followPosition(last?.currentTime);rules=m.rules;blocked.clear();collect=false;draft=null;reset();note('规则已更新');return true;
      case 'sample':
        if(state!=='DETECTING'||status.recording||!last||last.paused||last.rate!==1)throw Error('请先以 1× 播放视频并开启检测');
        reset();draft=[];sampleStart=Date.now();collect=true;note('采样中，请保持连续播放');return true;
      case 'discard':draft=null;collect=false;reset();note('已放弃样本');return true;
      case 'getDraft':if(!draft||collect)throw Error('没有可用样本');return draft;
      case 'record':return await record();
      default:throw new Error('未知音频命令');
    }
  })().then(data=>reply({ok:true,data}),e=>reply({ok:false,error:String(e?.message??e)}));
  return true;
});
