"""Complete only the 252 English records from the preceding image-sharing batch."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / 'VocabularyStudio/app'))
from vocab_studio_data import Repository, objects, properties, digest

repo = Repository(ROOT)
report = json.loads((HERE / 'review-results.json').read_text(encoding='utf-8'))
bindings = report['bindings']
assert report['applied'] and len(bindings) == 252
drafts = {}
for line in (HERE / 'english-sentences.txt').read_text(encoding='utf-8').splitlines():
    word, sentence, translation = line.split('|')
    assert word not in drafts, f'Duplicate draft: {word}'
    drafts[word] = (sentence, translation)
assert set(drafts) == {key.split(':', 1)[1] for key in bindings}

original_queue = json.loads(repo.queue_bytes)
queue_by_key = {item['key']: item for item in original_queue}
assert len(queue_by_key) == len(original_queue)
entries = []
audit = []
for key, binding in bindings.items():
    level, word = key.split(':', 1)
    data = repo.unique(level, word)['data']
    assert data.get('imageId') == binding['imageId'], f'Image changed: {key}'
    assert key in queue_by_key
    assert not any(data.get(f) for f in ('sentense', 'sentence', 'translate')), f'Existing language content: {key}'
    assert not any(f in data for f in ('sentenceAnswer', 'sentenceOccurrence', 'sentenceAcceptedAnswers')), f'Existing answer metadata: {key}'
    assert set(queue_by_key[key]['reasons']) == {'missing_sentence', 'missing_translation', 'review_sentence'}
    sentence, translation = drafts[word]
    visible_word = re.sub(r'\s*\([^)]*\)', '', word)
    visible_word = re.sub(r'\d+$', '', visible_word).strip()
    assert re.search(r'(?<!\w)' + re.escape(visible_word) + r'(?!\w)', sentence, re.I), f'Target missing: {key}'
    assert len(sentence.split()) >= 3 and sentence.endswith(('.', '?', '!'))
    assert re.search(r'[ก-๙]', translation)
    assert not re.search(r'[ก-๙가-힣]', sentence)
    assert not re.search(r'[A-Za-z가-힣]', translation), f'Untranslated text: {key}'
    entry = repo.prepare([dict(image_id=binding['imageId'], extension='webp', meaning=data['meaning'], ko='', en=key)], level)[0]
    entry.update(sentence=sentence, translate=translation, confirmed=True, sense_confirmed=True)
    entries.append(entry)
    audit.append(dict(key=key, imageId=binding['imageId'], meaning=data['meaning'], sentence=sentence, translate=translation))

changes, pending = repo.plan(entries)
expected_queue = [item for item in original_queue if item['key'] not in bindings]
assert pending == expected_queue, 'Unrelated queue items changed'
assert json.loads(changes[repo.queue_path]) == expected_queue
allowed_files = {repo.unique(*key.split(':', 1))['file'] for key in bindings} | {repo.queue_path}
assert set(changes) <= allowed_files, 'Unexpected files'

def records_from_bytes(content):
    return [properties(raw)[1] for _, _, raw in objects(content.decode('utf-8-sig'))]

for name in repo.original:
    before = records_from_bytes(repo.original[name])
    after = records_from_bytes(changes.get(name, repo.original[name]))
    assert len(before) == len(after)
    expected = []
    for data in before:
        copy = dict(data)
        matches = [e for e in entries if repo.unique(e['level'], e['word'])['file'] == name and e['word'] == data.get('word')]
        assert len(matches) <= 1
        if matches:
            entry = matches[0]
            copy['sentense' if 'sentense' in copy else 'sentence'] = entry['sentence']
            copy['translate'] = entry['translate']
        expected.append(copy)
    assert after == expected, f'Unexpected field changes: {name}'

validation = repo.validate(changes)
summary = dict(records=len(entries), uniqueDrafts=len(drafts), queueBefore=len(original_queue), queueAfter=len(pending),
               changedFiles=list(changes), validation=validation, applied=False)
print(json.dumps(summary, ensure_ascii=False, indent=2))
if '--apply' in sys.argv:
    backup, validation = repo.commit(changes, kind='english-image-sentences-2026-12-01')
    after = Repository(ROOT)
    for name, original in repo.original.items():
        assert after.original[name] == changes.get(name, original), f'Post-save mismatch: {name}'
    assert json.loads(after.queue_bytes) == expected_queue
    assert not (set(bindings) & {item['key'] for item in expected_queue})
    summary.update(applied=True, backup=str(backup), validation=validation,
                   verification='Only sentence/translate changed for the 252 selected English records; other records, fields and remaining queue items preserved.')
    (HERE / 'english-sentences-results.json').write_text(json.dumps(dict(summary=summary, entries=audit), ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('APPLIED; backup:', backup)
