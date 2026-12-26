import {emptyAudio} from './model.js';
import type {Snapshot,LogEntry,AudioStatus} from './model.js';
type Attached={origin:string};
type FrameResult={frameId:number;result?:Snapshot};
let queue=Promise.resolve();
function log(tabId:number,kind:string,detail:string):Promise<void>{
  const task=queue.then(async()=>{
    const key='logs:'+tabId;
    const entries:LogEntry[]=(await chrome.storage.session.get(key))[key]??[];
    entries.push({time:new Date().toISOString(),kind,detail:detail.slice(0,300)});
    await chrome.storage.session.set({[key]:entries.slice(-120)});
  });
  queue=task.catch(()=>{});return task;
}
async function getAttached(tabId:number):Promise<Attached|undefined>{
  const key='attached:'+tabId;return (await chrome.storage.session.get(key))[key];
}
async function setAttached(tabId:number,value:Attached){
  await chrome.storage.session.set({['attached:'+tabId]:value});
}
async function hasOffscreen():Promise<boolean>{
  return (await chrome.runtime.getContexts({contextTypes:['OFFSCREEN_DOCUMENT'],documentUrls:[chrome.runtime.getURL('offscreen.html')]})).length>0;
}
let creating:Promise<void>|null=null;
async function ensureOffscreen(){
  if(await hasOffscreen())return;
  if(!creating)creating=chrome.offscreen.createDocument({url:'offscreen.html',reasons:['USER_MEDIA'],justification:'Analyze user-initiated tab audio and route it to the speakers.'}).finally(()=>{creating=null;});
  await creating;
}
async function audio(op:string,payload:object={}):Promise<any>{
  const result=await chrome.runtime.sendMessage({target:'audio',op,...payload});
  if(!result?.ok)throw new Error(result?.error??'音频引擎没有响应');
  return result.data;
}
async function audioStatus():Promise<AudioStatus>{
  if(!await hasOffscreen())return emptyAudio();
  try{return await audio('status');}catch{return emptyAudio();}
}
async function inject(tabId:number) {
  // activeTab authorizes the top frame and same-origin accessible frames.
  try {await chrome.scripting.executeScript({target:{tabId,allFrames:true},files:['content.js']});}
  catch {await chrome.scripting.executeScript({target:{tabId},files:['content.js']});}
}
async function frames(tabId:number):Promise<FrameResult[]>{
  const func=()=> (globalThis as any).__skiply?.snapshot()??null;
  try{return await chrome.scripting.executeScript({target:{tabId,allFrames:true},func});}
  catch{return await chrome.scripting.executeScript({target:{tabId},func});}
}
function pick(results:FrameResult[]){
  const rank=(x:FrameResult)=>{
    const v=x.result?.video;return v?(!v.paused?1e12:0)+v.width*v.height:-1;
  };
  return results.filter(x=>x.result?.video).sort((a,b)=>rank(b)-rank(a))[0];
}
async function setup(tabId:number){
  const tab=await chrome.tabs.get(tabId);
  if(!tab.url||!/^https?:\/\//.test(tab.url))throw new Error('请打开普通 HTTP(S) 视频网页');
  const origin=new URL(tab.url).origin;
  const previous=await getAttached(tabId);
  await inject(tabId);
  const result=pick(await frames(tabId));
  const info=result?.result?.video;
  if(!previous||previous.origin!==origin){
    await setAttached(tabId,{origin});
    await log(tabId,'SESSION','连接测试页面 · '+origin);
  }
}
async function stopForTab(tabId:number,detail:string){
  const a=await audioStatus();
  if(a.tabId===tabId){try{await audio('stop');}finally{await log(tabId,'AUDIO',detail);}}
}
let busy=false;
async function serial<T>(fn:()=>Promise<T>):Promise<T>{
  if(busy)throw new Error('正在执行另一项音频操作，请稍候');
  busy=true;try{return await fn();}finally{busy=false;}
}
async function command(m:any,sender:any){
  if(m.op==='log'){
    if(typeof sender.tab?.id!=='number')throw new Error('Invalid sender');
    await log(sender.tab.id,m.kind,m.detail);return true;
  }
  if(m.op==='position'||m.op==='move'){
    if(sender.url!==chrome.runtime.getURL('offscreen.html'))throw Error('无效来源');
    const id=m.tabId,attached=await getAttached(id);
    if(!attached)return null;
    const tab=await chrome.tabs.get(id);
    if(!tab.url||new URL(tab.url).origin!==attached.origin)throw Error('站点变化');
    const best=pick(await frames(id));
    if(m.op==='position')return best?.result?.video??null;
    if(!best)throw Error('没有可用播放器');
    const [res]=await chrome.scripting.executeScript({target:{tabId:id,frameIds:[best.frameId]},args:[m],func:async(req:any)=>{
      const controller=(globalThis as any).__skiply,v=controller?.snapshot().video;
      if(!v||['doc','element','source','url'].some(k=>req[k]!==v[k])||v.seeking)return null;
      if(req.range){
        const [start,value,kind]=req.range;
        const end=kind==='end'?v.duration-value:value;
        if(v.currentTime>=start&&v.currentTime<end)return null;
      }
      const lag=(Date.now()-req.at)/1000;
      if((v.paused||v.rate!==1||lag>1))return null;
      const delta=req.delta-lag;
      if(delta<.1)return null;
      const target=Math.min(v.duration,v.currentTime+delta);
      if(!v.seekable.some(([a,b]:number[])=>a<=target&&target<=b+.05))return null;
      const result=controller.seek(delta);
      for(let i=0;i<15;i++){
        await new Promise(done=>setTimeout(done,100));
        const after=controller.snapshot().video;
        if(!after||after.element!==v.element||after.source!==v.source)return null;
        if(!after.seeking&&Math.abs(after.currentTime-result.target)<1.7)return result;
      }
      return null;
    }});
    if(!res?.result)throw Error('播放器未确认目标位置');
    return res.result;
  }
  if(m.op==='audioLog'){
    if(sender.url!==chrome.runtime.getURL('offscreen.html'))throw new Error('Invalid audio sender');
    await log(m.tabId,m.kind,m.detail);return true;
  }
  if(!['popup.html','panel.html'].some(path=>sender.url===chrome.runtime.getURL(path)))throw new Error('Invalid UI sender');
  const tabId=Number(m.tabId);
  if(!Number.isInteger(tabId))throw new Error('没有活动标签页');
  switch(m.op){
    case 'attach':await setup(tabId);return true;
    case 'status': {
      let video=null,found=0,frameId=null,videoError='';
      const attached=await getAttached(tabId);
      if(attached){
        try{
          const all=await frames(tabId),best=pick(all);
          video=best?.result?.video??null;frameId=best?.frameId??null;
          found=all.reduce((n,x)=>n+(x.result?.count??0),0);
        }catch(e){videoError=String((e as Error).message??e);}
      }
      if(video){delete (video as any).source;delete (video as any).url;}
      const key='logs:'+tabId;
      const tabTitle=video?.title?'':(await chrome.tabs.get(tabId)).title;
      return {title:video?.title||tabTitle||'',video,found,frameId,videoError,attached:!!attached,
        audio:await audioStatus(),logs:(await chrome.storage.session.get(key))[key]??[]};
    }
    case 'skip':{
      const best=pick(await frames(tabId));
      if(!best)throw new Error('未找到可控制的视频');
      const [result]=await chrome.scripting.executeScript({target:{tabId,frameIds:[best.frameId]},args:[m.delta===-5?-5:m.delta===5?5:10],func:(delta:number)=>{
        const monitor=(globalThis as any).__skiply;
        if(!monitor)throw new Error('页面已变化，请重新连接');
        return monitor.seek(delta,delta<0);
      }});
      if(!result?.result)throw new Error('跳转失败');
      return result.result;
    }
    case 'start':return serial(async()=>{
      const existing=await audioStatus();
      if(existing.capturing)throw new Error('已有标签页正在采集，请先停止');
      await setup(tabId);
      await ensureOffscreen();
      // Called as a result of the user invoking the action popup.
      const streamId=await chrome.tabCapture.getMediaStreamId({targetTabId:tabId});
      await audio('start',{streamId,tabId,quietRange:m.quietRange,rules:m.rules,video:pick(await frames(tabId))?.result?.video??null});return true;
    });
    case 'range':case 'sample':case 'sync':case 'discard':case 'getDraft':case 'stop':return serial(async()=>{
      const a=await audioStatus();
      if(a.tabId!==tabId)throw new Error('当前标签页没有采集');
      return await audio(m.op,{quietRange:m.quietRange,rules:m.rules});
    });
    case 'record':return serial(async()=>{
      const a=await audioStatus();
      if(a.tabId!==tabId||!m.authorized)throw new Error('请确认这是自己拥有或获准录制的测试音频');
      const clip=await audio('record');
      // If navigation or tab close stopped the stream, do not export.
      const after=await audioStatus();
      if(after.tabId!==tabId||!after.capturing)throw new Error('采集已终止，取消下载');
      await chrome.downloads.download({url:clip.url,filename:clip.filename,saveAs:true});
      await log(tabId,'RECORD','约 5 秒授权测试音频 · '+clip.bytes+' bytes');
      return {bytes:clip.bytes};
    });
    case 'clear':await queue;await chrome.storage.session.remove('logs:'+tabId);return true;
    case 'disconnect':{
      await stopForTab(tabId,'用户断开页面');
      const dispose=()=> (globalThis as any).__skiply?.dispose();
      try{await chrome.scripting.executeScript({target:{tabId,allFrames:true},func:dispose});}
      catch{try{await chrome.scripting.executeScript({target:{tabId},func:dispose});}catch{}}
      await chrome.storage.session.remove('attached:'+tabId);return true;
    }
    default:throw new Error('未知指令');
  }
}
chrome.runtime.onMessage.addListener((m:any,sender:any,reply:(r:any)=>void)=>{
  if(m?.target!=='worker')return false;
  void command(m,sender).then(data=>reply({ok:true,data}),e=>reply({ok:false,error:String(e?.message??e)}));
  return true;
});
chrome.tabs.onUpdated.addListener((tabId:number,change:any,tab:any)=>{
  void (async()=>{
    const attached=await getAttached(tabId);if(!attached)return;
    if(change.url||change.status==='loading'||change.status==='complete'){
      const url=change.url??tab.url;
      if((url&&new URL(url).origin!==attached.origin)||(!url&&change.status==='complete')){
        await stopForTab(tabId,'跨站导航或权限丢失，自动停止采集');
        await chrome.storage.session.remove('attached:'+tabId);return;
      }
      if(change.url)await log(tabId,'NAV','浏览器报告 URL 变化（不保存查询参数）');
      if(change.status==='loading')await log(tabId,'NAV','页面开始加载');
      if(change.status==='complete'){
        try{await inject(tabId);await log(tabId,'NAV','页面加载完成，重新连接监听器');}
        catch{await log(tabId,'WARN','重新连接失败，请再次打开扩展');}
      }
    }
  })().catch(()=>{});
});
chrome.tabs.onRemoved.addListener((tabId:number)=>{
  void stopForTab(tabId,'标签已关闭').finally(async()=>{
    await queue;await chrome.storage.session.remove(['attached:'+tabId,'logs:'+tabId]);
  });
});
