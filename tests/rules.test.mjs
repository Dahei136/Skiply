import {test} from 'node:test';
import assert from 'node:assert/strict';
import {feature,match,usable,validate,episode,threshold} from '../dist/core.js';
const series=(seed,shift=0,amp=.002)=>Array.from({length:50},(_,k)=>feature(Float32Array.from({length:4800},(_,i)=>{
 const t=i+k*4800+shift;
 return amp*Math.sin(t*(.02+((Math.floor(t/7200)*seed)%29)*.009));
}),48000));
const fp=series(7);
test('low levels, 35 ms offset, unrelated signal and silence',()=>{
 assert.ok(usable(fp));
 const live=series(7,1680,.0005);
 assert.ok(match(live.slice(0,30),fp).score>=threshold);
 assert.ok(match(series(13).slice(0,30),fp).score<threshold);
 assert.equal(usable(series(7,0,0)),false);
});
test('backup roundtrip and invalid imports',()=>{
 const lib={version:2,shows:[{name:'show',rules:[{name:'intro',seconds:90,on:true,fp}]}],selected:0};
 assert.deepEqual(validate(JSON.parse(JSON.stringify(lib))),lib);
 const legacy=structuredClone(lib);legacy.shows[0].rules[0].rest=10;legacy.shows[0].rules[0].type='片头';
 assert.deepEqual(validate(legacy),lib);
 lib.shows[0].rules[0].seconds=-1;assert.throws(()=>validate(lib));
 assert.throws(()=>validate({}));
});
test('ordinary rewind is distinct from new source',()=>{
 const a={currentTime:120,source:'a',url:'a',doc:1,duration:180};
 assert.ok(!episode(a,{...a,currentTime:1}));
 assert.ok(episode(a,{...a,currentTime:1,source:'b'}));
});
