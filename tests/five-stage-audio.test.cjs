const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function setup(supported=true){const spoken=[];let cancels=0;const window=supported?{SpeechSynthesisUtterance:function(text){this.text=text;},speechSynthesis:{speak:u=>spoken.push(u),cancel:()=>cancels++}}:{};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/platform/audio.js'),'utf8'),{window});return{audio:window.FiveStageAudio,spoken,get cancels(){return cancels;}};}
test('audio plays Korean then Thai sequentially and completes once',()=>{const a=setup();let done=0;a.audio.play([{text:'은행',lang:'ko-KR'},{text:'ธนาคาร',lang:'th-TH'}],()=>done++);assert.equal(a.spoken.length,1);assert.equal(a.spoken[0].lang,'ko-KR');a.spoken[0].onend();assert.equal(a.spoken.length,2);assert.equal(a.spoken[1].lang,'th-TH');a.spoken[0].onend();assert.equal(a.spoken.length,2);a.spoken[1].onend();assert.equal(done,1);});
test('replaying cancels old audio callbacks and does not advance a stale question',()=>{const a=setup();let done=0;a.audio.play([{text:'old',lang:'en-US'},{text:'stale',lang:'en-US'}],()=>done++);const old=a.spoken[0];a.audio.play([{text:'new',lang:'en-US'}],()=>done++);old.onend();assert.equal(a.spoken.length,2);assert.equal(done,0);a.spoken[1].onend();assert.equal(done,1);});
test('audio errors and unsupported voices keep the UI able to continue',()=>{for(const supported of [true,false]){const a=setup(supported);let done=0,error=0;a.audio.play([{text:'bank',lang:'en-US'}],()=>done++,()=>error++);if(supported)a.spoken[0].onerror();assert.equal(done,1);assert.equal(error,1);}});
test('stopping a paused session prevents any pending completion',()=>{const a=setup();let done=0;a.audio.play([{text:'bank',lang:'en-US'}],()=>done++);a.audio.stop();a.spoken[0].onend();a.spoken[0].onerror();assert.equal(done,0);});

test('busy spans all parts and clears on cancellation without stale completion',()=>{
  const a=setup(),states=[];a.audio.onBusyChange(value=>states.push(value));
  a.audio.play([{text:'one'},{text:'two'}]);a.spoken[0].onend();
  assert.deepEqual(states,[false,true]);a.spoken[1].onend();
  assert.deepEqual(states,[false,true,false]);
  a.audio.play([{text:'three'}]);a.audio.stop();a.spoken[2].onend();
  assert.deepEqual(states,[false,true,false,true,false]);
});

test('stalled speech is cancelled and releases controls once',()=>{
  let timeout,done=0,failed=0,cancels=0;const states=[],spoken=[];
  const window={setTimeout:fn=>(timeout=fn,1),clearTimeout:()=>{},SpeechSynthesisUtterance:function(text){this.text=text;},speechSynthesis:{speak:u=>spoken.push(u),cancel:()=>cancels++}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/platform/audio.js'),'utf8'),{window});
  window.FiveStageAudio.onBusyChange(value=>states.push(value));
  window.FiveStageAudio.play([{text:'stalled'}],()=>done++,()=>failed++);
  timeout();spoken[0].onend();spoken[0].onerror();
  assert.deepEqual(states,[false,true,false]);assert.equal(done,1);assert.equal(failed,1);assert.equal(cancels,2);
});

function timedAudio(){
  let id=0,cancels=0;const timers=new Map(),spoken=[],states=[];
  const window={
    setTimeout:(fn,delay)=>{timers.set(++id,{fn,delay});return id;},
    clearTimeout:id=>timers.delete(id),
    SpeechSynthesisUtterance:function(text){this.text=text;},
    speechSynthesis:{speak:u=>spoken.push(u),cancel:()=>cancels++},
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/platform/audio.js'),'utf8'),{window});
  window.FiveStageAudio.onBusyChange(value=>states.push(value));
  return {audio:window.FiveStageAudio,timers,spoken,states,get cancels(){return cancels;}};
}

test('speech that never starts cancels after three seconds and ignores late events',()=>{
  const a=timedAudio();let done=0,failed=0;
  a.audio.play([{text:'a long sentence '.repeat(20)}],()=>done++,()=>failed++);
  const timer=[...a.timers.values()][0];assert.equal(timer.delay,3000);
  timer.fn();a.spoken[0].onstart();a.spoken[0].onend();a.spoken[0].onerror();timer.fn();
  assert.deepEqual(a.states,[false,true,false]);assert.equal(a.timers.size,0);
  assert.equal(done,1);assert.equal(failed,1);assert.equal(a.cancels,2);
});

test('started speech gets a separate completion deadline and each part must start',()=>{
  const a=timedAudio();let done=0,failed=0;
  a.audio.play([{text:'long sentence '.repeat(10)},{text:'second part'}],()=>done++,()=>failed++);
  const startTimer=[...a.timers.values()][0];a.spoken[0].onstart();
  const finishTimer=[...a.timers.values()][0];assert.equal(finishTimer.delay,140000);
  startTimer.fn();a.spoken[0].onstart();assert.equal(a.states.at(-1),true);
  assert.equal([...a.timers.values()][0],finishTimer);
  a.spoken[0].onend();assert.equal(a.spoken.length,2);
  finishTimer.fn();assert.equal(a.states.at(-1),true);
  const nextTimer=[...a.timers.values()][0];assert.equal(nextTimer.delay,3000);
  a.spoken[1].onstart();nextTimer.fn();assert.equal(a.states.at(-1),true);
  [...a.timers.values()][0].fn();
  assert.equal(a.states.at(-1),false);assert.equal(done,1);assert.equal(failed,1);
});

test('replay and stop discard old start and finish deadlines',()=>{
  const a=timedAudio();let done=0,failed=0;
  a.audio.play([{text:'old'}],()=>done++,()=>failed++);
  const oldStart=[...a.timers.values()][0];a.spoken[0].onstart();
  const oldFinish=[...a.timers.values()][0];
  a.audio.play([{text:'new'}],()=>done++,()=>failed++);
  oldStart.fn();oldFinish.fn();a.spoken[0].onstart();a.spoken[0].onend();
  assert.equal(a.states.at(-1),true);assert.equal(a.timers.size,1);
  const pending=[...a.timers.values()][0];a.audio.stop();pending.fn();
  a.spoken[1].onstart();a.spoken[1].onend();
  assert.equal(a.timers.size,0);assert.equal(done,0);assert.equal(failed,0);
});
