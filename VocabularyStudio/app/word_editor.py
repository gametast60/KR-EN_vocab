"""Edit a single source record from either quick review view."""
import json
import tkinter as tk
from tkinter import ttk, messagebox
from studio_widgets import StudioButton

from quick_review_data import fingerprint, picture_path, encoded
from vocab_studio_data import REMOVE, patch_object


def binding(level, row):
    return level + ':' + row['word']


def editable_record(repo, level, row):
    record = repo.unique(level, row['word'])
    if record['data'] != row:
        raise ValueError('คำเปลี่ยนแล้ว กรุณาโหลดล่าสุด')
    pending = json.loads(repo.pending_bytes or b'null') or {}
    picture = picture_path(repo.root, row)
    if ((picture and picture.relative_to(repo.root).as_posix() in pending.get('images', {}))
            or any((row.get('imageId') and item.get('image_id') == row['imageId']) or
                   (item.get('level') == level and row['word'] in (item.get('original_word'), item.get('word')))
                   for item in pending.get('entries', []))):
        raise ValueError('รูปนี้อยู่ในชุดนำเข้าที่ยังไม่จบ กรุณาบันทึกชุดนั้นก่อน')
    return record


def replace_record(repo, record, raw):
    name = record['file']
    source = repo.original[name].decode('utf-8-sig')
    encoding = 'utf-8-sig' if repo.original[name].startswith(b'\xef\xbb\xbf') else 'utf-8'
    return (source[:record['start']] + raw + source[record['end']:]).encode(encoding)


def edit_values(row):
    return dict(word=row['word'], meaning=row['meaning'],
                sentence=row.get('sentense') or row.get('sentence') or '',
                translate=row.get('translate') or '')


def save_edit(repo, level, row, values, expected):
    record = editable_record(repo, level, row)
    before = edit_values(row)
    fields = {k: values[k].strip() if values[k] != v else v for k, v in before.items()}
    updates = {k: v for k, v in fields.items() if v != before[k]}
    if not updates:
        return False
    word = fields['word']
    if not word.strip() or not fields['meaning'].strip():
        raise ValueError('กรุณาระบุคำศัพท์และความหมาย')
    if 'word' in updates:
        if any(l == level and w != row['word'] and w.casefold() == word.casefold()
               for l, w in repo.records):
            raise ValueError('มีคำนี้ในระดับเดียวกันแล้ว')
        if row.get('displayWord') == row['word']:
            updates['displayWord'] = word
    if 'sentence' in updates:
        sentence = updates.pop('sentence')
        if sentence and len(sentence.split()) < 2:
            raise ValueError('ประโยคตัวอย่างต้องมีอย่างน้อยสองคำ')
        if 'sentense' in row:
            updates['sentense'] = sentence
        if 'sentence' in row or 'sentense' not in row:
            updates['sentence'] = sentence
        for key in ('sentenceAnswer', 'sentenceOccurrence', 'sentenceAcceptedAnswers'):
            updates[key] = REMOVE
    raw = patch_object(record['raw'], updates)
    changes = {record['file']: replace_record(repo, record, raw)}
    queue = json.loads(repo.queue_bytes or b'[]')
    old_key, new_key = binding(level, row), binding(level, fields)
    if old_key != new_key and any(q.get('key') == new_key for q in queue):
        raise ValueError('มีคำนี้ในคิวงานภาษาแล้ว')
    item = next((q for q in queue if q.get('key') == old_key), None)
    if item is None and row.get('imageId') and any(before[k] and not fields[k] for k in ('sentence', 'translate')):
        item = dict(level=level, imageId=row['imageId'], imageExtension=row.get('imageExtension', 'webp'),
                    reasons=[])
        queue.append(item)
    if item is not None:
        item.update(fields, key=new_key)
        for field, reason in [('sentence', 'missing_sentence'), ('translate', 'missing_translation')]:
            if fields[field] != before[field]:
                reasons = [r for r in item.get('reasons', []) if r != reason]
                item['reasons'] = reasons if fields[field] else reasons + [reason]
        if not item.get('reasons'):
            queue.remove(item)
        changes[repo.queue_path] = encoded(queue)
    if fingerprint(repo.root, row) != expected:
        raise ValueError('รูปเปลี่ยนแล้ว กรุณาโหลดล่าสุด')
    repo.commit(changes, kind='maintenance')
    return True


class WordEditor(tk.Toplevel):
    def __init__(self, owner, level, label, row, expected, on_saved):
        super().__init__(owner)
        self.previous_grab = owner.grab_current()
        self.repo, self.expected = owner.repo, expected
        self.level, self.row, self.on_saved = level, row, on_saved
        self.title('แก้ไขคำศัพท์')
        self.transient(owner.winfo_toplevel())
        self.fields = {}
        image = f"รูป {row['imageId']}" if row.get('imageId') else 'ไม่มีรูป'
        ttk.Label(self, text=f"{label}   •   {row['word']}   •   {image}",
                  font=('Tahoma', 12, 'bold')).pack(anchor='w', padx=16, pady=12)
        for (key, value), label in zip(edit_values(self.row).items(),
                                       ('คำศัพท์', 'ความหมาย', 'ประโยคตัวอย่าง', 'คำแปลประโยค')):
            ttk.Label(self, text=label).pack(anchor='w', padx=16)
            if key in ('sentence', 'translate'):
                field = tk.Text(self, width=54, height=3, wrap='word', undo=True, font=('Tahoma', 11))
                field.insert('1.0', value)
            else:
                field = ttk.Entry(self, font=('Tahoma', 11))
                field.insert(0, value)
            field.pack(fill='x', padx=16, pady=(2, 8))
            self.fields[key] = field
        ttk.Label(self, text='แก้คำหรือความหมายแล้วต้องตรวจรูปของคำนี้อีกครั้ง\n'
                  'แก้เฉพาะประโยคหรือคำแปลจะคงสถานะตรวจรูปเดิม').pack(anchor='w', padx=16)
        bar = ttk.Frame(self, padding=12)
        bar.pack(fill='x')
        StudioButton(bar, text='บันทึก', command=self.save).pack(side='right')
        StudioButton(bar, text='ยกเลิก', command=self.cancel).pack(side='right', padx=8)
        self.protocol('WM_DELETE_WINDOW', self.cancel)
        self.bind('<Escape>', lambda _: self.cancel())
        self.bind('<Control-s>', lambda _: self.save())
        self.grab_set()
        self.fields['word'].focus_set()

    def cancel(self):
        self.destroy()
        if self.previous_grab is not None and self.previous_grab.winfo_exists():
            self.previous_grab.grab_set()

    def save(self):
        values = {k: f.get('1.0', 'end-1c') if isinstance(f, tk.Text) else f.get()
                  for k, f in self.fields.items()}
        word = values['word'].strip()
        if word and word != self.row['word'] and not messagebox.askyesno(
                'เปลี่ยนคำศัพท์', f"{self.row['word']} → {word}\nประวัติทบทวนยังอยู่กับคำเดิม "
                'คำใหม่จะเริ่มประวัติแยกกัน ต้องการบันทึกหรือไม่?', parent=self):
            return
        try:
            changed = save_edit(self.repo, self.level, self.row, values, self.expected)
        except Exception as exc:
            messagebox.showerror('แก้ไขคำศัพท์', str(exc), parent=self)
            return
        self.cancel()
        if changed:
            self.on_saved()
