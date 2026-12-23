const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createServer}=require('../tools/serve.cjs');
(async()=>{
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'});
 try {
 for(const [level,which,outcome] of [['topik1','두다','incorrect'],['topik1','두다','correct'],['english_a1','long','incorrect']]){
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
  const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await require('./browser-storage.cjs')(p);
  const url='http://127.0.0.1:'+server.address().port;
  await p.goto(url);await p.locator('.teacher-card').waitFor();
  const card=await p.evaluate(async({level,which})=>{
   const d=await testReadState(),S=FiveStageScheduler;
   d.settings.autoAudio=false;d.settings.autoNext=false;d.settings.level=level;
   const cards=VisualEngine.getCards(level,window[VocabularyCatalog.levels[level]],window.visualImageMap,window.sentenceExerciseMap).filter(c=>c.file);
   const c=which==='long'?cards.sort((a,b)=>b.meaning.length-a.meaning.length)[0]:cards.find(c=>c.word===which);if(!c)throw Error('missing card');
   d.items[c.id]={...S.blank(),box:4,nextReview:'2000-01-01'};
   d.session=FiveStageSession.create([c],d.items,{level,mode:'due',format:'word',levels:[level,'english_b1']},Date.now());
   await FiveStageDatabase.recover(d,localStorage);
   return {id:c.id,word:c.word,displayWord:c.displayWord,meaning:c.meaning};
  },{level,which});
  await p.goto(url+'/#study');await p.reload();await p.locator('#answer').waitFor();
  async function inspect(phase,w,h,requireVisible) {
   await p.setViewportSize({width:w,height:h});
   await p.waitForFunction(()=>Math.abs(parseFloat(document.documentElement.style.getPropertyValue('--study-height'))-visualViewport.height)<1);
   await p.locator('.study-card img').evaluate(img=>img.decode());
   if(which==='long')await p.locator('.study-card .meaning').evaluate(el=>el.textContent='อาหารที่รับประทานเป็นประจำ รวมถึงรูปแบบการกินอาหารและการควบคุมปริมาณอาหารเพื่อสุขภาพ');
   await p.locator('#main').evaluate(el=>el.scrollTop=0);
   const m=await p.evaluate(()=>{
    const card=document.querySelector('.study-card'),meaning=card.querySelector('.meaning'),pic=card.querySelector('img'),main=document.querySelector('#main'),answer=document.querySelector('#answer'),btn=document.querySelector('.study-footer [data-action=next]');
    const r=e=>{const b=e.getBoundingClientRect();return {x:b.x,y:b.y,right:b.right,bottom:b.bottom,width:b.width,height:b.height}};
    return {card:r(card),meaning:r(meaning),pic:r(pic),main:r(main),answer:answer&&r(answer),btn:btn&&r(btn),overflow:getComputedStyle(card).overflowY,scroll:card.scrollHeight-card.clientHeight,outerScroll:main.scrollHeight-main.clientHeight,wide:document.documentElement.scrollWidth>innerWidth+1,report:!!document.querySelector('[data-action=report-answer]')};
   });
   console.log(level,card.word,phase,w,h,'image height',m.pic.height,'page scroll',m.outerScroll);
   assert.equal(m.overflow,'visible');assert.ok(m.scroll<=1&&m.meaning.bottom<=m.card.bottom+1);assert.ok(!m.wide&&!m.report);
   if(requireVisible)assert.ok(m.meaning.y>=0&&m.meaning.bottom<=h+1,JSON.stringify(m));
   if(w===390&&h===844)assert.ok(m.outerScroll<=1,JSON.stringify(m));
   if(level==='topik1'&&phase==='feedback'&&h===640)assert.ok(m.pic.height<210&&m.outerScroll<=1,JSON.stringify(m));
   if(h<540)assert.ok(m.pic.right<=m.meaning.x+1,'image to left');
   if(m.answer&&h>=390)assert.ok(m.answer.bottom<=h+1||m.outerScroll>0);
   if(m.btn&&h>=640)assert.ok(m.btn.bottom<=h+1||m.outerScroll>0);
  }
  for(const [w,h] of [[390,844],[360,640],[320,568],[320,420]])await inspect('question',w,h,h>=568);
  await p.setViewportSize({width:390,height:844});await p.locator('#answer').fill(outcome==='correct'?card.displayWord:'wrong answer');await p.locator('#answer-form button[type=submit]').click();await p.locator('.feedback.'+outcome).waitFor();
  for(const [w,h] of [[390,844],[360,640],[320,568],[320,420]])await inspect('feedback',w,h,h>=568);
  await p.setViewportSize({width:390,height:844});await p.screenshot({path:path.join(require('os').tmpdir(),'vocab-fixed-'+level+'-'+outcome+'.png')});
  assert.equal(await p.evaluate(async id=>(await testReadState()).items[id].history.at(-1).status,card.id),outcome);
  assert.deepEqual(errors,[]);await ctx.close();
 }
 }finally{await browser.close();await new Promise(r=>server.close(r));}
 console.log('Stage 3: 24 layout cases passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
