// DOM + IndexedDB integration only: no user browser/profile or actual speech.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom'),{IDBFactory}=require('fake-indexeddb');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
async function boot({factory=new IDBFactory(),local={},session={},hash='#today',spoken=null,publish=null}={}){
  const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(html,{url:'https://test.invalid/'+hash,runScripts:'outside-only',virtualConsole:vc}),w=dom.window;
  w.indexedDB=factory;w.scrollTo=()=>{};w.console.error=e=>errors.push(e.message);
  if(spoken){w.SpeechSynthesisUtterance=function(text){this.text=text;};w.speechSynthesis={cancel(){},speak(u){spoken.push({text:u.text,lang:u.lang});queueMicrotask(()=>u.onend());}};}
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;w.setTimeout(()=>this.dispatchEvent(new w.Event('close')),0);};
  for(const [k,v] of Object.entries(local))w.localStorage.setItem(k,v);for(const [k,v] of Object.entries(session))w.sessionStorage.setItem(k,v);
  for(const script of w.document.querySelectorAll('script[src]')){
    const file=script.getAttribute('src');
    if(file==='src/app/app.js'){
      if(publish) w[w.VocabularyCatalog.levels.english_a1].push(publish);
      const open=w.FiveStageDatabase.open;w.FiveStageDatabase.open=async(...args)=>{w.testStore=await open(...args);return w.testStore;};
    }
    await w.eval(fs.readFileSync(path.join(root,file),'utf8'));
  }
  assert.deepEqual(errors,[]);
  if(w.document.querySelector('#level').value!=='english_a1'){w.document.querySelector('#level').value='english_a1';w.document.querySelector('#level').dispatchEvent(new w.Event('change',{bubbles:true}));}
  const click=async selector=>{const el=w.document.querySelector(selector);assert.ok(el,selector);el.click();await new Promise(r=>setTimeout(r,20));};
  const input=(selector,text)=>{const el=w.document.querySelector(selector);assert.ok(el,selector);el.value=text;el.dispatchEvent(new w.Event('input',{bubbles:true}));};
  const submit=async selector=>{w.document.querySelector(selector).dispatchEvent(new w.Event('submit',{bubbles:true,cancelable:true}));await new Promise(r=>setTimeout(r,0));};
  return {w,errors,click,input,submit,factory,async close(){await w.testStore?.flush();w.testStore?.close();w.close();}};
}
const snapshot=storage=>Object.fromEntries(Array.from({length:storage.length},(_,n)=>storage.key(n)).map(k=>[k,storage.getItem(k)]));

test('review top-up starts a mixed round, persists allocation and resumes the exact queue',async()=>{
 let a=await boot();try{
  let w=a.w;
  const ko=w.VisualEngine.getCards('topik1',w[w.VocabularyCatalog.levels.topik1],w.visualImageMap,w.sentenceExerciseMap).slice(0,4);
  w.testStore.transact(d=>{
   d.settings.autoAudio=false;d.settings.autoNext=false;
   d.settings.teacher={...w.PersonalTeacher.defaults(),count:10};
   for(const c of ko)d.items[c.id]={...w.FiveStageScheduler.blank(),box:2,nextReview:'2000-01-01'};
  });
  let args={factory:a.factory,local:snapshot(w.localStorage)};await a.close();a=await boot(args);w=a.w;
  await a.click('[data-action=teacher-review-only]');
  const before=JSON.stringify(w.testStore.read());
  await a.click('#teacher-topup-enabled');
  await a.click('[name=topup-level][value=topik2]');
  await a.click('[name=topup-level][value=english_a1]');
  assert.equal(w.document.querySelector('#teacher-source-start').textContent,'เริ่มรอบ 10 คำ');
  assert.equal(JSON.stringify(w.testStore.read()),before);
  await a.submit('#teacher-source-form');
  let d=w.testStore.read();
  assert.equal(d.session.mode,'mixed');assert.equal(d.session.cards.length,10);
  assert.ok(d.session.cards.slice(0,4).every(c=>c.levelId==='topik1'&&c.studyMode==='due'));
  assert.ok(d.session.cards.slice(4).every(c=>['topik2','english_a1'].includes(c.levelId)&&c.studyMode==='new'));
  assert.deepEqual(Array.from(d.settings.teacher.newChoice.levels),['topik2','english_a1']);
  const id=d.session.id,queue=JSON.stringify(d.session.tasks),cards=JSON.stringify(d.session.cards),allocation=JSON.stringify(d.settings.teacher.allocation);
  await a.click('[data-action=pause]');await a.click('[data-action=suspend]');
  args={factory:a.factory,local:snapshot(w.localStorage)};await a.close();a=await boot(args);w=a.w;
  await a.click('[data-action=resume]');d=w.testStore.read();
  assert.equal(d.session.id,id);assert.equal(JSON.stringify(d.session.tasks),queue);assert.equal(JSON.stringify(d.session.cards),cards);
  assert.equal(JSON.stringify(d.settings.teacher.allocation),allocation);assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('sentence feedback uses repair status and never schedules legacy or new sentences',async()=>{
 for(const [offset,status] of [[-2,'correct'],[0,'correct'],[5,'correct'],[null,'correct'],[-2,'incorrect'],[-2,'revealed'],[1,'skipped']]){
  let a=await boot();try{
   const w=a.w,S=w.FiveStageScheduler,now=Date.now();
   const card=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap).find(c=>c.exercise.status==='ready');
   w.testStore.transact(d=>{
    d.settings.autoAudio=false;d.settings.autoNext=false;
    d.items[card.id]={...S.blank(),box:3,nextReview:'2099-01-01',contextDue:offset===null?null:S.addDays(now,offset)};
    d.session=w.FiveStageSession.create([card],d.items,{level:'english_a1',mode:'due',format:'sentence'},now);
    w.FiveStageSession.complete(d,status,'',now);
   });
   const before=JSON.stringify(w.testStore.read().items[card.id]);
   const args={factory:a.factory,local:snapshot(w.localStorage),hash:'#study'};await a.close();a=await boot(args);
   const feedback=a.w.document.querySelector('.feedback').textContent;
   if(status !== 'skipped') {
    assert.match(feedback,/ไม่มีนัดประโยคแยก/);
    assert.match(feedback,status==='correct'?/ผ่านการฝึกประโยค/:/ประโยคยังต้องฝึก/);
   }
   assert.doesNotMatch(feedback,/นัดเดิม|นัดฝึกประโยคครั้งถัดไป|เลยกำหนด/);
   assert.equal(JSON.stringify(a.w.testStore.read().items[card.id]),before);
   assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
 }
});

test('home and summary prioritize all-level review debt after a completed round, with one new entry and read-only selectors',async()=>{
 for(const hash of ['#today','#summary']){
  let a=await boot();try{
   let w=a.w;const S=w.FiveStageScheduler;
   const cards=level=>w.VisualEngine.getCards(level,w[w.VocabularyCatalog.levels[level]],w.visualImageMap,w.sentenceExerciseMap);
   const groups=[['topik1',8],['topik2',4],['english_a1',2]];
   w.testStore.transact(d=>{
    d.settings.autoAudio=false;
    d.settings.teacher={...w.PersonalTeacher.defaults(),scope:'en',count:10,reviewDay:S.date(Date.now())};
    for(const [level,count] of groups)for(const c of cards(level).slice(0,count))d.items[c.id]={...S.blank(),box:2,nextReview:'2000-01-01',...(c.exercise.status==='ready'?{contextDue:'2000-01-01'}:{})};
    const c=cards('english_b2')[0];
    d.session=w.FiveStageSession.create([c],d.items,{level:'english_b2',mode:'new'},Date.now());d.session.phase='summary';d.session.cursor=d.session.tasks.length;
   });
   const args={factory:a.factory,local:snapshot(w.localStorage),hash};await a.close();a=await boot(args);w=a.w;const doc=w.document;
   assert.equal(doc.querySelector('[data-review-total]').textContent,'14');
   for(const [level,count] of groups)assert.match(doc.querySelector('[data-review-breakdown='+level+']').textContent,new RegExp(count+' คำ'));
   assert.equal(doc.querySelector('.teacher-card .primary').dataset.action,'teacher-review-only');
   assert.equal([...doc.querySelectorAll('main button')].filter(b=>b.textContent==='เรียนคำใหม่').length,1);
   const before=JSON.stringify(w.testStore.read());
   await a.click('[data-action=teacher-more]');assert.equal(doc.querySelector('#teacher-source-form').dataset.mode,'new');
   await a.click('[data-action=close-dialog]');assert.equal(JSON.stringify(w.testStore.read()),before);
   await a.click('.teacher-card [data-action=teacher-review-only]');
   assert.equal(doc.querySelectorAll('[name=new-level]:checked').length,3);
   assert.match(doc.querySelector('#teacher-source-note').textContent,/พร้อมทวน 14 คำ/);
   assert.equal(doc.querySelector('#teacher-source-start').textContent,'เริ่มทวน 10 คำ');
   await a.click('[name=new-level][value=topik1]');
   assert.equal(doc.querySelector('[data-new-language=ko]').indeterminate,true);
   assert.equal(doc.querySelector('#teacher-source-start').textContent,'เริ่มทวน 6 คำ');
   assert.equal(JSON.stringify(w.testStore.read()),before);
   await a.submit('#teacher-source-form');
   const d=w.testStore.read();assert.equal(d.session.mode,'due');assert.equal(d.session.cards.length,6);
   assert.ok(d.session.cards.every(c=>['topik2','english_a1'].includes(c.levelId)));
   assert.equal(d.settings.teacher.scope,'en');assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
 }
});

test('review confirmation rechecks eligibility and never starts a stale preview',async()=>{
 let a=await boot();try{
  let w=a.w;const list=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap).slice(0,2);
  w.testStore.transact(d=>{d.settings.autoAudio=false;for(const [i,c] of list.entries())d.items[c.id]={...w.FiveStageScheduler.blank(),box:2,nextReview:i?w.FiveStageScheduler.addDays(Date.now(),1):'2000-01-01'};});
  const args={factory:a.factory,local:snapshot(w.localStorage)};await a.close();a=await boot(args);w=a.w;
  await a.click('[data-action=teacher-review-only]');
  const later=Date.now()+2*24*60*60*1000;w.Date.now=()=>later;
  await a.submit('#teacher-source-form');assert.equal(w.testStore.read().session,null);
  assert.match(w.document.querySelector('#teacher-source-note').textContent,/ชุดที่พร้อมเรียนเปลี่ยนแล้ว/);
  await a.submit('#teacher-source-form');assert.equal(w.testStore.read().session.cards.length,2);
  assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('summary shares the home recommendation, keeps extra actions collapsed and confirms new sources before replacing the round',async()=>{
  let a=await boot();try {
    const w=a.w,built=w.VocabularyCatalog.build(w);
    const cards=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],built.images,built.exercises).slice(0,2);
    w.testStore.transact(d=>{
      d.settings.teacher={...w.PersonalTeacher.defaults(),scope:'all',count:10,newGoal:0};
      d.items[cards[1].id]={...w.FiveStageScheduler.blank(),box:1,nextReview:'2020-01-01'};
      d.session=w.FiveStageSession.create([cards[0]],d.items,{level:'english_a1',mode:'new'},Date.now());
      d.session.phase='summary';d.session.cursor=d.session.tasks.length;
    });
    const args={factory:a.factory,local:snapshot(w.localStorage),hash:'#summary'};await a.close();a=await boot(args);
    const doc=a.w.document,guide=doc.querySelector('.summary-teacher');
    assert.equal(guide.dataset.teacherKind,'due');
    assert.equal(doc.querySelectorAll('main button.primary').length,1);
    assert.ok(guide.querySelector('.teacher-reason').compareDocumentPosition(guide.querySelector('.primary')) & a.w.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.equal(doc.querySelector('.summary-options').open,false);
    assert.ok(doc.querySelector('.summary-options [data-action=replay]'));
    assert.ok(doc.querySelector('.summary-options [data-action=speaking-lesson]'));
    const before=JSON.stringify(a.w.testStore.read().session);
    await a.click('.summary-teacher [data-action=teacher-more]');
    assert.ok(doc.querySelector('#teacher-source-form'));
    assert.equal(JSON.stringify(a.w.testStore.read().session),before);
    await a.click('[data-action=close-dialog]');
    assert.equal(JSON.stringify(a.w.testStore.read().session),before);
    await a.click('.summary-teacher [data-action=teacher-review-only]');
    assert.equal(JSON.stringify(a.w.testStore.read().session),before);
    await a.submit('#teacher-source-form');
    assert.equal(a.w.testStore.read().session.cards.length,1);
    assert.equal(a.w.testStore.read().session.cards[0].id,cards[1].id);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});

test('stage 2 auto audio and replay read only the word before reveal, then word and Thai meaning',async()=>{
  for(const autoAudio of [true,false]){
    let a=await boot();const spoken=[];
    try{
      const w=a.w,built=w.VocabularyCatalog.build(w);
      const card=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],built.images,built.exercises)[0];
      w.testStore.transact(d=>{
        d.settings.autoAudio=autoAudio;d.settings.autoNext=false;
        d.session=w.FiveStageSession.create([card],d.items,{level:'english_a1',mode:'new',format:'word'},Date.now());
        d.session.tasks[0].stage=2;
      });
      const args={factory:a.factory,local:snapshot(w.localStorage),hash:'#study',spoken};await a.close();a=await boot(args);
      const word={text:card.displayWord,lang:'en-US'},meaning={text:card.meaning,lang:'th-TH'};
      assert.deepEqual(spoken,autoAudio?[word]:[]);spoken.length=0;
      await a.click('.study-footer [data-action=speak]');assert.deepEqual(spoken,[word]);spoken.length=0;
      await a.click('[data-action=recognition]');assert.deepEqual(spoken,autoAudio?[word,meaning]:[]);spoken.length=0;
      await a.click('.study-footer [data-action=speak]');assert.deepEqual(spoken,[word,meaning]);
      assert.equal(a.w.testStore.read().session.phase,'question');
      assert.deepEqual(a.errors,[]);
    }finally{await a.close();}
  }
});

test('word repair spaces both stages and resumes a single neutral continue button from IndexedDB',async()=>{
  let a=await boot();
  try {
    const w=a.w,built=w.VocabularyCatalog.build(w);
    const cards=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],built.images,built.exercises).slice(0,3);
    w.testStore.transact(d=>{
      d.settings.autoAudio=false;d.settings.autoNext=false;
      d.session=w.FiveStageSession.create(cards,d.items,{level:'english_a1',mode:'new',format:'word'},Date.now());
    });
    const reload=async()=>{
      const args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#study'};
      await a.close();a=await boot(args);
    };
    await reload();
    for(let i=0;i<3;i++) {
      await a.click('[data-action=reveal]');await a.click('[data-action=next]');
    }
    const current=()=>{const s=a.w.testStore.read().session;return s.tasks[s.cursor];};
    for(let i=0;i<3;i++) {
      assert.equal(current().stage,1);assert.equal(current().cardId,cards[i].id);
      await a.click('[data-action=learned]');
      if(i===0) await reload();
    }
    for(let i=0;i<3;i++) {
      assert.equal(current().stage,2);assert.equal(current().cardId,cards[i].id);
      await a.click('[data-action=recognition]');
      if(i===0) await reload();
      assert.equal(a.w.document.querySelector('[data-action=recognition-next]').textContent,'ฝึกต่อ');
      assert.equal(a.w.document.querySelector('[data-action=recognition-yes],[data-action=recognition-no]'),null);
      assert.ok(a.w.document.body.textContent.includes('อีกสักครู่จะได้ลองพิมพ์คำนี้'));
      await a.click('[data-action=recognition-next]');
    }
    assert.equal(current().stage,3);assert.equal(current().cardId,cards[0].id);
    const state=a.w.testStore.read();
    assert.ok(state.session.events.filter(e=>e.stage===2).every(e=>e.status==='learned'&&!e.rated));
    assert.equal(state.session.phase,'question');
    assert.deepEqual(a.errors,[]);
  } finally {await a.close();}
});

test('ordering resumes tiles, requires all words, records exposure and offers inline speaking without replacing queue',async()=>{
  let a=await boot();try {
    const w=a.w,built=w.VocabularyCatalog.build(w),card=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],built.images,built.exercises).find(c=>c.exercise.status==='ready');
    w.testStore.transact(d=>{
      d.settings.autoAudio=false;d.settings.autoNext=true;
      d.items[card.id]={...w.FiveStageScheduler.blank(),box:3,nextReview:'2099-01-01',contextDue:'2000-01-01'};
      d.session=w.FiveStageSession.create([card],d.items,{level:'english_a1',mode:'due',format:'sentence'},Date.now());
      w.FiveStageSpeaking.sync(d.speaking,[card]);w.FiveStageSpeaking.begin(d.speaking,[card],'lesson','english_a1');
    });
    let args={factory:a.factory,local:snapshot(w.localStorage),hash:'#study'};await a.close();a=await boot(args);
    assert.ok(a.w.document.querySelector('[data-action=order-check]').disabled);
    assert.equal(a.w.document.querySelector('#answer'),null);
    let state=a.w.testStore.read(),task=state.session.tasks[0];
    const bank=JSON.stringify(task.ordering.order),queue=JSON.stringify(state.speaking.session);
    assert.ok(state.items[card.id].lastExposure);
    await a.click('[data-action=order-add][data-token="0"]');
    args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#study'};await a.close();a=await boot(args);
    task=a.w.testStore.read().session.tasks[0];
    assert.equal(JSON.stringify(task.ordering.order),bank);assert.deepEqual(Array.from(task.ordering.selected),[0]);
    for(let i=1;i<card.exercise.tokens.length;i++)await a.click('[data-action=order-add][data-token="'+i+'"]');
    assert.equal(a.w.document.querySelector('[data-action=order-check]').disabled,false);
    const last=card.exercise.tokens.length-1;
    await a.click('[data-action=order-remove][data-token="'+last+'"]');assert.ok(a.w.document.querySelector('[data-action=order-check]').disabled);
    await a.click('[data-action=order-add][data-token="'+last+'"]');await a.click('[data-action=order-check]');
    await new Promise(r=>setTimeout(r,1600));
    assert.equal(a.w.testStore.read().session.phase,'feedback');
    assert.equal(a.w.testStore.read().session.events[0].rated,false);
    assert.equal(a.w.testStore.read().items[card.id].box,3);
    assert.equal(a.w.testStore.read().items[card.id].nextReview,'2099-01-01');
    const mic=installSpeakingMic(a);
    await a.click('[data-action=inline-open]');assert.ok(a.w.document.querySelector('[data-action=inline-save]').disabled);
    await a.click('[data-action=inline-record]');await a.click('[data-action=inline-stop]');
    assert.equal(a.w.document.querySelector('[data-action=inline-save]').disabled,false);
    await a.click('[data-action=inline-save]');
    state=a.w.testStore.read();assert.equal(state.session.phase,'summary');
    assert.equal(state.speaking.records[card.id].sentenceCount,1);assert.equal(state.speaking.records[card.id].wordCount,0);
    assert.equal(JSON.stringify(state.speaking.session),queue);
    assert.equal(mic.stopped,1);assert.equal(mic.revoked,1);assert.deepEqual(a.errors,[]);
  } finally {await a.close();}
});

test('incorrect ordering offers the correct sentence for speaking and preserves failure and repair queue',async()=>{
  let a=await boot();try {
    const w=a.w,built=w.VocabularyCatalog.build(w),card=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],built.images,built.exercises).find(c=>c.exercise.status==='ready');
    w.testStore.transact(d=>{
      d.settings.autoAudio=false;d.settings.autoNext=true;
      d.items[card.id]={...w.FiveStageScheduler.blank(),box:3,nextReview:'2099-01-01',contextDue:'2000-01-01'};
      d.session=w.FiveStageSession.create([card],d.items,{level:'english_a1',mode:'due',format:'sentence'},Date.now());
      w.FiveStageSpeaking.sync(d.speaking,[card]);w.FiveStageSpeaking.begin(d.speaking,[card],'lesson','english_a1');
    });
    const args={factory:a.factory,local:snapshot(w.localStorage),hash:'#study'};await a.close();a=await boot(args);
    const order=Array.from(a.w.testStore.read().session.tasks[0].ordering.order);
    for(const id of order)await a.click('[data-action=order-add][data-token="'+id+'"]');
    await a.click('[data-action=order-check]');
    const before=a.w.testStore.read(),history=JSON.stringify(before.items[card.id].history),queue=JSON.stringify(before.speaking.session);
    assert.equal(before.session.events[0].status,'incorrect');
    assert.equal(before.session.tasks[1].stage,4);
    assert.notEqual(before.session.events[0].answer,card.exercise.tokens.join(' '));
    const spoken=installSpeakingSpeech(a),mic=installSpeakingMic(a);
    await a.click('[data-action=inline-open]');await a.click('[data-action=inline-sample]');
    assert.equal(spoken.length,1);assert.equal(spoken[0].text,card.exercise.sentence);
    assert.equal(a.w.document.querySelector('[data-action=inline-sample]').disabled,false);
    await a.click('[data-action=inline-sample]');assert.equal(spoken.length,2);
    spoken[0].onend();assert.equal(a.w.document.querySelector('[data-action=inline-record]').disabled,true);
    a.w.FiveStageAudio.stop();
    await a.click('[data-action=inline-record]');await a.click('[data-action=inline-stop]');await a.click('[data-action=inline-save]');
    const after=a.w.testStore.read();
    assert.equal(after.speaking.records[card.id].sentenceCount,1);
    assert.equal(after.speaking.records[card.id].wordCount,0);
    assert.equal(JSON.stringify(after.speaking.session),queue);
    assert.equal(JSON.stringify(after.items[card.id].history),history);
    for(const key of ['box','nextReview','contextDue','needsContext'])assert.equal(after.items[card.id][key],before.items[card.id][key]);
    assert.equal(after.session.tasks[after.session.cursor].stage,4);
    assert.equal(after.session.events[0].status,'incorrect');
    assert.equal(mic.stopped,1);assert.equal(mic.revoked,1);assert.deepEqual(a.errors,[]);
  } finally {await a.close();}
});

test('legacy cloze session upgrades without losing history and microphone failure can be skipped',async()=>{
  let a=await boot();try {
    const w=a.w,built=w.VocabularyCatalog.build(w),card=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],built.images,built.exercises).find(c=>c.exercise.status==='ready');
    const legacy=JSON.parse(JSON.stringify(card));delete legacy.exercise.tokens;delete legacy.exercise.kind;legacy.exercise.targetAnswer='old';
    w.testStore.transact(d=>{d.settings.autoAudio=false;d.session=w.FiveStageSession.create([legacy],d.items,{level:'english_a1',mode:'practice',format:'sentence'},Date.now());});
    const args={factory:a.factory,local:snapshot(w.localStorage),hash:'#study'};await a.close();a=await boot(args);
    assert.equal(a.w.testStore.read().session.cards[0].exercise.kind,'ordering');
    for(let i=0;i<card.exercise.tokens.length;i++)await a.click('[data-action=order-add][data-token="'+i+'"]');
    await a.click('[data-action=order-check]');await a.click('[data-action=inline-open]');await a.click('[data-action=inline-record]');
    assert.match(a.w.document.querySelector('#inline-speaking').textContent,/อัดเสียงไม่ได้/);
    await a.click('[data-action=inline-skip]');
    assert.equal(a.w.testStore.read().session.phase,'summary');
    assert.equal(a.w.testStore.read().speaking.records[card.id].sentenceCount,0);assert.deepEqual(a.errors,[]);
  } finally {await a.close();}
});

test('delayed context remains unfinished in UI and survives IndexedDB reload',async()=>{
  let a=await boot();try{
    const w=a.w,built=w.VocabularyCatalog.build(w),cards=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],built.images,built.exercises).filter(c=>c.exercise.status==='ready').slice(0,3);
    assert.equal(cards.length,3);
    w.testStore.transact(d=>{
      d.settings.autoAudio=false;d.settings.autoNext=false;
      d.session=w.FiveStageSession.create(cards,d.items,{level:'english_a1',mode:'new'},Date.now());
      for(let i=0;i<3;i++){w.FiveStageSession.complete(d,'correct',cards[i].displayWord,Date.now());w.FiveStageSession.next(d);}
      w.FiveStageSession.complete(d,'learned','',Date.now());
    });
    const args={factory:a.factory,local:snapshot(w.localStorage),hash:'#study'};
    await a.close();a=await boot(args);
    assert.equal(a.w.testStore.read().session.tasks.filter(t=>t.stage===5).length,1);
    assert.equal(a.w.testStore.read().session.batches.phase,'green');
    assert.equal(a.w.document.querySelector('[role=progressbar]').getAttribute('aria-valuenow'),'0');
    await a.click('[data-action=next]');
    assert.equal(a.w.testStore.read().session.tasks[a.w.testStore.read().session.cursor].stage,4);
    assert.equal(a.w.testStore.read().speaking.records[cards[0].id].learningPending,true);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});

test('combined lesson picker confirms replacement and resumes saved ordering after reload',async()=>{
 let a=await boot();try{
  await startPractice(a,'autumn');await a.click('[data-action=skip]');await a.click('[data-action=next]');
  await a.click('[data-action=speaking-lesson]');await a.click('[data-speaking=lesson-word]');
  const old=JSON.stringify(a.w.testStore.read().speaking.combined.session);
  await a.click('[data-practice=home]');
  let args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#summary'};await a.close();a=await boot(args);
  await a.click('[data-action=speaking-lesson]');await a.click('[data-speaking=lesson-sentence]');
  assert.equal(JSON.stringify(a.w.testStore.read().speaking.combined.session),old);
  await a.click('[data-speaking=lesson-confirm]');assert.match(a.w.document.querySelector('h1').textContent,/Stage 4/);
  await a.click('[data-practice=learned]');assert.match(a.w.document.querySelector('h1').textContent,/Stage 5/);
  const t=a.w.testStore.read().speaking.combined.session.tasks[1];await a.click('[data-practice=tile][data-token="0"]');
  await a.click('[data-practice=home]');args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#speaking'};await a.close();a=await boot(args);
  await a.click('[data-practice=resume]');const current=a.w.testStore.read().speaking.combined.session;
  assert.deepEqual(Array.from(current.tasks[current.cursor].ordering.selected),[0]);assert.deepEqual(Array.from(current.tasks[current.cursor].ordering.order),Array.from(t.ordering.order));
  for(let i=1;i<t.ordering.order.length;i++)await a.click('[data-practice=tile][data-token="'+i+'"]');
  await a.click('[data-practice=check]');assert.match(a.w.document.querySelector('main').textContent,/ผ่านการฝึกประโยค/);
  assert.ok(a.w.document.querySelector('[data-practice=inline-open]'));await a.click('[data-practice=next]');assert.match(a.w.document.querySelector('h1').textContent,/จบชุด/);
  const d=a.w.testStore.read();assert.equal(d.items[current.cards[0].id].needsContext,false);assert.equal(d.speaking.records[current.cards[0].id].sentenceCount,0);assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('combined sentence stages share tiles and auto speech, unlock on errors and avoid duplicate inline recording',async()=>{
 for(const autoAudio of [true,false]){
  let a=await boot();try{
   const w=a.w,card=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap).find(c=>c.exercise.status==='ready');
   w.testStore.transact(d=>{d.settings.autoAudio=autoAudio;w.SpeakingPractice.begin(d,[card],{mode:'sentence',kind:'general',count:1,levels:['english_a1']},'lesson');});
   const args={factory:a.factory,local:snapshot(w.localStorage),hash:'#speaking'};await a.close();a=await boot(args);
   const spoken=installSpeakingSpeech(a),doc=a.w.document;await a.click('[data-practice=resume]');
   assert.ok(doc.body.classList.contains('vocab-study'));
   assert.equal(spoken.length,autoAudio?1:0);
   if(autoAudio){
    assert.equal(spoken[0].text,card.displayWord);assert.equal(doc.querySelector('[data-practice=learned]').disabled,true);
    assert.equal(doc.querySelector('[data-practice=sample]').disabled,false);
    await a.click('[data-practice=sample]');assert.equal(spoken.length,2);
    spoken[0].onstart();spoken[0].onend();assert.equal(doc.querySelector('[data-practice=learned]').disabled,true);
    spoken.at(-1).onend();assert.equal(spoken.at(-1).text,card.exercise.sentence);spoken.at(-1).onend();
   }
   assert.equal(doc.querySelector('[data-practice=learned]').disabled,false);await a.click('[data-practice=learned]');
   const before=spoken.length;assert.ok(doc.querySelector('.sentence-bank'));assert.equal(doc.querySelector('[data-practice=sample]'),null);
   for(let i=0;i<card.exercise.tokens.length;i++)await a.click('[data-practice=tile][data-token="'+i+'"]');
   assert.equal(spoken.length,before);assert.equal(doc.querySelectorAll('.sentence-bank .sentence-token').length,0);
   await a.click('[data-practice=check]');assert.equal(a.w.testStore.read().speaking.combined.session.phase,'feedback');
   if(autoAudio){assert.equal(spoken.at(-1).text,card.exercise.sentence);assert.equal(doc.querySelector('[data-practice=next]').disabled,true);spoken.at(-1).onerror({error:'synthesis-failed'});}
   assert.equal(doc.querySelector('[data-practice=next]').disabled,false);
   await a.click('[data-practice=inline-open]');const mic=installSpeakingMic(a);await a.click('[data-practice=record]');await a.click('[data-practice=stop]');await a.click('[data-practice=spoken]');
   const d=a.w.testStore.read();assert.equal(d.speaking.combined.session.phase,'summary');assert.equal(d.speaking.records[card.id].sentenceCount,1);assert.equal(d.items[card.id].needsContext,false);assert.equal(mic.revoked,1);assert.deepEqual(a.errors,[]);
   assert.equal(doc.body.classList.contains('vocab-study'),false);
  }finally{await a.close();}
 }
});

test('saved legacy sentence queue resumes without a separate recording at the end',async()=>{
 let a=await boot();try{
  const w=a.w,card=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap).find(c=>c.exercise.status==='ready');
  w.testStore.transact(d=>{
   d.settings.autoAudio=false;w.SpeakingPractice.begin(d,[card],{mode:'sentence',kind:'general',count:1,levels:['english_a1']},'lesson');
   w.SpeakingPractice.finish(d,'done');w.SpeakingPractice.finish(d,'correct');
   const s=d.speaking.combined.session;s.tasks.push({key:s.id+':legacy',id:card.id,kind:'sentence',attempt:0,status:'pending'});
   w.SpeakingPractice.next(d);
  });
  const before=JSON.stringify(w.testStore.read().items[card.id].history),args={factory:a.factory,local:snapshot(w.localStorage),hash:'#speaking'};await a.close();a=await boot(args);
  await a.click('[data-practice=resume]');const d=a.w.testStore.read();assert.equal(d.speaking.combined.session.phase,'summary');assert.equal(d.speaking.records[card.id].sentenceCount,0);assert.equal(JSON.stringify(d.items[card.id].history),before);assert.equal(a.w.document.querySelector('[data-practice=record]'),null);assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

function installSpeakingSpeech(a){
  const spoken=[];a.w.SpeechSynthesisUtterance=function(text){this.text=text;};
  a.w.speechSynthesis={speak:u=>spoken.push(u),cancel:()=>{}};
  return spoken;
}
function installSpeakingMic(a){
  let stopped=0,revoked=0;const w=a.w;
  Object.defineProperty(w.navigator,'mediaDevices',{value:{getUserMedia:async()=>({getTracks:()=>[{stop:()=>stopped++}]})},configurable:true});
  w.MediaRecorder=class{constructor(){this.state='inactive';this.mimeType='audio/webm';}start(){this.state='recording';}stop(){this.state='inactive';this.ondataavailable?.({data:new w.Blob(['voice'])});this.onstop?.();}};
  w.URL.createObjectURL=()=> 'blob:temporary-speaking';w.URL.revokeObjectURL=()=>revoked++;
  return {get stopped(){return stopped;},get revoked(){return revoked;}};
}
test('combined lesson uses exact cards, keeps SRS and disposes recording on navigation',async()=>{
 let a=await boot();try{
  await startPractice(a,'autumn');await a.click('[data-action=skip]');await a.click('[data-action=next]');
  const lesson=a.w.testStore.read().session,word=lesson.cards[0],before=a.w.testStore.read().items[word.id]||a.w.FiveStageScheduler.blank();
  await a.click('[data-action=speaking-lesson]');await a.click('[data-speaking=lesson-both]');
  assert.deepEqual(Array.from(a.w.testStore.read().speaking.combined.session.cards,c=>c.id),Array.from(lesson.cards,c=>c.id));
  const spoken=installSpeakingSpeech(a);await a.click('[data-practice=sample]');assert.equal(spoken[0].text,word.displayWord);spoken[0].onend();
  const mic=installSpeakingMic(a);await a.click('[data-practice=record]');await a.click('[data-practice=stop]');await a.click('[data-practice=spoken]');assert.equal(mic.stopped,1);assert.equal(mic.revoked,1);
  assert.match(a.w.document.querySelector('h1').textContent,/Stage 4/);if(spoken.length>1){spoken[1].onend();spoken[2].onend();}await a.click('[data-practice=learned]');
  for(let i=word.exercise.tokens.length-1;i>=0;i--)await a.click('[data-practice=tile][data-token="'+i+'"]');
  await a.click('[data-practice=check]');if(spoken.length>3)spoken[3].onend();
  assert.equal(a.w.testStore.read().items[word.id].needsContext,true);await a.click('[data-practice=inline-open]');
  await a.click('[data-practice=record]');await a.click('[data-practice=stop]');await a.click('[data-practice=home]');assert.equal(mic.revoked,2);assert.equal(mic.stopped,2);
  const d=a.w.testStore.read();for(const key of ['box','nextReview','contextDue'])assert.equal(d.items[word.id][key],before[key]);assert.ok(!JSON.stringify(a.w.testStore.backup()).includes('blob:temporary-speaking'));assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('combined selector is read-only, scoped, permits due-word practice and preserves exact queue',async()=>{
 let a=await boot();try{
  const w=a.w,cards=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap).slice(0,10);
  w.testStore.transact(d=>{for(const c of cards)d.items[c.id]={...w.FiveStageScheduler.blank(),box:2,nextReview:'2000-01-01'};});
  let args={factory:a.factory,local:snapshot(w.localStorage),hash:'#speaking'};await a.close();a=await boot(args);
  const before=JSON.stringify(a.w.testStore.read().items);await a.click('[data-practice=mode][data-mode=word]');
  for(const el of a.w.document.querySelectorAll('[name=practice-level]'))el.checked=el.value==='english_a1';a.w.document.querySelector('[name=practice-level]').dispatchEvent(new a.w.Event('change',{bubbles:true}));
  a.input('#combined-setup [name=count]','0');assert.equal(a.w.document.querySelector('[data-practice=start]').disabled,true);
  a.input('#combined-setup [name=count]','5');assert.equal(JSON.stringify(a.w.testStore.read().items),before);await a.click('[data-practice=start]');
  const original=a.w.testStore.read().speaking.combined.session;assert.equal(original.cards.length,5);assert.ok(original.cards.every(c=>c.levelId==='english_a1'));await a.click('[data-practice=skip]');await a.click('[data-practice=home]');
  args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#speaking'};await a.close();a=await boot(args);await a.click('[data-practice=resume]');
  const s=a.w.testStore.read().speaking.combined.session;assert.equal(s.cursor,1);assert.deepEqual(Array.from(s.tasks,t=>t.key),Array.from(original.tasks,t=>t.key));assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('sentence and both modes expose batch size and queue each word group through Stage 5',async()=>{
 let a=await boot();try{
  const w=a.w,cards=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap).filter(c=>c.exercise.status==='ready').slice(0,4);
  assert.equal(cards.length,4);
  w.testStore.transact(d=>{for(const c of cards)d.items[c.id]={...w.FiveStageScheduler.blank(),box:2,nextReview:'2000-01-01'};});
  const args={factory:a.factory,local:snapshot(w.localStorage),hash:'#speaking'};await a.close();a=await boot(args);
  const doc=a.w.document;
  await a.click('[data-practice=mode][data-mode=word]');
  assert.equal(doc.querySelector('[name=sentenceBatchSize]').closest('label').hidden,true);
  await a.click('[data-practice=mode][data-mode=sentence]');
  assert.equal(doc.querySelector('[name=sentenceBatchSize]').value,'3');
  assert.equal(doc.querySelector('[name=sentenceBatchSize]').closest('label').hidden,false);
  await a.click('[data-practice=mode][data-mode=both]');
  assert.equal(doc.querySelector('[name=sentenceBatchSize]').disabled,false);
  for(const el of doc.querySelectorAll('[name=practice-level]'))el.checked=el.value==='english_a1';
  doc.querySelector('[name=practice-level][value=english_a1]').dispatchEvent(new a.w.Event('change',{bubbles:true}));
  doc.querySelector('[name=kind]').value='general';doc.querySelector('[name=kind]').dispatchEvent(new a.w.Event('change',{bubbles:true}));
  a.input('#combined-setup [name=count]','4');
  await a.click('[data-practice=start]');
  const s=a.w.testStore.read().speaking.combined.session,expected=[];
  assert.equal(s.options.mode,'both');
  assert.equal(s.options.sentenceBatchSize,3);
  for(let i=0;i<s.cards.length;i+=3){
   const batch=s.cards.slice(i,i+3);
   expected.push(...batch.map(c=>['word',c.id]),...batch.map(c=>['learn',c.id]),...batch.map(c=>['order',c.id]));
  }
  assert.deepEqual(Array.from(s.tasks,t=>[t.kind,t.id]),expected);
  assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('word and both modes auto-read each word when auto audio is enabled',async()=>{
 for(const mode of ['word','both']){
  let a=await boot();try{
   const w=a.w,card=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap).find(c=>c.exercise.status==='ready');
   w.testStore.transact(d=>{
    d.settings.autoAudio=true;
    w.SpeakingPractice.begin(d,[card],{mode,kind:'general',levels:['english_a1'],count:1,sentenceBatchSize:3},'lesson');
   });
   const args={factory:a.factory,local:snapshot(w.localStorage),hash:'#speaking'};await a.close();a=await boot(args);
   const spoken=installSpeakingSpeech(a),timers=captureSpeechStartTimers(a.w);await a.click('[data-practice=resume]');
   assert.equal(spoken.length,1);assert.equal(spoken[0].text,card.displayWord);
   const before=JSON.stringify(a.w.testStore.read().speaking.combined.session);
   assert.equal(a.w.document.querySelector('[data-practice=sample]').disabled,false);
   await a.click('[data-practice=sample]');assert.equal(spoken.length,2);
   spoken[0].onend();assert.equal(a.w.document.querySelector('[data-practice=record]').disabled,true);
   timers.at(-1)();assert.equal(a.w.document.querySelector('[data-practice=record]').disabled,false);
   assert.equal(a.w.document.querySelector('[data-practice=spoken]').disabled,true,'recording is still required');
   assert.equal(JSON.stringify(a.w.testStore.read().speaking.combined.session),before);
   assert.match(a.w.document.querySelector('#combined-audio-status').textContent,/ยังเล่นเสียงไม่ได้/);
   assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
 }
});

test('update errors stay visible with retry and close actions in settings',async()=>{
  const a=await boot();try{
    await a.click('[data-page=settings]');await a.click('[data-action=update]');
    const doc=a.w.document;
    assert.equal(doc.querySelector('#dialog').open,true);
    assert.match(doc.querySelector('#update-status').textContent,/อัปเดตไม่สำเร็จ/);
    assert.equal(doc.querySelector('#update-status [data-action=update]').disabled,false);
    await a.click('#update-status [data-action=update]');
    assert.match(doc.querySelector('#update-status').textContent,/ไม่รองรับ/);
    await a.click('#update-status [data-action=close-dialog]');
    assert.equal(doc.querySelector('#dialog').open,false);
    assert.equal(a.w.location.hash,'#settings');assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});
test('speech locks study controls and Enter until all parts finish, and releases after failure or stop',async()=>{
  const a=await boot();try{
    const spoken=[];
    a.w.SpeechSynthesisUtterance=function(text){this.text=text;};
    a.w.speechSynthesis={speak:u=>spoken.push(u),cancel:()=>{}};
    await startPractice(a);
    const doc=a.w.document,revision=a.w.testStore.read().revision;
    for(const action of ['skip','reveal','pause','study-menu'])assert.equal(doc.querySelector('[data-action='+action+']').disabled,true,action);
    assert.equal(doc.querySelector('[data-action=speak]').disabled,false);
    const staleReplay=spoken.at(-1),count=spoken.length;
    await a.click('[data-action=speak]');assert.equal(spoken.length,count+1);
    staleReplay.onstart();staleReplay.onend();staleReplay.onerror();
    assert.equal(doc.querySelector('[data-action=skip]').disabled,true);
    a.input('#answer','bank');await a.submit('#answer-form');
    doc.querySelector('[data-action=skip]').dispatchEvent(new a.w.MouseEvent('click',{bubbles:true}));
    assert.equal(a.w.testStore.read().revision,revision);
    spoken.at(-1).onend();
    assert.equal(doc.querySelector('[data-action=skip]').disabled,false);
    await a.submit('#answer-form');
    assert.ok(doc.querySelector('.feedback.correct'));
    const first=spoken.at(-1);
    assert.equal(doc.querySelector('[data-action=next]').disabled,true);
    first.onend();
    assert.equal(doc.querySelector('[data-action=next]').disabled,true,'Thai part still playing');
    spoken.at(-1).onend();
    assert.equal(doc.querySelector('[data-action=next]').disabled,false);
    await a.click('[data-action=speak]');
    spoken.at(-1).onerror();spoken.at(-1).onerror();
    assert.equal(doc.querySelector('[data-action=next]').disabled,false);
    assert.match(doc.querySelector('#audio-status').textContent,/ยังเล่นเสียงไม่ได้/);
    await a.click('[data-action=speak]');const stale=spoken.at(-1);
    a.w.FiveStageAudio.stop();stale.onend();
    assert.equal(doc.querySelector('[data-action=next]').disabled,false);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});
test('stage 2 locks reveal and continue throughout automatic speech and replay, including Thai',async()=>{
  const a=await boot();try{
    const spoken=[];
    a.w.SpeechSynthesisUtterance=function(text){this.text=text;};
    a.w.speechSynthesis={speak:u=>spoken.push(u),cancel:()=>{}};
    await startPractice(a);spoken.at(-1).onend();
    await a.click('[data-action=reveal]');spoken.at(-1).onend();spoken.at(-1).onend();
    await a.click('[data-action=next]');spoken.at(-1).onend();spoken.at(-1).onend();
    await a.click('[data-action=learned]');
    const doc=a.w.document;
    const locked=(action,value)=>{
      assert.equal(doc.querySelector('[data-action=speak]').disabled,false);
      for(const name of [action,'pause','study-menu'])assert.equal(doc.querySelector('[data-action='+name+']').disabled,value,name);
    };
    locked('recognition',true);
    const revision=a.w.testStore.read().revision;
    doc.querySelector('[data-action=recognition]').dispatchEvent(new a.w.MouseEvent('click',{bubbles:true}));
    assert.equal(a.w.testStore.read().revision,revision);
    spoken.at(-1).onend();locked('recognition',false);
    await a.click('[data-action=speak]');locked('recognition',true);
    spoken.at(-1).onend();locked('recognition',false);
    await a.click('[data-action=recognition]');
    locked('recognition-next',true);
    spoken.at(-1).onend();assert.equal(spoken.at(-1).lang,'th-TH');locked('recognition-next',true);
    spoken.at(-1).onend();locked('recognition-next',false);
    await a.click('[data-action=speak]');locked('recognition-next',true);
    spoken.at(-1).onend();locked('recognition-next',true);
    spoken.at(-1).onend();locked('recognition-next',false);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});
async function startPractice(a,query='bank (A1)'){
  await a.click('[data-page=library]');a.input('#search',query);
  const checkbox=a.w.document.querySelector('[data-select]');checkbox.checked=true;checkbox.dispatchEvent(new a.w.Event('change',{bubbles:true}));
  await a.click('[data-action=selected-practice]');await a.submit('#setup-form');assert.ok(a.w.document.querySelector('#answer'));
}

function captureSpeechStartTimers(w){
  const timers=[],original=w.setTimeout.bind(w);
  w.setTimeout=(fn,delay,...args)=>{
    if(delay===3000){timers.push(fn);return original(()=>{},60000);}
    return original(fn,delay,...args);
  };
  return timers;
}

test('silent automatic speech unlocks study after its start deadline without changing the answer or queue',async()=>{
  const a=await boot();try{
    const spoken=installSpeakingSpeech(a),timers=captureSpeechStartTimers(a.w);
    await startPractice(a);
    const doc=a.w.document,before=JSON.stringify(a.w.testStore.read().session);
    a.input('#answer','my draft');
    const revision=a.w.testStore.read().revision;
    assert.equal(doc.querySelector('[data-action=speak]').disabled,false);
    assert.equal(doc.querySelector('[type=submit].primary').disabled,true);
    timers.at(-1)();spoken.at(-1).onstart();spoken.at(-1).onend();
    assert.equal(doc.querySelector('[data-action=skip]').disabled,false);
    assert.equal(doc.querySelector('#answer-form [type=submit]').disabled,false);
    assert.equal(doc.querySelector('#answer').value,'my draft');
    assert.equal(a.w.testStore.read().revision,revision);
    assert.equal(JSON.stringify(a.w.testStore.read().session),before);
    assert.match(doc.querySelector('#audio-status').textContent,/ยังเล่นเสียงไม่ได้/);
    await a.click('[data-action=speak]');assert.equal(spoken.length,2);
    assert.equal(doc.querySelector('[data-action=skip]').disabled,true);
    a.w.dispatchEvent(new a.w.Event('pagehide'));timers.at(-1)();spoken.at(-1).onstart();
    assert.equal(doc.querySelector('[data-action=skip]').disabled,false);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});

test('dictionary and grammar listen buttons replay while other controls remain locked and recover from silence',async()=>{
  for(const grammar of [false,true]){
    const a=await boot({hash:grammar?'#grammar-lesson/ko.stem.basic':'#library'});try{
      if(grammar)await a.click('[data-g-action=learn]');
      else {a.input('#search','bank (A1)');await a.click('[data-action=detail]');}
      const doc=a.w.document,spoken=installSpeakingSpeech(a),timers=captureSpeechStartTimers(a.w);
      const selectors=grammar?['[data-g-action=read-example]']:['[data-action=detail-speak]','[data-action=sentence-speak]'];
      const other=grammar?'[data-g-action=learn-next]':'[data-action=edit]';
      const before=JSON.stringify(a.w.testStore.read().items);
      for(const selector of selectors){
        await a.click(selector);const stale=spoken.at(-1),count=spoken.length;
        assert.equal(doc.querySelector(selector).disabled,false);
        assert.equal(doc.querySelector(other).disabled,true);
        await a.click(selector);assert.equal(spoken.length,count+1);
        stale.onstart();stale.onend();stale.onerror();assert.equal(doc.querySelector(other).disabled,true);
        timers.at(-1)();assert.equal(doc.querySelector(other).disabled,false);
      }
      assert.equal(JSON.stringify(a.w.testStore.read().items),before);assert.deepEqual(a.errors,[]);
    }finally{await a.close();}
  }
});

test('deferred dialog close keeps the first study audio alive; cancelling a dialog stops audio',async()=>{
  const a=await boot();try{
    const spoken=[],closed=[];let cancels=0;
    a.w.SpeechSynthesisUtterance=function(text){this.text=text;};
    a.w.speechSynthesis={speak:u=>spoken.push(u),cancel:()=>cancels++};
    a.w.HTMLDialogElement.prototype.close=function(){this.open=false;closed.push(()=>this.dispatchEvent(new a.w.Event('close')));};
    await startPractice(a);
    const before=cancels;
    assert.ok(closed.length>0);
    closed.splice(0).forEach(close=>close());
    assert.equal(cancels,before,'deferred close cannot cancel new-card speech');
    assert.equal(a.w.document.querySelector('[data-action=skip]').disabled,true);
    spoken.at(-1).onend();
    assert.equal(a.w.document.querySelector('[data-action=skip]').disabled,false);
    await a.click('[data-action=pause]');
    a.w.FiveStageAudio.play([{text:'dialog audio',lang:'en-US'}]);
    const beforeCancel=cancels;
    a.w.document.querySelector('#dialog').dispatchEvent(new a.w.Event('cancel',{cancelable:true}));
    assert.equal(cancels,beforeCancel+1);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});

const courseIds=JSON.parse(fs.readFileSync(path.join(root,'grammar/manifest.json'))).lessons.map(entry=>JSON.parse(fs.readFileSync(path.join(root,'grammar',entry.lesson))).id);
test('upgraded legacy guided work returns to the route without inventing exposure or erasing a pass',async()=>{
  let a=await boot({hash:'#grammar-today'});try{
    const id='ko.go.want',now=Date.now(),S=a.w.GrammarScheduler;
    const previous=S.assess(S.blank(),{id:'legacy-pass',at:now-10000,startedAt:now-10000,mode:'checkpoint',status:'completed',use:5,understand:5,perSkill:5});
    a.w.testStore.transact(d=>{d.grammar.items[id]=previous;d.grammar.guided={id,cursor:1,answer:'고 싶어요',feedback:false};});
    const before=JSON.stringify(a.w.testStore.read().grammar.items[id]);
    await a.w.testStore.flush();const args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#grammar-guided'};await a.close();a=await boot(args);
    await new Promise(r=>setTimeout(r,30));
    assert.equal(a.w.location.hash,'#grammar-lesson/'+id);
    assert.equal(a.w.testStore.read().grammar.guided,null);
    assert.equal(JSON.stringify(a.w.testStore.read().grammar.items[id]),before);
    assert.match(a.w.document.querySelector('main').textContent,/ผ่านแบบทดสอบแล้ว/);
    assert.match(a.w.document.querySelector('main').textContent,/เนื้อหาใหม่ยังเรียนไม่ครบ/);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});

test('course home prioritizes a ready-to-test lesson over untouched earlier lessons',async()=>{
  let a=await boot({hash:'#grammar-today'});try{
    const id='ko.future.plan',l=a.w.GrammarContent.lessons.find(l=>l.id===id),now=Date.now();
    a.w.testStore.transact(d=>{const p=a.w.GrammarLearning.begin(d.grammar,l,now);p.step=5;p.readSteps=l.learningPath.steps.map(s=>s.id);p.readAt=now;p.guidedAt=now;d.grammar.items[id].lastExposure=now;});
    await a.w.testStore.flush();const args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#grammar-library'};await a.close();a=await boot(args);
    assert.equal(a.w.document.querySelectorAll('[data-lesson]').length,12);
    a.w.location.hash='#grammar-today';await new Promise(r=>setTimeout(r,20));
    assert.equal(a.w.document.querySelector('.hero [data-g-action]').dataset.gAction,'checkpoint');
    assert.equal(a.w.document.querySelector('.hero [data-g-action]').dataset.id,id);
    assert.ok(a.w.document.querySelectorAll('[data-lesson]').length<=3);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});

for(const id of courseIds)test(id+' workflow resumes reading and guided choices, then checkpoints without hints',async()=>{
  let a=await boot({hash:'#grammar-lesson/'+id});try{
    await a.click('[data-g-action=learn][data-id="'+id+'"]');
    await a.click('[data-g-action=learn-next]');
    assert.equal(a.w.testStore.read().grammar.items[id].learning.step,1);
    await a.w.testStore.flush();let args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#grammar-lesson/'+id};await a.close();a=await boot(args);
    await a.click('[data-g-action=learn][data-id="'+id+'"]');
    assert.equal(a.w.testStore.read().grammar.items[id].learning.step,1);
    for(let n=1;n<6;n++)await a.click('[data-g-action=learn-next]');
    assert.ok(a.w.testStore.read().grammar.items[id].learning.readAt);
    assert.equal(a.w.testStore.read().grammar.items[id].passedAt,null);
    const order=JSON.stringify(a.w.testStore.read().grammar.guided.choiceOrder);
    await a.w.testStore.flush();args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#grammar-lesson/'+id};await a.close();a=await boot(args);
    await a.click('[data-g-action=resume-guided]');
    assert.equal(JSON.stringify(a.w.testStore.read().grammar.guided.choiceOrder),order);
    for(let n=0;n<8;n++){
      const g=a.w.testStore.read().grammar.guided,q=a.w.GrammarContent.lessons.find(l=>l.id===id).questions.find(q=>q.id===g.questionIds[g.cursor]);
      if(q.type==='type')a.input('#g-answer',q.accepted[0]);
      else {const radio=Array.from(a.w.document.querySelectorAll('[name=grammar-choice]')).find(r=>r.value===q.accepted[0]);radio.checked=true;radio.dispatchEvent(new a.w.Event('change',{bubbles:true}));}
      await a.submit('#guided-answer');assert.ok(a.w.document.querySelector('[data-g-action=guided-next]'));await a.click('[data-g-action=guided-next]');
    }
    assert.ok(a.w.testStore.read().grammar.items[id].learning.guidedAt);
    assert.equal(a.w.testStore.read().grammar.items[id].stage,0);
    await a.click('[data-g-action=checkpoint]');
    for(let n=0;n<10;n++){
      const s=a.w.testStore.read().grammar.session,q=s.questions[s.cursor];
      assert.equal(a.w.document.querySelector('.g-word-bank'),null);
      assert.ok(!a.w.document.querySelector('main').textContent.includes('ขอคำใบ้'));
      if(q.type==='type')a.input('#g-answer',q.accepted[0]);
      else {const radio=Array.from(a.w.document.querySelectorAll('[name=grammar-choice]')).find(r=>r.value===q.accepted[0]);radio.checked=true;radio.dispatchEvent(new a.w.Event('change',{bubbles:true}));}
      await a.submit('#grammar-answer');
    }
    assert.ok(a.w.testStore.read().grammar.items[id].passedAt);
    const nextId=courseIds[courseIds.indexOf(id)+1]||courseIds[0];
    assert.ok(a.w.document.querySelector('[data-g-action=learn][data-id="'+nextId+'"]'));
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});
test('dictionary is read-only; typing does not transact; draft survives reload and pause',async()=>{
  let a=await boot();try{
    const revision=a.w.testStore.read().revision;
    await a.click('[data-page=library]');a.input('#search','bank (A1)');await a.click('[data-action=detail]');
    assert.equal(a.w.testStore.read().revision,revision);await a.click('[data-action=close-dialog]');
    await startPractice(a);const before=a.w.testStore.read().revision;
    a.input('#answer','ban');a.input('#answer','bank');assert.equal(a.w.testStore.read().revision,before);
    await a.w.testStore.flush();const args={factory:a.factory,local:snapshot(a.w.localStorage),session:snapshot(a.w.sessionStorage),hash:'#study'};await a.close();a=await boot(args);
    assert.equal(a.w.document.querySelector('#answer').value,'bank');
    await a.click('[data-action=pause]');await a.click('[data-action=suspend]');await a.click('[data-action=resume]');assert.equal(a.w.document.querySelector('#answer').value,'bank');
    await a.submit('#answer-form');assert.ok(a.w.document.querySelector('.feedback.correct'));assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});
test('page-hide durably saves the latest draft even if sessionStorage is not restored',async()=>{
  let a=await boot();try{
    await startPractice(a);a.input('#answer','bank draft');a.w.dispatchEvent(new a.w.Event('pagehide'));
    await a.w.testStore.flush();const args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#study'};await a.close();a=await boot(args);
    assert.equal(a.w.document.querySelector('#answer').value,'bank draft');assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});
test('reviewed alternative answers render neutral feedback, and unreviewed disputes are inspectable',async()=>{
  const a=await boot();try{
    await a.click('[data-page=library]');a.input('#search','bank (A1)');await a.click('[data-action=detail]');await a.click('[data-action=edit]');
    a.input('[name=wordAcceptedAnswers]','target-alias\nsecond-alias');a.input('[name=wordAlternatives]','other-word');await a.submit('#edit-form');
    await startPractice(a);a.input('#answer','other-word');await a.submit('#answer-form');assert.ok(a.w.document.querySelector('.feedback.alternative'));assert.match(a.w.document.querySelector('.feedback').textContent,/ไม่เพิ่มหรือลดกล่อง/);
    // New practice round replaces the existing round through the existing confirmation.
    await a.click('[data-action=pause]');await a.click('[data-action=finish]');await a.click('[data-action=replay]');await a.submit('#setup-form');
    a.input('#answer','unreviewed-word');await a.submit('#answer-form');await a.click('[data-action=report-answer]');await a.click('[data-action=confirm-report-answer]');
    const state=a.w.testStore.read(),id=state.session.cards[0].id;assert.equal(state.items[id].answerReports.length,1);assert.equal(state.session.events.at(-1).rated,false);
    assert.deepEqual(Array.from(state.edits[id].wordAcceptedAnswers),['target-alias','second-alias']);
    await a.click('[data-action=pause]');await a.click('[data-action=suspend]');await a.click('[data-page=settings]');await a.click('[data-action=answer-reports]');assert.match(a.w.document.querySelector('#dialog-body').textContent,/unreviewed-word/);
    await a.click('[data-action=resolve-answer-report]');assert.match(a.w.document.querySelector('#dialog-body').textContent,/ไม่มีคำตอบรอตรวจ/);assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});

test('teacher home offers one new-word entry and prioritizes available reviews',async()=>{
  for(const state of ['ready','waiting','fresh']){
    let a=await boot();try{
      const w=a.w,S=w.FiveStageScheduler;
      const cards=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap);
      if(state!=='fresh')w.testStore.transact(d=>{d.items[cards[0].id]={...S.blank(),box:1,nextReview:'2000-01-01',...(state==='waiting'?{lastExposure:Date.now(),contextExposure:Date.now()}: {})};});
      await w.testStore.flush();const args={factory:a.factory,local:snapshot(w.localStorage)};await a.close();a=await boot(args);
      const doc=a.w.document,newButtons=doc.querySelectorAll('#main [data-action=teacher-start], #main [data-action=teacher-more]');
      assert.equal(newButtons.length,1);
      assert.equal(doc.querySelectorAll('.teacher-card button.primary').length,1);
      assert.equal(doc.querySelector('.teacher-manual').open,false);
      assert.equal(doc.querySelectorAll('#main [data-action=setup]:not([data-mode=practice])').length,0);
      if(state==='ready'){
        await a.click('[data-action=review-level][data-level=english_a1]');
        assert.equal(doc.querySelector('#teacher-source-form').dataset.mode,'due');
      }else{
        assert.equal(newButtons[0].disabled,false);
        assert.equal(doc.querySelector('[data-review-total]').textContent,'0');
        if(state==='waiting')assert.match(doc.querySelector('#main').textContent,/24 ชั่วโมง/);
        await a.click('[data-action=teacher-start]');
        assert.equal(doc.querySelector('#teacher-source-form').dataset.mode,'new');
      }
      assert.deepEqual(a.errors,[]);
    }finally{await a.close();}
  }
});

test('all-level home counts unique ready words, preserves exposure and starts the chosen level',async()=>{
  let a=await boot();try{
    let w=a.w;const S=w.FiveStageScheduler;
    const cards=level=>w.VisualEngine.getCards(level,w[w.VocabularyCatalog.levels[level]],w.visualImageMap,w.sentenceExerciseMap);
    const topik=cards('topik1')[0],english=cards('english_a1').find(c=>c.exercise.status==='ready'),waiting=cards('topik2')[0],future=cards('english_a2')[0];
    w.testStore.transact(d=>{
      d.settings.autoAudio=false;
      d.items[topik.id]={...S.blank(),box:1,nextReview:'2000-01-01'};
      d.items[english.id]={...S.blank(),box:2,nextReview:'2001-01-01',contextDue:'2001-01-01'};
      d.items[waiting.id]={...S.blank(),box:1,nextReview:'2000-01-01',lastExposure:Date.now(),contextExposure:Date.now()};
      d.items[future.id]={...S.blank(),box:1,nextReview:S.addDays(Date.now(),1)};
    });
    const before=JSON.stringify(w.testStore.read().items);
    await w.testStore.flush();const args={factory:a.factory,local:snapshot(w.localStorage)};await a.close();a=await boot(args);w=a.w;
    assert.equal(a.w.document.querySelector('[data-review-total]').textContent,'2');
    assert.equal(a.w.document.querySelectorAll('.trail-stops [data-action=review-level]').length,2);
    assert.equal(a.w.document.querySelector('[data-action=review-level]').dataset.level,'topik1');
    assert.match(a.w.document.querySelector('[data-review-level=topik2]').textContent,/รอเว้นระยะ/);
    assert.match(a.w.document.querySelector('[data-review-level=english_a2]').textContent,/พรุ่งนี้/);
    assert.deepEqual(JSON.parse(JSON.stringify(w.testStore.read().items)),JSON.parse(before));
    await a.click('[data-action=review-level][data-level=topik1]');
    assert.match(w.document.querySelector('#dialog-body').textContent,/TOPIK 1/);
    assert.deepEqual(JSON.parse(JSON.stringify(w.testStore.read().items)),JSON.parse(before));
    await a.submit('#teacher-source-form');
    let state=w.testStore.read();assert.equal(state.session.levels[0],'topik1');assert.ok(state.session.cards.every(c=>c.levelId==='topik1'));
    await a.click('[data-page=library]');await a.click('[data-page=today]');
    const old=JSON.stringify(w.testStore.read().session);
    await a.click('[data-action=review-level][data-level=english_a1]');
    assert.equal(JSON.stringify(w.testStore.read().session),old);
    assert.match(w.document.querySelector('#dialog-body').textContent,/ยังอยู่ครบ/);
    await a.click('#dialog-body [data-action=resume]');
    assert.equal(w.testStore.read().session.levels[0],'topik1');assert.equal(w.document.querySelector('#dialog').open,false);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});


test('teacher confirms sources then starts a review-only cross-level round, resumes exactly, and preserves backup history',async()=>{
 let a=await boot();try{
  let w=a.w;const S=w.FiveStageScheduler;
  const cards=level=>w.VisualEngine.getCards(level,w[w.VocabularyCatalog.levels[level]],w.visualImageMap,w.sentenceExerciseMap);
  const ko=cards('topik1')[0],en=cards('english_a1')[0];
  w.testStore.transact(d=>{
   d.settings.autoAudio=false;d.settings.autoNext=false;
   d.settings.teacher={...w.PersonalTeacher.defaults(),count:6,newGoal:2};
   for(const c of [ko,en])d.items[c.id]={...S.blank(),box:2,nextReview:S.date(Date.now())};
  });
  let args={factory:a.factory,local:snapshot(w.localStorage)};await a.close();a=await boot(args);w=a.w;
  assert.equal(w.document.querySelector('[data-teacher-kind]').dataset.teacherKind,'due');
  await a.click('[data-action=teacher-review-only]');
  for(const el of w.document.querySelectorAll('[name=new-level]'))el.checked=['topik1','english_a1'].includes(el.value);
  w.document.querySelector('[name=new-level]').dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.match(w.document.querySelector('#teacher-source-note').textContent,/รอบนี้ทวน 2 คำ/);
  await a.submit('#teacher-source-form');
  let d=w.testStore.read();assert.equal(d.session.mode,'due');assert.equal(d.session.levels.length,2);assert.equal(d.session.cards.length,2);
  assert.equal(d.session.cards.filter(c=>c.studyMode==='new').length,0);
  assert.match(w.document.querySelector('.study-head').textContent,/รวม 2 ระดับ/);
  const id=d.session.id,queue=JSON.stringify(d.session.tasks),cardsBefore=JSON.stringify(d.session.cards);
  a.input('#answer','saved draft');await a.click('[data-action=pause]');await a.click('[data-action=suspend]');
  args={factory:a.factory,local:snapshot(w.localStorage)};await a.close();a=await boot(args);w=a.w;
  assert.equal(w.document.querySelector('[data-teacher-kind]').dataset.teacherKind,'resume');
  await a.click('[data-action=resume]');d=w.testStore.read();
  assert.equal(d.session.id,id);assert.equal(JSON.stringify(d.session.tasks),queue);assert.equal(JSON.stringify(d.session.cards),cardsBefore);
  assert.equal(w.document.querySelector('#answer').value,'saved draft');
  const c=d.session.cards.find(c=>c.id===d.session.tasks[d.session.cursor].cardId);
  a.input('#answer',c.word);await a.submit('#answer-form');d=w.testStore.read();assert.equal(d.items[c.id].box,3);
  const backup=w.testStore.backup();const restored=w.FiveStageStore.preview(backup);
  assert.equal(JSON.stringify(restored.session),JSON.stringify(d.session));assert.equal(JSON.stringify(restored.items),JSON.stringify(d.items));
  assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('manual all-level learning starts without changing teacher scope and carries new exposure into the daily goal',async()=>{
 let a=await boot();try{
  let w=a.w;w.testStore.transact(d=>{d.settings.autoAudio=false;d.settings.autoNext=false;d.settings.teacher={...w.PersonalTeacher.defaults(),scope:'ko',newGoal:1};});
  const args={factory:a.factory,local:snapshot(w.localStorage)};await a.close();a=await boot(args);w=a.w;
  await a.click('[data-action=teacher-start]');
  assert.equal(w.document.querySelectorAll('[name=new-level]:checked').length,6);a.input('#teacher-new-count','6');
  await a.submit('#teacher-source-form');let d=w.testStore.read();
  assert.ok(d.session.levels.length>1);assert.equal(d.settings.teacher.scope,'ko');
  a.input('#answer','wrong');await a.submit('#answer-form');d=w.testStore.read();
  const id=d.session.cards[0].id;assert.ok(d.items[id].learningStartedAt);
  await a.click('[data-action=pause]');await a.click('[data-action=finish]');await a.click('[data-page=today]');
  assert.equal(w.PersonalTeacher.plan([],w.testStore.read()).newToday,1);
  assert.equal(w.document.querySelector('[data-teacher-kind]').dataset.teacherKind,'new');
  assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('teacher source cancellation and goal settings survive reload without recording exposure or rotation',async()=>{
 let a=await boot();try{
  const before=JSON.stringify(a.w.testStore.read().items);
  const prefs=JSON.stringify(a.w.testStore.read().settings);
  await a.click('[data-action=teacher-start]');await a.click('[data-new-language=en]');
  await a.click('[data-new-language=ko]');assert.equal(a.w.document.querySelector('#teacher-source-start').disabled,true);
  await a.click('[data-action=close-dialog]');assert.equal(JSON.stringify(a.w.testStore.read().settings),prefs);assert.equal(JSON.stringify(a.w.testStore.read().items),before);
  await a.click('[data-page=settings]');
  a.input('#teacher-count','12');a.input('#teacher-new-goal','0');a.w.document.querySelector('#teacher-scope').value='en';
  await a.click('[data-action=save-teacher]');
  const args={factory:a.factory,local:snapshot(a.w.localStorage)};await a.close();a=await boot(args);
  const cfg=a.w.testStore.read().settings.teacher;assert.equal(cfg.count,12);assert.equal(cfg.newGoal,0);assert.equal(cfg.scope,'en');
  assert.equal(cfg.deferredDay,null);assert.equal(JSON.stringify(a.w.testStore.read().items),before);
  assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});


test('teacher language parents track partial selections and selected sources survive start, backup and reload',async()=>{
 let a=await boot();try{
  await a.click('[data-action=teacher-start]');const w=a.w,doc=w.document;
  await a.click('[name=new-level][value=english_b2]');assert.equal(doc.querySelector('[data-new-language=en]').indeterminate,true);
  await a.click('[data-new-language=en]');assert.equal(doc.querySelector('[data-new-language=en]').indeterminate,false);assert.equal(doc.querySelectorAll('[name=new-level]:checked').length,6);
  await a.click('[data-new-language=ko]');await a.click('[name=new-level][value=english_b1]');await a.click('[name=new-level][value=english_b2]');
  a.input('#teacher-new-count','7');await a.submit('#teacher-source-form');
  let d=w.testStore.read();assert.equal(d.session.cards.length,7);assert.ok(d.session.cards.every(c=>['english_a1','english_a2'].includes(c.levelId)));
  assert.deepEqual(Array.from(d.settings.teacher.newChoice.levels),['english_a1','english_a2']);
  assert.equal(d.settings.teacher.allocation.en,1);const prefs=JSON.stringify(d.settings.teacher);
  const restored=w.FiveStageStore.preview(w.testStore.backup());assert.equal(JSON.stringify(restored.settings.teacher),prefs);
  const args={factory:a.factory,local:snapshot(w.localStorage),hash:'#study'};await a.close();a=await boot(args);
  assert.equal(JSON.stringify(a.w.testStore.read().settings.teacher),prefs);
  assert.equal(a.w.document.querySelector('#teacher-source-form'),null);assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('single-level shortages show real totals without borrowing other levels or mutating before confirmation',async()=>{
 let a=await boot();try{
  let w=a.w;const level='english_b2',list=w.VisualEngine.getCards(level,w[w.VocabularyCatalog.levels[level]],w.visualImageMap,w.sentenceExerciseMap);
  w.testStore.transact(d=>{
   d.settings.autoAudio=false;d.settings.teacher={...w.PersonalTeacher.defaults(),count:10};
   for(const c of list.slice(1))d.items[c.id]={...w.FiveStageScheduler.blank(),box:1,nextReview:'2099-01-01'};
  });
  const args={factory:a.factory,local:snapshot(w.localStorage)};await a.close();a=await boot(args);w=a.w;
  const before=JSON.stringify(w.testStore.read().items);
  await a.click('[data-action=teacher-start]');
  for(const el of w.document.querySelectorAll('[name=new-level]'))el.checked=el.value===level;
  w.document.querySelector('[name=new-level]').dispatchEvent(new w.Event('change',{bubbles:true}));
  assert.match(w.document.querySelector('#teacher-source-note').textContent,/พร้อมเรียนเพียง 1 คำ/);
  assert.equal(w.document.querySelector('#teacher-source-start').textContent,'เริ่มเรียน 1 คำ');assert.equal(JSON.stringify(w.testStore.read().items),before);
  await a.submit('#teacher-source-form');const d=w.testStore.read();assert.equal(d.session.cards.length,1);assert.equal(d.session.cards[0].levelId,level);
  assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});


test('language preference survives reload, drives preview and starts a 70/30 round without preview exposure',async()=>{
 let a=await boot();try{
  await a.click('[data-page=settings]');a.w.document.querySelector('#teacher-korean-share').value='70';await a.click('[data-action=save-teacher]');
  const args={factory:a.factory,local:snapshot(a.w.localStorage)};await a.close();a=await boot(args);
  assert.equal(a.w.testStore.read().settings.teacher.koreanShare,70);
  const before=JSON.stringify(a.w.testStore.read().items);await a.click('[data-action=teacher-start]');a.input('#teacher-new-count','10');
  assert.equal(JSON.stringify(a.w.testStore.read().items),before);
  assert.match(a.w.document.querySelector('#teacher-source-form').textContent,/เกาหลี 70%/);
  await a.submit('#teacher-source-form');
  const cards=a.w.testStore.read().session.cards;assert.equal(cards.filter(c=>c.language==='ko').length,7);assert.equal(cards.filter(c=>c.language==='en').length,3);
  assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('readiness and separate evidence render read-only; summary distinguishes completed activities from repair flags',async()=>{
 let a=await boot();try{
  const w=a.w,S=w.FiveStageScheduler,now=Date.now();
  const c=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap).find(c=>c.exercise.status==='ready');
  w.testStore.transact(d=>{
   d.settings.autoAudio=false;d.settings.autoNext=false;
   d.items[c.id]={...S.blank(),box:2,nextReview:S.date(now),contextDue:S.date(now),lastExposure:now,contextExposure:now,needsWord:true,needsContext:true};
   d.session=w.FiveStageSession.create([c],d.items,{level:'english_a1',mode:'practice',format:'word'},now);
   w.FiveStageSession.complete(d,'correct',c.word,now);w.FiveStageSession.next(d);
  });
  let args={factory:a.factory,local:snapshot(w.localStorage),hash:'#today'};await a.close();a=await boot(args);
  const before=JSON.stringify(a.w.testStore.read().items);
  assert.match(a.w.document.querySelector('#main').textContent,/พร้อมเร็วสุด/);
  await a.click('[data-page=library]');assert.match(a.w.document.querySelector('#main').textContent,/พร้อมประเมิน/);
  assert.equal(JSON.stringify(a.w.testStore.read().items),before);
  await a.click('[data-page=progress]');assert.match(a.w.document.querySelector('#main').textContent,/ผลฝึกแยกประเภท/);
  assert.equal(JSON.stringify(a.w.testStore.read().items),before);
  args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#summary'};await a.close();a=await boot(args);
  const status=a.w.document.querySelector('[data-summary-status]').textContent;
  assert.ok(status.includes('ทำกิจกรรมครบ 1/1 คำ'));assert.match(status,/คำศัพท์ยังต้องฝึก 1 คำ/);assert.match(status,/ประโยคยังต้องฝึก 1 ประโยค/);
  assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});


test('legacy speaking queue remains available beside new selector and resumes without migration loss',async()=>{
 let a=await boot();try{
  const w=a.w,c=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap)[0];
  w.testStore.transact(d=>{d.items[c.id]={...w.FiveStageScheduler.blank(),box:2,nextReview:'2099-01-01'};d.speaking ||= w.FiveStageSpeaking.defaults();w.FiveStageSpeaking.sync(d.speaking,[c]);w.FiveStageSpeaking.begin(d.speaking,[c],'lesson','english_a1','word');});
  const saved=JSON.stringify(w.testStore.read().speaking.session),args={factory:a.factory,local:snapshot(w.localStorage),hash:'#speaking'};await a.close();a=await boot(args);
  assert.equal(JSON.stringify(a.w.testStore.read().speaking.session),saved);await a.click('[data-practice=legacy]');assert.ok(a.w.document.querySelector('[data-speaking=record]'));
  await a.click('[data-speaking=skip]');assert.equal(a.w.testStore.read().speaking.session.cursor,1);assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('colored repair rounds resume from IndexedDB through green, yellow, red and black',async()=>{
 let a=await boot();try{
  const w=a.w,built=w.VocabularyCatalog.build(w),cards=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],built.images,built.exercises).filter(c=>c.exercise.status==='ready').slice(0,4);
  w.testStore.transact(d=>{d.settings.autoAudio=false;d.settings.autoNext=false;d.session=w.FiveStageSession.create(cards,d.items,{level:'english_a1',mode:'new'},Date.now());});
  const restored=new Set();let turns=0;
  while(a.w.testStore.read().session.phase!=='summary'){
   assert.ok(turns++<150);const before=a.w.testStore.read().session;
   const color=before.batches.phase;
   if(color!=='review'&&!restored.has(color)){
    restored.add(color);const current=before.tasks[before.cursor];
    const previousItems=JSON.parse(JSON.stringify(a.w.testStore.read().items));
    const durable=(value)=>JSON.stringify(value,(key,v)=>['lastExposure','contextExposure'].includes(key)?undefined:v);
    const expected=durable({events:before.events,batches:before.batches,items:previousItems,id:current.id});
    const args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#study'};await a.close();a=await boot(args);
    const loaded=a.w.testStore.read(),s=loaded.session;
    assert.equal(durable({events:s.events,batches:s.batches,items:loaded.items,id:s.tasks[s.cursor].id}),expected);
    // Showing the Stage 1/4 answer again is a real exposure, not a lost-history change.
    for(const [id,item] of Object.entries(previousItems))for(const field of ['lastExposure','contextExposure'])assert.ok(loaded.items[id][field]>=item[field]);
    assert.ok(a.w.document.querySelector('[role=progressbar]'));
   }
   a.w.testStore.transact(d=>{
    const t=d.session.tasks[d.session.cursor],i=cards.findIndex(c=>c.id===t.cardId);
    const status=t.stage===3&&i>0&&t.attempt<2?'incorrect':t.stage===5&&t.attempt===0?'incorrect':[1,4].includes(t.stage)?'learned':t.stage===2?'known':'correct';
    a.w.FiveStageSession.complete(d,status,'answer',Date.now());a.w.FiveStageSession.next(d);
   });
  }
  assert.deepEqual([...restored],['green','yellow','red','black']);assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('run badges distinguish levels without changing study state or speaking the level',async()=>{
 const spoken=[],a=await boot({hash:'#library',spoken});try{
  const w=a.w,doc=w.document;
  const id='english_a2|'+encodeURIComponent('run (A2)');
  w.testStore.transact(d=>{d.items[id]={...w.FiveStageScheduler.blank(),box:3,nextReview:'2099-01-01'};});
  const before=JSON.stringify(w.testStore.read().items[id]);
  a.input('#search','run');
  const card=(level)=>'[data-action=detail][data-id="english_'+level+'|'+encodeURIComponent('run ('+level.toUpperCase()+')')+'"]';
  assert.equal(doc.querySelector(card('a1')+' .word-name').textContent,'run (A1)');
  await a.click(card('a1'));
  assert.ok(doc.querySelector('dialog img').getAttribute('src').endsWith('/0377.webp'));
  await a.click('[data-action=close-dialog]');
  doc.querySelector('#level').value='english_a2';
  doc.querySelector('#level').dispatchEvent(new w.Event('change',{bubbles:true}));
  a.input('#search','run');
  assert.equal(doc.querySelector(card('a2')+' .word-name').textContent,'run (A2)');
  await a.click(card('a2'));
  assert.match(doc.querySelector('dialog').textContent,/We went for a run before breakfast\./);
  assert.ok(doc.querySelector('dialog img').getAttribute('src').endsWith('/0377.webp'));
  await a.click('[data-action=detail-speak]');
  assert.equal(spoken.at(-1).text,'run');
  assert.equal(JSON.stringify(w.testStore.read().items[id]),before);
  assert.deepEqual(a.errors,[]);
 }finally{await a.close();}
});

test('Local save queues edits without dictionary exposure and exports self-contained Markdown',async()=>{
  const a=await boot();
  try{
    const w=a.w,id='english_a1|bank%20(A1)';
    let blob,filename;
    w.Blob=Blob;
    w.URL.createObjectURL=b=>{blob=b;return 'blob:test';};
    w.URL.revokeObjectURL=()=>{};
    const clickAnchor=w.HTMLAnchorElement.prototype.click;
    w.HTMLAnchorElement.prototype.click=function(){if(this.download) filename=this.download;else clickAnchor.call(this);};
    const openEditor=async()=>{
      await a.click('[data-page=library]');a.input('#search','bank (A1)');
      await a.click('[data-action=detail]');await a.click('[data-action=edit]');
    };
    const openTasks=async()=>{
      await a.click('[data-page=settings]');await a.click('[data-action=pending]');
    };
    const before=w.testStore.read().items[id];
    await openEditor();
    assert.equal(w.document.querySelector('[name=reviewTopic],[name=reviewNote],[data-action=queue-review]'),null);
    a.input('[name=meaning]','ธนาคารเดิม');await a.submit('#edit-form');
    const state=w.testStore.read();
    assert.deepEqual(state.items[id],before);
    assert.equal(state.pending[id].type,'edit');
    await openTasks();await a.click('[data-action=export-level]');
    assert.match(filename,/^AI-Vocab-Task-ENGLISH_A1-.*\.md$/);
    const md=await blob.text();
    assert.match(md,/A-Z.*가나다/);
    assert.match(md,/แก้ word ในแถวเดิม.*ไม่ต้องรออนุมัติ/);
    assert.match(md,/build-service-worker.cjs --check/);assert.doesNotMatch(md,/AGENTS\.md/);
    const task=JSON.parse(md.split('~~~json')[1].split('~~~')[0]);
    assert.equal(task.current.meaning,'ธนาคารเดิม');assert.doesNotMatch(md,/requests|reviewNote|รอ AI ตรวจ/);
    assert.equal(task.source.word,task.current.word);assert.equal(task.id,id);
    await a.click('[data-action=close-dialog]');await openEditor();
    assert.equal(w.document.querySelector('[name=meaning]').value,'ธนาคารเดิม');
    a.input('[name=meaning]','ธนาคารทดสอบ');await a.submit('#edit-form');
    await openTasks();await a.click('[data-action=clear-exported]');await a.click('[data-action=confirm]');
    assert.equal(w.testStore.read().pending[id].type,'edit');
    const checkSettings=count=>{
      assert.equal(w.document.querySelector('#dialog').open,false);
      assert.equal(w.location.hash,'#settings');
      assert.equal(w.document.querySelector('main [data-action=pending] span').textContent,String(count));
    };
    checkSettings(1);
    await a.click('main [data-action=pending]');
    await a.click('[data-action=export-all]');
    assert.match(filename,/Task-ALL-.*\.md$/);assert.match(await blob.text(),/ธนาคารทดสอบ/);
    await a.click('[data-action=clear-exported]');await a.click('[data-action=confirm]');
    checkSettings(0);
    assert.equal(w.testStore.read().edits[id].meaning,'ธนาคารทดสอบ');
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});

test('restore keeps same-level English history visible after level labels are added',async()=>{
  const a=await boot({hash:'#settings'});
  try {
    const w=a.w, file=w.document.querySelector('#restore-file'), backup=w.testStore.backup();
    const id='english_b1|coach';
    backup.data.items[id]={...w.FiveStageScheduler.blank(),box:3,nextReview:'2026-12-20'};
    Object.defineProperty(file,'files',{value:[{size:1000,text:async()=>JSON.stringify(backup)}]});
    file.dispatchEvent(new w.Event('change'));
    await new Promise(resolve=>setTimeout(resolve,10));
    await a.click('[data-action=confirm-restore]');
    await a.click('[data-page=progress]');
    assert.match(w.document.querySelector('.teacher-progress strong').textContent,/^1 /);
    assert.equal(w.testStore.read().items[id].box,3);
    assert.deepEqual(a.errors,[]);
  } finally {await a.close();}
});

test('TOPIK export keeps sentense and implicit WebP when only Thai translations change',async()=>{
  const a=await boot();
  try{
    const w=a.w;
    let blob;
    w.Blob=Blob;
    w.URL.createObjectURL=b=>{blob=b;return 'blob:test';};
    w.URL.revokeObjectURL=()=>{};
    const click=w.HTMLAnchorElement.prototype.click;
    w.HTMLAnchorElement.prototype.click=function(){if(!this.download) click.call(this);};
    await a.click('[data-page=library]');
    const level=w.document.querySelector('#level');
    level.value='topik1';level.dispatchEvent(new w.Event('change',{bubbles:true}));
    a.input('#search','가게');
    await a.click('[data-action=detail]');await a.click('[data-action=edit]');
    assert.equal(w.document.querySelector('[name=word]').value,'가게');
    a.input('[name=meaning]','ร้านค้า 000');a.input('[name=translate]','ฉันซื้อนมที่ร้านค้า 555');
    await a.submit('#edit-form');
    await a.click('[data-page=settings]');await a.click('[data-action=pending]');await a.click('[data-action=export-all]');
    const task=JSON.parse((await blob.text()).split('~~~json')[1].split('~~~')[0]);
    assert.equal(task.source.imageId,'0001');
    assert.ok(task.source.sentense);
    assert.deepEqual(task.current,{...task.before,meaning:'ร้านค้า 000',translate:'ฉันซื้อนมที่ร้านค้า 555'});
    const saved=w.testStore.read().edits[task.id];
    assert.equal(saved.sentense,task.source.sentense);
    assert.equal(saved.imageExtension,undefined);
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});

test('custom word keeps one card and its SRS after publication, edit and undo',async()=>{
  let a=await boot({hash:'#settings'});
  try {
    await a.click('[data-action=add]');
    a.input('[name=word]','qa-stable');a.input('[name=meaning]','first');
    await a.submit('#edit-form');
    const id=Object.keys(a.w.testStore.read().pending)[0];
    await a.click('[data-page=library]');a.input('#search','qa-stable');
    assert.equal(a.w.document.querySelector('[data-action=detail]').dataset.id,id);
    const list=async()=>{await a.click('[data-page=settings]');await a.click('[data-action=pending]');await a.click('[data-action=pending-details]');};
    await list();await a.click('#pending-list [data-action=edit]');
    a.input('[name=word]','qa-stable-fixed');
    a.input('[name=meaning]','final');await a.submit('#edit-form');
    assert.equal(a.w.testStore.read().edits[id].word,'qa-stable-fixed');
    assert.equal(a.w.testStore.read().pending[id].type,'add');
    const publish={...a.w.testStore.read().edits[id],learningId:id,sentence:'A qa-stable example.'};
    a.w.testStore.transact(d=>{
      d.items[id]={...a.w.FiveStageScheduler.blank(),box:4,nextReview:'2027-01-12',history:[{at:200,id:'old',status:'correct',skill:'word'}]};
      delete d.pending[id];
    });
    const prior=JSON.stringify(a.w.testStore.read().items[id]),factory=a.factory;
    await a.close();
    a=await boot({factory,publish,hash:'#library'});
    a.input('#search','qa-stable');
    const matches=a.w.document.querySelectorAll('[data-action=detail]');
    assert.equal(matches.length,1);assert.equal(matches[0].dataset.id,id);
    assert.equal(a.w.testStore.read().edits[id],undefined);
    await a.click('[data-action=detail]');await a.click('[data-action=edit]');
    assert.equal(a.w.document.querySelector('#editor-undo'),null);
    a.input('[name=meaning]','changed');await a.submit('#edit-form');
    assert.equal(a.w.testStore.read().pending[id].type,'edit');
    await list();await a.click('#pending-list [data-action=undo-word]');
    await a.click('.decision button:last-child');
    const d=a.w.FiveStageStore.preview(a.w.testStore.backup());
    assert.equal(d.pending[id],undefined);assert.equal(d.edits[id],undefined);
    assert.equal(JSON.stringify(d.items[id]),prior);assert.deepEqual(a.errors,[]);
  } finally {await a.close();}
});

test('remove a custom word from active lesson without losing other progress',async()=>{
  const a=await boot();
  try {
    const w=a.w,d=w.testStore.read(),id='english_a1|custom-QA';
    const cards=w.VisualEngine.getCards('english_a1',w[w.VocabularyCatalog.levels.english_a1],w.visualImageMap,w.sentenceExerciseMap).slice(0,3);
    cards[0].id=id;
    d.session=w.FiveStageSession.create(cards,d.items,{level:'english_a1',mode:'new'},Date.now());
    const others=d.session.tasks.filter(t=>t.cardId!==id).map(t=>t.id);
    for(const c of cards)d.items[c.id]={...w.FiveStageScheduler.blank(),box:1,nextReview:'2026-12-20'};
    d.speaking=w.FiveStageSpeaking.defaults();
    d.speaking.combined=w.SpeakingPractice.defaults();
    d.speaking.combined.attempts[id]=55;
    d.speaking.combined.visits.word[id]='qa';
    w.FiveStageSession.removeCard(d,id);
    w.FiveStageStore.validate(d);
    assert.deepEqual(d.session.tasks.map(t=>t.id),others);
    assert.equal(JSON.stringify(d).includes(id),false);
    assert.equal(d.items[cards[1].id].box,1);
    for (const c of cards.slice(1))w.FiveStageSession.removeCard(d,c.id);
    assert.equal(d.session,null);
  } finally {await a.close();}
});
