// A fresh Playwright profile, never the learner's browser or database.
const { chromium } = require('playwright'),
  assert = require('node:assert/strict');
const { createServer } = require('../tools/serve.cjs');
(async () => {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  let browser;
  try {
    browser = await chromium.launch({
      channel: process.env.BROWSER_CHANNEL || 'chrome',
      headless: true,
    });
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
    });
    const page = await ctx.newPage(),
      errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await require('./browser-storage.cjs')(page);
    page.setDefaultTimeout(5000);
    const url = 'http://127.0.0.1:' + server.address().port + '/';
    await page.goto(url + '#grammar-today');
    const host = page.locator('#grammar-lab'),
      tap = (sel) => host.locator(sel).first().tap();
    await host.locator('.rail').waitFor();
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    const switcher = page.locator('#mode-switch');
    assert(await switcher.isVisible());
    await switcher.locator('[data-mode=vocabulary]').tap();
    await page.waitForSelector('[data-mode=vocabulary][aria-current=page]');
    for (const tab of ['library', 'progress', 'settings', 'today']) {
      await page.click('#nav [data-page=' + tab + ']');
      await page.waitForSelector('#nav [data-page=' + tab + '][aria-current=page]');
      assert.equal(await switcher.isVisible(), tab === 'today');
    }
    await switcher.locator('[data-mode=grammar]').tap();
    await host.locator('.rail').waitFor();
    async function checkGuide() {
      assert.equal(await host.getByRole('button', { name: 'Grammar Lab' }).count(), 0);
      const guide = host.getByRole('button', { name: 'วิธีฝึก', exact: true });
      assert.equal(await guide.count(), 1);
      assert((await guide.boundingBox()).height >= 44);
      await guide.tap();
      assert(await host.locator('#guide[open]').isVisible());
      await tap('[data-cmd=close]');
      assert(!(await host.locator('#guide').isVisible()));
    }
    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      for (const tab of ['library', 'progress', 'today']) {
        await page.click('#nav [data-page=' + tab + ']');
        await page.waitForSelector('#nav [data-page=' + tab + '][aria-current=page]');
        await host.locator(tab === 'today' ? '.rail' : '.course-list').waitFor();
        assert.equal(await switcher.isVisible(), tab === 'today');
        assert.equal(await host.locator('[data-cmd=home]').count(), 0);
        if (width === 320) await checkGuide();
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
      }
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await tap('.levels button:last-child');
    await tap('.stop:nth-child(2)');
    await tap('.stage:nth-child(3)');
    const input = host.locator('input');
    await input.waitFor();
    assert(!(await switcher.isVisible()));
    assert.equal(await host.locator('[data-cmd=home]').count(), 1);
    await checkGuide();
    await input.fill('도착한');
    await input.dispatchEvent('keydown', { key: 'Enter', isComposing: true });
    assert.equal(await host.locator('#result').textContent(), '');
    await page.reload();
    await input.waitFor();
    assert.equal(await input.inputValue(), '도착한');
    await input.press('Enter');
    assert.match(await host.locator('#result').innerText(), /ถูกต้อง/);
    await tap('#go');
    await tap('#skip');
    await tap('#reveal');
    await tap('#go');
    await tap('[data-cmd=home]');
    await tap('.levels button:first-child');
    await tap('.stop:nth-child(3)');
    await tap('.stage:nth-child(4)');
    for (const k of [1, 0, 2]) await tap('#t' + k);
    await tap('#go');
    assert.match(await host.locator('#result').innerText(), /ถูกต้อง/);
    await ctx.setOffline(true);
    await page.reload();
    await host.locator('#go').waitFor();
    assert.match(await host.locator('#result').innerText(), /ถูกต้อง/);
    assert.equal(
      await host
        .locator('.stage')
        .first()
        .evaluate((e) => getComputedStyle(e).display),
      'block',
    );
    await ctx.setOffline(false);
    const groups = await page.evaluate(
      () => GrammarContent.courses.find((c) => c.key === 'ko').levels,
    );
    let total = 0;
    for (const group of groups) {
      for (const id of group.ids) {
        for (let stage = 0; stage < 5; stage++) {
          const hash = '#grammar-study/' + id + '/' + stage;
          await page.evaluate((v) => (location.hash = v), hash);
          await host.locator('.active[data-args$=",' + stage + '"]').waitFor();
          total += await page.evaluate(
            ({ id, stage }) => {
              const lab = document.querySelector('#grammar-lab').shadowRoot;
              const qs = (s) => lab.querySelector(s),
                click = (s) => qs(s).click(),
                ok = (v, label) => {
                  if (!v) throw Error(id + ' ' + stage + ' ' + label);
                };
              const tasks = GrammarContent.lessons.find((x) => x.id === id).tasks[stage];
              if (qs('.contents')) {
                qs('.contents button').click();
                qs('[data-cmd=render]').click();
              }
              if (qs('#result')?.textContent) {
                if (qs('#skip').hidden) click('#go');
              }
              for (let j = 0; j < 6 && !qs('.review'); j++) click('#skip');
              click('[data-cmd=restart]');
              if (!stage) click('[data-cmd=render]');
              for (const [i, q] of tasks.entries()) {
                const fit = () =>
                  ok(document.documentElement.scrollWidth <= innerWidth + 1, 'overflow ' + i);
                fit();
                click('.reference>summary');
                fit();
                click('[data-cmd=back]');
                if (q.mode === 'choice') {
                  const opts = [...lab.querySelectorAll('.option')];
                  opts.find((b) => b.lastElementChild.textContent !== q.key).click();
                  click('#go');
                  ok(qs('#result').classList.contains('bad'), 'wrong');
                  opts.find((b) => b.lastElementChild.textContent === q.key).click();
                } else if (q.mode === 'type') {
                  qs('input').value = q.key;
                  qs('input').dispatchEvent(new Event('input', { bubbles: true }));
                } else {
                  click('#t0');
                  click('#t0');
                  click('#t1');
                  click('#clear');
                  q.tokens.forEach((_, k) => click('#t' + k));
                }
                click('#go');
                ok(qs('#result').textContent.includes('ถูกต้อง'), 'answer ' + i);
                fit();
                click('#go');
              }
              ok(qs('.actions + .review'), 'summary');
              ok(document.documentElement.scrollWidth <= innerWidth + 1, 'summary overflow');
              return tasks.length;
            },
            { id, stage },
          );
          await page.waitForFunction(
            () => !JSON.parse(localStorage.getItem(FiveStageDatabase.JOURNAL) || '[]').length,
            null,
            { timeout: 30000 },
          );
        }
        console.log(id, 'OK');
      }
    }
    assert.equal(total, groups.flatMap((g) => g.ids).length * 30);
    await tap('[data-cmd=home]');
    await page.reload();
    await host.locator('.stop.finished').first().waitFor();
    assert.deepEqual(errors, []);
    console.log(total, 'exercises, responsive navigation, IME, resume, offline OK');
  } finally {
    await browser?.close();
    server.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
