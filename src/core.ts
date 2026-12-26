export type QuietRange=[number,number]|[number,number,'end'];
export function parseTime(t:string){
 const m=/^(\d{1,3}):([0-5]\d)$/.exec(t.trim().replace('：',':'));
 if(!m)throw Error('请按 分:秒 填写，例如 05:00');
 return Number(m[1])*60+Number(m[2]);
}
export function inRange(q:QuietRange|undefined,t:number,duration?:number|null){
 if(!q||t<q[0])return false;
 if(q[2]==='end')return typeof duration==='number'&&Number.isFinite(duration)&&t<duration-q[1];
 return t<q[1];
}
export type Rule={name:string,seconds:number,on:boolean,fp:number[][]};
export type Show={name:string,quietRange?:QuietRange,rules:Rule[]};
export type Library={version:2,shows:Show[],selected:number};
export function validate(x:any):Library{
 const fail=()=>{throw Error('规则文件格式、时长或指纹无效')};
 const name=(n:any)=>typeof n==='string'&&n.trim()&&n.length<=64;
 if(x?.version!==2||!Array.isArray(x.shows)||x.shows.length>100||!Number.isInteger(x.selected)||x.selected<0||x.selected>=Math.max(1,x.shows.length))fail();
 const shows=x.shows.map((s:Show)=>{
  if(!name(s.name)||!Array.isArray(s.rules)||s.rules.length>24)fail();
  const q=s.quietRange;
  if(q!==undefined&&(!Array.isArray(q)||!(q.length===2||q.length===3&&q[2]==='end')||
    !q.slice(0,2).every(n=>Number.isSafeInteger(n)&&Number(n)>=0&&Number(n)<=59999)||
    (q.length===2&&q[0]>=q[1])))fail();
  return {name:s.name,...(q?.[2]==='end'?{quietRange:q}:{}),rules:s.rules.map(({name:n,seconds,on,fp})=>{
   if(!name(n)||typeof on!=='boolean'||!Number.isFinite(seconds)||seconds<5||seconds>7200)fail();
   if(!Array.isArray(fp)||fp.length!==50||fp.some(f=>!Array.isArray(f)||f.length!==24||f.some(v=>!Number.isInteger(v)||Math.abs(v)>100))||!usable(fp))fail();
   return {name:n,seconds,on,fp};
  })};
 });
 const lib:Library={version:2,shows,selected:x.selected};
 if(JSON.stringify(lib).length>1800000)throw Error('规则库过大，请先精简');
 return lib;
}
// One normalized 24-band spectrum per 100 ms. FFT on a Hann-windowed block.
export function feature(p:Float32Array,rate:number){
 const n=1024,a=new Float64Array(n),b=new Float64Array(n);
 let power=0;
 for(let i=0;i<n;i++){
  const start=Math.floor(i*p.length/n),stop=Math.floor((i+1)*p.length/n);
  let v=0;for(let j=start;j<stop;j++)v+=p[j];
  v/=Math.max(1,stop-start);power+=v*v;
  a[i]=v*(.5-.5*Math.cos(2*Math.PI*i/n));
 }
 if(power/n<1e-10)return Array(24).fill(0);
 for(let i=1,j=0;i<n;i++){
  let k=n>>1;while(j&k){j^=k;k>>=1}j^=k;
  if(i<j)[a[i],a[j]]=[a[j],a[i]];
 }
 for(let size=2;size<=n;size*=2){
  for(let j=0;j<size/2;j++){
   const c=Math.cos(2*Math.PI*j/size),s=-Math.sin(2*Math.PI*j/size);
   for(let i=j;i<n;i+=size){
    const k=i+size/2,re=a[k]*c-b[k]*s,im=a[k]*s+b[k]*c;
    a[k]=a[i]-re;b[k]=b[i]-im;a[i]+=re;b[i]+=im;
   }
  }
 }
 const bands=Array.from({length:24},(_,j)=>{
  const bin=(k:number)=>Math.round(80*Math.pow(55,k/24)*p.length/rate);
  let sum=0;for(let i=bin(j);i<bin(j+1);i++)sum+=a[i]**2+b[i]**2;
  return Math.log(1e-8+sum/power);
 });
 const mean=bands.reduce((a,b)=>a+b)/24;
 const centered=bands.map(v=>v-mean),norm=Math.hypot(...centered)||1;
 return centered.map(v=>Math.round(100*v/norm)||0);
}
function cosine(a:number[],b:number[]){
 let dot=0,x=0,y=0;
 for(let i=0;i<a.length;i++){dot+=a[i]*b[i];x+=a[i]**2;y+=b[i]**2}
 return dot/(Math.sqrt(x*y)||1);
}
export function usable(fp:number[][]){
 return fp.filter(f=>f.some(Boolean)).length>=38&&fp.slice(5).filter((f,i)=>cosine(f,fp[i])<.92&&f.some(Boolean)).length>=10;
}
export function match(live:number[][],fp:number[][]){
 let score=0,end=0;
 if(live.length<30)return {score,end};
 const window=live.slice(-30);
 for(let start=0;start<=20;start++){
  const ref=fp.slice(start,start+30);
  let good=0,avg=0,diff=0,count=0;
  for(let i=0;i<30;i++){
   const s=cosine(window[i],ref[i]);if(s>.70)good++;avg+=s;
   if(i>=4){
    const delta=(f:number[][])=>f[i].map((v,j)=>v-f[i-4][j]);
    diff+=cosine(delta(window),delta(ref));count++;
   }
  }
  const value=.55*avg/30+.45*diff/count;
  if(good>=23&&value>score){score=value;end=(start+30)/10}
 }
 return {score,end};
}
export const threshold=.76;
export function episode(a:any,b:any){
 return !!a&&!!b&&((a.doc!==b.doc&&(a.url!==b.url||b.currentTime<=5))||
 (a.url!==b.url&&(b.currentTime<6||a.source!==b.source||Math.abs(a.duration-b.duration)>2))||
 (b.currentTime<6&&(a.source!==b.source||a.element!==b.element||a.ended)&&a.currentTime>6));
}

export function readDigits(minutes:string,seconds:string){
 if(!/^\d{0,3}$/.test(minutes)||!/^\d{0,2}$/.test(seconds)||(!minutes&&!seconds))throw Error('请填写分钟或秒数');
 return parseTime((minutes||'0')+':'+seconds.padStart(2,'0'));
}

export function rangeChanged(saved:QuietRange|undefined,fields:string[]){
 if(!saved)return true;
 try{
  return readDigits(fields[0],fields[1])!==saved[0]||readDigits(fields[2],fields[3])!==saved[1];
 }catch{return true}
}
