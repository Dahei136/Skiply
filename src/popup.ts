import {t,message,setLanguage} from './i18n.js';
import {validate,readDigits,rangeChanged} from './core.js';
import type {Library,Rule} from './core.js';
const $=(id:string)=>document.getElementById(id) as any;
let tabId=-1,lib:Library={version:2,shows:[],selected:0},view:any={},a:any={},own=false,edit=-1,working=false;
const show=()=>lib.shows[lib.selected];
const rules=()=>show()?.rules??[];
const fmt=(x:number)=>Number.isFinite(x)?Math.floor(x/60)+':'+String(Math.floor(x%60)).padStart(2,'0'):'—';
function notice(text:string,error=false){if($('editor').open){$('editNotice').textContent=message(text);return}$('notice').textContent=message(text);$('notice').classList.toggle('error',error)}
async function rpc(op:string,extra:object={}){
 const r=await chrome.runtime.sendMessage({target:'worker',op,tabId,...extra});
 if(!r?.ok)throw Error(r?.error||t('后台没有响应'));return r.data;
}
function run(fn:()=>any){
 return async()=>{
  if(working)return;working=true;notice('');
  try{await fn()}catch(e){notice(String(e),true)}
  finally{working=false;await refresh()}
 };
}
function bind(id:string,fn:()=>any){$(id).onclick=run(fn)}
// Keep the last measured trace in the canvas during wind-up. CSS clips the
// ribbon from its free end, while the reel rotates in the opposite direction.
function draw(){
 $('deck').classList.toggle('running',own);
 if(!own)return;
 const c=$('wave'),g=c.getContext('2d'),data:number[]=a.samples??[];
 // CSS pixels: reel centre (20,24), radius 20. The strip starts underneath
 // the rim, with the outer curve exactly tangent to its lowest point.
 const w=Math.max(110,c.clientWidth||300);
 g.setTransform(c.width/w,0,0,c.height/48,0,0);
 g.clearRect(0,0,w,48);
 const length=Math.min(77,w*.36);
 const edge=(x:number,top:boolean)=>{
  const t=x/length,s=t*t*(3-2*t);
  return top?34.5-11.4*s:44-19.1*s+1.7*Math.sin(Math.PI*t)**2;
 };
 g.fillStyle='#87cefa';g.beginPath();g.moveTo(0,44);
 for(let i=1;i<=80;i++){const x=length*i/80;g.lineTo(x,edge(x,false))}
 for(let i=80;i>=0;i--){const x=length*i/80;g.lineTo(x,edge(x,true))}
 g.closePath();g.fill();
 g.fillStyle='#19212d';
 for(let x=8;x<length*.81;x+=3.65){
  const upper=edge(x,true),lower=edge(x,false),thick=lower-upper;
  for(const top of [true,false]){
   const y=top?upper+.224*thick:lower-.224*thick;
   const slope=(edge(x+.5,top)-edge(x-.5,top));
   const size=Math.min(1.56,thick*.22);
   g.save();g.translate(x,y);g.rotate(Math.atan(slope));
   g.fillRect(-size*.61,-size*.5,size*1.22,size);g.restore();
  }
 }
 g.strokeStyle='#87cefa';g.lineWidth=1.8;g.lineJoin='round';g.lineCap='round';
 g.beginPath();g.moveTo(length-.4,24);
 for(let i=0;i<data.length;i++){
  const u=i/Math.max(1,data.length-1),taper=Math.min(1,u*12,(1-u)*12);
  g.lineTo(length+u*(w-length-2),24-21*data[i]*taper);
 }
 if(!data.length)g.lineTo(w-2,24);
 g.stroke();
}
let refreshing=false;
async function refresh(){
 if(refreshing||tabId<0)return;refreshing=true;
 try{
  view=await rpc('status');a=view.audio;own=a.capturing&&a.tabId===tabId;
  const v=view.video,other=a.capturing&&!own,resting=own&&a.state==='EXCLUDED';
  const names:any={EXCLUDED:t('无需检测'),DETECTING:t('检测中'),SKIPPING:t('跳转中')};
  $('state').classList.toggle('detecting',!!own&&!a.collect&&!a.ready&&a.state==='DETECTING');
  $('state').textContent=other?t('其他标签运行中'):own?(a.collect?t('采样中'):a.ready?t('等待保存'):names[a.state]):t('已关闭');
  $('power').textContent=own?t('关闭 跳过检测'):t('开启 跳过检测');$('power').disabled=other||(!own&&!show());
  $('power').setAttribute('aria-pressed',String(own));
  const title=view.title||'—';
  $('playing').textContent=t('当前播放： ')+title;
  $('playing').title=title;
  $('time').textContent=v?fmt(v.currentTime)+' / '+fmt(v.duration):view.attached?t('未检测到视频'):t('开启后连接视频');
  $('bar').value=v?.duration?100*v.currentTime/v.duration:0;

  $('message').textContent=own?(v?.rate!==1&&v?t('请使用 1× 进行识别'):message(a.message)):'';
  $('signal').textContent=own?(resting?t('已暂停分析'):v?.paused?t('视频已暂停'):a.stalled?t('未收到音频帧，请重新开启'):a.quiet>19?t('持续静音，请检查音量'):a.peak?'':t('等待声音')):'';
  const range=v?.seekable?.find(([s,e]:number[])=>v.currentTime>=s-.1&&v.currentTime<=e+.1);
  const locked=!range||!Number.isFinite(v?.duration)||own&&(a.collect||a.state==='SKIPPING');
  $('rewind').disabled=locked||v.currentTime<=range[0];
  $('forward').disabled=locked||v.currentTime>=Math.min(v.duration,range[1]);
  $('sample').disabled=!own||a.state!=='DETECTING'||a.collect;
  $('sample').textContent=own&&a.collect?t('采样中 ')+(a.progress/10).toFixed(1)+t(' / 5 秒'):own&&a.ready?t('重新采样'):t('开始采样 · 5 秒');
  $('quality').textContent=own&&a.ready?t('指纹已生成，可保存'):own&&a.message?.includes('采样')?message(a.message):edit>=0?t('未重新采样时保留原指纹'):!own?t('请先开启插件再添加规则'):'';
  $('save').disabled=own&&a.collect||edit<0&&!(own&&a.ready);
  $('dev').textContent=own?'RMS '+a.rms.toFixed(6)+' · Peak '+a.peak.toFixed(6)+' · '+a.scans+t(' 帧 · ')+a.context+' / '+a.track:t('未采集');
  $('log').textContent=view.logs.slice().reverse().map((l:any)=>new Date(l.time).toLocaleTimeString(document.documentElement.lang)+' '+l.kind+' '+message(l.detail)).join('\n');
  $('record').disabled=!own||!a.detecting||a.collect;$('skip').disabled=!v;draw();
 }catch(e){notice(String(e),true)}finally{refreshing=false}
}
function editor(i:number){
 edit=i;const r=rules()[i];$('editTitle').textContent=i<0?t('添加跳过规则'):t('编辑跳过规则');$('editNotice').textContent='';
 $('name').value=r?.name??'';fillClock('skipTime',r?.seconds??90);
 $('editor').showModal();$('name').focus();
}
function fillClock(prefix:string,t?:number){
 const [m,s]=t===undefined?['','']:fmt(Math.round(t)).split(':');
 $(prefix+'Min').value=m?m.padStart(2,'0'):'';
 $(prefix+'Sec').value=s;
}
function readClock(prefix:string){
 const value=readDigits($(prefix+'Min').value,$(prefix+'Sec').value);
 fillClock(prefix,value);return value;
}
document.querySelectorAll<HTMLInputElement>('.clock input').forEach(input=>{
 input.onfocus=()=>input.select();
 input.oninput=()=>{input.value=input.value.replace(/[^0-9]/g,'')};
 input.onblur=()=>{if(input.value)input.value=input.value.padStart(2,'0')};
});
const rangeFields=()=>['fromMin','fromSec','remainMin','remainSec'].map(id=>String($(id).value));
// Input only updates the button. Keep it visible while typing, even when
// intermediate digits temporarily match the last saved time.
$('rangeRow').addEventListener('input',()=>{
 const fields=rangeFields();
 if(!show()?.quietRange&&!fields.some(Boolean))$('applyRange').hidden=true;
 else if(rangeChanged(show()?.quietRange,fields))$('applyRange').hidden=false;
});
function renderRange(){
 const q=show()?.quietRange;
 $('rangeBox').hidden=!show();
 fillClock('from',q?.[0]);fillClock('remain',q?.[1]);
 $('applyRange').hidden=true;
}
bind('applyRange',async()=>{
 const current=show();
 if(!current)return;
 const fields=rangeFields(),enabled=fields.some(Boolean);
 const old=current.quietRange;
 // Validate both clocks before changing either the model or the inputs.
 if(enabled){
  current.quietRange=[readDigits(fields[0],fields[1]),readDigits(fields[2],fields[3]),'end'];
 }else delete current.quietRange;
 try{await chrome.storage.local.set({library:validate(lib)})}
 catch(e){
  if(old)current.quietRange=old;else delete current.quietRange;
  throw e;
 }
 if(current!==show())return;
 if(rangeFields().every((value,i)=>value===fields[i]))renderRange();
 if(own)await rpc('range',{quietRange:current.quietRange});
 notice(enabled?t('已保存当前剧的时段'):t('已取消当前剧的时段'));
});
function library(resetRange=true){
 if(resetRange)renderRange();
 const hint=new Option(t('请添加新剧名/选择已有剧名'),'');hint.disabled=true;
 $('shows').classList.toggle('placeholder',!show());
 $('shows').replaceChildren(hint,...lib.shows.map((s,i)=>new Option(s.name,String(i))));
 $('shows').value=show()?String(lib.selected):'';
 for(const id of ['new','remove','rename'])$(id).disabled=!show();
 $('list').textContent=rules().length?'':show()?t('请添加一条跳过规则'):'';
 rules().forEach((r,i)=>{
  const row=document.createElement('div'),toggle=document.createElement('input'),title=document.createElement('span'),desc=document.createElement('small');
  toggle.type='checkbox';toggle.checked=r.on;toggle.title=t('启用规则');toggle.onchange=run(async()=>{r.on=toggle.checked;await save()});
  title.textContent=r.name;desc.textContent=r.seconds+t(' 秒');title.append(desc);row.append(toggle,title);
  for(const label of ['编辑','删除']){
   const b=document.createElement('button');b.textContent=t(label);b.onclick=run(async()=>{
    if(label==='编辑')editor(i);
    else if(confirm(t('删除规则 ')+r.name+t('？'))){rules().splice(i,1);await save()}
   });row.append(b);
  }
  $('list').append(row);
 });
}
async function save(){
 try{lib=validate(lib);await chrome.storage.local.set({library:lib})}
 catch(e){lib=(await chrome.storage.local.get('library')).library??{version:2,shows:[],selected:0};library();throw e}
 $('editor').close();library();if(own)await rpc('sync',{rules:rules(),quietRange:show()?.quietRange});notice(t('已保存至本地'));
}
let renaming=false;
function titleDialog(rename:boolean){
 renaming=rename;$('showName').value=rename?show().name:'';
 $('titleBox').showModal();$('showName').select();
}
bind('add',()=>titleDialog(false));
bind('rename',()=>titleDialog(true));
$('dismiss').onclick=()=>$('titleBox').close();
$('titleForm').onsubmit=(e:Event)=>{
 e.preventDefault();
 const name=$('showName').value.trim();
 if(!name){$('showName').focus();return}
 void run(async()=>{
  $('titleBox').close();
  if(renaming)show().name=name;
  else lib.selected=lib.shows.push({name,rules:[]})-1;
  await save();
 })();
};
bind('remove',async()=>{if(confirm(t('删除当前剧和所有对应规则？'))){lib.shows.splice(lib.selected,1);lib.selected=0;await save()}});
$('shows').onchange=run(async()=>{lib.selected=Number($('shows').value);await save()});
bind('new',()=>editor(-1));
bind('sample',()=>rpc('sample'));
$('editor').oncancel=(e:Event)=>{e.preventDefault();$('cancel').click()};
bind('cancel',async()=>{$('editor').close();if(own)await rpc('discard')});
bind('save',async()=>{
 const prev=rules()[edit],fp=own&&a.ready?await rpc('getDraft'):prev?.fp;
 const name=$('name').value.trim();
 if(!name){$('name').focus();throw Error(t('请填写规则名称'))}
 const seconds=readClock('skipTime');
 if(seconds<5||seconds>7200)throw Error(t('跳过时长应在 00:05 到 120:00 之间'));
 const r:Rule={name,seconds,on:prev?.on??true,fp};
 if(edit<0)rules().push(r);else rules()[edit]=r;await save();
});
bind('power',async()=>{
 if(own){const summary=t('已停止 · ')+a.scans+t(' 帧 · 最高峰值 ')+a.peakMax.toFixed(6);await rpc('disconnect');notice(summary);return}
 await rpc('start',{rules:rules(),quietRange:show()?.quietRange});
});
bind('rewind',()=>rpc('skip',{delta:-5}));
bind('forward',()=>rpc('skip',{delta:5}));
for(const op of ['skip','clear'])bind(op,()=>rpc(op));
bind('copy',async()=>{await navigator.clipboard.writeText($('log').textContent);notice(t('已复制'))});
bind('record',async()=>{if(confirm(t('仅导出自己拥有或获准录制的测试音频。开始录制？')))await rpc('record',{authorized:true})});
bind('export',()=>{
 const fields=rangeFields();
 if(show()&&(show().quietRange||fields.some(Boolean))&&rangeChanged(show().quietRange,fields)){
  $('applyRange').focus();
  throw Error(t('请先保存时段，再导出规则。'));
 }
 const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(lib)],{type:'application/json'}));link.download='Skiply-rules.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),5000);
});
bind('import',()=>{$('file').value='';$('file').click()});
$('file').onchange=run(async()=>{
 const file=$('file').files[0];if(!file)return;if(file.size>3000000)throw Error(t('文件过大'));
 const incoming=validate(JSON.parse(await file.text()));
 if(!incoming.shows.length||!confirm(t('追加 ')+incoming.shows.length+t(' 部剧？同名剧集独立保留。')))return;
 if(!lib.shows.length)lib.selected=incoming.selected;
 lib.shows.push(...incoming.shows);await save();
});
(async()=>{
 const panel=location.pathname==='/panel.html';
 document.body.classList.toggle('panel',panel);
 $('pin').hidden=panel;
 const [tab]=await chrome.tabs.query({active:true,currentWindow:true});tabId=tab.id;
 if(!panel){
  $('pin').disabled=false;
  $('pin').onclick=()=>{
   if(!chrome.sidePanel?.open){notice(t('浏览器不支持侧边栏，请使用普通弹窗'),true);return}
   chrome.sidePanel.open({windowId:tab.windowId}).then(()=>window.close()).catch((e:Error)=>notice(e.message,true));
  };
 }else{
  if(chrome.sidePanel?.close){
   $('pin').hidden=false;$('pin').disabled=false;$('pin').textContent=t('收起侧栏');
   $('pin').onclick=()=>chrome.sidePanel.close({windowId:tab.windowId}).catch(()=>notice(t('请点击浏览器侧栏的 × 收起')));
  }
  const checkTab=(id:number)=>{
   $('inactive').hidden=id===tabId;
   $('controls').hidden=id!==tabId;
  };
  chrome.tabs.onActivated.addListener((info:any)=>{if(info.windowId===tab.windowId)checkTab(info.tabId)});
 }
 const settings=await chrome.storage.local.get(['library','language']);
 lib=validate(settings.library??lib);
 function localize(value:string){
  const lang=value==='en'?'en':'zh';
  setLanguage(lang);
  $('language').value=lang;
  $('pin').textContent=panel?t('收起侧栏'):t('固定到侧边栏');
  $('editTitle').textContent=edit<0?t('添加跳过规则'):t('编辑跳过规则');
  $('notice').textContent=$('editNotice').textContent='';
  library(false);
 }
 localize(settings.language);
 renderRange();
 $('language').onchange=async()=>{
  try{await chrome.storage.local.set({language:$('language').value})}
  catch(e){$('language').value=document.documentElement.lang==='en'?'en':'zh';notice(String(e),true)}
 };

 chrome.storage.onChanged.addListener((changes:any,area:string)=>{
  if(area!=='local')return;
  if(changes.language){localize(changes.language.newValue);void refresh()}
  if(!changes.library?.newValue)return;
  const next=validate(changes.library.newValue);
  if(JSON.stringify(next)===JSON.stringify(validate(lib)))return;
  lib=next;library();$('editor').close();
  notice(t('规则库已在另一界面更新'));
 });
 await refresh();
 if(own&&(a.ready||a.collect))editor(-1);
 setInterval(refresh,300);
})().catch(e=>notice(String(e),true));
