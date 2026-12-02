const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const {createServer}=require('../../tools/serve.cjs');
(async()=>{
 const server=createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));
 let browser;
 try{
  browser=await chromium.launch({headless:true,channel:'msedge'});
  const page=await browser.newPage({viewport:{width:1280,height:1100}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/output/home-designs/index.html`);
  for(let i=0;i<5;i++){
   await page.locator(`[data-design="${i}"]`).click();
   await page.locator('.phone').screenshot({path:path.join(__dirname,`concept-${i+1}.png`)});
   for(const width of [320,390,768,1280]){
    await page.setViewportSize({width,height:1100});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`design ${i+1} overflows at ${width}`);
   }
   await page.locator('[data-course]').first().click();
   await page.locator('#start').click();await page.locator('#complete').click();
   await page.locator('#back').click();await page.locator('#reset').click();
  }
  await page.locator('[data-design="3"]').click();await page.locator('[data-filter="en"]').click();
  assert.equal(await page.locator('.tile[data-course]').count(),1);
  await page.locator('[data-design="0"]').click();
  await page.screenshot({path:path.join(__dirname,'gallery.png'),fullPage:true});
  assert.deepEqual(errors,[]);console.log('Five concepts: review flows, language filter and widths 320 / 390 / 768 / 1280 passed.');
 }finally{await browser?.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
