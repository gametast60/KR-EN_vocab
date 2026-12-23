// Run with Playwright on NODE_PATH, or a local install. No product dependencies.
const {chromium}=require('playwright'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {createServer}=require('../tools/serve.cjs');
const output=process.env.FIVE_STAGE_TEST_OUTPUT||path.join(require('node:os').tmpdir(),'five-stage-mobile-qa');
fs.mkdirSync(output,{recursive:true});
(async()=>{
 const server=createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;try{
  browser=await chromium.launch({headless:true,channel:process.env.BROWSER_CHANNEL||'msedge'});
  const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:1,serviceWorkers:'block'});
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const url=`http://127.0.0.1:${server.address().port}`;
  await require('./browser-storage.cjs')(page);
  await page.goto(url);await page.getByRole('heading',{name:'The Personal teacher'}).waitFor();
  await page.screenshot({path:path.join(output,'today-mobile.png'),fullPage:true});
  const overview=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'}),hp=await overview.newPage();
  hp.on('pageerror',e=>errors.push(e.message));await require('./browser-storage.cjs')(hp);
  await hp.goto(url);await hp.locator('.teacher-manual > summary').click();await hp.locator('#home-level').waitFor();
  await hp.evaluate(async()=>{
    const d=await testReadState(),S=FiveStageScheduler;
    for(const [level,date] of [['topik1','2000-01-01'],['topik2','2001-01-01'],['english_a1','2002-01-01'],['english_a2',S.addDays(Date.now(),1)]]){
      const card=VisualEngine.getCards(level,window[VocabularyCatalog.levels[level]],window.visualImageMap,window.sentenceExerciseMap)[0];
      d.items[card.id]={...S.blank(),box:1,nextReview:date};
    }
    await FiveStageDatabase.recover(d,localStorage);
  });
  await hp.reload();await hp.locator('.teacher-manual > summary').click();await hp.locator('[data-review-total]').waitFor();
  assert.equal(await hp.locator('[data-review-total]').innerText(),'3');
  for(const width of [320,390,768,1280]){
    await hp.setViewportSize({width,height:844});
    assert.ok(await hp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),`all-level home overflows at ${width}`);
  }
  await hp.setViewportSize({width:390,height:844});await hp.screenshot({path:path.join(output,'all-level-home-mobile.png'),fullPage:true});
  await hp.locator('[data-action=review-level][data-level=topik2]').click();
  assert.match(await hp.locator('#dialog-body').innerText(),/TOPIK 2/);await overview.close();
  // Personal teacher: multi-level review selection, saved queue/draft, then new sources.
  const guided=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,serviceWorkers:'block'}),gp=await guided.newPage();
  gp.on('pageerror',e=>errors.push(e.message));await require('./browser-storage.cjs')(gp);await gp.goto(url);await gp.locator('.teacher-card').waitFor();
  await gp.evaluate(async()=>{
    const d=await testReadState(),S=FiveStageScheduler;d.settings.autoAudio=false;d.settings.autoNext=false;
    d.settings.teacher={...PersonalTeacher.defaults(),newGoal:2,count:6};
    for(const level of ['topik1','english_a1']){
      const c=VisualEngine.getCards(level,window[VocabularyCatalog.levels[level]],window.visualImageMap,window.sentenceExerciseMap).find(card=>card.file);
      d.items[c.id]={...S.blank(),box:2,nextReview:S.date(Date.now())};
    }
    await FiveStageDatabase.recover(d,localStorage);
  });
  await gp.reload();await gp.locator('[data-teacher-kind=due]').waitFor();
  assert.equal(await gp.locator('.teacher-card button.primary').count(),1);
  for(const width of [320,390,768]){
    await gp.setViewportSize({width,height:844});
    assert.ok(await gp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Teacher fits '+width);
    await gp.screenshot({path:path.join(output,'personal-teacher-'+width+'.png'),fullPage:true});
  }
  await gp.setViewportSize({width:390,height:844});await gp.locator('[data-action=teacher-review-only]').click();await gp.locator('#teacher-source-form').waitFor();
  assert.equal(await gp.locator('[name=new-level]:checked').count(),2);
  assert.equal(await gp.locator('[name=new-level][value=english_b2]').isDisabled(),true);
  for(const width of [320,390,768]){
    await gp.setViewportSize({width,height:844});
    assert.ok(await gp.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Source dialog fits '+width);
    assert.ok(await gp.locator('#dialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Dialog has no horizontal overflow');
    await gp.screenshot({path:path.join(output,'teacher-source-'+width+'.png'),fullPage:true});
  }
  await gp.setViewportSize({width:390,height:844});
  assert.match(await gp.locator('#teacher-source-note').innerText(),/รอบนี้ทวน 2 คำ/);
  await gp.locator('#teacher-source-start').click();await gp.locator('#answer').waitFor();
  const guidedState=await gp.evaluate(async()=>{const s=(await testReadState()).session;return {id:s.id,mode:s.mode,levels:s.levels,cards:s.cards.map(c=>c.id),tasks:s.tasks};});
  assert.equal(guidedState.mode,'due');assert.equal(guidedState.levels.length,2);
  for(const [width,height] of [[390,844],[320,420],[390,390]]){
    await gp.setViewportSize({width,height});
    await gp.locator('#answer').focus();
    await gp.waitForFunction(()=>Math.abs(parseFloat(document.documentElement.style.getPropertyValue('--study-height'))-visualViewport.height)<1);
    const current=await gp.locator('.study-label').evaluate(el=>{
      const [title,badge,stage]=el.children;
      const img=document.querySelector('.study-card img')?.getBoundingClientRect();
      const meaning=document.querySelector('.study-card .meaning').getBoundingClientRect();
      const answer=document.querySelector('#answer').getBoundingClientRect();
      const rect=badge.getBoundingClientRect();
      return {title:title.textContent,badge:badge.textContent,stage:stage.textContent,background:getComputedStyle(badge).backgroundColor,imgRight:img?.right,meaningLeft:meaning.left,answerBottom:answer.bottom,badgeTop:rect.top,badgeRight:rect.right,overflow:document.documentElement.scrollWidth>innerWidth+1};
    });
    assert.equal(current.title,'พิมพ์คำศัพท์');assert.equal(current.stage,'Stage 3');
    assert.match(current.badge,/^(เกาหลี · TOPIK 1|อังกฤษ · A1)$/);
    assert.equal(current.background,current.badge.startsWith('เกาหลี')?'rgb(228, 95, 105)':'rgb(187, 239, 170)');
    assert.ok(!current.overflow&&current.badgeTop>=0&&current.badgeRight<=width+1&&current.answerBottom<=height+1,JSON.stringify(current));
    if(height<540&&current.imgRight!=null)assert.ok(current.imgRight<=current.meaningLeft,'compact image stays left');
  }
  await gp.setViewportSize({width:390,height:844});assert.equal(guidedState.cards.length,2);
  await gp.locator('#answer').fill('unfinished');await gp.reload();await gp.locator('#answer').waitFor();
  assert.equal(await gp.locator('#answer').inputValue(),'unfinished');
  assert.deepEqual(await gp.evaluate(async()=>{const s=(await testReadState()).session;return {id:s.id,mode:s.mode,levels:s.levels,cards:s.cards.map(c=>c.id),tasks:s.tasks};}),guidedState);
  await gp.locator('[data-action=pause]').click();await gp.locator('[data-action=suspend]').click();await gp.locator('[data-teacher-kind=resume]').waitFor();
  await gp.locator('[data-action=resume]').click();assert.equal(await gp.locator('#answer').inputValue(),'unfinished');
  await gp.locator('[data-action=pause]').click();await gp.locator('[data-action=finish]').click();await gp.goto(url+'/#today');
  await gp.getByRole('button',{name:'เรียนคำใหม่',exact:true}).click();
  assert.equal(await gp.locator('#teacher-source-form').getAttribute('data-mode'),'new');
  assert.match(await gp.locator('#teacher-source-note').innerText(),/คำใหม่พร้อมเรียน/);await guided.close();
  for(const width of [320,360,390,768,1280]){
    await page.setViewportSize({width,height:844});
    for(const tab of ['today','library','progress','settings']){
      await page.goto(url+'/#'+tab);await page.locator('#main h1').waitFor();
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),`${tab} overflows at ${width}`);
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(url+'/#settings');await page.locator('#setting-audio').uncheck();await page.locator('#setting-next').uncheck();await page.getByRole('button',{name:'บันทึกการตั้งค่า',exact:true}).click();
  await page.selectOption('#level','english_a1');
  await page.goto(url+'/#library');await page.locator('#search').fill('bank (A1)');
  await page.locator('[data-action=detail]').first().click();await page.getByRole('button',{name:'แก้ไข',exact:true}).click();
  await page.locator('[name=meaning]').fill('ธนาคาร (ทดสอบ)');await page.getByRole('button',{name:'บันทึกในเครื่อง',exact:true}).click();
  assert.ok((await page.locator('#library-results').innerText()).includes('ธนาคาร (ทดสอบ)'));
  await page.locator('[data-select]').first().check();await page.getByRole('button',{name:'ฝึกคำที่เลือก'}).click();
  await page.locator('[name=format]').selectOption('word');await page.getByRole('button',{name:'เริ่มเรียน',exact:true}).click();await page.locator('#answer').waitFor();
  assert.equal(await page.locator('.study-level-badge--en').innerText(),'อังกฤษ · A1');
  await page.locator('#answer').fill('ban');await page.reload();await page.locator('#answer').waitFor();assert.equal(await page.locator('#answer').inputValue(),'ban');
  await page.locator('#answer').fill('bank');await page.getByRole('button',{name:'ตรวจคำตอบ',exact:true}).click();await page.getByRole('heading',{name:'ถูกต้อง',exact:true}).waitFor();
  assert.equal(await page.evaluate(async()=>(await testReadState()).items['english_a1|bank%20(A1)'].box),0);
  await page.screenshot({path:path.join(output,'answer-mobile.png'),fullPage:true});
  await page.getByRole('button',{name:'คำถัดไป',exact:true}).click();await page.getByRole('heading',{name:'จบรอบนี้แล้ว'}).waitFor();
  // A new custom Korean word, full five-stage repair path, IME, and pause/resume.
  await page.goto(url+'/#library');await page.getByRole('button',{name:'＋ เพิ่มคำ',exact:true}).click();
  await page.locator('[name=level]').selectOption('topik1');await page.locator('[name=word]').fill('테스트단어');await page.locator('[name=meaning]').fill('คำสำหรับทดสอบ');
  await page.locator('#edit-form summary').filter({hasText:'ภาพและประโยค'}).click();await page.locator('[name=sentence]').fill('테스트단어를 씁니다.');await page.locator('[name=translate]').fill('เขียนคำทดสอบ');
  await page.getByRole('button',{name:'ดูตัวอย่างโจทย์',exact:true}).click();assert.ok((await page.locator('#editor-preview').innerText()).includes('เรียงประโยค:'));
  await page.getByRole('button',{name:'บันทึกในเครื่อง',exact:true}).click();await page.selectOption('#level','topik1');await page.locator('#search').fill('테스트단어');
  await page.locator('[data-select]').first().check();await page.getByRole('button',{name:'ฝึกคำที่เลือก'}).click();await page.getByRole('button',{name:'เริ่มเรียน',exact:true}).click();await page.locator('#answer').waitFor();
  assert.equal(await page.locator('.study-level-badge--ko').innerText(),'เกาหลี · TOPIK 1');
  await page.locator('#answer').fill('테스');
  const compositionAllowed=await page.locator('#answer').evaluate(el=>el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,cancelable:true})));
  assert.equal(compositionAllowed,false,'IME composition Enter must cancel native submission');
  assert.equal(await page.locator('#answer').inputValue(),'테스');
  await page.getByRole('button',{name:'พัก',exact:true}).click();await page.getByRole('button',{name:'พักไว้ กลับหน้าวันนี้'}).click();
  await page.getByRole('button',{name:'เรียนต่อจากครั้งก่อน',exact:true}).click();assert.equal(await page.locator('#answer').inputValue(),'테스');
  await page.getByRole('button',{name:'ดูเฉลย',exact:true}).click();await page.getByRole('button',{name:'ฝึกต่อ',exact:true}).click();
  await page.getByRole('heading',{name:'เรียนคำศัพท์',exact:true}).waitFor();await page.getByRole('button',{name:'เรียนต่อ',exact:true}).click();
  for(const revealed of [false,true]){
    if(revealed) await page.getByRole('button',{name:'เปิดความหมาย',exact:true}).click();
    for(const [width,height] of [[320,568],[360,640],[390,844],[667,375]]){
      await page.setViewportSize({width,height});
      await page.waitForFunction(()=>Math.abs(parseFloat(document.documentElement.style.getPropertyValue('--study-height'))-visualViewport.height)<1);
      const boxes=await page.locator('.study-footer button').evaluateAll(buttons=>buttons.map(b=>{const r=b.getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,height:r.height};}));
      assert.equal(boxes.length,2);
      assert.ok(boxes[0].right<=boxes[1].x,'Stage 2 buttons do not overlap');
      for(const b of boxes)assert.ok(b.x>=0&&b.right<=width+1&&b.y>=0&&b.bottom<=height+1&&b.height>=44,`Stage 2 touch controls fit ${width}x${height}: ${JSON.stringify(b)}`);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
      await page.screenshot({path:path.join(output,`stage2-${revealed?'meaning':'word'}-${width}.png`),fullPage:true});
    }
    await page.getByRole('button',{name:'ฟังอีกครั้ง',exact:true}).click();
  }
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'ฝึกต่อ',exact:true}).click();
  await page.locator('#answer').fill('테스트단어');await page.getByRole('button',{name:'ตรวจคำตอบ',exact:true}).click();await page.getByRole('button',{name:'คำถัดไป',exact:true}).click();
  await page.getByRole('heading',{name:'เรียนประโยค',exact:true}).waitFor();await page.getByRole('button',{name:'เรียนต่อ',exact:true}).click();
  await page.locator('[data-action=order-check]').waitFor();
  assert.ok(await page.locator('[data-action=order-check]').isDisabled());
  assert.equal(await page.locator('#nav').isVisible(),false,'study navigation must not cover mobile controls');
  assert.equal(await page.locator('#mode-switch').isVisible(),false,'subject tabs must not consume mobile study space');
  for(const [width,height] of [[320,568],[360,640],[390,844],[667,375]]) {
    await page.setViewportSize({width,height});
    const tile=page.locator('[data-action=order-add][data-token="0"]');
    await tile.scrollIntoViewIfNeeded();
    const bounds=await tile.boundingBox();
    assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=width&&bounds.y>=0&&bounds.y+bounds.height<=height,`sentence tile is reachable at ${width}x${height}`);
    assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.matches('[data-action=order-add][data-token="0"]'),{x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2}),`sentence tile is not obscured at ${width}x${height}`);
    const check=page.locator('[data-action=order-check]');
    await check.scrollIntoViewIfNeeded();
    const checkBounds=await check.boundingBox();
    assert.ok(checkBounds&&checkBounds.x>=0&&checkBounds.x+checkBounds.width<=width&&checkBounds.y>=0&&checkBounds.y+checkBounds.height<=height,`sentence action is reachable at ${width}x${height}`);
    assert.ok(await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.matches('[data-action=order-check]'),{x:checkBounds.x+checkBounds.width/2,y:checkBounds.y+checkBounds.height/2}),`sentence action is not obscured at ${width}x${height}`);
    if(width===320) {
      await tile.click();
      await page.locator('[data-action=order-remove][data-token="0"]').waitFor();
      await page.locator('[data-action=order-remove][data-token="0"]').click();
    }
  }
  await page.setViewportSize({width:390,height:844});
  for(const width of [320,390,768]) {
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  }
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:path.join(output,'sentence-order-mobile.png'),fullPage:true});
  await page.locator('[data-action=order-add][data-token="0"]').click();
  await page.reload();await page.locator('[data-action=order-remove][data-token="0"]').waitFor();
  assert.ok(await page.locator('[data-action=order-check]').isDisabled());
  await page.locator('[data-action=order-add][data-token="1"]').click();
  await page.locator('[data-action=order-check]').click();
  await page.locator('[data-action=inline-open]').click();
  assert.equal(await page.locator('[data-action=inline-next]').isDisabled(),false);assert.equal(await page.locator('[data-action=inline-next]').innerText(),'ถัดไป');assert.equal(await page.locator('[data-action=inline-skip], [data-action=inline-back]').count(),0);
  await page.screenshot({path:path.join(output,'sentence-speaking-mobile.png'),fullPage:true});
  await page.locator('[data-action=inline-next]').click();
  await page.getByRole('heading',{name:'จบรอบนี้แล้ว'}).waitFor();
  assert.equal(await page.locator('.summary-options').first().getAttribute('open'),null);
  assert.equal(await page.locator('.summary-teacher .primary').count(),1);
  assert.ok(await page.locator('.summary-teacher .teacher-reason').isVisible());
  await page.locator('.summary-options > summary').first().click();
  assert.ok(await page.locator('[data-action=replay]').isVisible());
  await page.locator('.summary-options > summary').first().click();
  await page.screenshot({path:path.join(output,'summary-mobile.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  // Real browser: legacy migration, assessed box jumps, reporting, backup/restore, exports and reset.
  const migrated=await browser.newContext({viewport:{width:360,height:780},isMobile:true,hasTouch:true,serviceWorkers:'block'});
  const p=await migrated.newPage();p.on('pageerror',e=>errors.push(e.message));
  await require('./browser-storage.cjs')(p);
  await p.addInitScript(()=>{if(!localStorage.getItem('test-seeded')){localStorage.setItem('test-seeded','yes');localStorage.setItem('topik_srs_english_a1_v1',JSON.stringify({'bank (A1)':{word:'bank (A1)',meaning:'ธนาคาร',box:1,nextReview:'2020-01-01'}}));}});
  await p.goto(url);await p.locator('#main h1').waitFor();
  await p.evaluate(async()=>{const d=await testReadState(),i=d.items['english_a1|bank%20(A1)'];d.settings.level='english_a1';d.settings.autoAudio=false;d.settings.autoNext=false;i.lastExposure=Date.now()-8*86400000;i.lastCold={at:i.lastExposure,correct:true};await FiveStageDatabase.recover(d,localStorage);});
  await p.reload();await p.locator('.teacher-manual > summary').click();await p.locator('.trail-stops [data-action=review-level][data-level=english_a1]').click();await p.locator('#teacher-source-start').click();
  await p.locator('#answer').fill('bank');await p.getByRole('button',{name:'ตรวจคำตอบ',exact:true}).click();
  await p.getByText('กล่อง 1 → 4',{exact:false}).waitFor();await p.reload();await p.getByText('กล่อง 1 → 4',{exact:false}).waitFor();
  assert.equal(await p.evaluate(async()=>(await testReadState()).items['english_a1|bank%20(A1)'].box),4);
  await p.getByRole('button',{name:'เพิ่มเติม',exact:true}).click();
  await p.getByRole('button',{name:'แก้คำ / แจ้งโจทย์ผิด',exact:true}).click();await p.locator('[name=meaning]').fill('ธนาคารที่เก็บเงิน');await p.getByRole('button',{name:'บันทึกในเครื่อง',exact:true}).click();
  await p.getByRole('heading',{name:'ข้อมูลโจทย์เปลี่ยนแล้ว',exact:true}).waitFor();
  assert.equal(await p.evaluate(async()=>(await testReadState()).items['english_a1|bank%20(A1)'].box),1);
  await p.getByRole('button',{name:'ฝึกต่อ',exact:true}).click();await p.goto(url+'/#settings');
  const downloaded=p.waitForEvent('download');await p.getByRole('button',{name:'สำรองข้อมูลทั้งหมด',exact:false}).click();const backup=await downloaded,backupPath=path.join(output,'test-backup.json');await backup.saveAs(backupPath);
  const backupData=JSON.parse(fs.readFileSync(backupPath,'utf8'));assert.equal(backupData.format,'five-stage');
  await p.getByRole('button',{name:'คืนค่าความคืบหน้าทั้งหมด',exact:true}).click();await p.getByRole('button',{name:'ยืนยัน',exact:true}).click();
  assert.equal(await p.evaluate(async()=>Object.keys((await testReadState()).items).length),0);
  await p.goto(url+'/#settings');await p.locator('#restore-file').setInputFiles(backupPath);await p.getByRole('button',{name:'กู้คืนข้อมูล',exact:true}).click();
  assert.equal(await p.evaluate(async()=>(await testReadState()).items['english_a1|bank%20(A1)'].box),1);
  await p.goto(url+'/#settings');await p.getByRole('button',{name:'รายการแก้ไขและส่งออก',exact:false}).click();
  const exported=p.waitForEvent('download');await p.getByRole('button',{name:'ส่งออกทั้งหมด (.md)',exact:true}).click();assert.ok((await exported).suggestedFilename().endsWith('.md'));
  await p.getByRole('button',{name:'ล้างสถานะรายการที่ส่งออกแล้ว',exact:true}).click();await p.getByRole('button',{name:'ยืนยัน',exact:true}).click();
  assert.equal(await p.evaluate(async()=>Object.keys((await testReadState()).pending).length),0);
  await p.getByRole('button',{name:'ปิด',exact:true}).click();await p.getByRole('button',{name:'ซิงก์และตรวจคลังคำศัพท์',exact:false}).click();const readyCount=await p.evaluate(()=>Object.entries(VocabularyCatalog.levels).reduce((n,[level,key])=>n+VisualEngine.getCards(level,window[key],window.visualImageMap,window.sentenceExerciseMap).length,0));await p.getByText('พร้อมเรียน '+readyCount.toLocaleString()+' คำ',{exact:true}).waitFor();
  await p.evaluate(async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open(FiveStageDatabase.NAME);r.onsuccess=()=>resolve(r.result);});await new Promise(resolve=>{const tx=db.transaction('meta','readwrite');tx.objectStore('meta').put({version:999},'state');tx.oncomplete=resolve;});db.close();});await p.reload();await p.getByRole('heading',{name:'เปิดข้อมูลไม่ได้',exact:true}).waitFor();
  await p.locator('#restore-file').setInputFiles(backupPath);await p.getByRole('button',{name:'กู้คืนจากไฟล์นี้',exact:true}).click();await p.getByRole('heading',{name:'ตั้งค่า',exact:true}).waitFor();
  assert.equal(await p.evaluate(async()=>(await testReadState()).items['english_a1|bank%20(A1)'].box),1);
  await migrated.close();
  // Actual service worker shell caching, optional images, and offline navigation.
  const offline=await browser.newContext({viewport:{width:390,height:844}}),op=await offline.newPage();
  op.on('pageerror',e=>errors.push(e.message));await op.goto(url);await op.evaluate(()=>navigator.serviceWorker.ready);await op.reload();
  await op.waitForFunction(()=>!!navigator.serviceWorker.controller);await offline.setOffline(true);await op.reload();await op.getByRole('heading',{name:'The Personal teacher'}).waitFor();
  await op.locator('.teacher-manual > summary').click();await op.selectOption('#home-level','topik2');await op.getByRole('link',{name:'คลังคำศัพท์',exact:false}).click();await op.locator('#search').fill('가');assert.ok(await op.locator('[data-action=detail]').count()>0);
  await offline.close();assert.deepEqual(errors,[]);console.log('Mobile browser workflows, SRS integration, migration, backup/restore, exports and offline passed. Screenshots: '+output);
  await context.close();
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;});
