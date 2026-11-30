const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
function setup(supported=true){const spoken=[];let cancels=0;const window=supported?{SpeechSynthesisUtterance:function(text){this.text=text;},speechSynthesis:{speak:u=>spoken.push(u),cancel:()=>cancels++}}:{};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../five-stage/audio.js'),'utf8'),{window});return{audio:window.FiveStageAudio,spoken,get cancels(){return cancels;}};}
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
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../five-stage/audio.js'),'utf8'),{window});
  window.FiveStageAudio.onBusyChange(value=>states.push(value));
  window.FiveStageAudio.play([{text:'stalled'}],()=>done++,()=>failed++);
  timeout();spoken[0].onend();spoken[0].onerror();
  assert.deepEqual(states,[false,true,false]);assert.equal(done,1);assert.equal(failed,1);assert.equal(cancels,2);
});

test('deferred dialog close does not cancel the first study card audio',()=>{
  const source=fs.readFileSync(path.join(__dirname,'../five-stage/app.js'),'utf8');
  const a=setup(),listeners={},queued=[];
  const context=vm.createContext({Audio:a.audio,editing:{},page:'study',current:()=>({t:{}}),renderStudy:()=>{},dialog:{
    close:()=>queued.push(()=>listeners.close()),
    addEventListener:(type,handler)=>{listeners[type]=handler;}
  }});
  vm.runInContext(source.match(/function closeDialog\(\)\{[^\n]+/)[0],context);
  for(const line of source.split('\n').filter(line=>/dialog.addEventListener\('(close|cancel)'/.test(line)))vm.runInContext(line,context);
  vm.runInContext('closeDialog()',context);
  let done=0;
  a.audio.play([{text:'ธนาคาร',lang:'th-TH'}],()=>done++);
  const cancels=a.cancels;
  queued.shift()();
  assert.equal(a.cancels,cancels,'closing the setup must not stop the new card');
  a.spoken[0].onend();assert.equal(done,1);
  listeners.cancel();assert.equal(a.cancels,cancels+1,'Escape still stops dialog audio');
});
