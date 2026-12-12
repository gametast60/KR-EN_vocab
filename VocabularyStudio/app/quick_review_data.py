"""Quick-review state and bounded, recoverable image deletion transactions."""
import json
import re
import shutil
import uuid
from pathlib import Path
from PIL import Image
from vocab_studio_data import Repository, FILES, REMOVE, patch_object, digest, write_atomic

STATE = 'VocabularyStudio/data/quick_review_state.json'
HISTORY = 'VocabularyStudio/data/quick_review_deletions'
MAX_HISTORY = 10
MAX_BYTES = 100 * 1024 * 1024


def encoded(value):
    return (json.dumps(value, ensure_ascii=False, indent=2) + '\n').encode('utf-8')


def content(path):
    return path.read_bytes() if path.exists() else None


def checksum(value):
    return digest(value) if value is not None else None


def picture_path(root, row):
    image_id, ext = str(row.get('imageId', '')), str(row.get('imageExtension', 'webp'))
    if not re.fullmatch(r'\d{4,}', image_id) or ext not in {'webp', 'png'}:
        return None
    path = (Path(root) / 'visual/images' / f'{image_id}.{ext}').resolve()
    return path if path.is_relative_to(Path(root).resolve()) else None


def fingerprint(root, row):
    path = picture_path(root, row)
    if path is None:
        return None
    try:
        data = path.read_bytes()
        import io
        with Image.open(io.BytesIO(data)) as im:
            im.load()
        return digest(encoded([row.get('word'), row.get('meaning'), row.get('imageId'),
                               row.get('imageExtension', 'webp'), digest(data)]))
    except (OSError, ValueError, Image.DecompressionBombError):
        return None


class ReviewState:
    def __init__(self, root):
        self.root = Path(root)
        self.path = self.root / STATE
        self.original = content(self.path)
        self.data = json.loads(self.original) if self.original is not None else {'version': 1, 'confirmed': {}, 'view': {}}
        if self.data.get('version') != 1 or not isinstance(self.data.get('confirmed'), dict) or not isinstance(self.data.get('view'), dict):
            raise ValueError('สถานะตรวจรูปไม่ถูกต้อง กรุณาเก็บไฟล์เดิมไว้ตรวจ ไม่รีเซ็ตอัตโนมัติ')

    def save(self, value):
        if content(self.path) != self.original:
            raise ValueError('สถานะเปลี่ยนจากหน้าต่างอื่น กรุณาโหลดล่าสุด')
        data = encoded(value)
        if data != self.original:
            write_atomic(self.path, data)
        self.original, self.data = data, value

    def confirm(self, level, rows, expected, repo=None, view=None):
        repo = repo or Repository(self.root)
        repo.ensure_current()
        value = json.loads(json.dumps(self.data))
        if view is not None:
            value['view'] = view
        count = 0
        for row in rows:
            key = level + ':' + row['word']
            current = repo.unique(level, row['word'])['data']
            fp = fingerprint(self.root, current)
            if fp != expected.get(key) or current != row:
                raise ValueError('คำหรือรูปเปลี่ยนหลังเปิดชุด กรุณาโหลดล่าสุด: ' + row['word'])
            if fp:
                value['confirmed'][key] = fp
                count += 1
        self.save(value)
        return count

    def remember(self, view):
        value = dict(self.data, view=view)
        self.save(value)


def history(root):
    base = Path(root) / HISTORY
    result = []
    for path in base.glob('*/manifest.json'):
        if not re.fullmatch(r'[a-f0-9]{32}', path.parent.name):
            continue
        value = json.loads(path.read_bytes())
        result.append((path, value))
    return sorted(result, key=lambda pair: pair[1]['created'])


def target(root, name):
    allowed = name in FILES.values() or name == 'VocabularyStudio/data/review_queue.json' or re.fullmatch(r'visual/images/\d{4,}\.(webp|png)', name)
    path = (Path(root) / name).resolve()
    if not allowed or not path.is_relative_to(Path(root).resolve()):
        raise ValueError('ตำแหน่งไฟล์สำรองไม่ปลอดภัย')
    return path


def restore(root, path, manifest):
    # Preflight every file and backup before restoring anything.
    backups = []
    for i, item in enumerate(manifest['files']):
        dest = target(root, item['path'])
        if checksum(content(dest)) not in (item['before'], item['after']):
            raise ValueError('ไฟล์ถูกแก้ภายนอก ไม่คืนค่าทับ: ' + item['path'])
        data = (path.parent / str(i)).read_bytes() if item['before'] is not None else None
        if checksum(data) != item['before']:
            raise ValueError('สำรองเสียหาย: ' + item['path'])
        backups.append((dest, data))
    for dest, data in backups:
        if data is None:
            dest.unlink(missing_ok=True)
        else:
            write_atomic(dest, data)


def recover(root):
    for path, manifest in history(root):
        if manifest['state'] in {'prepared', 'undoing'}:
            restore(root, path, manifest)
            manifest['state'] = 'undone' if manifest['state'] == 'undoing' else 'rolled_back'
            write_atomic(path, encoded(manifest))


def deletion_plan(root, level, word, all_shared=False):
    root = Path(root).resolve()
    recover(root)
    repo = Repository(root)
    row = repo.unique(level, word)['data']
    image_id = row.get('imageId')
    path = picture_path(root, row)
    if not image_id or path is None:
        raise ValueError('คำนี้ไม่มีรหัสรูปที่ลบได้')
    shared = [(l, w) for (l, w), records in repo.records.items()
              if any(r['data'].get('imageId') == image_id for r in records)]
    selected = shared if all_shared else [(level, word)]
    delete_file = all_shared or len(shared) == 1
    pending = json.loads(repo.pending_bytes or b'null')
    if pending and (path.relative_to(root).as_posix() in pending.get('images', {}) or
                    any(e.get('image_id') == image_id for e in pending.get('entries', []))):
        raise ValueError('รูปนี้อยู่ในชุดนำเข้าที่ยังไม่จบ กรุณาบันทึกชุดนั้นก่อนลบ')
    edits, changes = {}, {}
    for l, w in selected:
        record = repo.unique(l, w)
        raw = patch_object(record['raw'], {'imageId': REMOVE, 'imageExtension': REMOVE}, allow_image_removal=True)
        edits.setdefault(record['file'], []).append((record['start'], record['end'], raw))
    for name, replacements in edits.items():
        original = repo.original[name]
        source = original.decode('utf-8-sig')
        for start, end, raw in sorted(replacements, reverse=True):
            source = source[:start] + raw + source[end:]
        changes[name] = (b'\xef\xbb\xbf' if original.startswith(b'\xef\xbb\xbf') else b'') + source.encode('utf-8')
    keys = {l + ':' + w for l, w in selected}
    queue = json.loads(repo.queue_bytes or b'[]')
    remaining = [q for q in queue if not (q.get('imageId') == image_id and (delete_file or q.get('key') in keys))]
    if remaining != queue:
        changes[repo.queue_path] = encoded(remaining)
    # Only the chosen physical file is removed; other extensions are not guessed.
    if delete_file and path.exists():
        changes[path.relative_to(root).as_posix()] = None
    repo.validate({k: v for k, v in changes.items() if v is not None})
    before = {name: content(target(root, name)) for name in changes}
    import time
    manifest = dict(state='prepared', created=time.time_ns(), files=[dict(path=name, before=checksum(before[name]), after=checksum(data)) for name, data in changes.items()])
    size = sum(len(data) for data in before.values() if data is not None) + len(encoded(manifest)) + 1024
    if size > MAX_BYTES:
        raise ValueError('สำรองครั้งนี้เกิน 100 MB จึงยังไม่ลบ')
    histories = history(root)
    sizes = [sum(p.stat().st_size for p in h.parent.iterdir() if p.is_file()) for h, _ in histories]
    prune = []
    while len(histories) - len(prune) + 1 > MAX_HISTORY or sum(sizes[len(prune):]) + size > MAX_BYTES:
        prune.append(histories[len(prune)][0].parent)
    return dict(repo=repo, changes=changes, before=before, manifest=manifest, shared=shared,
                selected=selected, delete_file=delete_file, picture=path, image_hash=checksum(content(path)),
                prune=prune, history_snapshot=[(str(p), checksum(content(p))) for p, _ in histories])


def apply_delete(root, plan):
    root = Path(root).resolve()
    plan['repo'].ensure_current()
    if checksum(content(plan['picture'])) != plan['image_hash']:
        raise ValueError('รูปเปลี่ยนหลังเปิดหน้าสรุป กรุณาตรวจใหม่')
    if [(str(p), checksum(content(p))) for p, _ in history(root)] != plan['history_snapshot']:
        raise ValueError('ประวัติลบเปลี่ยนแล้ว กรุณาตรวจใหม่')
    for name, before in plan['before'].items():
        if content(target(root, name)) != before:
            raise ValueError('ไฟล์เปลี่ยนหลังตรวจ: ' + name)
    for folder in plan['prune']:
        base = (root / HISTORY).resolve()
        if folder.resolve().parent != base or not re.fullmatch(r'[a-f0-9]{32}', folder.name):
            raise ValueError('ตำแหน่งสำรองเก่าไม่ปลอดภัย')
        shutil.rmtree(folder)
    folder = root / HISTORY / uuid.uuid4().hex
    folder.mkdir(parents=True)
    manifest = plan['manifest']
    journal = folder / 'manifest.json'
    for i, data in enumerate(plan['before'].values()):
        if data is not None:
            (folder / str(i)).write_bytes(data)
    write_atomic(journal, encoded(manifest))
    try:
        for name, data in plan['changes'].items():
            path = target(root, name)
            if content(path) != plan['before'][name]:
                raise ValueError('ไฟล์เปลี่ยนขณะบันทึก: ' + name)
            if data is None:
                path.unlink(missing_ok=True)
            else:
                write_atomic(path, data)
        manifest['state'] = 'committed'
        write_atomic(journal, encoded(manifest))
    except Exception:
        recover(root)
        raise


def undo_delete(root):
    recover(root)
    available = [(p, m) for p, m in history(root) if m['state'] == 'committed']
    if not available:
        raise ValueError('ไม่มีการลบที่ย้อนกลับได้')
    path, manifest = available[-1]
    for item in manifest['files']:
        if checksum(content(target(root, item['path']))) != item['after']:
            raise ValueError('ไฟล์ถูกแก้หลังลบ ไม่ย้อนทับงานใหม่: ' + item['path'])
    manifest['state'] = 'undoing'
    write_atomic(path, encoded(manifest))
    recover(root)
