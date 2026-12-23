const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
function environment(){const w={};const ctx=vm.createContext({window:w});for(const f of ['src/features/vocabulary/sentence-engine.js','src/features/vocabulary/card-engine.js','src/features/vocabulary/scheduler.js','src/storage/store.js','src/features/vocabulary/session.js'])vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),ctx);return w;}
const w=environment(),S=w.FiveStageScheduler,Store=w.FiveStageStore,Session=w.FiveStageSession;
const at=day=>new Date(`2026-11-${String(day).padStart(2,'0')}T12:00:00`).getTime();
const event=(id,day,extra={})=>({id,at:at(day),skill:'word',status:'correct',assess:true,...extra});
const card=(word='bank',level='english_a1',sentence=false)=>({id:Store.id(level,word),levelId:level,word,displayWord:word,meaning:'ธนาคาร',language:level.startsWith('english')?'en':'ko',file:null,exercise:sentence?{status:'ready',language:'en',targetAnswer:'banks',acceptedAnswers:['banks'],sentence:'Two banks.',blankedSentence:'Two _____.',before:'Two ',after:'.',translation:'ธนาคารสองแห่ง'}:{status:'unavailable'}});
function memory(seed={}){const map=new Map(Object.entries(seed));return {get length(){return map.size;},key:n=>[...map.keys()][n],getItem:k=>map.get(k)??null,setItem(k,v){map.set(k,String(v));}};}
function json(value){return JSON.parse(JSON.stringify(value));}

function spacedRound(count,format='adaptive',legacy=true) {
  const state=Store.defaults();
  state.settings.level='english_a1';
  state.session=Session.create(Array.from({length:count},(_,i)=>card('word'+i,'english_a1',true)),state.items,{level:'english_a1',mode:'new',format},at(1));
  if(legacy) delete state.session.batches;
  return state;
}
function step(state,status) {
  const t=state.session.tasks[state.session.cursor];
  Session.complete(state,status || ([1,4].includes(t.stage)?'learned':t.stage===2?'known':'correct'),'answer',at(1));
  Session.next(state);
  return [t.cardId,t.stage];
}

test('word repairs interleave both transitions, keep IDs and never rate retries',()=>{
  const state=spacedRound(3,'word'),order=[];
  for(let i=0;i<3;i++) step(state,'incorrect');
  const originalIds=state.session.tasks.map(t=>t.id);
  while(state.session.phase!=='summary') {
    assert.ok(order.length<20);
    order.push(step(state));
  }
  assert.deepEqual(order.map(x=>x[1]),[1,1,1,2,2,2,3,3,3]);
  for(const c of state.session.cards) {
    const positions=order.flatMap((x,i)=>x[0]===c.id?[i]:[]);
    assert.deepEqual(positions.slice(1).map((p,i)=>p-positions[i]),[3,3]);
    assert.equal(state.items[c.id].box,1);
    assert.equal(state.items[c.id].nextReview,'2026-11-02');
    assert.equal(state.items[c.id].history.filter(e=>e.rated).length,1);
  }
  assert.deepEqual([...state.session.tasks.map(t=>t.id)].sort(),[...originalIds].sort());
});

test('word spacing survives backup and migrates old queued repairs without losing events',()=>{
  const state=spacedRound(3,'word');
  for(let i=0;i<3;i++) step(state,'incorrect');
  // Simulate a pre-update round at Stage 1.
  delete state.session.wordSpacingVersion;
  for(const t of state.session.tasks) delete t.wordSpacing;
  const history=JSON.stringify(state.session.events),ids=state.session.tasks.map(t=>t.id);
  step(state,'learned');
  const restored=Store.validate(json(state));
  assert.equal(JSON.stringify(restored.session.events.slice(0,3)),history);
  assert.equal(restored.session.tasks[restored.session.cursor].stage,1);
  step(restored,'learned');step(restored,'learned');
  assert.equal(restored.session.tasks[restored.session.cursor].stage,2);
  assert.deepEqual([...restored.session.tasks.map(t=>t.id)].sort(),[...ids].sort());
  const broken=json(restored);
  broken.session.tasks.find(t=>t.wordSpacing).wordSpacing.seen=['missing'];
  assert.throws(()=>Store.validate(broken));
});

test('duplicate words and skips do not fill a gap; seeing the target resets it',()=>{
  const state=spacedRound(4,'word');
  for(let i=0;i<4;i++) step(state,'incorrect');
  const first=state.session.tasks[state.session.cursor];
  step(state,'learned');step(state,'learned');
  const waiting=state.session.tasks.find(t=>t.wordSpacing?.after===first.id);
  assert.equal(waiting.wordSpacing.seen.length,1);
  Session.exposeWord(state,first.cardId);
  assert.equal(waiting.wordSpacing.seen.length,0);
  step(state,'skipped');
  assert.equal(waiting.wordSpacing.seen.length,0);
  step(state,'learned');
  assert.equal(waiting.wordSpacing.seen.length,1);
  // A second completed step of the same other word is not a second distinct word.
  const s=state.session,other=waiting.wordSpacing.seen[0];
  s.tasks.splice(s.cursor,0,{id:'duplicate-step',cardId:other,stage:1,attempt:0,assess:false,skill:'word'});
  step(state,'learned');
  assert.equal(waiting.wordSpacing.seen.length,1);
});

test('one and two word rounds shorten gaps without hanging or bypassing prerequisites',()=>{
  for(const count of [1,2]) {
    const state=spacedRound(count,'word'),order=[];
    for(let i=0;i<count;i++) step(state,'incorrect');
    while(state.session.phase!=='summary') {
      assert.ok(order.length<15);
      order.push(step(state));
    }
    for(const c of state.session.cards)
      assert.deepEqual(order.filter(x=>x[0]===c.id).map(x=>x[1]),[1,2,3]);
    assert.ok(state.session.tasks.some(t=>t.shortWordGap));
    if(count===2) assert.deepEqual(order.map(x=>x[1]),[1,1,2,2,3,3]);
  }
});
test('ordering cannot rate recall even when an old saved task requests assessment',()=>{
  const c=card('bank','english_a1',true),state=Store.defaults();
  state.items[c.id]={...S.blank(),box:3,nextReview:'2026-12-01',contextDue:'2026-11-01',contextStep:2};
  state.session=Session.create([c],state.items,{level:'english_a1',mode:'due',format:'sentence'},at(1));
  Session.complete(state,'correct','Two banks',at(1));
  assert.equal(state.session.events[0].rated,false);assert.equal(state.session.events[0].score,null);
  assert.equal(state.items[c.id].box,3);assert.equal(state.items[c.id].nextReview,'2026-12-01');
});

test('three-word round spaces context questions and preserves append order',()=>{
  const state=spacedRound(3),order=[];
  while(state.session.phase!=='summary') { assert.ok(order.length<20);order.push(step(state)); }
  assert.deepEqual(order.map(x=>x[1]),[3,3,3,4,4,4,5,5,5]);
  assert.deepEqual(order.slice(6).map(x=>x[0]),state.session.cards.map(c=>c.id));
  assert.equal(state.session.pendingContext.length,0);
  assert.equal(new Set(state.session.tasks.map(t=>t.id)).size,state.session.tasks.length);
  for(const c of state.session.cards)assert.equal(state.items[c.id].history.filter(e=>e.rated).length,1);
});
test('gap scales with round size and counts distinct completed words only',()=>{
  for(const [count,gap] of [[1,0],[2,1],[5,2],[10,2],[11,3],[20,4],[30,5]]) {
    const state=spacedRound(count);
    for(let i=0;i<count;i++)step(state);
    step(state);
    for(let i=0;i<gap;i++) {
      assert.equal(state.session.tasks.some(t=>t.stage===5),false);
      step(state);
    }
    assert.equal(state.session.tasks.some(t=>t.stage===5),true);
  }
  const state=spacedRound(3);
  // Multiple completed presentations of B still count as only one intervening word.
  state.session.tasks=[
    {id:'a4',cardId:state.session.cards[0].id,stage:4,attempt:0,spacedContext:true},
    ...[1,2,3].map(n=>({id:'b'+n,cardId:state.session.cards[1].id,stage:1,attempt:2,skill:'word'})),
    {id:'c3',cardId:state.session.cards[2].id,stage:3,attempt:2,skill:'word'}
  ];
  step(state);step(state);step(state);step(state,'incorrect');
  assert.equal(state.session.pendingContext[0].seen.length,1);
  assert.equal(state.session.tasks.some(t=>t.stage===5),false);
  step(state,'incorrect');
  assert.equal(state.session.tasks.at(-1).stage,5);
});
test('skips and invalidated work do not count; exhausted queue releases oldest only',()=>{
  const state=spacedRound(5);
  for(let i=0;i<5;i++)step(state);
  step(state); // A waits
  step(state); // B waits, A has one separator
  step(state,'invalidated');
  step(state,'skipped');
  assert.equal(state.session.pendingContext[0].seen.length,1);
  step(state,'invalidated');
  assert.equal(state.session.tasks.at(-1).cardId,state.session.cards[0].id);
  assert.equal(state.session.pendingContext.length,1);
  step(state,'skipped'); // No separator, but fallback still drains B.
  assert.equal(state.session.tasks.at(-1).cardId,state.session.cards[1].id);
  step(state);assert.equal(state.session.phase,'summary');
});
test('waiting context survives backup and feedback resume without duplicate work',()=>{
  const state=spacedRound(3);
  for(let i=0;i<3;i++)step(state);
  Session.complete(state,'learned','',at(1));
  const store=Store.create(memory(),at(1));store.transact(d=>Object.assign(d,json(state)));
  const restored=store.preview(store.backup());
  assert.equal(restored.session.pendingContext.length,1);
  Session.complete(restored,'learned','',at(1));
  assert.equal(restored.session.pendingContext.length,1);
  Session.next(restored);
  let steps=0;while(restored.session.phase!=='summary') {assert.ok(steps++<20);step(restored);}
  assert.equal(restored.session.events.filter(e=>e.stage===5).length,3);
  assert.throws(()=>Store.validate({...json(state),session:{...json(state.session),pendingContext:[{cardId:'missing',attempt:0,seen:[]}]}}));
});
test('invalidating a waiting card cancels its delayed question',()=>{
  const state=spacedRound(3);
  for(let i=0;i<4;i++)step(state);
  const id=state.session.cards[0].id;
  Session.invalidate(state,id);
  assert.equal(state.session.pendingContext.length,0);
  let steps=0;while(state.session.phase!=='summary'){assert.ok(steps++<20);step(state);}
  assert.equal(state.session.tasks.some(t=>t.cardId===id&&t.stage===5),false);
});
test('sentence mode still starts at Stage 5 and failed retries remain bounded',()=>{
  const state=spacedRound(3,'sentence');
  assert.deepEqual(json(state.session.tasks.map(t=>t.stage)),[5,5,5]);
  let steps=0;while(state.session.phase!=='summary') {
    assert.ok(steps++<30);
    step(state,state.session.tasks[state.session.cursor].stage===5?'revealed':'learned');
  }
  for(const c of state.session.cards) {
    assert.equal(state.session.tasks.filter(t=>t.cardId===c.id&&t.stage===5).length,3);
    assert.equal(state.session.tasks.filter(t=>t.cardId===c.id&&t.stage===4).length,2);
  }
});
test('legacy saved Stage 4/5 pairs resume without duplicate questions or lost history',()=>{
  const state=spacedRound(1);
  step(state);
  delete state.session.tasks[1].spacedContext;
  delete state.session.pendingContext;
  state.session.tasks.push({id:state.session.id+':2',cardId:state.session.cards[0].id,stage:5,skill:'context',attempt:0,assess:false});
  const history=json(state.items[state.session.cards[0].id].history);
  step(state);step(state);
  assert.equal(state.session.phase,'summary');
  assert.equal(state.session.tasks.length,3);
  assert.deepEqual(json(state.items[state.session.cards[0].id].history.slice(0,history.length)),history);
});

test('fresh cold recall starts box 1; next day earns 90 and jumps two boxes',()=>{const first=S.assess(S.blank(),event('a',1));assert.equal(first.box,1);assert.equal(first.history[0].score,60);assert.equal(first.nextReview,'2026-11-02');const next=S.assess(first,event('b',2));assert.equal(next.box,3);assert.equal(next.history[1].score,90);assert.equal(next.nextReview,'2026-11-09');});

test('shared eligibility preserves new-word, elapsed-day, context and already-rated rules',()=>{
  const fresh=S.eligibility(S.blank(),at(1));assert.equal(fresh.eligible,true);assert.equal(fresh.reviewReady,false);
  for(const skill of ['word','context'])for(const elapsed of [S.DAY-1,S.DAY,7*S.DAY]){
    const old={...S.blank(),box:2,nextReview:'2026-11-01',contextDue:'2026-11-01',lastExposure:at(2)-elapsed,contextExposure:at(2)-elapsed};
    const gate=S.eligibility(old,at(2),skill);assert.equal(gate.reviewReady,skill==='word' && elapsed>=S.DAY);
    const result=S.assess(old,event('eligibility',2,{skill}));assert.equal(result.history.at(-1).rated,gate.eligible);
    old[skill==='word'?'ratedDay':'contextRatedDay']='2026-11-02';assert.equal(S.eligibility(old,at(2),skill).eligible,false);
  }
});
test('pre-migration sessions retain their fingerprints when no reviewed alternatives exist',()=>{
  const c=card(),old=JSON.stringify([c.word,c.displayWord,c.meaning,c.file,c.exercise]);
  assert.equal(Session.fingerprint(c),old);assert.equal(Session.fingerprint({...c,wordAcceptedAnswers:[],wordAlternatives:[]}),old);
  assert.notEqual(Session.fingerprint({...c,wordAlternatives:['other']}),old);
});
test('only reviewed aliases are correct; other reviewed words are neutral and queue target repair',()=>{
  const c={...card('big'),wordAcceptedAnswers:['BIG (adjective)'],wordAlternatives:['large']};
  assert.equal(w.VisualEngine.checkWord(c,' BIG ').status,'correct');assert.equal(w.VisualEngine.checkWord(c,'large').status,'alternative');assert.equal(w.VisualEngine.checkWord(c,'huge').status,'incorrect');
  const old={...S.blank(),box:4,nextReview:'2026-11-01',needsWord:false},state={items:{[c.id]:old},session:Session.create([c],{[c.id]:old},{level:c.levelId,mode:'due'},at(1))};
  Session.complete(state,'alternative','large',at(1));const updated=state.items[c.id];
  assert.equal(updated.box,4);assert.equal(updated.nextReview,old.nextReview);assert.equal(updated.needsWord,false);assert.equal(updated.lastExposure,at(1));assert.equal(updated.history.at(-1).rated,false);
  assert.deepEqual(Array.from(state.session.tasks,t=>t.stage),[3,1,2,3]);assert.equal(Store.validate({...Store.defaults(),items:state.items,session:state.session}).session.phase,'feedback');
});
test('wrong Stage 3 retains its penalty and old backup records remain readable',()=>{
  const c=card(),old={...S.blank(),box:4,nextReview:'2026-11-01',answerReports:[{id:'legacy',answer:'old',at:at(0)}]},state={items:{[c.id]:old},session:Session.create([c],{[c.id]:old},{level:c.levelId,mode:'due'},at(1))};
  Session.complete(state,'incorrect','another word',at(1));assert.equal(state.items[c.id].box,1);assert.equal(state.items[c.id].lastExposure,at(1));assert.equal(state.session.events.at(-1).status,'incorrect');assert.equal(state.session.tasks.length,4);
  assert.equal(Session.reportAnswer,undefined);
  const restored=Store.validate({...Store.defaults(),items:state.items,session:state.session});assert.equal(restored.items[c.id].answerReports[0].id,'legacy');
});
test('100 points requires both spaced history and seven days, with box 5 ceiling',()=>{const first=S.assess(S.blank(),event('a',1));const next=S.assess(first,event('b',8));assert.equal(next.box,4);assert.equal(next.history[1].score,100);assert.equal(next.nextReview,'2026-11-22');const last=S.assess(next,event('c',22));assert.equal(last.box,5);assert.equal(last.nextReview,'2026-12-22');});
test('wrong/reveal resets to box 1; retry never erases first failure',()=>{for(const status of ['incorrect','revealed']){const old={...S.blank(),box:5,nextReview:'2026-11-01',lastExposure:at(1)-30*S.DAY,lastCold:{at:at(1)-30*S.DAY,correct:true}};const failed=S.assess(old,event('a',1,{status}));assert.equal(failed.box,1);assert.equal(failed.needsWord,true);const retry=S.assess(failed,event('b',1));assert.equal(retry.box,1);assert.equal(retry.lastCold.correct,false);assert.equal(retry.history[1].rated,false);}});
test('first input after seeing the word is learning, with optional initial enrollment',()=>{let item={...S.blank(),lastExposure:at(1)};item=S.assess(item,event('a',1,{enroll:true}));assert.equal(item.box,1);assert.equal(item.lastCold,undefined);assert.equal(item.history[0].rated,false);assert.equal(item.history[0].enrolled,true);});
test('early review and repeated same-day answers never postpone the due date or inflate score',()=>{const first=S.assess(S.blank(),event('a',1));const practice=S.assess(first,event('b',1));assert.equal(practice.box,1);assert.equal(practice.nextReview,first.nextReview);assert.equal(practice.history.at(-1).score,null);assert.equal(S.assess(first,event('x',2,{assess:false})).box,1);});
test('midnight is not 24 hours, future clock exposure is not independent',()=>{const old={...S.blank(),box:1,nextReview:'2026-11-02',lastExposure:at(1)+11*S.DAY/24};for(const time of [at(2)-11*S.DAY/24,at(1)]){const next=S.assess(old,{...event('a',2),at:time});assert.equal(next.history[0].rated,false);}});
test('skip and invalidation preserve exposure, boxes, due, and history evidence',()=>{const old=S.assess(S.blank(),event('a',1));for(const status of ['skipped','invalidated']){const next=S.assess(old,event('b',2,{status}));assert.equal(next.box,old.box);assert.equal(next.nextReview,old.nextReview);assert.equal(next.lastExposure,old.lastExposure);assert.equal(next.history[1].rated,false);}});
test('event IDs make repeated submissions idempotent and inputs are immutable',()=>{const old=S.blank(),before=JSON.stringify(old),e=event('a',1),once=S.assess(old,e);assert.equal(JSON.stringify(S.assess(once,e)),JSON.stringify(once));assert.equal(JSON.stringify(old),before);assert.throws(()=>S.assess(old,{...e,status:'known'}));});
test('sentence practice updates repair status without changing word or legacy schedules',()=>{const old={...S.blank(),box:4,nextReview:'2026-11-20',contextDue:'2026-11-01',contextStep:2};const failed=S.assess(old,event('a',1,{skill:'context',status:'incorrect'}));assert.equal(failed.box,4);assert.equal(failed.nextReview,old.nextReview);assert.equal(failed.contextDue,old.contextDue);const pass=S.assess(failed,event('b',2,{skill:'context'}));assert.equal(pass.contextDue,old.contextDue);assert.equal(pass.contextStep,old.contextStep);assert.equal(pass.history.at(-1).rated,false);assert.equal(pass.needsContext,false);});
test('after-lesson context success is practice, never a second independent assessment',()=>{let old=S.assess(S.blank(),event('a',1));old=S.assess(old,event('b',1,{skill:'context',assess:false}));assert.equal(old.box,1);assert.equal(old.contextDue,null);assert.equal(old.history.at(-1).rated,false);});

test('all image-free vocabulary can form cards, preserving senses and language identities',()=>{const vocab=[{word:'bank (money)',meaning:'ธนาคาร'},{word:'bank (river)',meaning:'ฝั่ง'},{word:'x',meaning:'x',imageId:'0001'},{word:'bad',meaning:''}];const cards=w.VisualEngine.getCards('english_a1',vocab,[],[]);assert.equal(cards.length,3);assert.ok(cards.every(c=>!c.file));assert.notEqual(cards[0].id,cards[1].id);assert.notEqual(cards[0].id,w.VisualEngine.getCards('english_a2',vocab,[],[])[0].id);});
test('word matching ignores notes and Unicode differences in Korean and English; forms stay strict',()=>{for(const [c,answers,bad]of [[card('bank (money)'),['bank',' BANK ','bank (money)'],'banks'],[card('은행 (금융 기관)','topik1'),['은행','은행'.normalize('NFD'),'은행 (설명)'],'은행에']]){for(const a of answers)assert.equal(w.VisualEngine.checkWord(c,a).status,'correct');assert.equal(w.VisualEngine.checkWord(c,bad).status,'incorrect');assert.equal(w.VisualEngine.checkWord(c,'(note)').status,'empty');}const c=card('bank','english_a1',true);assert.equal(w.VisualEngine.checkSentence(c.exercise,'bank').status,'incorrect');assert.equal(w.VisualEngine.checkSentence(c.exercise,'Two banks.').status,'correct');assert.equal(w.VisualEngine.checkSentence(c.exercise,'banks (plural)').status,'incorrect');assert.equal(w.SentenceEngine.checkAnswer(c.exercise,'banks (plural)').status,'incorrect');});
test('duplicate vocabulary fails closed instead of merging histories',()=>{assert.equal(w.VisualEngine.getCards('topik1',[{word:'눈',meaning:'ตา'},{word:'눈',meaning:'หิมะ'}],[],[]).length,0);});

test('legacy migration preserves all levels and dates but invents no recall history',()=>{const legacy={};for(const level of Store.levels){legacy[`topik_srs_${level}_v1`]=JSON.stringify({'bank (money)':{box:5,nextReview:'2026-12-10',borrowedFor:'2026-11-01'}});legacy[`topik_wrongbox_${level}`]=JSON.stringify({date:'2020-01-01',words:[{word:'bank (money)'}]});}const migrated=Store.migrate(legacy,at(1));assert.equal(Object.keys(migrated.items).length,6);for(const i of Object.values(migrated.items)){assert.equal(i.box,5);assert.equal(i.nextReview,'2026-12-10');assert.equal(i.lastCold,undefined);assert.equal(i.borrowedFor,undefined);assert.equal(i.needsWord,true);}});
test('legacy staged edits and defaults migrate without deleting originals',()=>{const mem=memory({topik_srs_topik1_v1:'{"가다":{"box":2,"nextReview":"2026-11-03"}}',topik1_vocab_edits:'[{"type":"edit","word":"가다","newMeaning":"ไป"}]'});const store=Store.create(mem,at(1));assert.equal(store.read().edits[Store.id('topik1','가다')].meaning,'ไป');assert.ok(mem.getItem('topik_srs_topik1_v1'));assert.equal(Store.create(mem,at(2)).read().items[Store.id('topik1','가다')].box,2);});
test('failed storage writes leave in-memory state unchanged, and stale tabs cannot overwrite it',()=>{const mem=memory(),one=Store.create(mem,at(1)),two=Store.create(mem,at(1));one.transact(d=>d.settings.count=20);assert.throws(()=>two.transact(d=>d.settings.count=30),/อีกหน้าต่าง/);const previous=JSON.stringify(one.read());mem.setItem=()=>{throw Error('QuotaExceeded');};assert.throws(()=>one.transact(d=>d.settings.count=40),/Quota/);assert.equal(JSON.stringify(one.read()),previous);});
test('backup round trip includes edits, pending exports, and resumable typed drafts',()=>{const mem=memory(),one=Store.create(mem,at(1)),c=card();one.transact(d=>{d.settings.level='english_a1';d.session=Session.create([c],d.items,{level:'english_a1',mode:'new'},at(1));d.session.draft='ban';d.edits[c.id]={word:'bank',meaning:'ธนาคาร'};d.pending[c.id]={type:'edit'};});const backup=one.backup(),two=Store.create(memory(),at(2));two.restore(two.preview(backup));assert.equal(two.read().session.draft,'ban');assert.equal(two.read().edits[c.id].meaning,'ธนาคาร');assert.equal(two.read().pending[c.id].type,'edit');});
test('restore supports old backups and optional relative dates without falsifying exposure history',()=>{const store=Store.create(memory(),at(10)),payload={backupDate:'2026-11-01',localStorage:{topik_srs_topik1_v1:'{"가다":{"box":3,"nextReview":"2026-11-08"}}'},vocabEdits:{}};assert.equal(store.preview(payload,at(10)).items[Store.id('topik1','가다')].nextReview,'2026-11-08');assert.equal(store.preview(payload,at(10),true).items[Store.id('topik1','가다')].nextReview,'2026-11-17');});
test('corrupt backups cannot replace data or silently reset progress',()=>{const mem=memory(),store=Store.create(mem,at(1)),before=JSON.stringify(store.read());for(const payload of [{}, {format:'five-stage',data:{}}, {format:'five-stage',data:{...json(store.read()),items:{'topik1|x':{box:9,nextReview:null,history:[]}}}}])assert.throws(()=>store.preview(payload));assert.equal(JSON.stringify(store.read()),before);mem.setItem(Store.KEY,'corrupt');assert.throws(()=>Store.create(mem),/เปิดข้อมูล/);assert.equal(mem.getItem(Store.KEY),'corrupt');});
test('malformed dates and prototype keys are rejected',()=>{const d=Store.defaults();d.items['topik1|x']={...S.blank(),box:1,nextReview:'2026-02-31'};assert.throws(()=>Store.validate(d));const poison=JSON.parse(JSON.stringify(Store.defaults()).replace('"items":{}','"items":{"__proto__":{}}'));assert.throws(()=>Store.validate(poison));});

test('adaptive rounds test first, repair failures, and never enroll free listening practice',()=>{const c=card(),state=Store.defaults();state.session=Session.create([c],state.items,{level:'english_a1',mode:'new'},at(1));assert.equal(state.session.tasks[0].stage,3);Session.complete(state,'incorrect','no',at(1));assert.deepEqual(json(state.session.tasks.map(t=>t.stage)),[3,1,2,3]);assert.equal(state.items[c.id].box,1);Session.complete(state,'correct','bank',at(1));assert.equal(state.session.events.length,1);const listen=Store.defaults();listen.session=Session.create([c],listen.items,{level:'english_a1',mode:'practice',format:'listen'},at(1));Session.complete(listen,'correct','bank',at(1));assert.equal(listen.items[c.id].box,0);assert.equal(listen.items[c.id].contextDue,null);});
test('adaptive sessions always start with words, ignoring retained sentence dates',()=>{const c=card('bank','english_a1',true);for(const [record,expected]of [[{...S.blank(),box:3,nextReview:'2026-12-01',contextDue:'2026-11-01'},3],[{...S.blank(),box:2,nextReview:'2026-11-01',contextDue:'2026-11-01'},3]]){const session=Session.create([c],{[c.id]:record},{level:'english_a1',mode:'due'},at(1));assert.equal(session.tasks[0].stage,expected);}});
test('learned-word and context results commit once and resume feedback without repetition',()=>{const c=card('bank','english_a1',true),store=Store.create(memory(),at(1));store.transact(d=>{d.settings.level='english_a1';d.session=Session.create([c],d.items,{level:'english_a1',mode:'new'},at(1));});store.transact(d=>Session.complete(d,'correct','bank',at(1)));assert.deepEqual(json(store.read().session.tasks.map(t=>t.stage)),[3,4]);const recovered=store.preview(store.backup());assert.equal(recovered.session.phase,'feedback');Session.complete(recovered,'correct','bank',at(1));assert.equal(recovered.items[c.id].history.length,1);Session.next(recovered);Session.complete(recovered,'learned','',at(1));Session.next(recovered);Session.complete(recovered,'correct','banks',at(1));assert.equal(recovered.items[c.id].box,1);assert.equal(recovered.items[c.id].history.at(-1).rated,false);});
test('content editing invalidates outstanding tasks including learning stages',()=>{const c=card(),state=Store.defaults();state.session=Session.create([c],state.items,{level:'english_a1',mode:'new'},at(1));Session.complete(state,'incorrect','x',at(1));Session.next(state);Session.invalidate(state,c.id);const before=JSON.stringify(state.items[c.id]);Session.complete(state,'invalidated','',at(2));assert.equal(JSON.stringify(state.items[c.id]),before);assert.equal(state.session.events.at(-1).status,'invalidated');assert.ok(state.session.tasks.slice(1).every(t=>t.invalidated));});
test('legacy unbatched repair retains its saved bounded rules without promoting again',()=>{const c=card(),state=Store.defaults();state.session=Session.create([c],state.items,{level:'english_a1',mode:'new'},at(1));delete state.session.batches;let attempts=0;while(state.session.phase!=='summary'&&attempts++<30){const task=state.session.tasks[state.session.cursor];Session.complete(state,task.stage===1?'learned':task.stage===2?'unknown':'incorrect','x',at(1));Session.next(state);}assert.ok(attempts<30);assert.equal(state.items[c.id].box,1);assert.equal(state.items[c.id].history.filter(e=>e.rated).length,1);});
test('reporting a faulty assessed question during feedback removes its penalty without erasing older history',()=>{const c=card(),state=Store.defaults();state.items[c.id]={...S.blank(),box:4,nextReview:'2026-11-01'};state.session=Session.create([c],state.items,{level:'english_a1',mode:'due'},at(1));Session.complete(state,'incorrect','bad',at(1));assert.equal(state.items[c.id].box,1);Session.invalidate(state,c.id);assert.equal(state.items[c.id].box,4);assert.equal(state.items[c.id].nextReview,'2026-11-01');assert.equal(state.session.events[0].status,'invalidated');assert.equal(state.items[c.id].history[0].rated,false);});
test('retention analytics group later cold recall by previous box jump, excluding practice',()=>{let i=S.assess(S.blank(),event('a',1));i=S.assess(i,event('b',2));i=S.assess(i,event('practice',3,{assess:false}));i=S.assess(i,event('c',10,{status:'incorrect'}));const groups=S.retention([i]);assert.deepEqual(json(groups[1]),{tested:1,correct:1});assert.deepEqual(json(groups[2]),{tested:1,correct:0});assert.equal(groups[3].tested,0);});
test('recovery can validate a backup without opening corrupt primary storage; future formats fail closed',()=>{const payload={format:'five-stage',version:1,data:json(Store.defaults())};assert.equal(Store.preview(payload).version,1);assert.throws(()=>Store.preview({...payload,version:9}));assert.throws(()=>Store.preview({backupFormat:9,localStorage:{}}));});


test('invalidating feedback restores assessment but keeps latest exposure across save and reload',()=>{
 const c=card(),state=Store.defaults(),now=at(5);
 const previous={...S.blank(),box:4,nextReview:'2026-11-01',lastExposure:at(1),contextExposure:at(1),history:[{id:'old',at:at(1),skill:'word',status:'correct'}]};
 state.items[c.id]=json(previous);state.session=Session.create([c],state.items,{level:c.levelId,mode:'due'},now);
 Session.complete(state,'incorrect','x',now);
 state.items[c.id].contextExposure=now+1000;
 Session.invalidate(state,c.id);
 const restored=Store.validate(json(state)),i=restored.items[c.id];
 assert.equal(i.box,4);assert.equal(i.nextReview,previous.nextReview);
 assert.equal(i.lastExposure,now);assert.equal(i.contextExposure,now+1000);
 assert.equal(S.eligibility(i,now).eligible,false);
 assert.equal(i.history.length,2);assert.equal(i.history[0].id,'old');assert.equal(i.history[1].status,'invalidated');
 assert.ok(restored.session.tasks.every(t=>t.invalidated));
});

test('readiness reports existing gates exactly without changing the schedule',()=>{
 const now=at(5),i={...S.blank(),box:2,nextReview:'2026-11-05',lastExposure:now-13*3600000,contextDue:'2026-11-06',contextExposure:now};
 const before=JSON.stringify(i),ready=S.readyAt(i,now);
 assert.equal(ready,now+11*3600000);assert.equal(S.eligibility(i,ready-1).reviewReady,false);assert.equal(S.eligibility(i,ready).reviewReady,true);
 assert.equal(S.readyAt(i,now,'context'),null);
 i.ratedDay=S.date(now);i.lastExposure=at(1);assert.equal(S.readyAt(i,now),new Date('2026-11-06T00:00:00').getTime());
 assert.equal(S.readyAt(S.blank(),now),null);
 assert.equal(JSON.parse(before).nextReview,i.nextReview);
});

test('analytics separate cold recall, sentence work and practice without counting neutral or unknown evidence',()=>{
 const rows=[{history:[
 {id:'a',skill:'word',rated:true,status:'correct',from:1,to:3},
 {id:'b',skill:'context',rated:false,status:'incorrect'},
 {id:'c',skill:'word',rated:false,status:'correct',from:3,to:3},
 {id:'d',skill:'context',rated:false,status:'correct'},
 {id:'e',skill:'word',rated:true,status:'incorrect',from:3,to:1},
 ...['alternative','invalidated','skipped'].map(status=>({skill:'word',rated:true,status})),
 {status:'correct'}]}];
 assert.deepEqual(json(S.evidence(rows)),{word:{tested:2,correct:1},context:{tested:2,correct:1},practice:{tested:1,correct:1}});
 assert.deepEqual(json(S.retention(rows)[2]),{tested:1,correct:0});
});


test('sentence repair clears on success, survives skip, stays bounded and keeps legacy data after resume',()=>{
 for(const final of ['correct','incorrect','skipped']){
  let state=Store.defaults();const c=card('bank','english_a1',true);
  state.items[c.id]={...S.blank(),box:4,nextReview:'2026-12-01',contextDue:'2026-10-01',contextStep:3,contextRatedDay:'2026-10-01',needsContext:true};
  state.session=Session.create([c],state.items,{level:c.levelId,mode:'practice',format:'sentence'},at(1));
  let turns=0;
  while(state.session.phase!=='summary'&&turns++<20){
   const task=state.session.tasks[state.session.cursor];
   Session.complete(state,task.stage===4?'learned':final,'',at(1));
   state=Store.validate(json(state));Session.next(state);
  }
  assert.ok(turns<20);assert.ok(state.session.tasks.filter(t=>t.stage===5).length<=3);
  const i=state.items[c.id];assert.equal(i.needsContext,final!=='correct');
  assert.equal(i.box,4);assert.equal(i.nextReview,'2026-12-01');assert.equal(i.contextDue,'2026-10-01');assert.equal(i.contextStep,3);assert.equal(i.contextRatedDay,'2026-10-01');
  assert.ok(i.history.every(e=>!e.rated));
 }
});

function batchRound(count){return spacedRound(count,'adaptive',false);}
function runBatches(state,wrong=[],failAgain=false){
 const out=[];let turns=0;
 while(state.session.phase!=='summary'){
  assert.ok(turns++<5000,'round terminates');
  const t=state.session.tasks[state.session.cursor];
  out.push([Number(t.cardId.split('word')[1]),t.stage]);
  const status=t.invalidated?'invalidated':t.stage===3&&(failAgain&&t.attempt<5||t.attempt===0&&wrong.includes(Number(t.cardId.split('word')[1])))?'incorrect':t.stage===5&&failAgain&&t.attempt<5?'revealed':undefined;
  Session.complete(state,status||([1,4].includes(t.stage)?'learned':t.stage===2?'known':'correct'),'answer',at(1));
  // Resume at both persisted feedback and question boundaries.
  if(state.session.cards.length<=30||turns%50===0)state=Store.validate(json(state));Session.next(state);if(state.session.cards.length<=30||turns%50===0)state=Store.validate(json(state));
 }
 return {state,out};
}
function grouped(ids,stages){const out=[];for(let i=0;i<ids.length;i+=3)for(const stage of stages)for(const id of ids.slice(i,i+3))out.push([id,stage]);return out;}
test('adaptive batches finish each yellow group through sentences before starting the next group',()=>{
 for(const count of [1,2,3,4,5,6,8,11,30,200]){
  const ids=Array.from({length:count},(_,i)=>i);
  for(const wrong of [[],ids,[count-1],ids.filter(i=>i>=6),ids.filter(i=>i%2)]){
   const good=ids.filter(i=>!wrong.includes(i));const {state,out}=runBatches(batchRound(count),wrong);
   assert.deepEqual(out,[...ids.map(i=>[i,3]),...grouped(good,[4,5]),...grouped(wrong,[1,2,3,4,5])]);
   assert.equal(new Set(state.session.tasks.map(t=>t.id)).size,state.session.tasks.length);
   for(const item of Object.values(state.items)){assert.equal(item.history.filter(e=>e.rated).length,1);assert.equal(item.box,1);}
  }
 }
});
test('adaptive repeats word and sentence failures past five attempts until success without changing SRS',()=>{
 for(const wrong of [true,false]){
  const state=batchRound(8);if(!wrong)for(let i=0;i<8;i++)step(state);
  const result=runBatches(state,[],true).state;
  for(const c of result.session.cards){const events=result.session.events.filter(e=>e.cardId===c.id);
   assert.equal(events.filter(e=>e.stage===(wrong?3:5)).length,6);
   assert.deepEqual(events.map(e=>e.stage),[3,...(wrong?Array.from({length:5},()=>[1,2,3]).flat():[]),...Array.from({length:6},()=>[4,5]).flat()]);
   assert.equal(result.items[c.id].history.filter(e=>e.rated).length,1);
   assert.equal(result.items[c.id].box,1);
  }
 }
});
test('adaptive skips, unavailable sentences and invalidation finish without inventing practice',()=>{
 const state=batchRound(5);state.session.cards[1].exercise.status='unavailable';
 step(state,'skipped');step(state);step(state);step(state);step(state);
 assert.equal(state.session.tasks[state.session.cursor].stage,4);
 step(state,'skipped');Session.invalidate(state,state.session.cards[3].id);
 const {state:done}=runBatches(state);
 for(const index of [0,1,2,3])assert.equal(done.session.events.some(e=>e.cardId===done.session.cards[index].id&&e.stage===5),false);
 assert.equal(done.session.events.filter(e=>e.stage===5).length,1);
});
test('adaptive batch backup validates active IDs and preserves previous histories',()=>{
 const state=batchRound(4);step(state);const old=json(state.items);const saved=Store.validate(json(state));
 assert.deepEqual(json(saved.items),old);
 for(const batches of [{phase:'bad',active:[]},{phase:'context',active:['missing']},{phase:'context',active:[saved.session.tasks[0].id,saved.session.tasks[0].id]}])assert.throws(()=>Store.validate({...json(saved),session:{...json(saved.session),batches}}));
});

test('batch scheduling preserves legacy per-word SRS results and old history in every study mode',()=>{
 for(const mode of ['due','new','mixed','practice','needs']){
  const results=[];
  for(const legacy of [false,true]){
   const state=batchRound(7),cards=state.session.cards;
   for(const c of cards)state.items[c.id]=S.assess(S.blank(),event('old-'+c.id,1));
   state.session=Session.create(cards,state.items,{level:'english_a1',mode,format:'adaptive',newIds:[cards[0].id]},at(5));
   if(legacy)delete state.session.batches;
   let n=0;while(state.session.phase!=='summary'){
    assert.ok(n++<300);const t=state.session.tasks[state.session.cursor];
    const status=[1,4].includes(t.stage)?'learned':t.stage===2?'known':t.attempt===0&&t.cardId===cards[6].id?'incorrect':'correct';
    Session.complete(state,status,'answer',at(5));Session.next(state);
   }
   results.push(JSON.parse(JSON.stringify(state.items,(key,value)=>key==='id'?undefined:value)));
  }
  assert.deepEqual(results[0],results[1],mode);
 }
});

function scriptedBatches(state, decide) {
 const out=[],phases=[];let turns=0;
 while(state.session.phase!=='summary'){
  assert.ok(turns++<2000);
  const t=state.session.tasks[state.session.cursor],index=state.session.cards.findIndex(c=>c.id===t.cardId);
  out.push([index,t.stage]);phases.push(state.session.batches.phase);
  const status=t.invalidated?'invalidated':decide(t,index)||([1,4].includes(t.stage)?'learned':t.stage===2?'known':'correct');
  Session.complete(state,status,'answer',at(1));
  const feedback=json(state);state=Store.validate(feedback);
  Session.complete(state,status,'answer',at(1));assert.deepEqual(json(state),feedback,'feedback cannot commit twice');
  Session.next(state);state=Store.validate(json(state));
 }
 return {state,out,phases};
}
test('green finishes before yellow; red rounds finish before pooled black sentence repairs',()=>{
 const {state,out,phases}=scriptedBatches(batchRound(11),(t,i)=>{
  if(t.stage===3 && ((t.attempt===0&&i>=6)||(i===7&&t.attempt<5)||(i===9&&t.attempt<3)))return 'incorrect';
  if(t.stage===5 && [2,8,9].includes(i)&&t.attempt<2)return 'incorrect';
 });
 assert.deepEqual(out,[
  ...Array.from({length:11},(_,i)=>[i,3]),
  ...grouped([0,1,2,3,4,5],[4,5]),...grouped([2],[4,5]),...grouped([2],[4,5]),
  ...grouped([6,7,8],[1,2,3]),...grouped([6,8],[4,5]),
  ...grouped([9,10],[1,2,3]),...grouped([10],[4,5]),
  ...grouped([7,9],[1,2,3]),...grouped([7,9],[1,2,3]),...grouped([9],[4,5]),
  ...grouped([7],[1,2,3]),...grouped([7],[1,2,3,4,5]),
  ...grouped([8,9],[4,5]),...grouped([8,9],[4,5]),
 ]);
 assert.deepEqual([...new Set(phases)],['review','green','yellow','red','black']);
 for(const c of state.session.cards){
  const item=state.items[c.id];assert.equal(item.history.filter(e=>e.rated).length,1);
  assert.equal(item.needsWord,state.session.cards.indexOf(c)>=6,'practice preserves the original cold-recall repair flag');assert.equal(item.needsContext,false);
 }
});
test('every color snapshots all groups before retrying, including one and two word tails',()=>{
 for(const count of [4,5,7,8])for(const kind of ['green','red','black']){
  const ids=Array.from({length:count},(_,i)=>i);
  const {out}=scriptedBatches(batchRound(count),(t)=>{
   if(t.stage===3 && kind!=='green' && t.attempt<(kind==='red'?2:1))return 'incorrect';
   if(t.stage===5 && kind!=='red' && t.attempt<1)return 'revealed';
  });
  const expected=[...ids.map(i=>[i,3])];
  if(kind==='green')expected.push(...grouped(ids,[4,5]),...grouped(ids,[4,5]));
  if(kind==='red')expected.push(...grouped(ids,[1,2,3]),...grouped(ids,[1,2,3,4,5]));
  if(kind==='black')expected.push(...grouped(ids,[1,2,3,4,5]),...grouped(ids,[4,5]));
  assert.deepEqual(out,expected,kind+' '+count);
 }
});
test('old batch metadata upgrades at a boundary without replacing tasks, drafts or history',()=>{
 for(const phase of ['review','context','learn','repair'])for(const feedback of [false,true]){
  let state=batchRound(4);
  if(phase!=='review')for(let i=0;i<4;i++)step(state,phase==='context'?'correct':'incorrect');
  if(phase==='repair'){step(state);step(state);step(state);step(state);step(state);step(state);}
  state.session.batches={phase,active:[]};state.session.draft='saved draft';
  state=Store.validate(json(state));
  if(feedback)Session.complete(state,[1,4].includes(state.session.tasks[state.session.cursor].stage)?'learned':'correct','answer',at(1));
  const before=json(state),ids=state.session.tasks.map(t=>t.id),events=json(state.session.events);
  state=Store.validate(json(state));assert.deepEqual(json(state),before);
  if(!feedback)Session.complete(state,[1,4].includes(state.session.tasks[state.session.cursor].stage)?'learned':'correct','answer',at(1));
  Session.next(state);assert.equal(state.session.batches.version,2);
  assert.deepEqual(json(state.session.events.slice(0,events.length)),events);
  for(const id of ids)assert.equal(state.session.tasks.filter(t=>t.id===id).length,1);
  const {state:done}=scriptedBatches(state,()=>undefined);
  assert.equal(new Set(done.session.tasks.map(t=>t.id)).size,done.session.tasks.length);
 }
});
test('new batch metadata rejects corrupt rounds and unknown versions without resetting data',()=>{
 const state=batchRound(4),id=state.session.tasks[0].id;
 for(const change of [{version:3},{round:['missing']},{round:[id,id]},{active:[id],round:[id]},{phase:'learn'}]){
  const data=json(state);Object.assign(data.session.batches,change);
  assert.throws(()=>Store.validate(data));assert.equal(state.session.tasks.length,4);
 }
});

test('approved alternative stays neutral and enters yellow target repair rather than green',()=>{
 const state=batchRound(4),id=state.session.cards[0].id;
 state.items[id]={...S.blank(),box:4,nextReview:'2026-12-01'};
 const {state:done,out}=scriptedBatches(state,(t,i)=>i===0&&t.stage===3&&t.attempt===0?'alternative':undefined);
 assert.deepEqual(out,[...Array.from({length:4},(_,i)=>[i,3]),...grouped([1,2,3],[4,5]),...grouped([0],[1,2,3,4,5])]);
 assert.equal(done.items[id].box,4);assert.equal(done.items[id].nextReview,'2026-12-01');
 assert.ok(done.items[id].history.every(e=>!e.rated));assert.equal(done.items[id].history[0].status,'alternative');
});
