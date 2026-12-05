const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

function setup() {
  const dom = new JSDOM('<main></main>', { runScripts: 'outside-only' });
  const w = dom.window;
  for (const file of [
    'features/vocabulary/scheduler',
    'features/vocabulary/personal-teacher',
    'features/vocabulary/session',
    'storage/store',
  ])
    w.eval(fs.readFileSync(path.join(__dirname, '../src', file + '.js'), 'utf8'));
  const T = w.PersonalTeacher,
    S = w.FiveStageScheduler;
  w.VocabularyViewHelpers = { labels: Object.fromEntries(T.levels.map((l) => [l, l])) };
  w.AppHtml = { escape: (s) => s };
  w.eval(fs.readFileSync(path.join(__dirname, '../src/features/vocabulary/teacher-ui.js'), 'utf8'));
  const state = w.FiveStageStore.defaults();
  state.settings.teacher = { ...T.defaults(), count: 10 };
  const cards = T.levels.flatMap((level) =>
    Array.from({ length: level === 'english_a1' ? 3 : 12 }, (_, i) => ({
      id: level + '|' + i,
      levelId: level,
      word: 'word' + i,
      meaning: 'meaning',
      language: level.startsWith('english') ? 'en' : 'ko',
      exercise: { status: 'unavailable' },
    })),
  );
  const reviews = [
    ...cards.filter((c) => c.levelId === 'topik1').slice(0, 3),
    cards.find((c) => c.levelId === 'topik2'),
  ];
  for (const c of reviews) state.items[c.id] = { ...S.blank(), box: 2, nextReview: '2000-01-01' };
  let result;
  const ui = w.PersonalTeacherUI.create({
    read: () => state,
    cards: () => cards,
    showDialog: (_, html) => {
      w.document.querySelector('main').innerHTML = html;
    },
    start: (due, fresh, choice) => {
      result = { due, fresh, choice };
    },
  });
  ui.open('due');
  const el = (selector) => w.document.querySelector(selector);
  const check = (selector, value = true) => {
    el(selector).checked = value;
    ui.refresh();
  };
  const count = (value) => {
    el('#teacher-new-count').value = value;
    ui.refresh();
  };
  return {
    w,
    T,
    S,
    state,
    cards,
    reviews,
    ui,
    el,
    check,
    count,
    result: () => result,
    close: () => w.close(),
  };
}

test('top-up is explicit, read-only, separately scoped and uses the shared allocation with remembered rotation', () => {
  const a = setup();
  try {
    a.state.settings.teacher.allocation = { language: 1, ko: 1, en: 0 };
    const before = JSON.stringify(a.state);
    assert.equal(a.el('#teacher-topup-enabled').checked, false);
    assert.equal(a.el('#teacher-source-start').textContent, 'เริ่มทวน 4 คำ');
    a.check('#teacher-topup-enabled');
    assert.equal(a.el('#teacher-source-start').disabled, true);
    a.ui.submit();
    assert.equal(a.result(), undefined);
    a.check('[name=topup-level][value=topik2]');
    a.check('[name=topup-level][value=english_a1]');
    const preview = a.ui.refresh();
    assert.equal(preview.fresh.length, 6);
    assert.deepEqual(
      Array.from(preview.fresh, (c) => c.levelId),
      ['english_a1', 'topik2', 'english_a1', 'topik2', 'english_a1', 'topik2'],
    );
    assert.equal(new Set(preview.chosen.map((c) => c.id)).size, 10);
    assert.deepEqual(
      Array.from(a.ui.refresh().chosen, (c) => c.id),
      Array.from(preview.chosen, (c) => c.id),
    );
    assert.equal(JSON.stringify(a.state), before);
    a.ui.submit();
    assert.equal(a.result().due.length, 4);
    assert.equal(a.result().fresh.length, 6);
    assert.deepEqual(Array.from(a.result().choice.levels), ['topik2', 'english_a1']);
  } finally {
    a.close();
  }
});

test('shortages, opt-out, filled review rounds and invalid selections never pull unselected words', () => {
  const a = setup();
  try {
    a.check('#teacher-topup-enabled');
    a.check('[name=topup-level][value=english_a1]');
    assert.equal(a.ui.refresh().chosen.length, 7);
    assert.match(a.el('#teacher-source-note').textContent, /เพียง 3 คำ/);
    a.count(2);
    assert.equal(a.el('#teacher-topup').hidden, true);
    assert.equal(a.ui.refresh().fresh.length, 0);
    a.count(10);
    a.check('#teacher-topup-enabled', false);
    assert.equal(a.ui.refresh().chosen.length, 4);
    a.count(0);
    assert.equal(a.el('#teacher-source-start').disabled, true);
    a.count(201);
    assert.equal(a.el('#teacher-source-start').disabled, true);
    a.count(10);
    a.check('[name=new-level][value=topik1]', false);
    a.check('[name=new-level][value=topik2]', false);
    assert.equal(a.el('#teacher-topup').hidden, true);
    assert.equal(a.el('#teacher-source-start').disabled, true);
  } finally {
    a.close();
  }
});

test('exposed words stay excluded and a changed mixed preview requires another confirmation', () => {
  const a = setup();
  try {
    const en = a.cards.filter((c) => c.levelId === 'english_a1');
    a.state.items[en[0].id] = { ...a.S.blank(), lastExposure: Date.now() };
    a.check('#teacher-topup-enabled');
    a.check('[name=topup-level][value=english_a1]');
    assert.equal(a.ui.refresh().fresh.length, 2);
    a.state.items[en[1].id] = { ...a.S.blank(), lastExposure: Date.now() };
    a.ui.submit();
    assert.equal(a.result(), undefined);
    assert.match(a.el('#teacher-source-note').textContent, /ชุดที่พร้อมเรียนเปลี่ยนแล้ว/);
    a.ui.submit();
    assert.equal(a.result().fresh.length, 1);
    assert.equal(a.result().fresh[0].id, en[2].id);
  } finally {
    a.close();
  }
});
