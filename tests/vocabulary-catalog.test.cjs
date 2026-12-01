const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'src/features/vocabulary/catalog.js'), 'utf8'), context);
const build = context.window.VocabularyCatalog.build;

test('one entry supplies images and sentences without offsets or separate manifests', () => {
  const data = { flashVocabData1: [{ word: '가다', meaning: 'ไป', imageId: '1001',
    sentense: '학교에 갑니다.', translate: 'ไปโรงเรียน', sentenceAnswer: '갑니다' }] };
  const before = JSON.stringify(data), result = build(data);
  assert.equal(result.issues.length, 0);
  assert.equal(result.images[0].file, 'visual/images/1001.webp');
  assert.equal(result.exercises[0].targetAnswer, '갑니다');
  assert.equal(result.exercises[0].sourceSentence.slice(result.exercises[0].start, result.exercises[0].end), '갑니다');
  assert.equal(JSON.stringify(data), before);
});

test('shared images retain per-language senses and unsupported sentences are not invented', () => {
  const result = build({ flashVocabData1: [{ word: '가게', meaning: 'ร้านค้า', imageId: '0001' }],
    flashVocabDataEnA1: [{ word: 'store', meaning: 'ร้านค้า, เก็บ', imageId: '0001' }] });
  assert.equal(result.images.length, 1); assert.equal(result.images[0].bindings.length, 2);
  assert.equal(result.images[0].bindings[1].meaning, 'ร้านค้า, เก็บ');
  assert.equal(result.exercises.length, 0);
});

test('repeated answer requires an explicit occurrence; sentence-only entries also work', () => {
  const row = { word: 'go', meaning: 'ไป', sentence: 'go then go', sentenceAnswer: 'go' };
  assert.equal(build({ flashVocabDataEnA1: [row] }).issues[0].reason, 'ambiguous_target');
  const result = build({ flashVocabDataEnA1: [{ ...row, sentenceOccurrence: 2 }] });
  assert.equal(result.exercises[0].start, 8); assert.equal(result.images.length, 0);
  assert.equal(build({ flashVocabDataEnA1: [{ ...row, sentenceOccurrence: 3 }] }).exercises.length, 0);
  assert.equal(build({ flashVocabDataEnA1: [{ ...row, sentence: 'went home' }] }).issues[0].reason, 'missing_target');
});

test('invalid IDs, duplicate words and conflicting file types fail closed', () => {
  const bad = build({ flashVocabData1: [{ word: 'a', meaning: 'a', imageId: '../0001' }] });
  assert.equal(bad.images.length, 0);
  const row = { word: 'a', meaning: 'a', imageId: '0001' };
  assert.equal(build({ flashVocabData1: [row, row] }).images.length, 0);
  const conflict = build({ flashVocabData1: [row], flashVocabDataEnA1: [{ ...row, imageExtension: 'png' }] });
  assert.equal(conflict.issues[0].reason, 'conflicting_image_extension');
});

test('service worker revision covers code, data, icons and its own implementation', () => {
  const {build}=require('../tools/build-service-worker.cjs');
  const read=file=>fs.readFileSync(path.join(root,file));
  const before=build(root);
  assert.equal(before,build(root),'build is deterministic');
  for(const changed of ['src/app/app.js','src/styles/app.css','src/features/vocabulary/scheduler.js','grammar/generated/content.js','manifest.json','icon-192.png','tools/service-worker.template.js']){
    const after=build(root,file=>file===changed?Buffer.concat([read(file),Buffer.from(' ')]):read(file));
    assert.notEqual(before.match(/const CACHE = (.*);/)[1],after.match(/const CACHE = (.*);/)[1],changed+' must invalidate cache');
  }
  const after=build(root,file=>file==='flashcard1.js'?Buffer.from(read(file).toString()+'\nwindow.flashVocabData1.push({word:"test-only",meaning:"test",imageId:"9999",imageExtension:"png"});'):read(file));
  assert.notEqual(before,after);
  assert.ok(after.includes('visual/images/9999.png'));
  assert.ok(!before.includes('visual/images/9999.png'));
  assert.ok(!before.includes('importScripts('),'no vocabulary parsing on the phone');
  assert.equal(fs.readFileSync(path.join(root,'sw.js'),'utf8'),before,'generated worker must be current');
});

test('new entry-page modules are required offline assets without a second path list', () => {
  const {build}=require('../tools/build-service-worker.cjs');
  const read=file=>fs.readFileSync(path.join(root,file));
  const modulePath='src/app/test-only-module.js';
  const output=build(root,file=>file===modulePath?Buffer.from('window.testOnly=true;'):file==='index.html'?Buffer.from(read(file).toString().replace('</body>',`<script src="${modulePath}"></script></body>`)):read(file));
  assert.ok(output.includes(JSON.stringify(modulePath)));
  assert.throws(()=>build(root,file=>file==='index.html'?Buffer.from(read(file).toString().replace('</body>',`<script src="${modulePath}"></script></body>`)):read(file)),/ENOENT/,'missing required modules must fail the build');
});
