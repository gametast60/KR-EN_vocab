"""Apply this reviewed batch only; preserve all vocabulary fields except image links."""
import html
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT / 'VocabularyStudio/app'))
from vocab_studio_data import Repository, digest, patch_object

repo = Repository(ROOT)
baseline = json.loads((HERE / 'baseline.json').read_text(encoding='utf-8'))
assert baseline['hashes'] == {k: digest(v) for k, v in repo.original.items()}, 'Vocabulary changed; review again'
assert baseline['queueHash'] == digest(repo.queue_bytes), 'Queue changed; review again'
notes = json.loads((HERE / 'review-notes.json').read_text(encoding='utf-8'))
by_id = {x['imageId']: x for x in baseline['queue']}
proposals = {}
for line in (HERE / 'proposals.txt').read_text(encoding='utf-8').splitlines():
    image_id, words = line.split('|')
    proposals[image_id] = words.split(';')
bindings = {}
rows = []
for task in baseline['queue']:
    image_id = task['imageId']
    source = repo.unique(task['level'], task['word'])['data']
    assert source.get('imageId') == image_id
    row = dict(sourceKey=task['key'], imageId=image_id, word=task['word'], meaning=source['meaning'],
               sentence=source.get('sentense', source.get('sentence', '')), translate=source.get('translate', ''),
               status='held', matches=[], compatible=[], note='')
    if image_id in notes['holds']:
        row['note'] = notes['holds'][image_id]
    else:
        terms = proposals.get(image_id, [])
        for (level, word), records in repo.records.items():
            key = level + ':' + word
            if not level.startswith('english_') or word not in terms or len(records) != 1:
                continue
            if image_id + ':' + key in notes['excludeTargets']:
                continue
            target = records[0]['data']
            old_id = target.get('imageId') or bindings.get(key, {}).get('imageId')
            if old_id and old_id != image_id:
                row['compatible'].append(dict(key=key, imageId=old_id))
                continue
            assert key not in bindings
            assert (ROOT / 'visual/images' / (image_id + '.webp')).is_file()
            bindings[key] = dict(imageId=image_id, sourceKey=task['key'])
            row['matches'].append(dict(key=key, meaning=target['meaning']))
        if row['matches']:
            row['status'] = 'matched'
            row['note'] = 'ตรวจภาพจริงและบริบทประโยคต้นทางแล้ว ใช้ภาพร่วมในความหมายที่เลือกได้; คงข้อความและคำตอบเดิมทั้งหมด'
        elif row['compatible']:
            row['status'] = 'existing_image'
            row['note'] = 'ความหมายใช้ภาพร่วมได้ แต่คำอังกฤษมีภาพอื่นแล้ว จึงไม่ย้ายหรือเขียนทับ; หนึ่งคำยังมีได้เพียงหนึ่งภาพ'
        else:
            candidates = [level + ':' + word for level, word, _ in repo.candidates(task) if level.startswith('english_')]
            row['suggestedByThaiOnly'] = candidates
            row['note'] = ('ยังไม่มีคู่ที่มั่นใจหลังตรวจภาพ ข้อเสนอจากคำแปลไทยไม่ใช่การรับรองความหมาย จึงพักไว้'
                           if candidates else 'ยังไม่พบคำอังกฤษในคลังที่มั่นใจว่าใช้ภาพเดียวกันได้ ไม่สร้างคำใหม่หรือขยายเป็นคำที่กว้างกว่า')
    rows.append(row)

# Record compatible repeated concepts without replacing their existing artwork.
for row in rows:
    if row['status'] == 'matched' or row['imageId'] not in notes['compatibleExisting']:
        continue
    terms = notes['compatibleExisting'][row['imageId']].split(';')
    for (level, word), records in repo.records.items():
        if not level.startswith('english_') or word not in terms or len(records) != 1:
            continue
        key = level + ':' + word
        target_id = records[0]['data'].get('imageId') or bindings.get(key, {}).get('imageId')
        if target_id and target_id != row['imageId']:
            row['compatible'].append(dict(key=key, imageId=target_id))
    if row['compatible']:
        row['status'] = 'existing_image'
        row['note'] = 'ภาพและความหมายใช้ร่วมกันได้ แต่คำอังกฤษใช้ภาพอีก ID อยู่แล้ว จึงเก็บภาพทั้งสองเดิมไว้และไม่ย้ายการผูก'

edits = defaultdict(list)
queue = {x['key']: dict(x) for x in baseline['queue']}
completed = {row['sourceKey'] for row in rows if row['status'] == 'matched'}
for key in completed:
    queue[key]['reasons'] = [r for r in queue[key]['reasons'] if r != 'review_cross_language_match_or_new_word']
    if not queue[key]['reasons']:
        del queue[key]
new_language_tasks = 0
for key, binding in bindings.items():
    level, word = key.split(':', 1)
    record = repo.unique(level, word)
    data = record['data']
    assert not data.get('imageId') or data['imageId'] == binding['imageId']
    raw = patch_object(record['raw'], {'imageId': binding['imageId']})
    if raw != record['raw']:
        edits[record['file']].append((record['start'], record['end'], raw))
    sentence = data.get('sentense') or data.get('sentence') or ''
    translation = data.get('translate', '')
    reasons = []
    if not sentence:
        reasons.append('missing_sentence')
    if not translation:
        reasons.append('missing_translation')
    if not sentence or not translation:
        reasons.append('review_sentence')
    if reasons:
        assert key not in queue, 'Existing target task requires separate merge'
        queue[key] = dict(key=key, level=level, word=word, imageId=binding['imageId'], imageExtension='webp',
                          meaning=data['meaning'], sentence=sentence, translate=translation, reasons=reasons)
        new_language_tasks += 1

changes = {}
for name, replacements in edits.items():
    original = repo.original[name]
    text = original.decode('utf-8-sig')
    for start, end, raw in sorted(replacements, reverse=True):
        text = text[:start] + raw + text[end:]
    changes[name] = (b'\xef\xbb\xbf' if original.startswith(b'\xef\xbb\xbf') else b'') + text.encode('utf-8')
changes[repo.queue_path] = (json.dumps(list(queue.values()), ensure_ascii=False, indent=2) + '\n').encode('utf-8')
counts = dict(Counter(row['status'] for row in rows))
summary = dict(originalQueue=len(baseline['queue']), reviewedImages=len(rows), sources=counts,
               newImageLinks=len(bindings), remainingOriginalMatching=len(baseline['queue'])-len(completed),
               newLanguageTasks=new_language_tasks, totalQueueAfter=len(queue), changedFiles=list(changes))
report = dict(summary=summary, rows=rows, bindings=bindings,
              scope='ตรวจจับคู่ภาพเดิม ไม่สร้างภาพ ไม่แก้คำศัพท์/ความหมาย/ประโยค/คำตอบ และไม่เปลี่ยน SRS', applied=False)
(HERE / 'review-results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
print(json.dumps(summary, ensure_ascii=False, indent=2))
print(repo.validate(changes))
if '--apply' not in sys.argv:
    sys.exit(0)

before_records = {key: [r['data'].copy() for r in records] for key, records in repo.records.items()}
backup, validation = repo.commit(changes, kind='reviewed-image-sharing-2026-12-01')
after = Repository(ROOT)
assert set(after.records) == set(before_records)
changed_keys = []
for key, original_records in before_records.items():
    expected = [dict(x) for x in original_records]
    binding = bindings.get(':'.join(key))
    if binding:
        expected[0]['imageId'] = binding['imageId']
    assert [r['data'] for r in after.records[key]] == expected, f'Unexpected content change: {key}'
    if expected != original_records:
        changed_keys.append(':'.join(key))
assert set(changed_keys) == set(bindings)
assert json.loads(after.queue_bytes) == list(queue.values())
for row in rows:
    if row['sourceKey'] in completed:
        assert any(after.unique(*m['key'].split(':', 1))['data'].get('imageId') == row['imageId'] for m in row['matches'])
    else:
        assert queue[row['sourceKey']] == next(x for x in baseline['queue'] if x['key'] == row['sourceKey'])
report.update(applied=True, backup=str(backup), validation=validation,
              verification='Only imageId added to selected English entries; all original fields, Korean entries and unmatched tasks unchanged.')
(HERE / 'review-results.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

esc = html.escape
labels = {'matched': 'ผูกภาพแล้ว', 'existing_image': 'ใช้ร่วมได้ แต่มีภาพอื่นแล้ว', 'held': 'พักไว้ / ยังไม่ใช้ร่วม'}
cards = []
for row in rows:
    matches = '<br>'.join(esc(x['key'] + ' — ' + x['meaning']) for x in row['matches'])
    compatible = '<br>'.join(esc(x['key'] + ' → ภาพ ' + x['imageId']) for x in row['compatible'])
    cards.append(f'''<article data-status="{row['status']}"><img loading="lazy" src="../../visual/images/{row['imageId']}.webp" alt="ภาพ {row['imageId']}"><div><small>{row['imageId']} · {labels[row['status']]}</small><h2>{esc(row['word'])} — {esc(row['meaning'])}</h2><p>{matches or compatible}</p><p>{esc(row['note'])}</p><details><summary>ประโยคเดิม</summary><p>{esc(row['sentence'])}<br>{esc(row['translate'])}</p></details></div></article>''')
page = f'''<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ผลตรวจภาพร่วม Vocabulary Studio</title><style>body{{font:16px/1.6 system-ui,sans-serif;max-width:1100px;margin:30px auto;padding:0 20px;background:#f5f5f0;color:#222}}h1{{font-size:26px}}h2{{font-size:18px;margin:4px 0}}article{{display:flex;gap:20px;background:white;padding:16px;margin:12px 0;border-radius:12px;border-left:5px solid #b98b38}}article[hidden]{{display:none}}article[data-status=matched]{{border-color:#26804b}}article img{{width:145px;height:145px;object-fit:contain}}p{{margin:8px 0}}small{{color:#666}}input,select{{font:inherit;padding:10px;margin:5px 5px 5px 0;max-width:90%}}@media(max-width:600px){{article{{display:block}}}}</style><h1>ผลตรวจภาพร่วม — 1 ธันวาคม 2026</h1><p>ตรวจ {len(rows)} รายการ · ผูกภาพให้คำอังกฤษ {len(bindings)} รายการ จากคำต้นทาง {len(completed)} รายการ</p><p>งานจับคู่เดิมเหลือ {summary['remainingOriginalMatching']} รายการ แยกจากงานภาษาใหม่ {new_language_tasks} รายการที่ยังไม่มีประโยค/คำแปล รวมคิว {len(queue)} รายการ</p><p>คงภาพและข้อความเดิมทั้งหมด คำที่มีภาพอื่นอยู่แล้วไม่ย้ายภาพ ข้อเสนอที่ไม่มั่นใจพักไว้พร้อมเหตุผล</p><input id="q" placeholder="ค้นหาคำ / ความหมาย / เลขภาพ"><select id="status"><option value="">ทุกสถานะ</option>{''.join(f'<option value="{k}">{v}</option>' for k,v in labels.items())}</select><span id="count"></span><main>{''.join(cards)}</main><script>const q=document.querySelector('#q'),s=document.querySelector('#status');function filter(){{let n=0;document.querySelectorAll('article').forEach(a=>{{a.hidden=!!((s.value&&a.dataset.status!==s.value)||!a.textContent.toLowerCase().includes(q.value.toLowerCase()));if(!a.hidden)n++}});document.querySelector('#count').textContent=n+' รายการ'}}q.oninput=filter;s.onchange=filter;filter();</script></html>'''
(HERE / 'review.html').write_text(page, encoding='utf-8')
print('APPLIED', len(changed_keys), 'image links; backup:', backup)
