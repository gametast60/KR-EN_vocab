"""Manual, cross-level review of current image bindings."""
import tkinter as tk
from tkinter import ttk, messagebox
from studio_widgets import StudioButton, ImageLoading

from PIL import ImageTk
from quick_image_review import LEVEL_NAMES, read_picture
from quick_review_data import ReviewState, fingerprint, content
from word_editor import WordEditor, binding, editable_record, replace_record, edit_values
from vocab_studio_data import Repository, REMOVE, patch_object, write_atomic


COLORS = {'done': ('#d9f5e4', '#9be1b6'), 'partial': ('#fff2bc', '#ffdf77'),
          'new': ('#ffffff', '#e1ecfa')}


def shared_groups(repo, retained=()):
    groups = {}
    for (level, _), records in repo.records.items():
        for record in records:
            row = record['data']
            if row.get('imageId'):
                groups.setdefault(row['imageId'], []).append((level, row))
    # Keep the open group accessible after detaching its penultimate word.
    return {key: rows for key, rows in groups.items() if len(rows) > 1 or key in retained}


def confirm_bindings(repo, review, rows, expected):
    # Stage all languages together so a stale word cannot leave a partial save.
    confirmed = review.data['confirmed'].copy()
    for level, row in rows:
        current = repo.unique(level, row['word'])['data']
        key = binding(level, row)
        fp = fingerprint(repo.root, current)
        if current != row or not fp or fp != expected.get(key):
            raise ValueError('คำหรือรูปเปลี่ยนแล้ว กรุณาโหลดล่าสุด')
        confirmed[key] = fp
    repo.ensure_current()
    review.save(dict(review.data, confirmed=confirmed))


def detach(repo, level, row, expected):
    """One atomic vocabulary edit. No file deletion or language queue changes."""
    if not row.get('imageId'):
        raise ValueError('คำนี้ไม่มีรูป')
    record = editable_record(repo, level, row)
    name = record['file']
    raw = patch_object(record['raw'], {'imageId': REMOVE}, allow_image_removal=True)
    updated = replace_record(repo, record, raw)
    repo.ensure_current()
    repo.validate({name: updated})
    if fingerprint(repo.root, row) != expected:
        raise ValueError('รูปเปลี่ยนแล้ว กรุณาโหลดล่าสุด')
    repo.ensure_current()
    path = repo.root / name
    if content(path) != repo.original[name]:
        raise ValueError('คลังเปลี่ยนแล้ว กรุณาโหลดล่าสุด')
    write_atomic(path, updated)


class SharedImageReview(tk.Toplevel):
    def __init__(self, grid):
        super().__init__(grid)
        self.grid_view = grid
        self.changed = self.catalog_changed = False
        self.title('รูปใช้ร่วมกัน')
        self.transient(grid.winfo_toplevel())
        self.geometry(f'{min(1060, self.winfo_screenwidth()-50)}x{min(760, self.winfo_screenheight()-100)}')
        self.protocol('WM_DELETE_WINDOW', self.close)
        self.bind('<Escape>', lambda _: self.close())
        self.columnconfigure(1, weight=1)
        self.rowconfigure(1, weight=1)
        header = ttk.Frame(self, padding=10)
        header.grid(row=0, column=0, columnspan=2, sticky='ew')
        overview = ttk.Frame(header)
        overview.pack(fill='x', pady=(0, 8))
        self.total = ttk.Label(overview)
        self.total.pack(side='left')
        self.progress = ttk.Progressbar(overview)
        self.progress.pack(side='left', fill='x', expand=True, padx=12)
        bar = ttk.Frame(header)
        bar.pack(fill='x')
        self.mode = tk.StringVar(self, 'ทั้งหมด')
        for name in ('ทั้งหมด', 'ยังตรวจไม่ครบ', 'ตรวจครบแล้ว'):
            ttk.Radiobutton(bar, variable=self.mode, text=name, value=name).pack(side='left', padx=3)
        ttk.Label(bar, text='ค้นหารหัสรูป คำ หรือความหมาย').pack(side='left', padx=8)
        self.query = tk.StringVar(self)
        ttk.Entry(bar, textvariable=self.query).pack(side='left', fill='x', expand=True)
        StudioButton(bar, text='โหลดล่าสุด', command=lambda: self.run(self.reload)).pack(side='left', padx=8)
        StudioButton(bar, text='กลับไปกริด', command=self.close).pack(side='right')
        left = ttk.Frame(self, padding=(10, 0))
        left.grid(row=1, column=0, sticky='ns')
        self.images = tk.Listbox(left, width=36, exportselection=False, activestyle='dotbox',
                                 selectforeground='#102a43', selectborderwidth=1)
        self.scrolled(left, self.images)
        self.images.bind('<<ListboxSelect>>', lambda _: self.show())

        right = ttk.Frame(self, padding=(0, 0, 12, 10))
        right.grid(row=1, column=1, sticky='nsew')
        ttk.Label(right, text='ตรวจเฉพาะความหมายที่รูปสื่อ • ประโยคและสถานการณ์ต่างกันได้').pack()
        self.preview = ttk.Label(right, anchor='center')
        self.preview.pack(pady=6)
        self.heading = ttk.Label(right)
        self.heading.pack()
        self.bulk = StudioButton(right, emphasis=True, padding=(10, 8), state='disabled',
                                 command=lambda: self.run(self.confirm_all))
        self.bulk.pack(fill='x', pady=6)
        nav = ttk.Frame(right)
        nav.pack(side='bottom', fill='x', pady=(6, 0))
        self.previous = StudioButton(nav, text='◀ ก่อนหน้า', command=lambda: self.move(-1))
        self.previous.pack(side='left')
        self.next = StudioButton(nav, text='ถัดไป ▶', command=lambda: self.move(1))
        self.next.pack(side='right')
        actions = ttk.Frame(right)
        actions.pack(side='bottom', fill='x')
        self.actions = []
        for label, method in [('ยืนยันคำนี้', self.confirm), ('ดูประโยคตัวอย่าง', self.example),
                              ('แก้ไขคำศัพท์', self.edit_word), ('ถอดรูปจากคำนี้', self.unlink)]:
            button = StudioButton(actions, text=label, command=lambda fn=method: self.run(fn))
            button.pack(side='left', padx=3)
            self.actions.append(button)
        self.detail = ttk.Label(right, wraplength=580, padding=8)
        self.detail.pack(side='bottom', fill='x')
        table = ttk.Frame(right)
        table.pack(fill='both', expand=True)
        columns = ('คำ', 'ภาษา / ระดับ', 'ความหมาย', 'สถานะ')
        self.words = ttk.Treeview(table, columns=columns, show='headings', selectmode='browse', height=6)
        ttk.Style(self).map('Confirmed.Treeview', background=[('selected', COLORS['done'][1])],
                            foreground=[('selected', '#102a43')])
        self.words.tag_configure('done', background=COLORS['done'][0])
        for name, width in zip(columns, (120, 120, 245, 95)):
            self.words.heading(name, text=name)
            self.words.column(name, width=width)
        self.scrolled(table, self.words)
        self.words.bind('<<TreeviewSelect>>', lambda _: self.describe())
        self.words.bind('<Double-1>', lambda _: self.run(self.example))
        self.loading = ImageLoading(self)
        self.retained = set()
        self.current = None
        try:
            with self.loading.task('กำลังอ่านรายการรูปที่ใช้ร่วมกัน'):
                self.repo = Repository(grid.workspace)
                self.review = ReviewState(grid.workspace)
                self.load_groups()
                self.populate()
        except Exception:
            self.destroy()
            raise
        self.query.trace_add('write', lambda *_: self.populate())
        self.mode.trace_add('write', lambda *_: self.populate())
        self.grab_set()

    @staticmethod
    def scrolled(parent, widget):
        scroll = ttk.Scrollbar(parent, command=widget.yview)
        widget.configure(yscrollcommand=scroll.set)
        scroll.pack(side='right', fill='y')
        widget.pack(fill='both', expand=True)

    def run(self, fn):
        try:
            fn()
        except Exception as exc:
            messagebox.showerror('รูปใช้ร่วมกัน', str(exc), parent=self)

    def load_groups(self):
        self.groups = shared_groups(self.repo, self.retained)
        self.retained.intersection_update(self.groups)
        saved = self.review.data['confirmed']
        self.counts = {}
        self.loading.phase('กำลังตรวจรายการรูปที่ใช้ร่วมกัน', len(self.groups))
        for i, (key, rows) in enumerate(self.groups.items(), 1):
            self.counts[key] = sum(
                bool(saved.get(binding(level, row))) and
                saved[binding(level, row)] == fingerprint(self.repo.root, row)
                for level, row in rows)
            if i % 8 == 0 or i == len(self.groups):
                self.loading.step(i)

    def reload(self, keep=None, index=0):
        with self.loading.task('กำลังอ่านรายการรูปที่ใช้ร่วมกัน'):
            self.reload_groups(keep, index)

    def reload_groups(self, keep, index):
        repo = Repository(self.repo.root)
        self.review = ReviewState(repo.root)
        self.repo = repo
        if keep:
            self.retained.add(keep)
        self.load_groups()
        self.populate(keep or self.current, index)

    def populate(self, keep=None, index=0, advance=False):
        query = self.query.get().strip().casefold()
        self.images.delete(0, 'end')
        self.ids = []
        done = partial = 0
        for key, rows in self.groups.items():
            count = self.counts[key]
            complete = count == len(rows)
            done += complete
            partial += 0 < count < len(rows)
            if ((self.mode.get() == 'ยังตรวจไม่ครบ' and complete) or
                    (self.mode.get() == 'ตรวจครบแล้ว' and not complete)):
                continue
            words = ' · '.join(row['word'] for _, row in rows)
            search = words + ' ' + ' '.join(row['meaning'] for _, row in rows)
            if query not in str(key) and query not in search.casefold():
                continue
            self.ids.append(key)
            self.images.insert('end', f'{key}   {count}/{len(rows)}   {words}')
            normal, selected = COLORS['done' if complete else 'partial' if count else 'new']
            self.images.itemconfigure('end', background=normal, selectbackground=selected)
        n = len(self.groups)
        percent = (100 * done / n) if n else 0
        if 0 < percent < 1 or 99 < percent < 100:
            percent = round(percent, 2)
        else:
            percent = round(percent)
        self.progress.configure(value=percent)
        self.total.configure(text=f'ทั้งหมด {n} รูป     ตรวจครบ {done}     ตรวจบางส่วน {partial}     '
                                  f'ยังไม่ตรวจ {n-done-partial}     •     {percent}%     แสดง {len(self.ids)} รูป')
        target = keep
        if keep in self.groups and (advance or keep not in self.ids):
            keys = list(self.groups)
            start = keys.index(keep) + 1
            visible = set(self.ids)
            target = next((k for k in keys[start:] + keys[:start] if k in visible
                           and (not advance or self.counts[k] < len(self.groups[k]))), keep)
        if self.ids:
            pos = self.ids.index(target) if target in self.ids else 0
            self.select_image(pos, index if self.ids[pos] == keep else 0)
        else:
            self.show()

    def select_image(self, pos, index=0):
        self.images.selection_clear(0, 'end')
        self.images.selection_set(pos)
        self.images.activate(pos)
        self.images.see(pos)
        self.show(index)

    def move(self, step):
        if self.current in self.ids:
            pos = self.ids.index(self.current) + step
            if 0 <= pos < len(self.ids):
                self.select_image(pos)

    def show(self, index=0):
        selected = self.images.curselection()
        if selected:
            with self.loading.task('กำลังเปิดรูปที่ใช้ร่วมกัน', 2):
                self.render_image(index, selected)
                self.loading.step(2)
        else:
            self.render_image(index, selected)

    def render_image(self, index, selected):
        self.words.delete(*self.words.get_children())
        self.detail.configure(text='')
        pos = selected[0] if selected else -1
        self.previous.configure(state='normal' if pos > 0 else 'disabled')
        self.next.configure(state='normal' if 0 <= pos < len(self.ids)-1 else 'disabled')
        for button in self.actions:
            button.configure(state='normal' if selected else 'disabled')
        if not selected:
            self.current, self.photo, self.rows = None, None, []
            self.bulk.configure(text='ยืนยันภาพนี้กับทุกคำ', state='disabled')
            self.preview.configure(image='', text='ไม่พบรูปใช้ร่วมกัน')
            self.heading.configure(text='')
            return
        self.current = key = self.ids[pos]
        self.rows = self.groups[key]
        self.fps = [fingerprint(self.repo.root, row) for _, row in self.rows]
        checked = [bool(fp) and self.review.data['confirmed'].get(binding(level, row)) == fp
                   for (level, row), fp in zip(self.rows, self.fps)]
        if sum(checked) != self.counts[key]:
            self.counts[key] = sum(checked)
            return self.populate(key, index)
        extensions = {row.get('imageExtension', 'webp') for _, row in self.rows}
        conflict = len(extensions) > 1
        self.loading.step(1)
        picture = None if conflict else read_picture(self.repo.root, self.rows[0][1])
        self.photo = None
        if picture:
            picture.thumbnail((460, min(260, self.winfo_screenheight() // 4)))
            self.photo = ImageTk.PhotoImage(picture, master=self)
        warning = 'รหัสเดียวกันมีหลายชนิดไฟล์ กรุณาตรวจคลังก่อนยืนยัน' if conflict else 'เปิดรูปไม่ได้'
        self.preview.configure(image=self.photo or '', text='' if picture else warning)
        self.heading.configure(text=f'รูป {key} • ยืนยันแล้ว {sum(checked)}/{len(self.rows)} คำ')
        self.bulk.configure(text=f'✓ ยืนยันภาพนี้กับทุกคำ ({len(self.rows)} คำ)',
                            state='normal' if picture and all(self.fps) and not all(checked) else 'disabled')
        for i, (level, row) in enumerate(self.rows):
            fp = self.fps[i]
            status = 'เปิดรูปไม่ได้' if not fp else ('ยืนยันแล้ว' if checked[i] else 'รอตรวจ')
            self.words.insert('', 'end', iid=str(i), tags=('done',) if checked[i] else (),
                              values=(row['word'], LEVEL_NAMES[level], row['meaning'], status))
        self.words.selection_set(str(index))
        self.words.see(str(index))
        self.describe()

    def selected(self):
        if not self.words.selection():
            raise ValueError('กรุณาเลือกคำก่อน')
        i = int(self.words.selection()[0])
        return i, *self.rows[i]

    def describe(self):
        if self.words.selection():
            i, level, row = self.selected()
            checked = self.words.tag_has('done', str(i))
            self.words.configure(style='Confirmed.Treeview' if checked else 'Treeview')
            self.detail.configure(text=f"{LEVEL_NAMES[level]} • {row['word']} — {row['meaning']}")

    def example(self):
        _, _, row = self.selected()
        sentence = edit_values(row)['sentence'] or 'ไม่มีประโยคตัวอย่าง'
        messagebox.showinfo(row['word'], sentence + '\n' + (row.get('translate') or ''), parent=self)

    def confirm(self):
        i, level, row = self.selected()
        self.save_rows([(level, row)], i)

    def confirm_all(self):
        self.save_rows(self.rows, 0, advance=True)

    def save_rows(self, rows, index, advance=False):
        if not self.photo:
            raise ValueError('เปิดรูปไม่ได้ จึงยังยืนยันไม่ได้')
        expected = {binding(level, row): fp for (level, row), fp in zip(self.rows, self.fps)}
        confirm_bindings(self.repo, self.review, rows, expected)
        self.changed = True
        saved = self.review.data['confirmed']
        self.counts[self.current] = sum(bool(fp) and saved.get(k) == fp for k, fp in expected.items())
        self.populate(self.current, index, advance)

    def edit_word(self):
        index, level, row = self.selected()

        def saved():
            self.changed = self.catalog_changed = True
            self.run(lambda: self.reload(index=index))

        WordEditor(self, level, LEVEL_NAMES[level], row, self.fps[index], saved)

    def unlink(self):
        i, level, row = self.selected()
        prompt = f"ถอดรูป {row['imageId']} จาก {row['word']} ({LEVEL_NAMES[level]}) เท่านั้น?\nเก็บไฟล์รูปไว้แม้เป็นคำสุดท้าย"
        if messagebox.askyesno('ถอดรูปจากคำนี้', prompt, parent=self):
            detach(self.repo, level, row, self.fps[i])
            self.changed = self.catalog_changed = True
            self.reload(row['imageId'])

    def close(self):
        self.destroy()
        if self.changed:
            self.grid_view.run(self.grid_view.reload)
        if self.catalog_changed:
            self.grid_view.event_generate('<<QuickImagesChanged>>')
