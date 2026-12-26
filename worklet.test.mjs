import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
test('audio clock produces ten contiguous blocks per second',async()=>{
 const code=await readFile('dist/blocks.js','utf8');
 for(const sampleRate of [44100,48000]){
  let processor;const output=[];
  vm.runInNewContext(code,{sampleRate,AudioWorkletProcessor:class{port={postMessage:x=>output.push(x.slice())}},registerProcessor:(k,c)=>processor=new c()});
  for(let i=0;i<sampleRate;i+=128)processor.process([[Float32Array.from({length:Math.min(128,sampleRate-i)},(_,j)=>i+j)]]);
  assert.equal(output.length,10);
  for(let i=0;i<10;i++)assert.equal(output[i][0],i*sampleRate/10);
 }
});
