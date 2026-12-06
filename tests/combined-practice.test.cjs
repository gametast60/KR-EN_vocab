const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
function fixture(n=20){
 const w={};const ctx=vm.createContext({window:w});
 for(const file of ['features/vocabulary/scheduler','features/vocabulary/personal-teacher','features/vocabulary/sentence-engine','features/vocabulary/session','features/speaking/session','features/speaking/practice','storage/store'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../src',file+'.js'),'utf8'),ctx);
 const state=w.FiveStageStore.defaults(),cards=Array.from({length:n},(_,i)=>({id:'english_a1|w'+i,word:'w'+i,displayWord:'w'+i,meaning:'meaning',language:'en',levelId:'english_a1',exercise:{status:'ready',kind:'ordering',sentence:'One word.',translation:'หนึ่งคำ',tokens:['One','word']}}));
 for(const c of cards)state.items[c.id]={...w.FiveStageScheduler.blank(),box:3,nextReview:'2020-01-01',contextDue:'2000-01-01'};
 state.speaking=w.FiveStageSpeaking.defaults();
 return {w,state,cards,E:w.SpeakingPractice,P:w.FiveStageSpeaking,options:{mode:'both',kind:'mixed',count:10,levels:['english_a1']}};
}
const copy=x=>JSON.parse(JSON.stringify(x));
test('inline speech persists once without appending a recording or changing repair status',()=>{
 for(const status of ['done','skipped']){
  const {state,cards,E,P,options}=fixture(1);E.begin(state,cards,{...options,mode:'sentence'});
  E.finish(state,'done');E.finish(state,'incorrect');
  E.inlineSpeech(state,status);E.inlineSpeech(state,status);
  state.speaking=copy(state.speaking);P.validate(state.speaking);
  assert.equal(state.speaking.records[cards[0].id].sentenceCount,status==='done'?1:0);
  E.next(state);const t=state.speaking.combined.session.tasks[state.speaking.combined.session.cursor];
  assert.equal(t.kind,'learn');assert.equal(state.speaking.combined.session.tasks.some(t=>t.kind==='sentence'),false);
  assert.equal(state.speaking.records[cards[0].id].sentenceCount,status==='done'?1:0);
  assert.equal(state.items[cards[0].id].needsContext,true);
 }
});
test('selection uses 60/40, selected levels only, shortages and read-only previews',()=>{
 const {state,cards,E,options}=fixture();for(const c of cards.slice(0,8))state.items[c.id].needsContext=true;
 const before=JSON.stringify(state),p=E.preview(state,cards,options);assert.equal(p.cards.length,10);assert.equal(p.repair,6);assert.equal(new Set(p.cards.map(c=>c.id)).size,10);assert.equal(JSON.stringify(state),before);
 assert.equal(E.preview(state,cards,{...options,levels:['topik1']}).cards.length,0);
 assert.equal(E.preview(state,cards,{...options,kind:'repair',count:20}).cards.length,8);
 assert.equal(E.preview(state,cards,{...options,kind:'general',count:20}).cards.length,12);
 cards[9].exercise={status:'unavailable'};assert.equal(E.preview(state,cards,{...options,mode:'sentence',count:20}).cards.length,19);
});
test('sentence and both modes batch learning, ordering and words without changing word mode',()=>{
 const {state,cards,E,P,options}=fixture(10),sentence={...options,mode:'sentence',sentenceBatchSize:3};
 E.begin(state,cards,sentence,'lesson');let s=state.speaking.combined.session;
 const expected=[];
 for(let i=0;i<s.cards.length;i+=3){
  const batch=s.cards.slice(i,i+3);
  expected.push(...batch.map(c=>['learn',c.id]),...batch.map(c=>['order',c.id]));
 }
 assert.deepEqual(copy(s.tasks.map(t=>[t.kind,t.id])),expected);
 while(s.phase!=='summary'){
  if(s.phase==='feedback'){E.next(state);continue;}
  const t=s.tasks[s.cursor];
  E.finish(state,t.kind==='learn'?'done':'correct');
  P.validate(copy(state.speaking));
 }
 assert.equal(s.pending.length,0);

 const bothBatch=fixture(4);
 bothBatch.E.begin(bothBatch.state,bothBatch.cards,{...bothBatch.options,mode:'both',sentenceBatchSize:3},'lesson');
 const bothSession=bothBatch.state.speaking.combined.session,bothExpected=[];
 for(let i=0;i<bothSession.cards.length;i+=3){
  const batch=bothSession.cards.slice(i,i+3);
  bothExpected.push(...batch.map(c=>['word',c.id]),...batch.map(c=>['learn',c.id]),...batch.map(c=>['order',c.id]));
 }
 assert.deepEqual(copy(bothSession.tasks.map(t=>[t.kind,t.id])),bothExpected);

 const bothLegacy=fixture(3);
 bothLegacy.E.begin(bothLegacy.state,bothLegacy.cards,bothLegacy.options,'lesson');
 assert.deepEqual(copy(bothLegacy.state.speaking.combined.session.tasks.map(t=>t.kind)),
  ['word','word','word','learn','learn','learn']);
 const word=fixture(3);
 word.E.begin(word.state,word.cards,{...word.options,mode:'word',sentenceBatchSize:3},'lesson');
 assert.deepEqual(copy(word.state.speaking.combined.session.tasks.map(t=>t.kind)),['word','word','word']);
});
test('sentence batches omit skipped stages and keep failed-stage repairs bounded',()=>{
 const skipped=fixture(1);
 skipped.E.begin(skipped.state,skipped.cards,{...skipped.options,mode:'sentence',sentenceBatchSize:3},'lesson');
 skipped.E.finish(skipped.state,'skipped');
 assert.equal(skipped.state.speaking.combined.session.phase,'summary');
 assert.equal(skipped.state.speaking.combined.session.tasks.some(t=>t.kind==='order'),false);

 const repair=fixture(1);
 repair.E.begin(repair.state,repair.cards,{...repair.options,mode:'sentence',sentenceBatchSize:3},'lesson');
 const s=repair.state.speaking.combined.session;
 repair.E.finish(repair.state,'done');
 repair.E.finish(repair.state,'incorrect',1000);
 repair.E.next(repair.state);
 assert.equal(s.tasks[s.cursor].kind,'learn');
 repair.E.finish(repair.state,'done');
 repair.E.finish(repair.state,'correct',2000);
 repair.E.next(repair.state);
 assert.equal(s.phase,'summary');
 assert.deepEqual(copy(s.tasks.filter(t=>t.kind==='order').map(t=>t.attempt)),[0,1]);
});
test('combined session spaces games, persists tokens, updates shared flags and never changes word schedules',()=>{
 const {w,state,cards,E,P,options}=fixture(3);const original=copy(state.items);E.begin(state,cards,options);
 let s=state.speaking.combined.session,steps=0;
 while(s.phase!=='summary'&&steps++<40){
  const t=s.tasks[s.cursor];if(s.phase==='feedback'){E.next(state);continue;}
  if(t.kind==='order'){
   t.ordering.selected=[0,1];const persisted=copy(state.speaking);P.validate(persisted);assert.deepEqual(copy(persisted.combined.session.tasks[s.cursor].ordering.selected),[0,1]);
   E.finish(state,'correct',1000+steps);const count=state.items[t.id].history.length;E.finish(state,'correct',1000+steps);assert.equal(state.items[t.id].history.length,count);
  }else E.finish(state,t.kind==='learn'?'done':'skipped',1000+steps);
  w.FiveStageStore.validate(copy(state));
 }
 assert.ok(steps<40);assert.equal(s.phase,'summary');
 assert.deepEqual(copy(s.tasks.slice(0,6).map(t=>t.kind)),['word','word','word','learn','learn','learn']);
 for(const c of cards){const i=state.items[c.id];assert.equal(i.box,original[c.id].box);assert.equal(i.nextReview,original[c.id].nextReview);assert.equal(i.contextDue,original[c.id].contextDue);assert.equal(i.needsContext,false);assert.ok(i.history.every(e=>!e.rated));}
});
test('failed games append bounded repairs and audio skips never clear shared needs',()=>{
 const {state,cards,E,options}=fixture(1);E.begin(state,cards,{...options,mode:'sentence'});const s=state.speaking.combined.session;let steps=0;
 while(s.phase!=='summary'&&steps++<30){const t=s.tasks[s.cursor];if(s.phase==='feedback')E.next(state);else E.finish(state,t.kind==='order'?'revealed':t.kind==='learn'?'done':'skipped',1000+steps);}
 assert.ok(steps<30);assert.equal(s.tasks.filter(t=>t.kind==='order').length,3);assert.equal(state.items[cards[0].id].needsContext,true);assert.equal(state.speaking.records[cards[0].id].sentenceCount,0);
});
test('general rotation survives backup and never repeats before covering the scope',()=>{
 const {state,cards,E,P,options}=fixture(6);let seen=[];
 for(let r=0;r<3;r++){E.begin(state,cards,{...options,mode:'word',count:2});const s=state.speaking.combined.session;seen.push(...s.cards.map(c=>c.id));while(s.phase!=='summary')E.finish(state,'done');state.speaking=copy(state.speaking);P.validate(state.speaking);}
 assert.equal(new Set(seen).size,6);assert.equal(E.preview(state,cards,{...options,mode:'word'}).reset,true);
 const malformed=copy(state.speaking);malformed.combined.audio='blob:voice';assert.throws(()=>P.validate(malformed));
 E.begin(state,cards,{...options,mode:'sentence'});while(state.speaking.combined.session.tasks[state.speaking.combined.session.cursor].kind!=='order')E.finish(state,'done');
 const broken=copy(state.speaking);broken.combined.session.tasks[broken.combined.session.cursor].ordering.selected=[99];assert.throws(()=>P.validate(broken));
});
test('legacy queue and counters survive adding combined practice; missing sentences only add word work',()=>{
 const {state,cards,E,P,options}=fixture(2);P.sync(state.speaking,cards);P.begin(state.speaking,cards,'lesson','english_a1','word');P.finish(state.speaking,'done');const legacy=copy(state.speaking.session),count=state.speaking.records[cards[0].id].wordCount;
 cards[1].exercise={status:'unavailable'};E.begin(state,cards,options,'lesson');assert.deepEqual(copy(state.speaking.session),legacy);assert.equal(state.speaking.records[cards[0].id].wordCount,count);assert.equal(state.speaking.combined.session.tasks.filter(t=>t.kind==='learn').length,1);P.validate(copy(state.speaking));
});
