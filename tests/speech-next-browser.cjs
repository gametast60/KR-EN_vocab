const {chromium}=require('playwright'),assert=require('node:assert/strict'),{createServer}=require('../tools/serve.cjs');
(async()=>{
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
 for(const shouldRecord of [false,true]){
  const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block',permissions:['microphone']});
  const p=await ctx.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));await require('./browser-storage.cjs')(p);await p.goto(url);await p.locator('.teacher-card').waitFor();
  const id=await p.evaluate(async()=>{
   const d=await testReadState();d.settings.autoAudio=false;d.settings.autoNext=false;const cs=Object.keys(VocabularyCatalog.levels).filter(l=>l.startsWith('english')).flatMap(l=>VisualEngine.getCards(l,window[VocabularyCatalog.levels[l]],window.visualImageMap,window.sentenceExerciseMap));
   const c=cs.find(c=>c.exercise.sentence==='We can discuss the details at a later date.'&&c.exercise.status==='ready')||cs.find(c=>c.exercise.status==='ready');
   d.items[c.id]={...FiveStageScheduler.blank(),box:3,nextReview:'2099-01-01'};d.session=FiveStageSession.create([c],d.items,{level:c.levelId,mode:'practice',format:'sentence'},Date.now());await FiveStageDatabase.recover(d,localStorage);return c.id;
  });
  await p.goto(url+'/#study');await p.reload();await p.locator('.sentence-bank').waitFor();
  const n=await p.locator('[data-action=order-add]').count();for(let i=0;i<n;i++)await p.locator('[data-action=order-add][data-token="'+i+'"]').click();await p.locator('[data-action=order-check]').click();
  const before=await p.evaluate(async id=>(await testReadState()).items[id],id);
  await p.locator('[data-action=inline-open]').click();const next=p.locator('[data-action=inline-next]');
  assert.equal(await next.innerText(),'ถัดไป');assert.equal(await next.isDisabled(),false);assert.equal(await p.locator('#inline-speaking button').count(),4);
  for(const width of [320,390]){await p.setViewportSize({width,height:780});await next.scrollIntoViewIfNeeded();const b=await next.boundingBox();assert.ok(b&&b.x>=0&&b.x+b.width<=width+1&&b.y>=0&&b.y+b.height<=781);}
  if(shouldRecord){await p.locator('[data-action=inline-record]').click();await p.locator('[data-action=inline-stop]').waitFor();assert.equal(await next.isDisabled(),true);await p.waitForTimeout(450);await p.locator('[data-action=inline-stop]').click();await p.waitForFunction(()=>!document.querySelector('[data-action=inline-play]').disabled);assert.equal(await next.isDisabled(),false);assert.equal(await p.locator('#inline-speaking button').count(),4);}
  await next.click();await p.getByRole('heading',{name:'จบรอบนี้แล้ว'}).waitFor();
  assert.equal(await p.evaluate(async id=>(await testReadState()).speaking.records[id].sentenceCount,id),shouldRecord?1:0);
  const after=await p.evaluate(async id=>(await testReadState()).items[id],id);
  for(const key of Object.keys(before).filter(k=>!['lastExposure','contextExposure'].includes(k)))assert.deepEqual(after[key],before[key],key);
  for(const key of ['lastExposure','contextExposure'])assert.ok(shouldRecord?after[key]>=before[key]:after[key]===before[key],key);
  assert.deepEqual(errors,[]);await ctx.close();console.log('Mobile next '+(shouldRecord?'with fake recording':'without recording')+' passed');
 }
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
