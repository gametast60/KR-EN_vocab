const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../src/platform/recorder.js');
function mock(){
  let stops=0,revokes=0,resolve;const urls=[];const updates=[];const timeouts=new Map();let id=0;
  const stream={getTracks:()=>[{stop:()=>stops++}]};
  class Recorder{constructor(){this.state='inactive';this.mimeType='audio/webm';}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new Blob(['audio'])});this.onstop?.();}}
  const env={navigator:{mediaDevices:{getUserMedia:()=>new Promise(r=>resolve=r)}},MediaRecorder:Recorder,Blob,URL:{createObjectURL:b=>{urls.push(b);return 'blob:test';},revokeObjectURL:()=>revokes++},Audio:class{play(){return Promise.resolve();}pause(){}removeAttribute(){}load(){}},setTimeout:fn=>{timeouts.set(++id,fn);return id;},clearTimeout:i=>timeouts.delete(i),setInterval:()=>++id,clearInterval:()=>{}};
  const controller=create(x=>updates.push(x),env);return {env,controller,updates,grant:()=>resolve(stream),get stops(){return stops;},get revokes(){return revokes;},timeouts,urls};
}
test('leaving during permission prompt stops late stream and never retains audio',async()=>{
  const m=mock(),pending=m.controller.start(10);m.controller.clear();m.grant();await pending;assert.equal(m.stops,1);assert.equal(m.controller.hasAudio(),false);assert.equal(m.urls.length,0);
});
test('stopping captures temporary audio, retry revokes it, leaving revokes latest URL and stops every stream',async()=>{
  const m=mock();let pending=m.controller.start(10);m.grant();await pending;m.controller.stop();assert.equal(m.controller.hasAudio(),true);await m.controller.play();
  pending=m.controller.start(20);assert.equal(m.revokes,1);m.grant();await pending;m.controller.stop();m.controller.clear();assert.equal(m.revokes,2);assert.equal(m.stops,2);assert.equal(m.controller.hasAudio(),false);assert.equal(m.timeouts.size,0);
});
test('automatic recording limit releases microphone and discard ignores stale callbacks',async()=>{
  const m=mock(),pending=m.controller.start(10);m.grant();await pending;[...m.timeouts.values()][0]();assert.equal(m.stops,1);assert.equal(m.updates.at(-1).state,'ready');m.controller.clear();assert.equal(m.controller.hasAudio(),false);
});
test('permission denial and unsupported browser are recoverable and never manufacture a recording',async()=>{
  const m=mock();m.env.navigator.mediaDevices.getUserMedia=async()=>{throw Object.assign(Error(),{name:'NotAllowedError'});};await m.controller.start(10);assert.match(m.updates.at(-1).error,/สิทธิ์/);assert.equal(m.controller.hasAudio(),false);
  m.env.MediaRecorder=null;await m.controller.start(10);assert.match(m.updates.at(-1).error,/ยังอัดเสียงไม่ได้/);
});
