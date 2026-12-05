const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const w = {};
const context = vm.createContext({window:w});
for (const file of ['scheduler','personal-teacher','session']) vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/features/vocabulary',file+'.js'),'utf8'),context);
vm.runInContext(fs.readFileSync(path.join(__dirname,'../src/storage/store.js'),'utf8'),context);
const T=w.PersonalTeacher,S=w.FiveStageScheduler,Session=w.FiveStageSession,Store=w.FiveStageStore;
const now = new Date('2026-12-03T12:00:00').getTime();
const copy=x=>JSON.parse(JSON.stringify(x));
const card=(level,n=0)=>({id:level+'|word'+n,levelId:level,word:'word'+n,displayWord:'word'+n,meaning:'meaning',language:level.startsWith('english')?'en':'ko',file:null,exercise:{status:'unavailable'}});
const catalog = T.levels.flatMap(l=>Array.from({length:l==='topik2'?100:12},(_,i)=>card(l,i)));
const state=()=>Store.defaults();

test('ten-word rounds fill shortages even with overdue reviews, a reached goal and high tomorrow burden',()=>{
 for(const n of [0,3,8,10,25]){
  const d=state();d.settings.teacher={...T.defaults(),count:10,newGoal:1,newLimit:0};d.settings.warning=1;
  const pool=Array.from({length:40},(_,i)=>card('topik1',i));
  for(const c of pool.slice(0,n))d.items[c.id]={...S.blank(),box:2,nextReview:'2000-01-01'};
  d.items['english_a1|old']={...S.blank(),box:2,nextReview:S.addDays(now,1)};
  if(n)d.items['english_a1|today']={...S.blank(),learningStartedAt:now,lastExposure:now};
  const p=T.plan(pool,d,now);assert.equal(p.cards.length,Math.min(n,10));assert.equal(p.newWanted,Math.max(0,10-n));
  const picked=T.allocate(pool.filter(c=>T.eligibleNew(c,d.items,now)),d.items,p.newWanted,T.levels,{},()=>0.3);
  assert.equal(p.cards.length+picked.cards.length,10);
 }
});
test('recommendations and previews are read-only; new words never enter without confirmation',()=>{
 const d=state();d.items[catalog[0].id]=S.blank();const before=JSON.stringify(d);
 const p=T.plan(catalog,d,now);assert.equal(p.kind,'new');assert.equal(p.cards.length,0);assert.equal(p.newWanted,20);
 const a=T.allocate(catalog,d.items,7,T.levels,{},T.randomFor('preview'));
 const b=T.allocate(catalog,d.items,7,T.levels,{},T.randomFor('preview'));
 assert.deepEqual(copy(a),copy(b));assert.equal(JSON.stringify(d),before);
});
test('review urgency and exposure gates win over balancing',()=>{
 const a=card('topik1'),b=card('english_a1'),c=card('topik2');a.exercise.status='ready';
 const items={ [a.id]:{...S.blank(),box:2,nextReview:S.date(now),contextDue:'2000-01-01',contextExposure:now},[b.id]:{...S.blank(),box:1,nextReview:'2026-12-01'},[c.id]:{...S.blank(),box:2,nextReview:'2026-12-02',lastExposure:now}};
 assert.deepEqual(Array.from(T.select([a,b,c],items,'due',3,now),c=>c.id),[b.id,a.id]);
 assert.equal(T.eligibleNew(card('topik1',3),{[card('topik1',3).id]:{...S.blank(),lastExposure:now}},now),false);
});
test('one-word rounds rotate both languages and all selected levels across saved rounds',()=>{
 const d=state();const chosen=[];const selected=['topik1','topik2','english_a1','english_a2'];
 for(let i=0;i<8;i++){
  const pick=T.allocate(catalog,d.items,1,selected,T.settings(d).allocation,()=>0.4).cards;
  chosen.push(pick[0].levelId);T.remember(d,pick);
  const restored=Store.validate(copy(d));assert.deepEqual(copy(restored.settings.teacher),copy(d.settings.teacher));
 }
 assert.deepEqual(chosen,['topik1','english_a1','topik2','english_a2','topik1','english_a1','topik2','english_a2']);
 const before=JSON.stringify(d);T.allocate(catalog,d.items,7,selected,T.settings(d).allocation);assert.equal(JSON.stringify(d),before);
});
test('unequal level counts do not overweight a language and odd-round excess rotates',()=>{
 const selected=['topik1','english_a1','english_a2','english_b1','english_b2'];
 const a=T.allocate(catalog,{},10,selected,{},()=>0.5);assert.equal(a.cards.filter(c=>c.language==='ko').length,5);
 assert.equal(new Set(a.cards.map(c=>c.id)).size,10);
 const x=T.allocate(catalog,{},7,T.levels,{},()=>0.5),y=T.allocate(catalog,{},7,T.levels,x.allocation,()=>0.5);
 assert.equal(x.cards.filter(c=>c.language==='ko').length,4);assert.equal(y.cards.filter(c=>c.language==='ko').length,3);
});
test('shortages redistribute within a selected language before crossing, never outside chosen levels',()=>{
 const pool=[card('topik1'),...Array.from({length:4},(_,i)=>card('topik2',i)),...Array.from({length:10},(_,i)=>card('english_b2',i))];
 const selected=['topik1','topik2'];const p=T.allocate(pool,{},9,selected,{},()=>0.5);
 assert.equal(p.cards.length,5);assert.ok(p.cards.every(c=>selected.includes(c.levelId)));
 assert.equal(T.allocate(pool,{},7,['topik1'],{}).cards.length,1);
 assert.equal(T.allocate(pool,{},7,[],{}).cards.length,0);
 const a=card('topik2'),b=card('topik2',1);const items={[b.id]:{...S.blank(),lastExposure:now-2*S.DAY}};
 assert.equal(T.allocate([a,b],items,1,['topik2'],{}).cards[0].id,b.id);
});
test('a completed review round unlocks a new-word recommendation without clearing all overdue words',()=>{
 const d=state();d.settings.teacher={...T.defaults(),count:10,newGoal:10};
 for(const c of catalog.slice(0,12))d.items[c.id]={...S.blank(),box:1,nextReview:'2000-01-01'};
 d.session=Session.create([catalog[0]],d.items,{level:'topik1',mode:'due',format:'word'},now);
 Session.complete(d,'correct','word0',now);Session.next(d);T.finished(d,now);
 assert.equal(d.settings.teacher.reviewDay,S.date(now));
 const p=T.plan(catalog,d,now);assert.equal(p.kind,'new');assert.equal(p.newWanted,10);assert.equal(p.due,11);
 const review=T.plan(catalog,d,now,{reviewOnly:true});assert.equal(review.cards.length,10);assert.equal(review.newWanted,0);
});
test('resume wins, goals never cap explicit learning, and yesterday progress does not consume today',()=>{
 const d=state();d.settings.teacher={...T.defaults(),newGoal:2};
 for(const c of catalog.slice(0,2))d.items[c.id]={...S.blank(),learningStartedAt:now,lastExposure:now};
 assert.equal(T.plan(catalog,d,now).kind,'done');assert.equal(T.plan(catalog,d,now,{more:true}).newWanted,20);
 assert.equal(T.plan(catalog,d,now+S.DAY).newToday,0);
 d.session=Session.create([catalog[3]],d.items,{level:'topik1',mode:'new'},now);
 const before=JSON.stringify(d);assert.equal(T.plan(catalog,d,now,{more:true}).kind,'resume');assert.equal(JSON.stringify(d),before);
});
test('legacy limits/trial gates do not restrict new learning and legacy recovery history remains intact',()=>{
 const d=state();d.settings.teacher={scope:'topik2',count:10,newLimit:0,deferredDay:S.date(now),restDay:null,trials:{topik2:'2026-11-30'}};
 const before=JSON.stringify(d);assert.equal(T.plan(catalog,d,now).newWanted,10);assert.equal(JSON.stringify(d),before);
 assert.doesNotThrow(()=>Store.validate(copy(d)));
 const invalid=copy(d);invalid.settings.teacher.allocation={language:9,ko:0,en:0};assert.throws(()=>Store.validate(invalid));
});
test('progress includes inactive days and distinguishes starting from mastery',()=>{
 const d=state();for(let i=0;i<7;i++)d.items[catalog[i].id]={...S.blank(),learningStartedAt:now-i*S.DAY};
 const p=T.progress(catalog,d,now);assert.equal(p.started,7);assert.equal(p.recent,7);assert.equal(p.estimate,catalog.length-7);
 const fresh=T.progress(catalog,state(),now);assert.equal(fresh.estimate,null);
});
test('mixed sessions match existing per-word scoring, preserve repair tail order, and round-trip through validation',()=>{
 const d=state(),due=card('topik1'),fresh=card('english_a1'),contextOnly=card('topik2');contextOnly.exercise={status:'ready'};
 d.items[due.id]={...S.blank(),box:2,nextReview:'2000-01-01'};
 d.items[contextOnly.id]={...S.blank(),box:4,nextReview:'2026-12-20',contextDue:'2000-01-01'};
 d.session=Session.create([due,contextOnly,fresh],d.items,{level:'topik1',levels:['topik1','topik2','english_a1'],mode:'mixed',newIds:[fresh.id],format:'word',teacher:true},now);
 assert.deepEqual(Array.from(d.session.tasks,t=>t.stage),[3,3,3]);
 const initial=copy(d.session.tasks);
 Session.complete(d,'incorrect','wrong',now);assert.equal(d.items[due.id].box,1);
 assert.deepEqual(copy(d.session.tasks.slice(0,3)),initial);
 assert.deepEqual(Array.from(d.session.tasks.slice(3),t=>t.stage),[1,2,3]);
 Session.next(d);Session.complete(d,'correct','sentence',now);assert.equal(d.items[contextOnly.id].box,4);Session.next(d);
 Session.complete(d,'correct',fresh.word,now);assert.equal(d.items[fresh.id].box,1);
 assert.equal(d.items[fresh.id].learningStartedAt,now);
 const restored=Store.validate(copy(d));assert.deepEqual(copy(restored.session),copy(d.session));
 const bad=copy(d);bad.session.cards[0].studyMode='practice';assert.throws(()=>Store.validate(bad));
 const old=state();old.session=Session.create([due],old.items,{level:'topik1',mode:'new'},now);assert.doesNotThrow(()=>Store.validate(copy(old)));
 const wrong=copy(old);wrong.session.cards.push(fresh);assert.throws(()=>Store.validate(wrong));
});


test('weighted language selection persists across one-word rounds and redistributes shortages',()=>{
 for(const share of [30,70]){
  const d=state();d.settings.teacher={...T.defaults(),koreanShare:share};const picked=[];
  for(let n=0;n<10;n++){
   const result=T.allocate(catalog,d.items,1,T.levels,T.settings(d).allocation,()=>0.3,share);
   picked.push(...result.cards);T.remember(d,result.cards);Store.validate(copy(d));
  }
  assert.equal(picked.filter(c=>c.language==='ko').length,share/10);
  assert.equal(d.settings.teacher.koreanShare,share);
  const only=T.allocate(catalog,{},10,['english_a1'],{},()=>0.3,share).cards;
  assert.equal(only.length,10);assert.ok(only.every(c=>c.levelId==='english_a1'));
 }
 const invalid=state();invalid.settings.teacher={...T.defaults(),koreanShare:99};assert.throws(()=>Store.validate(invalid));
});

test('oldest due date wins, then recent independent failures; retries never inflate priority',()=>{
 const a=card('topik1',1),b=card('english_a1',2),c=card('topik1',3),d=card('english_a1',4);
 const items={};for(const x of [a,b,c,d])items[x.id]={...S.blank(),box:2,nextReview:'2026-12-02'};
 items[a.id].nextReview='2026-12-01';
 items[b.id].history=[{skill:'word',rated:true,status:'incorrect'},{skill:'word',rated:true,status:'revealed'}];
 items[c.id].history=[{skill:'word',rated:true,status:'incorrect'}];
 items[d.id].history=Array.from({length:20},()=>({skill:'word',rated:false,status:'incorrect'}));
 const before=JSON.stringify(items);
 assert.deepEqual(Array.from(T.select([d,c,b,a],items,'due',4,now,()=>0.3,70),c=>c.id),[a.id,b.id,c.id,d.id]);
 assert.equal(JSON.stringify(items),before);
});


test('old sentence dates create no due count, waiting count or tomorrow burden and remain recoverable',()=>{
 const d=state(),c=card('topik1');c.exercise.status='ready';d.items[c.id]={...S.blank(),box:4,nextReview:'2099-01-01',contextDue:'2000-01-01',needsContext:true};
 const before=JSON.stringify(d.items);assert.equal(T.readyDate(c,d.items,now),'');assert.equal(T.select([c],d.items,'due',10,now).length,0);
 const plan=T.plan([c],d,now);assert.equal(plan.due,0);assert.equal(plan.waiting,0);assert.equal(plan.burden,0);assert.equal(JSON.stringify(d.items),before);
 d.items[c.id].contextDue=S.addDays(now,1);assert.equal(T.plan([c],d,now).burden,0);
});
