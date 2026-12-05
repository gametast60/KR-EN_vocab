const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

test('isolated speaking mockup selects levels, handles shortages and exercises ordering without real storage', () => {
  const html = fs.readFileSync(path.join(__dirname, '../output/previews/speaking-sentence-preview.html'), 'utf8');
  const dom = new JSDOM(html, { runScripts: 'dangerously' });
  try {
    const doc = dom.window.document;
    const q = selector => doc.querySelector(selector);
    const click = selector => q(selector).click();
    const change = (selector, value) => {
      q(selector).value = value;
      q(selector).dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    };
    assert.equal(q('[data-start]').disabled, false);
    click('[data-language=ko]'); // Partial selection -> all Korean levels.
    click('[data-language=ko]'); // Then none.
    click('[data-language=en]');
    click('[data-language=en]');
    assert.equal(q('[data-start]').disabled, true);
    click('[data-level=english_b2]');
    change('[data-count]', '20');
    assert.match(q('[data-summary]').textContent, /มีพร้อม 2 คำ/);
    assert.match(q('[data-summary]').textContent, /1 คำไม่มีประโยค/);
    change('[data-kind]', 'repair');
    assert.equal(q('[data-start]').disabled, true);
    click('[data-level=topik1]');
    assert.equal(q('[data-start]').disabled, false);
    change('[data-count]', '0');
    assert.equal(q('[data-start]').disabled, true);
    change('[data-count]', '5');
    click('[data-start]');
    assert.equal(q('[data-screen=confirm]').hidden, false);
    click('[data-demo]');
    click('[data-next]'); // word -> learn
    click('[data-next]'); // learn -> order
    click('[data-check]');
    assert.match(q('[data-feedback]').textContent, /เลือกให้ครบ/);
    for (const n of [1, 2, 0]) click(`[data-tile="${n}"]`);
    click('[data-check]');
    assert.match(q('[data-feedback]').textContent, /ผ่านการฝึก/);
    click('[data-next]');
    click('[data-record]');
    assert.match(q('[data-feedback]').textContent, /จำลอง/);
    click('[data-skip]');
    assert.equal(q('[data-screen=setup]').hidden, false);
    assert.equal(dom.window.FiveStageStore, undefined);
  } finally {
    dom.window.close();
  }
});
