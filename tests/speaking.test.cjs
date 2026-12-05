const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../src/features/vocabulary/scheduler.js'),P=require('../src/features/speaking/session.js');
const Store=require('../src/storage/store.js');
const now=new Date('2026-11-30T12:00:00').getTime();
test('lesson modes preserve order, separate completion, missing sentences and saved queues',()=>{
  for(const mode of ['word','sentence','both']) {
    const {state,cards}=fixture(3);cards[1].exercise.status='unavailable';P.sync(state.speaking,cards);
    const before=JSON.stringify(state.items);
    P.begin(state.speaking,[...cards,cards[0]],'lesson','topik1',mode);
    const expected=mode==='word'?['word','word','word']:mode==='sentence'?['sentence','sentence']:['word','word','word','sentence','sentence'];
    assert.deepEqual(state.speaking.session.tasks.map(t=>t.kind),expected);
    assert.deepEqual(state.speaking.session.tasks.filter(t=>t.kind==='sentence').map(t=>t.id),mode==='word'?[]:[cards[0].id,cards[2].id]);
    P.finish(state.speaking,'done');const restored=JSON.parse(JSON.stringify(state.speaking));P.validate(restored);
    assert.equal(restored.session.cursor,1);assert.equal(restored.session.sentenceStarted,mode==='sentence');
    assert.equal(restored.records[cards[0].id].word,mode!=='sentence');assert.equal(restored.records[cards[0].id].sentence,mode==='sentence');
    assert.equal(JSON.stringify(state.items),before);
    const saved=JSON.stringify(restored.session);
    assert.throws(()=>P.begin(restored,[cards[1]],'lesson','topik1','sentence'));
    assert.equal(JSON.stringify(restored.session),saved);
  }
});
function fixture(n=25){
  const state=Store.defaults();state.speaking=P.defaults();
  const cards=Array.from({length:n},(_,i)=>({id:'topik1|w'+i,word:'w'+i,displayWord:'w'+i,meaning:'ความหมาย',levelId:'topik1',language:'ko',exercise:{status:'ready',sentence:'w'+i+' example',translation:'ตัวอย่าง',targetAnswer:'w'+i}}));
  cards.forEach((c,i)=>state.items[c.id]={...S.blank(),box:i%5+1,nextReview:'2026-12-01'});
  P.sync(state.speaking,cards,()=>.4);return {state,cards};
}
test('removing cloze metadata preserves completed speaking history and pending task versions',()=>{
  const {state,cards}=fixture(1),c=cards[0],p=state.speaking;
  P.begin(p,cards,'lesson','topik1');
  const old=JSON.stringify([c.exercise.sentence,c.exercise.translation,c.exercise.targetAnswer]);
  p.records[c.id].sentenceVersion=old;p.records[c.id].sentence=true;p.records[c.id].sentenceCount=4;
  p.session.tasks.find(t=>t.kind==='sentence').version=old;
  delete c.exercise.targetAnswer;P.sync(p,cards);
  assert.equal(p.records[c.id].sentence,true);assert.equal(p.records[c.id].sentenceCount,4);
  assert.equal(p.session.tasks.find(t=>t.kind==='sentence').version,P.versions(c).sentence);
  P.validate(p);
});

test('durable balanced queue covers every word and sentence before repeating, without touching SRS',()=>{
  let {state,cards}=fixture();const before=JSON.stringify(state.items),seen=new Set();
  for(let batch=0;batch<3;batch++){
    const selected=P.select(state,cards,'topik1',[1,2,3,4,5],10,now,()=>.4);
    assert.equal(selected.length,batch===2?5:10);
    for(const c of selected){assert.ok(!seen.has(c.id));seen.add(c.id);}
    const counts=[1,2,3,4,5].map(b=>selected.filter(c=>state.items[c.id].box===b).length);assert.ok(Math.max(...counts)-Math.min(...counts)<=1);
    P.begin(state.speaking,selected,'random','topik1');while(state.speaking.session.cursor<state.speaking.session.tasks.length)P.finish(state.speaking,'done');
    state=JSON.parse(JSON.stringify(Store.validate(state))); // reload/backup round trip
  }
  assert.equal(seen.size,cards.length);assert.equal(P.select(state,cards,'topik1',[1,2,3,4,5],10,now).length,0);
  assert.equal(JSON.stringify(state.items),before);
  P.nextRound(state,cards,'topik1',[1,2,3,4,5]);assert.equal(P.select(state,cards,'topik1',[1,2,3,4,5],10,now).length,10);
  assert.equal(state.speaking.records[cards[0].id].wordCount,1);
});
test('eligibility ignores SRS score but excludes due, new and unfinished learning, even after replacing a lesson',()=>{
  const {state,cards}=fixture(5);
  state.items[cards[0].id].box=0;state.items[cards[1].id].nextReview='2026-11-30';state.items[cards[2].id].contextDue='2026-11-30';
  state.session={cards:[cards[3]],tasks:[{cardId:cards[3].id}],cursor:0};P.trackLesson(state);state.session=null;
  assert.deepEqual(cards.map(c=>P.reason(state,c,now)),['new','due',null,'learning',null]);
  assert.deepEqual(P.select(state,cards,'topik1',[1,2,3,4,5],10,now).map(c=>c.id).sort(),[cards[2].id,cards[4].id].sort());
});
test('lesson source includes box zero, deduplicates repeated repair words, and shares completion with random queue',()=>{
  const {state,cards}=fixture(3);state.items[cards[0].id].box=0;cards[1].exercise={status:'unavailable'};P.sync(state.speaking,cards);
  P.begin(state.speaking,[...cards,cards[0]],'lesson','topik1');const s=state.speaking.session;
  assert.equal(s.ids.length,3);assert.equal(s.tasks.length,5);assert.deepEqual(s.tasks.map(t=>t.kind),['word','word','word','sentence','sentence']);
  P.finish(state.speaking,'done');P.finish(state.speaking,'done');P.finish(state.speaking,'skipped');P.finish(state.speaking,'done');P.finish(state.speaking,'skipped');
  assert.ok(P.complete(state.speaking.records[cards[0].id]));assert.ok(P.complete(state.speaking.records[cards[1].id]));
  state.items[cards[0].id].box=1;
  assert.deepEqual(P.select(state,cards,'topik1',[1,2,3,4,5],10,now).map(c=>c.id),[cards[2].id]);
  assert.equal(state.speaking.order.at(-1),cards[2].id);
});
test('unfinished sentences resume without repeating completed words, and edited content resets only affected skill',()=>{
  const {state,cards}=fixture(2);P.begin(state.speaking,cards,'lesson','topik1');P.finish(state.speaking,'done');P.finish(state.speaking,'done');
  const restored=JSON.parse(JSON.stringify(state));P.validate(restored.speaking);
  P.begin(restored.speaking,cards,'random','topik1');assert.deepEqual(restored.speaking.session.tasks.map(t=>t.kind),['sentence','sentence']);
  while(restored.speaking.session.cursor<2)P.finish(restored.speaking,'done');
  cards[0].exercise.sentence+=' changed';P.sync(restored.speaking,cards);
  assert.equal(restored.speaking.records[cards[0].id].word,true);assert.equal(restored.speaking.records[cards[0].id].sentence,false);
  assert.equal(restored.speaking.records[cards[1].id].sentence,true);
});
test('new additions do not starve old unfinished work and blocked words prevent premature cycle reset',()=>{
  const {state,cards}=fixture(20);for(const c of cards.slice(0,10)){const r=state.speaking.records[c.id];r.word=true;r.wordCount=1;}
  const selected=P.select(state,cards,'topik1',[1,2,3,4,5],10,now);assert.equal(selected.filter(c=>state.speaking.records[c.id].wordCount===0).length,5);
  for(const c of cards){state.speaking.records[c.id].word=true;state.speaking.records[c.id].sentence=true;}
  state.speaking.records[cards[0].id].word=false;state.items[cards[0].id].nextReview='2026-11-30';
  assert.equal(P.select(state,cards,'topik1',[1,2,3,4,5],10,now).length,0);assert.throws(()=>P.nextRound(state,cards,'topik1',[1,2,3,4,5]));
});
test('legacy data upgrades additively; malformed speaking state is rejected rather than reset; no audio fields accepted',()=>{
  const {state}=fixture();const old=structuredClone(state);delete old.speaking;const items=JSON.stringify(old.items);Store.validate(old);assert.equal(JSON.stringify(old.items),items);assert.deepEqual(old.speaking,P.defaults());
  const bad=structuredClone(state);bad.speaking.records[bad.speaking.order[0]].audio='blob:secret';assert.throws(()=>Store.validate(bad));
  const corrupt=structuredClone(state);corrupt.speaking.session={cursor:999};assert.throws(()=>Store.validate(corrupt));
});
