// DOM + IndexedDB integration only: no user browser/profile or actual speech.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {JSDOM,VirtualConsole}=require('jsdom'),{IDBFactory}=require('fake-indexeddb');
const root=path.resolve(__dirname,'..'),html=fs.readFileSync(path.join(root,'index.html'),'utf8');
async function boot({factory=new IDBFactory(),local={},session={},hash='#today'}={}){
  const errors=[],vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(html,{url:'https://test.invalid/'+hash,runScripts:'outside-only',virtualConsole:vc}),w=dom.window;
  w.indexedDB=factory;w.scrollTo=()=>{};w.console.error=e=>errors.push(e.message);
  w.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  w.HTMLDialogElement.prototype.close=function(){this.open=false;w.setTimeout(()=>this.dispatchEvent(new w.Event('close')),0);};
  for(const [k,v] of Object.entries(local))w.localStorage.setItem(k,v);for(const [k,v] of Object.entries(session))w.sessionStorage.setItem(k,v);
  for(const script of w.document.querySelectorAll('script[src]')){
    const file=script.getAttribute('src');
    if(file==='five-stage/app.js'){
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
async function startPractice(a){
  await a.click('[data-page=library]');a.input('#search','bank (money)');
  const checkbox=a.w.document.querySelector('[data-select]');checkbox.checked=true;checkbox.dispatchEvent(new a.w.Event('change',{bubbles:true}));
  await a.click('[data-action=selected-practice]');await a.submit('#setup-form');assert.ok(a.w.document.querySelector('#answer'));
}

for(const id of ['ko.polite.present','ko.eseo.action'])test(id+' workflow resumes reading and guided choices, then checkpoints without hints',async()=>{
  let a=await boot({hash:'#grammar-today'});try{
    await a.click('[data-g-action=learn][data-id="'+id+'"]');
    await a.click('[data-g-action=learn-next]');
    assert.equal(a.w.testStore.read().grammar.items[id].learning.step,1);
    await a.w.testStore.flush();let args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#grammar-today'};await a.close();a=await boot(args);
    await a.click('[data-g-action=learn][data-id="'+id+'"]');
    assert.equal(a.w.testStore.read().grammar.items[id].learning.step,1);
    for(let n=1;n<6;n++)await a.click('[data-g-action=learn-next]');
    assert.ok(a.w.testStore.read().grammar.items[id].learning.readAt);
    assert.equal(a.w.testStore.read().grammar.items[id].passedAt,null);
    const order=JSON.stringify(a.w.testStore.read().grammar.guided.choiceOrder);
    await a.w.testStore.flush();args={factory:a.factory,local:snapshot(a.w.localStorage),hash:'#grammar-today'};await a.close();a=await boot(args);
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
    assert.ok(a.w.document.querySelector('[data-g-action=learn][data-id="'+(id==='ko.polite.present'?'ko.eseo.action':'ko.polite.present')+'"]'));
    assert.deepEqual(a.errors,[]);
  }finally{await a.close();}
});
test('dictionary is read-only; typing does not transact; draft survives reload and pause',async()=>{
  let a=await boot();try{
    const revision=a.w.testStore.read().revision;
    await a.click('[data-page=library]');a.input('#search','bank (money)');await a.click('[data-action=detail]');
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
    await a.click('[data-page=library]');a.input('#search','bank (money)');await a.click('[data-action=detail]');await a.click('[data-action=edit]');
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
