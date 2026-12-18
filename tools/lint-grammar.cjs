const fs = require('node:fs'),
  path = require('node:path'),
  vm = require('node:vm');
const assert = require('node:assert/strict');
const text = (x) => typeof x === 'string' && x.trim().length > 0;
const modes = [
  'choice',
  'choice',
  'type',
  'order',
  ['choice', 'type', 'order', 'choice', 'type', 'order'],
];
function validate(L, bank) {
  const check = (test, field) => assert.ok(test, L.id + ' ' + field);
  check([L.title, L.meaning, L.rule].every(text), 'title, meaning, rule');
  check(!/[<>]/.test(JSON.stringify(L)), 'Only plain text is allowed');
  const intermediate = L.id.startsWith('ko.topik2.');
  function glossary(sentence, note) {
    if (!intermediate) return;
    check(
      text(note) &&
        note.split('/').some((pair) => {
          const [word, th] = pair.trim().split(' · ');
          if (!word || !th || !/[ก-๙]/.test(th)) return false;
          const stem = word.replace(/하다$/, '');
          return !!stem && (bank.has(word) || bank.has(stem)) && sentence.includes(stem);
        }),
      'TOPIK II glossary: ' + sentence,
    );
  }
  for (const [name, n] of Object.entries({ forms: 6, examples: 7, scenes: 2, dialog: 4, tasks: 5 }))
    check(L[name].length === n, name);
  check(L.steps.length >= 2 && L.notes.length >= 2 && L.scenes.every(text), 'sections');
  for (const row of [...L.steps, ...L.notes, ...L.forms, ...L.examples, ...L.dialog]) {
    check(Array.isArray(row) && text(row[0]) && text(row[1]), 'lesson row');
  }
  for (const [ko, , note] of [...L.examples, ...L.dialog]) glossary(ko, note);
  for (const [, desc, note] of [...L.steps, ...L.notes])
    for (const sentence of desc.match(/[가-힣][가-힣 ,]*[.?!]/g) || []) glossary(sentence, note);
  const seen = new Set();
  for (const [s, stage] of L.tasks.entries()) {
    check(stage.length === 6, 'Stage ' + (s + 1));
    for (const [i, q] of stage.entries()) {
      const where = 'Stage ' + (s + 1) + ' #' + (i + 1);
      check(
        q.mode === (s === 4 ? modes[s][i] : modes[s]) &&
          [q.context, q.key, q.why].every(text) &&
          [0, 1, 2, 3].includes(q.topic),
        where,
      );
      if (s === 0 || s === 3)
        check(
          q.position === (L.onlyPosition || (i < 3 ? 'end' : 'middle')) &&
            ['middle', 'end'].includes(q.position),
          where + ' position',
        );
      check(
        typeof q.frame === 'string' && (!q.frame || q.frame.split('___').length === 2),
        where + ' frame',
      );
      if (q.mode === 'type') check(q.frame && text(q.note), where + ' short input');
      if (q.mode === 'choice')
        check(
          q.distractors.length === 2 &&
            q.distractors.every(text) &&
            new Set([q.key, ...q.distractors]).size === 3,
          where + ' choice',
        );
      if (q.alternatives)
        check(Array.isArray(q.alternatives) && q.alternatives.every(text), where + ' alternatives');
      if (q.mode === 'order') {
        check(
          !q.frame && q.tokens.length >= 2 && q.tokens.every(text) && q.tokens.join(' ') === q.key,
          where + ' order',
        );
        const fits = (parts, target) =>
          !parts.length
            ? !target
            : parts.some(
                (v, k) =>
                  (target === v || target.startsWith(v + ' ')) &&
                  fits(
                    parts.filter((_, j) => j !== k),
                    target.slice(v.length).trimStart(),
                  ),
              );
        for (const alt of q.alternatives || [])
          check(fits(q.tokens, alt), where + ' alternative ' + alt);
      }
      const sentence = q.frame ? q.frame.replace('___', q.key) : q.key;
      glossary(sentence, q.note);
      if (s === 4) check(!seen.has(sentence), where + ' repeated review');
      seen.add(sentence);
    }
  }
}
function sourceTitles(source) {
  return [...source.matchAll(/^\d+\.\s+\*\*(.+?)\*\*/gm)].map((m) => m[1]);
}
// Once the authoring folder is retired, only accept the complete original
// sequence of published Korean titles. A partial catalog still needs its source.
const completedIndexes = {
  'ko.topik1': 'eb7298e19282821ef6a290e210b2fe6ceb5c07bd814d4dd2fc7fc3ba0b13d82e',
  'ko.topik2': '358ae479971736ffbf2d1fbb3f746ba8f009f40ecd2b999c8009c23b5fb3e3d0',
};
function checkCompletedIndex(key, titles) {
  const digest = require('node:crypto')
    .createHash('sha256')
    .update(JSON.stringify(titles))
    .digest('hex');
  assert.equal(digest, completedIndexes[key], key + ' ยังไม่ครบตามสารบัญ กรุณาคืนโฟลเดอร์ไวยากรณ์1-4');
}
function catalog(root = path.resolve(__dirname, '..')) {
  const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const { courses, version } = JSON.parse(read('grammar/manifest.json'));
  const context = { window: {} };
  vm.runInNewContext(read('flashcard2.js'), context);
  const bank = new Set(context.window.flashVocabData2.map((x) => x.word));
  const lessons = [],
    ids = new Set();
  assert.equal(version, 2);
  assert.ok(courses.length && new Set(courses.map((c) => c.key)).size === courses.length);
  for (const c of courses) {
    assert.ok(
      /^[a-z]+$/.test(c.key) &&
        c.levels.length &&
        new Set(c.levels.map((g) => g.key)).size === c.levels.length,
    );
    for (const group of c.levels) {
      assert.ok(
        /^[a-z0-9-]+$/.test(group.key) && group.ids.length && ['', 'mint'].includes(group.theme),
      );
      if (c.key === 'ko') assert.ok(group.source, 'Missing Korean source index');
      const retired = c.key === 'ko' && !fs.existsSync(path.join(root, 'ไวยากรณ์1-4'));
      const titles = group.source && !retired ? sourceTitles(read(group.source)) : null;
      const published = [];
      const dir = 'grammar/' + c.key + '/' + group.key + '/';
      assert.deepEqual(
        fs
          .readdirSync(path.join(root, dir))
          .filter((f) => f.endsWith('.json'))
          .sort(),
        group.ids.map((id) => id + '.json').sort(),
      );
      group.ids.forEach((id, i) => {
        assert.equal(id, c.key + '.' + group.key + '.' + String(i + 1).padStart(3, '0'));
        assert.ok(!ids.has(id));
        ids.add(id);
        const L = JSON.parse(read(dir + id + '.json'));
        assert.equal(L.id, id);
        assert.equal(L.language, c.key);
        assert.equal(L.level, group.range);
        if (titles) assert.equal(L.title, titles[i], id + ' source order');
        published.push(L.title);
        validate(L, bank);
        lessons.push(L);
      });
      if (retired) checkCompletedIndex(c.key + '.' + group.key, published);
    }
  }
  return { version, courses, lessons };
}
if (require.main === module) {
  const result = catalog();
  console.log(
    result.lessons.length + ' lessons, ' + result.lessons.length * 30 + ' exercises validated',
  );
  if (process.argv.includes('--next')) {
    for (const course of result.courses)
      for (const group of course.levels) {
        if (!group.source) continue;
        if (!fs.existsSync(path.resolve(__dirname, '..', group.source))) {
          console.log(group.name, group.ids.length, 'ครบตามสารบัญแล้ว');
          continue;
        }
        const titles = sourceTitles(
          fs.readFileSync(path.resolve(__dirname, '..', group.source), 'utf8'),
        );
        const count = group.ids.length;
        console.log(group.name, count + '/' + titles.length);
        if (count === titles.length) console.log('ครบตามสารบัญแล้ว');
        titles.slice(count, count + 2).forEach((title, i) => {
          console.log(
            course.key + '.' + group.key + '.' + String(count + i + 1).padStart(3, '0'),
            title,
          );
        });
      }
  }
}
module.exports = { catalog, validate, checkCompletedIndex, sourceTitles };
