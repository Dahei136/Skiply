// Runs in the isolated world; injected only after user opens the extension.
(() => {
  type Info = import('./model.js').VideoInfo;
  type Snap = import('./model.js').Snapshot;
  type Monitor = { snapshot(): Snap; seek(): {before:number;target:number;actual:number}; dispose():void };
  const scope = globalThis as typeof globalThis & { __skiply?: Monitor };
  if (scope.__skiply) return;
  let chosen: HTMLVideoElement | null = null;
  let oldUrl = location.href;
  let oldSource = '';
  let oldTime = 0;
  let oldDuration = -1;
  const emit = (kind:string,detail:string) => {
    try { void chrome.runtime.sendMessage({target:'worker',op:'log',kind,detail}).catch(()=>dispose()); }
    catch { dispose(); }
  };
  const safeUrl = () => location.origin + location.pathname;
  const candidates = () => Array.from(document.querySelectorAll('video'));
  function select(): HTMLVideoElement | null {
    const score = (v:HTMLVideoElement) => {
      const r=v.getBoundingClientRect();
      const visible = r.width>0 && r.height>0 && getComputedStyle(v).visibility!=='hidden';
      return (!v.paused && !v.ended ? 1e12 : 0) + (visible ? r.width*r.height : 0) + (v.readyState>0 ? 1 : 0);
    };
    return candidates().sort((a,b)=>score(b)-score(a))[0] ?? null;
  }
  function source(v:HTMLVideoElement):string {
    return v.currentSrc || v.getAttribute('src') || Array.from(v.querySelectorAll('source')).map(s=>s.src).join('|');
  }
  function sourceType(v:HTMLVideoElement):string {
    const s=source(v);
    return v.srcObject ? 'MediaStream' : s.startsWith('blob:') ? 'blob / MSE' : s.startsWith('data:') ? 'data' : s ? 'URL' : 'unknown';
  }
  function tick() {
    if(location.href!==oldUrl) { oldUrl=location.href; emit('URL','页面地址变化：'+safeUrl()+'（查询参数不保存）'); }
    const next=select();
    if(next!==chosen) {
      chosen=next;oldSource=next?source(next):'';oldTime=next?.currentTime??0;oldDuration=next?.duration??-1;
      emit('VIDEO',next?'已发现/更换 video 元素':'没有检测到 video 元素');
    }
    if(!chosen)return;
    const s=source(chosen);
    if(s!==oldSource){oldSource=s;emit('SOURCE','视频源变化 · '+sourceType(chosen));}
    const time=chosen.currentTime;
    if(oldTime>15 && time<5)emit('EPISODE?','进度返回开头（可能换集，也可能手动拖动）');
    if(Number.isFinite(chosen.duration)&&Math.abs(chosen.duration-oldDuration)>1){
      oldDuration=chosen.duration;emit('DURATION','总时长变化：'+oldDuration.toFixed(1)+' s');
    }
    oldTime=time;
  }
  const eventNames=['loadedmetadata','loadstart','emptied','playing','ended','seeked','error','encrypted'];
  const listener=(e:Event)=>{
    if(e.target instanceof HTMLVideoElement && e.target===select()) {
      emit('MEDIA',e.type + ' · '+e.target.currentTime.toFixed(1)+' s');tick();
    }
  };
  const doc=Math.random().toString(36);
  const ids=new WeakMap<HTMLVideoElement,number>();let seq=0;
  function snapshot():Snap {
    const v=select(); if(!v)return {video:null,count:0};
    const r=v.getBoundingClientRect();
    const seekable:[number,number][]=[];
    for(let i=0;i<v.seekable.length;i++)seekable.push([v.seekable.start(i),v.seekable.end(i)]);
    if(!ids.has(v))ids.set(v,++seq);
    const title=[globalThis.navigator?.mediaSession?.metadata?.title,v.title,
      document.querySelector?.('meta[property="og:video:title"]')?.getAttribute('content'),
      document.querySelector?.('h1')?.textContent,
      document.querySelector?.('meta[property="og:title"]')?.getAttribute('content'),document.title]
      .map(t=>t?.trim()).find(Boolean)?.slice(0,250)??'';
    const video:Info={title,doc,element:ids.get(v),url:location.href,source:source(v).slice(0,512),ended:v.ended,seeking:v.seeking,currentTime:v.currentTime,duration:Number.isFinite(v.duration)?v.duration:null,
      paused:v.paused,rate:v.playbackRate,width:r.width,height:r.height,seekable,sourceType:sourceType(v)};
    return {video,count:candidates().length};
  }
  function seek(delta=10,back=false) {
    const v=select();if(!v)throw new Error('未找到视频');
    if(!Number.isFinite(v.duration))throw new Error('直播或未知总时长，不执行测试跳转');
    const before=v.currentTime;let target=Math.min(v.duration,before+delta);
    let contained=false;
    for(let i=0;i<v.seekable.length;i++){
      if(before>=v.seekable.start(i)-.1&&before<=v.seekable.end(i)+.1){
        target=Math.max(v.seekable.start(i),Math.min(target,v.seekable.end(i)));contained=true;break;
      }
    }
    if(!contained||(!back&&target<=before)||(back&&target<0))throw new Error('当前位置无法跳转');
    v.currentTime=target;
    emit('SEEK','请求 '+before.toFixed(1)+' → '+target.toFixed(1)+' s');
    return {before,target,actual:v.currentTime};
  }
  const full=()=>emit('FULLSCREEN',document.fullscreenElement?'进入播放器全屏':'退出播放器全屏');
  const denied=()=>emit('FULLSCREEN','网页全屏请求失败');
  document.addEventListener('fullscreenchange',full);
  document.addEventListener('fullscreenerror',denied);
  function dispose() { document.removeEventListener('fullscreenchange',full);document.removeEventListener('fullscreenerror',denied); clearInterval(timer);eventNames.forEach(n=>document.removeEventListener(n,listener,true));delete scope.__skiply; }
  eventNames.forEach(n=>document.addEventListener(n,listener,true));
  const timer=setInterval(tick,1000);
  scope.__skiply={snapshot,seek,dispose};
  emit('ATTACH','已连接 '+safeUrl());tick();
})();
