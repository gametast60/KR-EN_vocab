const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const w = {};
for (const name of [
  'flashcard_en_a1.js',
  'flashcard_en_a2.js',
  'flashcard_en_b1.js',
  'flashcard_en_b2.js',
  'src/features/vocabulary/sentence-engine.js',
  'src/features/vocabulary/catalog.js',
  'src/features/vocabulary/card-engine.js',
])
  vm.runInNewContext(
    fs.readFileSync(path.join(__dirname, '..', name), 'utf8'),
    { window: w },
    { filename: name },
  );
const built = w.VocabularyCatalog.build(w);
const levels = Object.keys(w.VocabularyCatalog.levels).filter((l) => l.startsWith('english_'));
const cards = new Map(
  levels.flatMap((l) =>
    w.VisualEngine.getCards(l, w[w.VocabularyCatalog.levels[l]], built.images, built.exercises).map(
      (c) => [c.id, c],
    ),
  ),
);
test('source names specify the level; sense-specific sentences and pictures differ', () => {
  const a1 = cards.get('english_a1|' + encodeURIComponent('run (A1)')),
    a2 = cards.get('english_a2|' + encodeURIComponent('run (A2)'));
  assert.equal(a1.displayWord, 'run (A1)');
  assert.equal(a2.displayWord, 'run (A2)');
  assert.equal(a1.imageId, '0377');
  assert.equal(a2.imageId, '0377');
  assert.equal(a1.word, 'run (A1)');
  assert.equal(a2.word, 'run (A2)');
  assert.match(a1.exercise.sentence, /run in the park/);
  assert.match(a2.exercise.sentence, /went for a run before breakfast/);
  assert.equal(w.VisualEngine.checkWord(a2, 'run').status, 'correct');
  assert.equal(w.VisualEngine.checkWord(a2, 'run (A2)').status, 'correct');
});
test('source sense labels are unique; pronunciation and spelling use the bare word', () => {
    const noun = cards.get('english_a2|' + encodeURIComponent('ring (A2)'));
  const verb = cards.get('english_a2|' + encodeURIComponent('ring (A2) (โทร)'));
  assert.ok(noun, 'Missing A2 card for ring as jewelry');
  assert.ok(verb, 'Missing A2 card for ring as a phone call');
  assert.notEqual(noun.id, verb.id);
  assert.equal(noun.displayWord, 'ring (A2)');
  assert.equal(verb.displayWord, 'ring (A2) (โทร)');
  assert.match(noun.exercise.sentence, /silver ring/);
  assert.match(verb.exercise.sentence, /ring you/);
  for (const ring of [noun, verb]) {
    assert.equal(ring.headword, 'ring');
    assert.equal(w.VisualEngine.checkWord(ring, 'ring').status, 'correct');
    assert.equal(w.VisualEngine.checkWord(ring, 'ring1').status, 'incorrect');
  }
const last = cards.get('english_a1|' + encodeURIComponent('last (A1)'));
  assert.equal(last.headword, 'last');
  assert.match(last.displayWord, /^last \(A1\)/);
  assert.equal(
    cards.size,
    levels.reduce((n, l) => n + w[w.VocabularyCatalog.levels[l]].length, 0),
  );
});

test('Oxford separates close by part of speech and light by sense', () => {
  const card = (level, word) => cards.get('english_' + level + '|' + encodeURIComponent(word));
  for (const [level, phrase, image] of [
    ['a1', 'close the door', '0370'],
    ['a2', 'a close friend', null],
    ['b1', 'Stay close', '0004'],
    ['b2', 'the close of the meeting', null],
  ]) {
    const entry = card(level, 'close (' + level.toUpperCase() + ')');
    assert.ok(entry.exercise.sentence.toLowerCase().includes(phrase.toLowerCase()));
    assert.equal(entry.imageId, image);
  }
  const light = [...cards.values()].find(
    (c) =>
      c.levelId === 'english_a1' &&
      c.word.startsWith('light (A1) ') &&
      c.exercise.sentence.includes('light blue'),
  );
  assert.ok(light);
  assert.equal(light.imageId, null);
  assert.equal(card('a2', 'light (A2) (not heavy)').imageId, '0009');
});
