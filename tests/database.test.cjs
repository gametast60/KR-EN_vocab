const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {IDBFactory}=require('fake-indexeddb');
function env(){const window={},ctx=vm.createContext({window});for(const f of ['src/features/vocabulary/scheduler.js','src/storage/store.js','src/storage/database.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'..',f),'utf8'),ctx);return window;}
function memory(seed={}){const map=new Map(Object.entries(seed));return {get length(){return map.size;},key:n=>[...map.keys()][n],getItem:k=>map.get(k)??null,setItem(k,v){map.set(k,String(v));}};}
const json=x=>JSON.parse(JSON.stringify(x));
test('migration preserves original bytes, all history, edits, and settings; reopen reads IndexedDB',async()=>{
  const w=env(),factory=new IDBFactory(),initial=w.FiveStageStore.defaults();
  for(const key of ['topik1|z','topik1|a'])initial.items[key]={...w.FiveStageScheduler.blank(),box:3,nextReview:'2026-12-01',history:[{id:key,at:100,status:'correct',skill:'word'}]};
  initial.edits['topik1|z']={word:'z',meaning:'ทดสอบ'};
  const original=JSON.stringify(initial),storage=memory({[w.FiveStageStore.KEY]:original});
  const store=await w.FiveStageDatabase.open(storage,{indexedDB:factory});
  assert.deepEqual(json(store.read()),json(initial));assert.equal(storage.getItem(w.FiveStageStore.KEY),original);
  store.transact(d=>{d.items['topik1|a'].box=4;d.items['topik1|a'].history.push({id:'new',at:200,status:'correct'});});await store.flush();store.close();
  const next=await w.FiveStageDatabase.open(storage,{indexedDB:factory});assert.equal(next.read().items['topik1|a'].box,4);assert.equal(next.read().items['topik1|a'].history.length,2);
  const raw=await w.FiveStageDatabase.raw(factory);assert.equal(raw.events.keys.length,3);assert.ok(raw.items.values.every(i=>i.history.length===0));assert.equal(storage.getItem(w.FiveStageStore.KEY),original);next.close();
});
test('quota failure does not acknowledge a change, stale tabs cannot overwrite',async()=>{
  const w=env(),factory=new IDBFactory(),storage=memory();const a=await w.FiveStageDatabase.open(storage,{indexedDB:factory}),b=await w.FiveStageDatabase.open(storage,{indexedDB:factory});
  a.transact(d=>d.settings.count=20);assert.throws(()=>b.transact(d=>d.settings.count=30));await a.flush();
  const set=storage.setItem;storage.setItem=(k,v)=>{if(k===w.FiveStageDatabase.JOURNAL)throw Error('quota');set(k,v);};
  assert.throws(()=>a.transact(d=>d.settings.count=30));assert.equal(a.read().settings.count,20);a.close();b.close();
});
test('write-ahead journal replays a committed user action after interruption',async()=>{
  const w=env(),factory=new IDBFactory(),storage=memory(),a=await w.FiveStageDatabase.open(storage,{indexedDB:factory});
  const revision=a.read().revision;a.close();
  storage.setItem(w.FiveStageDatabase.JOURNAL,JSON.stringify([{baseRevision:revision,nextRevision:revision+1,patch:{meta:{revision:revision+1,settings:{...a.read().settings,count:30}},maps:{items:{},edits:{},pending:{}}}}]));
  storage.setItem(w.FiveStageDatabase.HEAD,String(revision+1));
  const b=await w.FiveStageDatabase.open(storage,{indexedDB:factory});assert.equal(b.read().settings.count,30);assert.equal(storage.getItem(w.FiveStageDatabase.JOURNAL),'[]');b.close();
});
test('asynchronous write failure preserves journal and can be recovered on reload',async()=>{
  const w=env(),factory=new IDBFactory(),storage=memory(),errors=[],a=await w.FiveStageDatabase.open(storage,{indexedDB:factory,onError:e=>errors.push(e)});
  a.close();a.transact(d=>d.settings.count=25);await assert.rejects(a.flush());assert.equal(errors.length,1);assert.notEqual(storage.getItem(w.FiveStageDatabase.JOURNAL),'[]');
  const b=await w.FiveStageDatabase.open(storage,{indexedDB:factory});assert.equal(b.read().settings.count,25);b.close();
});
test('backup restore replaces records atomically without changing legacy source',async()=>{
  const w=env(),factory=new IDBFactory(),storage=memory(),a=await w.FiveStageDatabase.open(storage,{indexedDB:factory});
  a.transact(d=>{d.items['topik1|a']={...w.FiveStageScheduler.blank(),history:[{id:'old',at:1,status:'correct'}]};});await a.flush();
  const backup=a.backup();a.transact(d=>d.items['topik1|b']=w.FiveStageScheduler.blank());await a.flush();await a.restore(backup.data);
  assert.deepEqual(Object.keys(a.read().items),['topik1|a']);assert.equal((await w.FiveStageDatabase.raw(factory)).events.keys.length,1);a.close();
});
test('corrupt migration fails closed; explicit recovery works; missing migrated DB is never silently reset',async()=>{
  const w=env(),factory=new IDBFactory(),storage=memory({[w.FiveStageStore.KEY]:'broken'});
  await assert.rejects(w.FiveStageDatabase.open(storage,{indexedDB:factory}));assert.equal(storage.getItem(w.FiveStageStore.KEY),'broken');
  await w.FiveStageDatabase.recover(w.FiveStageStore.defaults(),storage,factory);
  const a=await w.FiveStageDatabase.open(storage,{indexedDB:factory});a.close();
  await assert.rejects(w.FiveStageDatabase.open(storage,{indexedDB:new IDBFactory()}),/ไม่พบฐานข้อมูล/);
});
test('malformed pending journal fails closed and leaves evidence for recovery',async()=>{
  const w=env(),factory=new IDBFactory(),storage=memory(),a=await w.FiveStageDatabase.open(storage,{indexedDB:factory});a.close();
  const broken='[{"baseRevision":0,"nextRevision":1,"patch":{"meta":{"revision":999},"maps":{}}}]';storage.setItem(w.FiveStageDatabase.JOURNAL,broken);
  await assert.rejects(w.FiveStageDatabase.open(storage,{indexedDB:factory}),/ข้อมูลรอบันทึก/);assert.equal(storage.getItem(w.FiveStageDatabase.JOURNAL),broken);
});
test('restore of a large history bypasses localStorage journal size and preserves every event',async()=>{
  const w=env(),factory=new IDBFactory(),storage=memory(),a=await w.FiveStageDatabase.open(storage,{indexedDB:factory}),large=w.FiveStageStore.defaults();
  for(let n=0;n<500;n++)large.items['topik1|'+n]={...w.FiveStageScheduler.blank(),box:2,nextReview:'2026-12-01',history:Array.from({length:8},(_,i)=>({id:n+':'+i,at:i+1,status:'correct',answer:'ทดสอบ'.repeat(20)}))};
  const set=storage.setItem;storage.setItem=(k,v)=>{if(v.length>1000)throw Error('localStorage quota');set(k,v);};
  await a.restore(large);const raw=await w.FiveStageDatabase.raw(factory);assert.equal(raw.events.keys.length,4000);assert.equal(raw.items.keys.length,500);a.close();
  const b=await w.FiveStageDatabase.open(storage,{indexedDB:factory});assert.equal(b.read().items['topik1|499'].history.length,8);b.close();
});


test('large-history benchmark preserves all events through transaction, backup, failed commit and recovery',async(t)=>{
 const w=env(),factory=new IDBFactory(),storage=memory(),seed=w.FiveStageStore.defaults();
 for(let n=0;n<1000;n++)seed.items['topik1|'+n]={...w.FiveStageScheduler.blank(),box:2,nextReview:'2026-12-01',history:Array.from({length:20},(_,j)=>({id:n+':'+j,at:j+1,status:j%3?'correct':'incorrect',skill:j%2?'word':'context',rated:j%2===1,from:1,to:2}))};
 const legacy=JSON.stringify(seed);storage.setItem(w.FiveStageStore.KEY,legacy);
 const start=performance.now();let db=await w.FiveStageDatabase.open(storage,{indexedDB:factory});
 const opened=performance.now();
 const syncStart=performance.now();db.transact(d=>{d.items['topik1|999'].history.push({id:'latest',at:100,status:'correct',skill:'word',rated:true});});
 const syncEnd=performance.now();await db.flush();const flushed=performance.now();
 const backup=db.backup();assert.equal(Object.values(backup.data.items).reduce((n,i)=>n+i.history.length,0),20001);
 const evidence=w.FiveStageScheduler.evidence(Object.values(backup.data.items));
 db.close();
 // An accepted action remains in the journal when IndexedDB is no longer writable.
 db.transact(d=>{d.items['topik1|999'].history.push({id:'journal-recovery',at:101,status:'incorrect',skill:'context'});});
 await assert.rejects(db.flush());
 db=await w.FiveStageDatabase.open(storage,{indexedDB:factory});
 const recovered=db.read();assert.equal(Object.values(recovered.items).reduce((n,i)=>n+i.history.length,0),20002);
 assert.equal(recovered.items['topik1|999'].history.at(-1).id,'journal-recovery');
 assert.equal(storage.getItem(w.FiveStageStore.KEY),legacy);assert.equal(storage.getItem(w.FiveStageDatabase.JOURNAL),'[]');
 assert.deepEqual(json(w.FiveStageScheduler.evidence(Object.values(recovered.items)).word),json(evidence.word));
 await db.restore(backup.data);assert.deepEqual(json(w.FiveStageScheduler.evidence(Object.values(db.read().items))),json(evidence));
 assert.equal((await w.FiveStageDatabase.raw(factory)).events.keys.length,20001);db.close();
 t.diagnostic(JSON.stringify({environment:'Node + fake-indexeddb (not mobile)',items:1000,initialEvents:20000,openMs:Math.round(opened-start),synchronousTransactionMs:Math.round(syncEnd-syncStart),commitMs:Math.round(flushed-syncEnd)}));
});
