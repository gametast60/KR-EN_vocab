const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class Target extends EventTarget{emit(type,props={}){const e=new Event(type);Object.assign(e,props);this.dispatchEvent(e);}}
function setup({installing=false,waiting=false,offline=false,timeout=1000}={}){
  const sw=new Target(),reg=new Target(),worker=new Target(),states=[],saved=new Map();let updates=0,flushes=0,reloads=0;
  worker.state=installing?'installing':'installed';
  reg.installing=installing?worker:null;reg.waiting=waiting?worker:null;
  sw.getRegistration=async()=>reg;reg.update=async()=>{updates++;};
  class Channel{constructor(){this.port1={close(){}};this.port2={postMessage:data=>queueMicrotask(()=>this.port1.onmessage({data}))};}}
  worker.postMessage=(message,ports)=>{if(message.type==='UPDATE_STATUS')ports?.[0].postMessage({revision:'vocab-new',phase:'ready'});else if(message.type==='ACTIVATE_UPDATE'){sw.controller=worker;sw.emit('controllerchange');}};
  const window={navigator:{onLine:!offline},MessageChannel:Channel};
  vm.runInNewContext(fs.readFileSync('src/platform/updater.js','utf8'),{window,setTimeout,clearTimeout});
  const updater=window.FiveStageUpdater.create({serviceWorker:sw,storage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v),removeItem:k=>saved.delete(k)},onState:(state,detail)=>states.push({state,detail}),flush:async()=>{flushes++;},reload:()=>reloads++,timeout});
  return {updater,sw,reg,worker,states,saved,get updates(){return updates;},get flushes(){return flushes;},get reloads(){return reloads;}};
}
test('single click checks once, deduplicates and reports current without reload',async()=>{
  const a=setup();const p=a.updater.run();assert.equal(a.updater.run(),p);await p;
  assert.equal(a.updates,1);assert.equal(a.reloads,0);assert.deepEqual(a.states.map(x=>x.state),['checking','current']);
});
test('already waiting update flushes before activation and verifies after reload',async()=>{
  const a=setup({waiting:true});const post=a.worker.postMessage;
  a.worker.postMessage=(m,p)=>{if(m.type==='ACTIVATE_UPDATE')assert.equal(a.flushes,1);post(m,p);};
  await a.updater.run();assert.equal(a.updates,0);assert.equal(a.reloads,1);assert.equal(await a.updater.verify(),true);assert.equal(await a.updater.verify(),false);
});
test('in-flight download reports progress and completes without a second click',async()=>{
  const a=setup({installing:true});const p=a.updater.run();await new Promise(r=>setImmediate(r));
  a.sw.emit('message',{source:a.worker,data:{type:'UPDATE_PROGRESS',completed:2,total:5}});
  assert.equal(a.states.at(-1).detail.completed,2);assert.equal(a.reloads,0);
  a.worker.state='installed';a.reg.waiting=a.worker;a.reg.installing=null;a.worker.emit('statechange');await p;
  assert.equal(a.reloads,1);
});
test('offline, failed checks and stalled downloads remain retryable without false success',async()=>{
  const offline=setup({offline:true});await offline.updater.run();assert.equal(offline.states.at(-1).state,'error');assert.equal(offline.updates,0);
  const a=setup();a.reg.update=async()=>{throw Error('network failure');};await a.updater.run();assert.equal(a.states.at(-1).state,'error');
  a.reg.update=async()=>{};await a.updater.run();assert.equal(a.states.at(-1).state,'current');
  const stalled=setup({installing:true,timeout:10});await stalled.updater.run();assert.equal(stalled.states.at(-1).state,'error');assert.equal(stalled.reloads,0);
  stalled.worker.state='installed';stalled.worker.emit('statechange');assert.equal(stalled.reloads,0);
});
test('installation failure and mismatched active version cannot report success',async()=>{
  const a=setup({installing:true});const p=a.updater.run();await new Promise(r=>setImmediate(r));a.worker.state='redundant';a.worker.emit('statechange');await p;
  assert.equal(a.states.at(-1).state,'error');assert.equal(a.reloads,0);
  const b=setup({waiting:true});await b.updater.run();b.saved.set('five_stage_update_pending','wrong');await assert.rejects(b.updater.verify());
});

test('service worker counts actual completed requests and tolerates optional image failures',async()=>{
  const handlers={},messages=[],cached=[];
  const self={addEventListener:(type,fn)=>handlers[type]=fn,clients:{matchAll:async()=>[{postMessage:data=>messages.push({...data})}]}};
  vm.runInNewContext(fs.readFileSync('tools/service-worker.template.js','utf8'),{self,CACHE:'vocab-test',FILES:['index.html','visual/images/missing.jpg'],Request:function(file){this.file=file;},caches:{open:async()=>({add:async req=>{cached.push(req.file);if(req.file.includes('missing'))throw Error('missing');}})}});
  let pending;handlers.install({waitUntil:p=>pending=p});await pending;
  assert.deepEqual(cached,['index.html','visual/images/missing.jpg']);
  assert.equal(messages.at(-1).phase,'ready');assert.equal(messages.at(-1).completed,2);assert.equal(messages.at(-1).failed,1);
  let reply;handlers.message({data:{type:'UPDATE_STATUS'},ports:[{postMessage:data=>reply=data}]});assert.equal(reply.revision,'vocab-test');
});
