// AudioWorklet: use the audio clock, independent of popup / timer throttling.
declare const sampleRate:number;
declare class AudioWorkletProcessor {port:MessagePort}
declare function registerProcessor(name:string,ctor:any):void;
class Blocks extends AudioWorkletProcessor{
 data=new Float32Array(Math.round(sampleRate/10));
 pos=0;
 process(inputs:Float32Array[][]){
  const channels=inputs[0];if(!channels?.length)return true;
  for(let i=0;i<channels[0].length;i++){
   this.data[this.pos++]=channels[0][i];
   if(this.pos===this.data.length){this.port.postMessage(this.data);this.pos=0}
  }
  return true;
 }
}
registerProcessor('blocks',Blocks);
