const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const base=path.resolve(__dirname,'..'),window={},ctx=vm.createContext({window,Date,crypto:require('node:crypto').webcrypto});
for(const file of ['src/features/vocabulary/scheduler.js','src/features/grammar/scheduler.js','src/storage/store.js','src/features/vocabulary/session.js','grammar/generated/content.js','src/features/grammar/catalog.js','src/features/grammar/session.js','src/features/grammar/learning.js','src/features/grammar/integration.js'])vm.runInContext(fs.readFileSync(path.join(base,file),'utf8'),ctx);
const S=window.GrammarScheduler,Q=window.GrammarSession,Store=window.FiveStageStore,C=window.GrammarContent,copy=x=>JSON.parse(JSON.stringify(x));
const t=Date.parse('2026-11-27T12:00:00+09:00'),day=n=>t+n*S.DAY;
const event=(id,n,extra={})=>({id,at:day(n),startedAt:day(n),mode:'review',status:'completed',use:2,understand:2,perSkill:2,...extra});
const enroll=()=>S.assess(S.blank(),event('enroll',0,{mode:'checkpoint',use:5,understand:5,perSkill:5}));

test('all twelve lessons meet the course teaching and assessment contract',()=>{
  assert.equal(C.lessons.length,12);assert.equal(C.lessons.reduce((n,l)=>n+l.questions.length,0),528);
  for(const l of C.lessons){
    assert.equal(l.learningPath.steps.length,6,l.id);
    assert.ok(l.learningPath.steps.some(s=>s.table),l.id+' explains formation');
    assert.ok(l.learningPath.steps.some(s=>s.mistakes?.length),l.id+' explains errors');
    assert.ok(l.learningPath.steps.some(s=>s.thaiNote),l.id+' Thai learner notes');
    const guided=l.questions.filter(q=>q.pool==='guided'),assessment=l.questions.filter(q=>q.pool!=='guided');
    assert.equal(guided.length,8,l.id);
    for(const q of l.questions){
      assert.ok(q.objective,q.id);
      if(q.type==='type')assert.ok(!q.glossary.some(w=>q.accepted.includes(w.ko)),q.id+' glossary leaks target');
      if(q.type==='choice')for(const c of q.choices)assert.ok(q.choiceExplanations[c]?.trim(),q.id+' missing distractor reason');
      for(const wrong of Object.keys(q.knownMistakes||{}))assert.equal(Q.check(q,wrong),false,q.id+' mistake accepted');
      if(q.pool!=='guided')assert.equal(q.wordBank,undefined,q.id+' assessment has word tiles');
    }
    for(const q of guided)assert.ok(!assessment.some(a=>a.prompt===q.prompt&&a.sentence===q.sentence),q.id+' repeats assessment');
    const chosen=Q.create(l,S.blank(),'checkpoint',t).questions;
    for(const skill of ['use','understand'])assert.ok(new Set(chosen.filter(q=>q.skill===skill).map(q=>q.objective)).size>=3,l.id+' objective coverage '+skill);
    for(const q of chosen.filter(q=>q.type==='choice'))assert.deepEqual([...q.choices].sort(),[...l.questions.find(x=>x.id===q.id).choices].sort());
  }
});

test('Korean response boundaries keep valid variants and reject incorrect target grammar',()=>{
  const cases=[
    ['ko.stem.basic','가','가다'],['ko.object.particle','을','를'],
    ['ko.past.polite','어제 공부했어요','어제 공부하었어요'],
    ['ko.go.want','가고 싶어요','가고 있어요'],
    ['ko.go.progressive','먹고 있어요','먹고 싶어요'],
    ['ko.future.plan','만들 거예요','만들을 거예요'],
    ['ko.go.connect','먹고','먹어요고']
  ];
  for(const [id,right,wrong] of cases){const q=C.lessons.find(l=>l.id===id).questions.find(q=>q.type==='type'&&q.accepted.includes(right));assert.ok(q,id);assert.equal(Q.check(q,right+'.'),true);assert.equal(Q.check(q,wrong),false);}
  const past=C.lessons.find(l=>l.id==='ko.past.polite').questions.find(q=>q.accepted.includes('어제 공부했어요'));
  assert.ok(past);assert.equal(Q.check(past,'어제 공부하였어요'),true);
});

test('pilot reading progress is separate from existing passes and survives backup validation',()=>{
  const L=window.GrammarLearning,l=C.lessons.find(l=>l.learningPath),g=S.defaults();
  g.items[l.id]=enroll();const before=copy(g.items[l.id]);
  L.begin(g,l,t+1);L.move(g,l,1,t+2);
  assert.equal(L.progress(l,g.items[l.id]).step,1);
  assert.equal(g.items[l.id].passedAt,before.passedAt);assert.equal(g.items[l.id].dueAt,before.dueAt);
  assert.deepEqual(copy(g.items[l.id].history),before.history);
  S.validate(copy(g));assert.equal(L.status(l,g.items[l.id],day(1)).key,'due');
  const fresh=S.defaults();L.begin(fresh,l,t);
  assert.equal(L.status(l,fresh.items[l.id],t).key,'learning');
  for(let n=0;n<l.learningPath.steps.length;n++)L.move(fresh,l,1,t+1);
  assert.equal(L.status(l,fresh.items[l.id],t+2).key,'read');
  assert.equal(fresh.items[l.id].passedAt,null);
  fresh.items[l.id].learning.guidedAt=t+3;
  assert.equal(L.status(l,fresh.items[l.id],t+4).key,'ready');
  assert.equal(L.progress({...l,learningPath:{...l.learningPath,version:2}},fresh.items[l.id]).step,0);
});
function memory(seed={}){const map=new Map(Object.entries(seed));return {get length(){return map.size;},key:i=>[...map.keys()][i],getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v))};}
function state(mode='checkpoint',record=S.blank(),lesson=C.lessons[0],at=t){const g=S.defaults();g.items[lesson.id]=record;g.session=Q.create(lesson,record,mode,at);return g;}
function complete(g,wrong=[]){while(g.session.phase==='question'){const s=g.session,q=s.questions[s.cursor];Q.answer(g,wrong.includes(s.cursor)?'ผิด':q.accepted[0],s.startedAt);}}

test('catalog has 12 coherent usages, 232 traceable source rows and separate complete banks',()=>{window.GrammarCatalog.validate(C);assert.equal(C.lessons.length,12);assert.deepEqual(C.sources.map(s=>s.rows.length).join(','),'84,148');for(const l of C.lessons){const g=state('checkpoint',S.blank(),l);assert.equal(g.session.questions.length,10);assert.deepEqual([...new Set(g.session.questions.slice(0,5).map(q=>q.skill))],['use']);assert.equal(new Set(g.session.questions.map(q=>q.contextId)).size,10);complete(g);const ids=new Set(g.session.questions.map(q=>q.id)),second=Q.create(l,g.items[l.id],'checkpoint',t+1000);assert.ok(second.questions.every(q=>!ids.has(q.id)),'retry uses a fresh checkpoint set');const review=Q.create(l,g.items[l.id],'review',day(1));assert.equal(review.questions.length,4);assert.ok(review.questions.every(q=>q.pool==='review'));}});
test('initial 5/5 + 3/5 cannot enroll despite total 8/10; 4/5 each can',()=>{const bad=state();complete(bad,[8,9]);assert.equal(bad.items[C.lessons[0].id].stage,0);const good=state();complete(good,[0,9]);assert.equal(good.items[C.lessons[0].id].stage,1);assert.equal(good.items[C.lessons[0].id].dueAt,day(1));assert.equal(good.session.result.rated,false);});
test('perfect cold blocks advance one step, yielding days 1,4,11,25,55',()=>{let i=enroll();for(const [n,stage,next]of [[1,2,4],[4,3,11],[11,4,25],[25,5,55],[55,5,85]]){i=S.assess(i,event('r'+n,n));assert.equal(i.stage,stage);assert.equal(i.dueAt,day(next));}assert.equal(S.continuous(i),true);});
test('partial reduces one stage; major failure/reveal returns to 1 without erasing lesson pass',()=>{const old={...enroll(),stage:5,dueAt:day(30)};for(const [extra,stage]of [[{use:1},4],[{use:0},1],[{status:'revealed',assisted:true},1]]){const i=S.assess(old,event('r',30,extra));assert.equal(i.stage,stage);assert.equal(i.passedAt,t);assert.equal(i.needsPractice,true);}assert.equal(old.stage,5);});
test('early practice, midnight and assistance cannot inflate a schedule',()=>{const old=enroll();for(const [n,extra]of [[0,{}],[.5,{}],[1,{mode:'practice'}],[1,{tainted:true}]]){const i=S.assess(old,event('r',n,extra));assert.equal(i.stage,1);assert.equal(i.dueAt,day(1));assert.equal(i.history.at(-1).rated,false);}const recent=S.expose(old,day(1)-1000);assert.equal(S.ready(recent,day(1)),false);});
test('short actual gap holds the current interval; full gap can advance',()=>{const old=S.expose({...enroll(),stage:3,dueAt:day(7)},day(6));const i=S.assess(old,event('r',7));assert.equal(i.stage,3);assert.equal(i.dueAt,day(14));assert.equal(i.history.at(-1).reason,'short-gap');assert.equal(S.assess(i,event('next',14)).stage,4);});
test('skip and invalid preserve schedule and exposure; duplicate completion is idempotent',()=>{const old=enroll();for(const status of ['skipped','invalidated']){const i=S.assess(old,event('x',1,{status}));assert.equal(i.stage,old.stage);assert.equal(i.dueAt,old.dueAt);assert.equal(i.lastExposure,old.lastExposure);}const first=S.assess(old,event('x',1)),again=S.assess(first,event('x',1));assert.equal(JSON.stringify(first),JSON.stringify(again));});
test('paused block persists first answers/draft and a later exposure taints the block',()=>{const g=state('review',enroll(),C.lessons[0],day(1));Q.answer(g,g.session.questions[0].accepted[0],day(1));g.session.draft='가';g.session.suspended=true;const restored=copy(g);S.validate(restored);assert.equal(restored.session.answers.length,1);assert.equal(restored.session.draft,'가');window.GrammarIntegration.recordExposure(restored,{lessonId:C.lessons[0].id,at:day(1)+10,source:'game'});complete(restored);assert.equal(restored.session.result.rated,false);assert.equal(restored.items[C.lessons[0].id].stage,1);});
test('a hint/answer cancels independent checkpoint enrollment and cannot be overwritten by retries',()=>{const g=state();g.session.assisted=true;complete(g);assert.equal(g.items[C.lessons[0].id].stage,0);const before=JSON.stringify(g.items);Q.answer(g,'가',day(1));assert.equal(JSON.stringify(g.items),before);});
test('reporting faulty content rolls back enrollment and review while preserving exposure and audit',()=>{const g=state();complete(g);Q.invalidate(g,t);assert.equal(g.items[C.lessons[0].id].stage,0);assert.equal(g.items[C.lessons[0].id].passedAt,null);assert.equal(g.items[C.lessons[0].id].history.at(-1).status,'invalidated');assert.equal(g.items[C.lessons[0].id].lastExposure,t);const h=state('review',enroll(),C.lessons[0],day(1));complete(h,[0,1]);Q.invalidate(h,day(1));assert.equal(h.items[C.lessons[0].id].dueAt,day(1));assert.equal(h.items[C.lessons[0].id].needsPractice,false);assert.equal(h.items[C.lessons[0].id].reports.length,1);});
test('legacy data and backups retain vocabulary and new grammar atomically',()=>{const legacy={...copy(Store.defaults()),items:{'topik1|x':{...copy(window.FiveStageScheduler.blank()),box:4,nextReview:'2026-12-20'}}};delete legacy.grammar;const mem=memory({[Store.KEY]:JSON.stringify(legacy)}),store=Store.create(mem,t);assert.ok(store.read().grammar);store.transact(d=>{d.grammar=state();d.grammar.session.draft='가';});const backup=store.backup(),next=Store.preview(backup);assert.equal(next.items['topik1|x'].box,4);assert.equal(next.grammar.session.draft,'가');const raw=Store.preview({localStorage:{[Store.KEY]:JSON.stringify(next)}});assert.equal(raw.grammar.session.draft,'가');const snapshot=JSON.stringify(store.read());mem.setItem=()=>{throw Error('disk full');};assert.throws(()=>store.transact(d=>d.grammar.track='topik2'),/disk full/);assert.equal(JSON.stringify(store.read()),snapshot);});
test('backup date shifting only changes due dates, not evidence timestamps',()=>{const store=Store.create(memory(),t);store.transact(d=>{d.grammar.items[C.lessons[0].id]=enroll();});const payload=store.backup();payload.createdAt=new Date(t).toISOString();const restored=Store.preview(payload,day(3),true);assert.equal(restored.grammar.items[C.lessons[0].id].dueAt,day(4));assert.equal(restored.grammar.items[C.lessons[0].id].lastExposure,t);});
test('malformed grammar backups and invalid schemas fail closed',()=>{for(const invalid of [null,{version:9}, {...S.defaults(),items:{x:{stage:7}}}]){const data=copy(Store.defaults());data.grammar=invalid;assert.throws(()=>Store.validate(data));}const data=copy(C);data.lessons[0].prerequisites=[data.lessons[0].id];assert.throws(()=>window.GrammarCatalog.validate(data));});
test('Korean IME normalization accepts equivalent input while enforcing the taught target and word boundaries',()=>{const q=C.lessons.find(l=>l.id==='ko.go.want').questions.find(q=>q.accepted.includes('가고 싶어요'));assert.equal(Q.check(q,'가고 싶어요'.normalize('NFD')),true);assert.equal(Q.check(q,'  가고   싶어요.  '),true);assert.equal(Q.check(q,'가고싶어요'),false);assert.equal(Q.check(q,'가고 있어요'),false);});
