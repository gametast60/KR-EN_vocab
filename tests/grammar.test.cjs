const test = require('node:test'),
  assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const { catalog, validate } = require('../tools/lint-grammar.cjs'),
  { build } = require('../tools/build-grammar.cjs');
const root = path.resolve(__dirname, '..');
const { lessons, courses } = catalog();
test('retiring the authoring folder requires the complete Korean title sequence', () => {
  const { checkCompletedIndex, sourceTitles } = require('../tools/lint-grammar.cjs');
  for (const group of courses.find((c) => c.key === 'ko').levels) {
    const file = path.join(root, group.source);
    const titles = fs.existsSync(file)
      ? sourceTitles(fs.readFileSync(file, 'utf8'))
      : group.ids.map((id) => lessons.find((l) => l.id === id).title);
    const key = 'ko.' + group.key;
    checkCompletedIndex(key, titles);
    assert.throws(() => checkCompletedIndex(key, titles.slice(1)));
    assert.throws(() => checkCompletedIndex(key, titles.slice().reverse()));
  }
});
test('published grammar follows the source inventories, unique ids and approved first three lessons', () => {
  assert.deepEqual(
    courses
      .find((c) => c.key === 'ko')
      .levels.slice(0, 2)
      .map((g) => g.ids.slice(0, 3).map((id) => lessons.find((x) => x.id === id).title)),
    [
      ['N이다', 'N이/가 아니다', 'N이/가 있다'],
      ['-아/어 보이다', '-(으)ㄴ/는 모양이다', '-(으)ㄹ 텐데'],
    ],
  );
  assert.equal(fs.readFileSync(path.join(root, 'grammar/generated/content.js'), 'utf8'), build());
});
test('reject malformed lesson data, repeated reviews and missing TOPIK II vocabulary', () => {
  for (const change of [
    (l) => l.tasks[2].pop(),
    (l) => (l.tasks[0][0].position = 'middle'),
    (l) => (l.tasks[4][0] = l.tasks[1][1]),
    (l) => (l.tasks[3][0].alternatives = ['bad']),
    (l) => (l.tasks[0][0].distractors[0] = l.tasks[0][0].key),
  ]) {
    const item = structuredClone(lessons[0]);
    change(item);
    assert.throws(() => validate(item, new Set()));
  }
  assert.throws(
    () =>
      validate(
        lessons.find((x) => x.id === 'ko.topik2.001'),
        new Set(),
      ),
    /glossary/,
  );
});
test('reject malformed Lab backups and keep records for lessons not in this build', () => {
  const window = { GrammarContent: { lessons } };
  vm.runInNewContext(fs.readFileSync(path.join(root, 'src/features/grammar/state.js'), 'utf8'), {
    window,
  });
  const S = window.GrammarLabState,
    lab = S.defaults();
  lab.records['en.a1.001'] = { stage: 0, runs: Array.from({ length: 5 }, S.fresh) };
  assert.equal(S.validate(lab), lab);
  lab.records['en.a1.001'].runs[0].cursor = 5;
  assert.throws(() => S.validate(lab));
  lab.records = { 'ko.topik1.001': { stage: 0, runs: Array.from({ length: 5 }, S.fresh) } };
  lab.records['ko.topik1.001'].runs[0].pool = ['<img src=x>'];
  assert.throws(() => S.validate(lab));
});
