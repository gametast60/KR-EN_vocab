// Real service-worker upgrade across the runtime folder move. Uses an isolated
// browser profile and reads the previous release from Git, never user storage.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const baseline = process.env.RUNTIME_BASELINE_REF || '887dc4fb006ec6d268fc6bf8d5b0fe45c526b827';
const historic = new Map();
const old = (file) => {
  if (!historic.has(file))
    historic.set(
      file,
      execFileSync('git', ['show', `${baseline}:${file}`], {
        cwd: root,
        maxBuffer: 16 * 1024 * 1024,
      }),
    );
  return historic.get(file);
};
const oldHtml = old('index.html').toString();
for (const match of oldHtml.matchAll(/(?:src|href)="([^"#]+\.(?:js|css|json|png))"/g))
  old(match[1]);
old('sw.js');
const manifest = JSON.parse(old('manifest.json'));
for (const icon of manifest.icons) old(icon.src);
// Image paths are deliberately retained. Refuse to silently compare different
// picture content when this historical-upgrade test is reused later.
assert.equal(
  execFileSync('git', ['diff', '--name-only', baseline, '--', 'visual/images'], {
    cwd: root,
    encoding: 'utf8',
  }).trim(),
  '',
);

(async () => {
  let serveCurrent = false,
    browser;
  const missing = [];
  const types = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
  };
  const server = http.createServer((req, res) => {
    const requested =
      decodeURIComponent(new URL(req.url, 'http://localhost').pathname).slice(1) || 'index.html';
    const target = path.resolve(root, requested);
    if (!target.startsWith(root + path.sep)) {
      res.writeHead(403);
      return res.end();
    }
    try {
      const body =
        !serveCurrent && historic.has(requested)
          ? historic.get(requested)
          : fs.readFileSync(target);
      res.writeHead(200, {
        'Content-Type': types[path.extname(target)] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(body);
    } catch {
      missing.push(requested);
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    browser = await chromium.launch({
      headless: true,
      channel: process.env.BROWSER_CHANNEL || 'msedge',
    });
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await context.newPage(),
      errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await require('./browser-storage.cjs')(page);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    await page.waitForFunction(
      () => !!navigator.serviceWorker.controller && !!window.FiveStageDatabase,
    );
    assert.equal(await page.locator('script[src="five-stage/app.js"]').count(), 1);
    await page.evaluate(async () => {
      const store = await FiveStageDatabase.open(localStorage);
      store.transact((d) => {
        d.settings.level = 'english_a1';
        d.settings.autoAudio = false;
        d.settings.autoNext = false;
        const built = VocabularyCatalog.build(window);
        const card = VisualEngine.getCards(
          'english_a1',
          window[VocabularyCatalog.levels.english_a1],
          built.images,
          built.exercises,
        ).find((c) => c.word === 'bank (money)');
        d.items[card.id] = {
          ...FiveStageScheduler.blank(),
          box: 3,
          nextReview: '2026-12-10',
          history: [
            { id: 'pre-refactor-event', at: 1700000000000, skill: 'word', status: 'correct' },
          ],
        };
        d.session = FiveStageSession.create(
          [card],
          d.items,
          { level: 'english_a1', mode: 'practice' },
          Date.now(),
        );
        d.session.draft = 'ban';
        d.session.suspended = true;
      });
      await store.flush();
      store.close();
      localStorage.setItem('topik_srs_english_a1_v1', '{"recovery-marker":"keep-original-bytes"}');
    });
    await page.reload();
    await page.getByRole('heading', { name: 'ค่อย ๆ จำได้ มากขึ้นทุกวัน' }).waitFor();
    const before = await page.evaluate(() => testReadState());
    const oldCaches = await page.evaluate(() => caches.keys());
    serveCurrent = true;
    await page.getByRole('link', { name: 'ตั้งค่า', exact: false }).click();
    await page.locator('[data-action=update]').click();
    await page.waitForFunction(() => !!window.VocabularyPages, {}, { timeout: 60000 });
    await page.getByText('อัปเดตเรียบร้อยแล้ว', { exact: true }).waitFor();
    assert.equal(await page.locator('script[src="src/app/app.js"]').count(), 1);
    assert.deepEqual(await page.evaluate(() => testReadState()), before);
    assert.equal(
      await page.evaluate(() => localStorage.getItem('topik_srs_english_a1_v1')),
      '{"recovery-marker":"keep-original-bytes"}',
    );
    const newCaches = await page.evaluate(() => caches.keys());
    assert.ok(newCaches.some((name) => name.startsWith('vocab-') && !oldCaches.includes(name)));
    assert.ok(!newCaches.some((name) => oldCaches.includes(name) && name.startsWith('vocab-')));
    await context.setOffline(true);
    await page.reload();
    await page.getByRole('heading', { name: 'ตั้งค่า', exact: true }).waitFor();
    await page.getByRole('link', { name: 'วันนี้', exact: true }).click();
    await page.getByRole('button', { name: 'เรียนต่อ', exact: true }).click();
    assert.equal(await page.locator('#answer').inputValue(), 'ban');
    assert.deepEqual(errors, []);
    assert.deepEqual(
      missing.filter((file) => file !== 'favicon.ico'),
      [],
    );
    await context.close();
    console.log(
      'Historical PWA upgrade passed: new runtime cached, state/history/recovery bytes preserved, offline draft resumed.',
    );
  } finally {
    await browser?.close();
    await new Promise((resolve) => server.close(resolve));
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
