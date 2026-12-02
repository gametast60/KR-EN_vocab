const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const context = vm.createContext({ window: {} });
for (const file of ['flashcard1.js', 'flashcard2.js', 'flashcard_en_a1.js',
  'flashcard_en_a2.js', 'flashcard_en_b1.js', 'flashcard_en_b2.js',
  'src/features/vocabulary/catalog.js', 'src/features/vocabulary/sentence-engine.js']) {
  if(file === 'src/features/vocabulary/catalog.js') Object.assign(context.window, JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/vocabulary.json'),'utf8')));
  vm.runInContext(fs.readFileSync(path.join(root, file), 'utf8'), context);
}
const { SentenceEngine: engine, sentenceExercises: records, flashVocabData1: vocab } = context.window;
const create = (word, items = vocab, data = records) => engine.createExercise('topik1', word, items, data);

test('sentences generate ordering exercises without cloze answers or separate records', () => {
  const before=JSON.stringify(vocab);
  for (const row of vocab) {
    const ex=create(row.word, vocab, []);
    assert.equal(ex.status,'ready');
    assert.equal(ex.sentence,engine.readSentence(row));
    assert.equal(engine.checkAnswer(ex,ex.tokens).status,'correct');
    assert.equal(ex.targetAnswer,undefined);
  }
  assert.equal(JSON.stringify(vocab),before);
});
test('both sentence spellings, Unicode, repeated words and punctuation work',()=>{
  const ex=engine.createExercise('topik1','가다',[{word:'가다',meaning:'ไป',sentense:' ',sentence:'저는 학교에 갈 거예요.'}]);
  assert.deepEqual(Array.from(ex.tokens),['저는','학교에','갈','거예요']);
  assert.equal(engine.checkAnswer(ex,ex.tokens.map(x=>x.normalize('NFD'))).status,'correct');
  assert.equal(engine.checkAnswer(ex,['학교에','저는','갈','거예요']).status,'incorrect');
  assert.equal(engine.checkAnswer(ex,[]).status,'empty');
  assert.equal(create('missing').reason,'missing_word');
  assert.equal(create('x',[{word:'x',meaning:'x'}]).reason,'missing_sentence');
  assert.equal(create('x',[{word:'x',meaning:'x',sentence:'x'}]).reason,'too_few_words');
  assert.equal(create('x',[{word:'x',meaning:'x'},{word:'x',meaning:'y'}]).reason,'ambiguous_word');
  assert.equal(create(undefined,[{meaning:'ที่ไหน',sentence:'Where did you buy that cute bag?'}]).reason,'invalid_vocabulary');
  assert.equal(create('operation',[{word:'operation',sentence:'He is recovering well after his knee operation.'}]).reason,'invalid_vocabulary');
});
test('shuffling retains every tile, avoids a solved bank and supports duplicate words',()=>{
  const ex={tokens:['go','go','home']};
  const seen=new Set();
  for(let n=0;n<100;n++) {
    const o=engine.makeOrder(ex);seen.add(o.order.join(','));
    assert.deepEqual(Array.from(o.order).sort(),[0,1,2]);
    assert.notDeepEqual(Array.from(o.order,id=>ex.tokens[id]),ex.tokens);
  }
  assert.ok(seen.size>1);
  assert.equal(engine.checkAnswer({status:'ready',tokens:ex.tokens},['go','go','home']).status,'correct');
  assert.notDeepEqual(Array.from(engine.makeOrder(ex,()=>0.999).order,id=>ex.tokens[id]),ex.tokens);
});

test('real catalog skips missing sentences and validates all ready exercises', () => {
  const context = vm.createContext({window:{}});
  for(const file of ['flashcard1.js','flashcard2.js','flashcard_en_a1.js','flashcard_en_a2.js','flashcard_en_b1.js','flashcard_en_b2.js','src/features/vocabulary/catalog.js','src/features/vocabulary/sentence-engine.js']) vm.runInContext(fs.readFileSync(path.join(root,file),'utf8'), context);
  const engine=context.window.SentenceEngine, records=context.window.sentenceExercises;
  const levels = { topik1: 'flashVocabData1', topik2: 'flashVocabData2',
    english_a1: 'flashVocabDataEnA1', english_a2: 'flashVocabDataEnA2',
    english_b1: 'flashVocabDataEnB1', english_b2: 'flashVocabDataEnB2' };
  let ready = 0;
  for (const [level, key] of Object.entries(levels)) {
    const items = context.window[key];
    for (const item of items) {
      const result = engine.createExercise(level, item.word, items, records);
      if (result.status === 'ready') ready++;
      if (!engine.readSentence(item)) assert.notEqual(result.status, 'ready');
    }
  }
  assert.equal(ready, records.length);
  assert.ok(records.some(record => record.levelId.startsWith('english_')));
});

test('browser scripts and offline cache include both new modules', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  for (const file of ['src/features/vocabulary/sentence-engine.js', 'src/features/vocabulary/catalog.js']) {
    assert.ok(html.includes('src="' + file + '"'));
    assert.ok(sw.includes('"' + file + '"'));
  }
});
