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

test('balanced selection gives languages and levels turns regardless of pool sizes, with no duplicates',()=>{
 const chosen=T.select(catalog,{},'new',12,now,()=>0.4);
 assert.equal(chosen.filter(c=>c.language==='ko').length,6);
 assert.equal(chosen.filter(c=>c.levelId==='topik1').length,3);
 assert.equal(chosen.filter(c=>c.levelId==='topik2').length,3);
 for(const l of T.levels.filter(l=>l.startsWith('english')))assert.ok(chosen.some(c=>c.levelId===l));
 assert.equal(new Set(chosen.map(c=>c.id)).size,12);
 const exhausted=T.select([card('topik1'),...Array.from({length:9},(_,i)=>card('english_a1',i))],{},'new',20,now,()=>0.4);
 assert.equal(exhausted.length,10);
});
test('review urgency wins over balance, and an ineligible old context date cannot jump the queue',()=>{
 const a=card('topik1'),b=card('english_a1'),c=card('topik2');a.exercise.status='ready';
 const items={ [a.id]:{...S.blank(),box:2,nextReview:S.date(now),contextDue:'2000-01-01',contextExposure:now},[b.id]:{...S.blank(),box:1,nextReview:'2026-12-01'},[c.id]:{...S.blank(),box:2,nextReview:'2026-12-02',lastExposure:now}};
 assert.deepEqual(Array.from(T.select([a,b,c],items,'due',3,now),c=>c.id),[b.id,a.id]);
});
test('recommendations are read-only and stable; dictionary-only empty records are not learning',()=>{
 const d=state();d.items[catalog[0].id]=S.blank();const before=JSON.stringify(d);
 const a=T.plan(catalog,d,now),b=T.plan(catalog,d,now);
 assert.equal(a.kind,'explore');assert.equal(a.trialLevel,'topik1');assert.equal(a.cards.length,3);
 assert.equal(JSON.stringify(a),JSON.stringify(b));assert.equal(JSON.stringify(d),before);
});
test('resume precedes all recommendations and keeps saved cards and tasks unchanged',()=>{
 const d=state();d.session=Session.create([catalog[0]],d.items,{level:'topik1',mode:'new'},now);
 d.settings.teacher={...T.defaults(),scope:'en',restDay:S.date(now)};
 const before=JSON.stringify(d);assert.equal(T.plan(catalog,d,now).kind,'resume');assert.equal(JSON.stringify(d),before);
});
test('overdue rounds suppress new words; ordinary due rounds can mix modes within the cap',()=>{
 const d=state(),c=catalog[0];d.items[c.id]={...S.blank(),box:2,nextReview:'2000-01-01'};
 let p=T.plan(catalog,d,now);assert.equal(p.kind,'due');assert.equal(p.newIds.length,0);
 d.items[c.id].nextReview=S.date(now);p=T.plan(catalog,d,now);
 assert.equal(p.kind,'mixed');assert.equal(p.newIds.length,5);assert.equal(p.cards[0].id,c.id);
 d.settings.teacher={...T.defaults(),count:2};p=T.plan(catalog,d,now);assert.equal(p.cards.length,2);assert.equal(p.newIds.length,1);
});
test('manual first exposure counts toward daily budget, old reviews do not become new words',()=>{
 const d=state();
 for(let i=0;i<5;i++){const item=S.blank();T.markStarted(item,now);item.lastExposure=now;d.items[catalog[i].id]=item;}
 d.items[catalog[7].id]={...S.blank(),box:3,nextReview:'2026-12-04',lastExposure:now};
 const p=T.plan(catalog,d,now);assert.equal(p.newToday,5);assert.equal(p.newIds.length,0);assert.equal(p.kind,'done');
 const tomorrow=T.plan(catalog,d,now+S.DAY);assert.equal(tomorrow.newToday,0);
});
test('legacy first-learning events count, skipped events do not, and unfinished words precede untouched words',()=>{
 const d=state(),a=card('topik1'),b=card('topik1',1);
 d.items[a.id]={...S.blank(),lastExposure:now-2*S.DAY,history:[{id:'old',at:now-2*S.DAY,status:'incorrect',skill:'word',from:0}]};
 d.items[b.id]={...S.blank(),history:[{id:'skip',at:now,status:'skipped',skill:'word',from:0}]};
 assert.equal(T.plan([a,b],d,now).newToday,0);
 assert.equal(T.select([b,a],d.items,'new',1,now,()=>0.2)[0].id,a.id);
 d.items[a.id].history[0].at=now;assert.equal(T.plan([a,b],d,now).newToday,1);
});
test('deferred exploration waits until another day and new levels are not silently mixed in',()=>{
 const d=state();d.items[catalog[0].id]={...S.blank(),box:2,nextReview:'2026-12-05'};
 let p=T.plan(catalog,d,now);assert.equal(p.kind,'explore');assert.equal(p.trialLevel,'topik2');
 d.settings.teacher={...T.defaults(),deferredDay:S.date(now)};p=T.plan(catalog,d,now);
 assert.equal(p.kind,'new');assert.ok(p.cards.every(c=>c.levelId==='topik1'));
 assert.equal(T.plan(catalog,d,now+S.DAY).kind,'explore');
});
test('a trial needs successful review evidence on two days before receiving routine new words',()=>{
 const d=state(),c=card('topik2');d.settings.teacher={...T.defaults(),scope:'topik2',trials:{topik2:'2026-11-30'}};
 d.items[c.id]={...S.blank(),box:2,nextReview:'2026-12-05',history:[]};
 assert.equal(T.plan(catalog,d,now).cards.length,0);
 for(let i=1;i<=2;i++)d.items[c.id].history.push({id:'review'+i,at:now-i*S.DAY,status:'correct',rated:true,skill:'word',from:1});
 assert.equal(T.plan(catalog,d,now).kind,'new');
});
test('waiting gates, tomorrow burden, scope and a daily rest are respected without changing dates',()=>{
 const d=state(),c=catalog[0];d.items[c.id]={...S.blank(),box:2,nextReview:'2000-01-01',lastExposure:now};
 d.settings.teacher={...T.defaults(),newLimit:0};const before=JSON.stringify(d.items);
 assert.equal(T.plan(catalog,d,now).kind,'waiting');assert.equal(JSON.stringify(d.items),before);
 d.settings.teacher.scope='en';assert.equal(T.plan(catalog,d,now).waiting,0);
 d.settings.teacher={...T.defaults(),restDay:S.date(now)};assert.equal(T.plan(catalog,d,now).kind,'rest');
 d.settings.teacher={...T.defaults()};d.settings.warning=1;d.items[c.id].nextReview=S.addDays(now,1);
 assert.equal(T.plan(catalog,d,now).newIds.length,0);
});
test('mixed sessions match existing per-word scoring, preserve repair tail order, and round-trip through validation',()=>{
 const d=state(),due=card('topik1'),fresh=card('english_a1'),contextOnly=card('topik2');contextOnly.exercise={status:'ready'};
 d.items[due.id]={...S.blank(),box:2,nextReview:'2000-01-01'};
 d.items[contextOnly.id]={...S.blank(),box:4,nextReview:'2026-12-20',contextDue:'2000-01-01'};
 d.session=Session.create([due,contextOnly,fresh],d.items,{level:'topik1',levels:['topik1','topik2','english_a1'],mode:'mixed',newIds:[fresh.id],format:'word',teacher:true},now);
 assert.deepEqual(Array.from(d.session.tasks,t=>t.stage),[3,5,3]);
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
