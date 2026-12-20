const test = require('node:test'),
  assert = require('node:assert/strict'),
  { JSDOM } = require('jsdom');
test('UI controls respect limits, validate, copy and undo selection', async (t) => {
  const dom = new JSDOM('<body></body>', { runScripts: 'outside-only' });
  const w = dom.window,
    d = w.document;
  t.after(() => w.close());
  w.eval(require('node:fs').readFileSync('src/app/interactions.js', 'utf8'));
  d.body.innerHTML =
    '<input type="number" min="1" max="200" id="setting-count" value="199"><form id="edit-form"><input required name="word"><textarea name="sentence">cat</textarea></form><dialog><button data-action="detail-speak"></button></dialog><div id="library-results"></div>';
  await new Promise((resolve) => setImmediate(resolve));
  const buttons = d.querySelectorAll('.amount-controls button');
  assert.equal(buttons.length, 2);
  buttons[1].click();
  assert.equal(d.querySelector('#setting-count').value, '200');
  assert.ok(buttons[1].disabled);
  buttons[0].click();
  assert.equal(d.querySelector('#setting-count').value, '199');
  d.querySelector('[required]').dispatchEvent(new w.Event('blur'));
  assert.equal(d.querySelector('[required]').getAttribute('aria-invalid'), 'true');
  assert.match(d.querySelector('textarea + small').textContent, /3/);
  let value;
  w.navigator.clipboard = {
    writeText: async (text) => {
      value = text;
    },
  };
  w.VocabMotion.copyButtons('cat', false);
  d.querySelector('dialog button + button').click();
  assert.equal(value, 'cat');
  let restored = false;
  w.VocabMotion.undoSelection(() => {
    restored = true;
  });
  d.querySelector('.selection-toast button').click();
  assert.ok(restored);
});
