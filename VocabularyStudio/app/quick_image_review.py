"""Paged image review grid in vocabulary source order."""
import re
import tkinter as tk
from tkinter import ttk, messagebox
from studio_widgets import StudioButton, ImageLoading
from pathlib import Path
from PIL import Image, ImageTk, UnidentifiedImageError
from vocab_studio_data import Repository, FILES
from studio_review import saved_batches
from word_editor import WordEditor
from quick_review_data import ReviewState, fingerprint, deletion_plan, apply_delete, undo_delete, recover


LEVEL_NAMES = dict(zip(FILES, ('เกาหลี TOPIK 1', 'เกาหลี TOPIK 2',
                             'อังกฤษ A1', 'อังกฤษ A2', 'อังกฤษ B1', 'อังกฤษ B2')))


def catalog_rows(repo, level):
    records = [r for (l, _), group in repo.records.items() if l == level for r in group]
    return [dict(r['data']) for r in sorted(records, key=lambda r: r['start'])]


def span_for_ids(rows, ids):
    """Include intervening words, even without images, and one missing-image neighbour."""
    indexes = [i for i, row in enumerate(rows) if row.get('imageId') in ids]
    if not indexes:
        return []
    first, last = min(indexes), max(indexes)
    if last + 1 < len(rows) and not rows[last + 1].get('imageId'):
        last += 1
    return list(range(first, last + 1))


LATEST = 'ล่าสุดจากคลัง (ตามรหัสรูป)'
LIMITS = ('25', '30', '50', '80', '100')


def parse_range(text):
    match = re.fullmatch(r'([0-9]{1,12})(?:\s*[-–]\s*([0-9]{1,12}))?', text.strip())
    if not match:
        raise ValueError('ใส่รหัสรูป เช่น 0552 หรือช่วง 0552–0581')
    low, high = int(match[1]), int(match[2] or match[1])
    if low > high:
        raise ValueError('รหัสเริ่มต้นต้องไม่มากกว่ารหัสสุดท้าย')
    return low, high


def range_indexes(rows, bounds):
    low, high = bounds
    return [i for i, row in enumerate(rows)
            if (code := str(row.get('imageId', ''))).isdecimal() and low <= int(code) <= high]


def review_groups(rows, batches, limit=25):
    groups = []
    known = {image_id for batch in batches for image_id in batch['ids']
             if isinstance(image_id, str) and re.fullmatch(r'\d+', image_id)}
    linked = {r['imageId'] for r in rows if re.fullmatch(r'\d+', str(r.get('imageId', '')))}
    # Keep journal priority, but let the latest-ID window cross batch boundaries.
    ids = set(sorted(linked, key=int)[-limit:])
    indexes = span_for_ids(rows, ids) if ids else list(range(min(limit, len(rows))))
    # Don't start an extra page with only the unlinked neighbour of a full window.
    if len(ids) == limit and not rows[indexes[-1]].get('imageId'):
        indexes.pop()
    latest = (LATEST, [i for i in indexes if not rows[i].get('imageId') or rows[i]['imageId'] in ids])
    for batch in batches:
        indexes = span_for_ids(rows, set(batch['ids']))
        if indexes and not any(indexes == group[1] for group in groups):
            groups.append(('ชุดบันทึก ' + batch['label'], indexes))
    newer = max(map(int, linked), default=-1) > max(map(int, known), default=-1)
    groups.insert(0 if newer else len(groups), latest)
    groups.append(('ทั้งระดับ — รวมคำที่ไม่มีรูป', list(range(len(rows)))))
    return groups


def read_picture(workspace, row):
    image_id, extension = str(row.get('imageId', '')), str(row.get('imageExtension', 'webp'))
    if not re.fullmatch(r'\d{4,}', image_id) or not re.fullmatch(r'[A-Za-z0-9]+', extension):
        return None
    try:
        with Image.open(workspace / 'visual/images' / f'{image_id}.{extension}') as im:
            im.load()
            return im.convert('RGBA')
    except (OSError, ValueError, UnidentifiedImageError, Image.DecompressionBombError):
        return None


class QuickImageReview(ttk.Frame):
    def __init__(self, parent, workspace):
        super().__init__(parent)
        self.workspace = Path(workspace)
        self.rows, self.groups, self.indexes, self.page_indexes = [], [], [], []
        self.position = 0
        self.photos, self.cards, self.fingerprints = [], {}, {}
        self.loaded = False
        self.level = tk.StringVar(value=next(iter(LEVEL_NAMES.values())))
        self.filter = tk.StringVar(value='รอตรวจ')
        self.page_size = tk.StringVar(value='25')
        self.latest_limit = tk.StringVar(value='25')
        self.active_range = None
        self.return_page = 0
        self.card_size = tk.StringVar(value='กลาง')
        bar = ttk.Frame(self, padding=6); bar.pack(fill='x')
        self.level_box = ttk.Combobox(bar, textvariable=self.level, values=list(LEVEL_NAMES.values()), state='readonly', width=17)
        self.level_box.pack(side='left')
        self.level_box.bind('<<ComboboxSelected>>', lambda _: self.run(lambda: self.reload(reset=True)))
        self.batch_box = ttk.Combobox(bar, state='readonly', width=40)
        self.batch_box.pack(side='left', padx=6, fill='x', expand=True)
        self.batch_box.bind('<<ComboboxSelected>>', lambda _: self.run(self.change_group))
        StudioButton(bar, text='โหลดล่าสุด', command=lambda: self.run(lambda: self.reload(reset=True))).pack(side='left')
        options = ttk.Frame(self, padding=6); options.pack(fill='x')
        ttk.Label(options, text='รูปล่าสุด').pack(side='left')
        self.limit_box = ttk.Combobox(options, textvariable=self.latest_limit, values=LIMITS, state='readonly', width=5)
        self.limit_box.pack(side='left', padx=4)
        self.limit_box.bind('<<ComboboxSelected>>', lambda _: self.run(self.change_limit))
        for label, variable, values, width in [('แสดง', self.filter, ['รอตรวจ', 'ยืนยันแล้ว', 'ไม่มีรูป', 'ทั้งหมด'], 12),
                                               ('คำต่อชุด', self.page_size, ['25', '50'], 5),
                                               ('ขนาดภาพ', self.card_size, ['เล็ก', 'กลาง', 'ใหญ่'], 7)]:
            ttk.Label(options, text=label).pack(side='left', padx=(6, 3))
            box = ttk.Combobox(options, textvariable=variable, values=values, state='readonly', width=width)
            box.pack(side='left')
            box.bind('<<ComboboxSelected>>', lambda _, v=variable: self.run(self.layout_change if v is self.card_size else self.select_group))
        StudioButton(options, text='ย้อนกลับการลบล่าสุด', command=lambda: self.run(self.undo)).pack(side='right')
        search = ttk.Frame(self, padding=(6, 0)); search.pack(fill='x')
        ttk.Label(search, text='รหัสรูปทั้งระดับ').pack(side='left')
        self.range_entry = ttk.Entry(search, width=17)
        self.range_entry.pack(side='left', padx=5)
        self.range_entry.bind('<Return>', lambda _: self.run(self.search_range))
        self.range_entry.bind('<Escape>', lambda _: self.run(self.clear_range))
        StudioButton(search, text='ค้นหา', command=lambda: self.run(self.search_range)).pack(side='left')
        StudioButton(search, text='ล้างช่วง', command=lambda: self.run(self.clear_range)).pack(side='left', padx=5)
        self.range_hint = ttk.Label(search, text='เช่น 0552 หรือ 0552–0581')
        self.range_hint.pack(side='left')
        nav = ttk.Frame(self, padding=6); nav.pack(fill='x')
        self.previous = StudioButton(nav, text='ก่อนหน้า', command=lambda: self.run(lambda: self.move(-1))); self.previous.pack(side='left')
        self.next = StudioButton(nav, text='ถัดไป', command=lambda: self.run(lambda: self.move(1))); self.next.pack(side='left', padx=6)
        self.counter = ttk.Label(nav); self.counter.pack(side='left', padx=10)
        self.confirm_all = StudioButton(nav, command=lambda: self.run(self.confirm_page)); self.confirm_all.pack(side='right')
        self.notice = ttk.Label(self, text='ยืนยันชุดนี้ครอบคลุมการ์ดทั้งหมดในหน้านี้ รวมส่วนที่เลื่อนลงไปดู', padding=6)
        self.notice.pack(fill='x')
        area = ttk.Frame(self); area.pack(fill='both', expand=True)
        self.canvas = tk.Canvas(area, highlightthickness=0)
        scroll = ttk.Scrollbar(area, orient='vertical', command=self.canvas.yview)
        scroll.pack(side='right', fill='y'); self.canvas.pack(side='left', fill='both', expand=True)
        self.canvas.configure(yscrollcommand=scroll.set)
        self.grid_frame = ttk.Frame(self.canvas)
        self.grid_window = self.canvas.create_window(0, 0, anchor='nw', window=self.grid_frame)
        self.grid_frame.bind('<Configure>', lambda _: self.canvas.configure(scrollregion=self.canvas.bbox('all')))
        self.canvas.bind('<Configure>', self.resize)
        self.bind_class('QuickReviewWheel', '<MouseWheel>', self.scroll_cards)
        self.tag_scroll_area(area)
        self.resize_job = None
        self.loading = ImageLoading(self)

    def tag_scroll_area(self, widget):
        tags = widget.bindtags()
        if 'QuickReviewWheel' not in tags:
            widget.bindtags(('QuickReviewWheel',) + tags)
        for child in widget.winfo_children():
            self.tag_scroll_area(child)

    def scroll_cards(self, event):
        self.canvas.yview_scroll(-int(event.delta / 120), 'units')
        return 'break'

    @property
    def level_key(self):
        return next(k for k, v in LEVEL_NAMES.items() if v == self.level.get())

    def run(self, action):
        try:
            action()
        except Exception as exc:
            messagebox.showerror('ตรวจรูปไว', str(exc), parent=self)

    def reload(self, reset=False):
        with self.loading.task('กำลังอ่านรายการรูป'):
            self.load_review(reset)

    def load_review(self, reset):
        if reset:
            self.reset_range()
        recover(self.workspace)
        self.state = ReviewState(self.workspace)
        saved = self.state.data['view']
        if not self.loaded and not reset:
            if saved.get('level') in LEVEL_NAMES:
                self.level.set(LEVEL_NAMES[saved['level']])
            for variable, name, allowed in [(self.filter, 'filter', ['รอตรวจ','ยืนยันแล้ว','ไม่มีรูป','ทั้งหมด']),
                                            (self.latest_limit, 'latest_limit', LIMITS),
                                            (self.page_size, 'page_size', ['25','50']), (self.card_size, 'card_size', ['เล็ก','กลาง','ใหญ่'])]:
                if saved.get(name) in allowed: variable.set(saved[name])
        self.repo = repo = Repository(self.workspace)
        self.rows = catalog_rows(repo, self.level_key)
        try: batches = saved_batches(repo)
        except (OSError, ValueError, KeyError, TypeError): batches = []
        self.batches = batches
        self.groups = review_groups(self.rows, batches, int(self.latest_limit.get()))
        previous_group = self.batch_box.get() if self.loaded else saved.get('group')
        if previous_group in ('ล่าสุดจากคลัง (ช่วงรูปใหม่และคำถัดไป)', 'ช่วงล่าสุดในคลัง'):
            previous_group = LATEST
        self.batch_box.configure(values=[g[0] for g in self.groups])
        choice = next((i for i, g in enumerate(self.groups) if g[0] == previous_group), 0) if not reset else 0
        self.batch_box.current(choice)
        self.fingerprints = {self.key(i): fingerprint(self.workspace, row) for i, row in enumerate(self.rows)}
        old_page = self.position if self.loaded else max(0, int(saved.get('page', 0)))
        self.loaded = True
        self.select_group(page=old_page if not reset else 0, remember=reset)
        if not reset and not self.active_range and saved.get('group') == self.batch_box.get():
            anchor = next((i for i,r in enumerate(self.rows) if r['word']==saved.get('anchor')), None)
            if anchor is not None:
                place = next((n for n,i in enumerate(self.indexes) if i>=anchor), 0)
                page = place // int(self.page_size.get())
                if page != self.position:
                    self.position = page
                    self.show()

    def key(self, index):
        return self.level_key + ':' + self.rows[index]['word']

    def status(self, index):
        fp = self.fingerprints.get(self.key(index))
        if not fp: return 'ไม่มีรูป'
        return 'ยืนยันแล้ว' if self.state.data['confirmed'].get(self.key(index)) == fp else 'รอตรวจ'

    def view_settings(self):
        if self.active_range:
            return self.state.data['view'].copy()
        return dict(level=self.level_key, group=self.batch_box.get(), filter=self.filter.get(),
                                 latest_limit=self.latest_limit.get(),
                                 page_size=self.page_size.get(), card_size=self.card_size.get(), page=self.position,
                                 anchor=self.rows[self.page_indexes[0]]['word'] if self.page_indexes else '')

    def remember(self):
        if not self.active_range:
            self.state.remember(self.view_settings())

    def change_limit(self):
        self.groups = review_groups(self.rows, self.batches, int(self.latest_limit.get()))
        self.batch_box.set(LATEST)
        self.change_group()

    def reset_range(self):
        self.active_range = None
        self.range_entry.delete(0, 'end')
        self.range_hint.configure(text='เช่น 0552 หรือ 0552–0581')

    def change_group(self):
        self.reset_range()
        self.select_group()

    def search_range(self):
        text = self.range_entry.get().strip()
        if not text:
            return self.clear_range()
        bounds = parse_range(text)
        if not self.active_range:
            self.return_page = self.position
        self.active_range = bounds
        self.range_hint.configure(text=f'กำลังดู {text} จากทั้งระดับ')
        self.select_group()

    def clear_range(self):
        page = self.return_page if self.active_range else self.position
        self.reset_range()
        self.select_group(page)

    def select_group(self, page=0, remember=True, reset_scroll=True):
        source = (range_indexes(self.rows, self.active_range) if self.active_range
                  else self.groups[self.batch_box.current()][1])
        self.indexes = [i for i in source if self.filter.get() == 'ทั้งหมด' or self.status(i) == self.filter.get()]
        def count_ids(indexes):
            return len({self.rows[i]['imageId'] for i in indexes if self.rows[i].get('imageId')})
        self.image_counts = f'{count_ids(self.indexes)}/{count_ids(source)} รหัสรูป'
        self.position = min(page, max(0, (len(self.indexes) - 1) // int(self.page_size.get())))
        self.show(reset_scroll=reset_scroll)
        if remember: self.remember()

    def move(self, step):
        self.position = max(0, min(max(0, (len(self.indexes)-1)//int(self.page_size.get())), self.position + step))
        self.show(); self.remember()

    def layout_change(self):
        self.show(); self.remember()

    def resize(self, event):
        self.canvas.itemconfigure(self.grid_window, width=event.width)
        if self.loaded:
            if self.resize_job: self.after_cancel(self.resize_job)
            self.resize_job = self.after(100, self.reflow)

    def destroy(self):
        if self.resize_job:
            self.after_cancel(self.resize_job)
            self.resize_job = None
        super().destroy()

    def reflow(self):
        self.resize_job = None
        self.show(reset_scroll=False)

    def show(self, reset_scroll=True):
        with self.loading.task('กำลังโหลดรูป'):
            self.render_cards(reset_scroll)

    def render_cards(self, reset_scroll):
        for child in self.grid_frame.winfo_children(): child.destroy()
        self.photos, self.cards = [], {}
        size = {'เล็ก': 140, 'กลาง': 180, 'ใหญ่': 250}[self.card_size.get()]
        width = max(250, self.canvas.winfo_width())
        columns = max(1, width // (size + 40))
        for col in range(12): self.grid_frame.columnconfigure(col, weight=0)
        for col in range(columns): self.grid_frame.columnconfigure(col, weight=1, uniform='cards')
        start = self.position * int(self.page_size.get())
        self.page_indexes = self.indexes[start:start + int(self.page_size.get())]
        if self.page_indexes:
            self.loading.phase('กำลังโหลดรูป', len(self.page_indexes))
        for offset, index in enumerate(self.page_indexes):
            row = self.rows[index]
            card = ttk.Frame(self.grid_frame, padding=8, relief='solid', borderwidth=1)
            card.grid(row=offset//columns, column=offset%columns, sticky='nsew', padx=4, pady=4)
            picture = read_picture(self.workspace, row)
            image_box = ttk.Frame(card, width=size, height=size); image_box.pack(); image_box.pack_propagate(False)
            label = ttk.Label(image_box, text='ไม่มีรูป', anchor='center'); label.pack(fill='both', expand=True)
            if picture:
                picture.thumbnail((size, size), Image.Resampling.LANCZOS)
                photo = ImageTk.PhotoImage(picture, master=self); self.photos.append(photo)
                label.configure(image=photo, text='', cursor='hand2')
                label.bind('<Button-1>', lambda _, i=index: self.expand(i))
            ttk.Label(card, text=row['word'], font=('Tahoma', 15, 'bold'), wraplength=size+10, anchor='center').pack(fill='x')
            ttk.Label(card, text=row['meaning'], font=('Tahoma', 11), wraplength=size+10, anchor='center').pack(fill='x', pady=3)
            color = {'ยืนยันแล้ว':'#176139', 'รอตรวจ':'#855000', 'ไม่มีรูป':'#9b302b'}[self.status(index)]
            status_label = ttk.Label(card, text=self.status(index), foreground=color, anchor='center'); status_label.pack(fill='x')
            buttons = ttk.Frame(card); buttons.pack(pady=(5, 0))
            confirm = StudioButton(buttons, text='ยืนยัน', width=7, command=lambda i=index: self.run(lambda: self.confirm([i])))
            confirm.pack(side='left')
            confirm.configure(state='normal' if self.status(index)=='รอตรวจ' else 'disabled')
            delete = StudioButton(buttons, text='ลบรูป', width=7, command=lambda i=index: self.run(lambda: self.delete(i)))
            delete.pack(side='left', padx=(4, 0)); delete.configure(state='normal' if row.get('imageId') else 'disabled')
            edit = StudioButton(card, text='แก้ไขคำศัพท์', command=lambda i=index: self.run(lambda: self.edit_word(i)))
            edit.pack(fill='x', pady=(4, 0))
            self.cards[index] = dict(status=status_label, confirm=confirm, edit=edit, image=label)
            self.loading.step(offset + 1)
        if not self.page_indexes: ttk.Label(self.grid_frame, text='ไม่มีรายการในตัวกรองนี้', padding=30).pack()
        self.tag_scroll_area(self.grid_frame)
        self.update_counter()
        if reset_scroll:
            # Resize the scroll region before moving; the old page may have been much taller.
            self.grid_frame.update_idletasks()
            self.canvas.configure(scrollregion=self.canvas.bbox('all'))
            self.canvas.yview_moveto(0)

    def update_counter(self):
        pages = max(1, (len(self.indexes)+int(self.page_size.get())-1)//int(self.page_size.get()))
        pending = sum(self.status(i)=='รอตรวจ' for i in self.page_indexes)
        self.counter.configure(text=f'ชุด {self.position+1}/{pages} · หน้านี้ {len(self.page_indexes)} คำ · รอตรวจ {pending} · หลังกรอง {self.image_counts}')
        self.confirm_all.configure(text=f'ยืนยันชุดนี้ {pending} คำ', state='normal' if pending else 'disabled')
        self.previous.configure(state='normal' if self.position else 'disabled')
        self.next.configure(state='normal' if self.position+1<pages else 'disabled')

    def confirm_page(self):
        self.confirm([i for i in self.page_indexes if self.status(i)=='รอตรวจ'], advance=True)

    def confirm(self, indexes, *, advance=False):
        if not indexes:
            return
        self.state.confirm(self.level_key, [self.rows[i] for i in indexes], self.fingerprints,
                           repo=self.repo, view=self.view_settings())
        old_page = self.position
        if self.filter.get() == 'รอตรวจ':
            # Confirmed cards disappear, so the following cards shift into the same page.
            self.select_group(page=old_page, reset_scroll=advance)
            if not advance and self.position != old_page:
                self.canvas.yview_moveto(0)
        elif advance:
            size = int(self.page_size.get())
            split = (old_page + 1) * size
            # In "All", confirmed cards stay visible. Find the next page with pending cards.
            next_pending = next((n for n in (*range(split, len(self.indexes)), *range(min(split, len(self.indexes))))
                                 if self.status(self.indexes[n]) == 'รอตรวจ'), None)
            if next_pending is not None:
                self.position = next_pending // size
            self.show(reset_scroll=next_pending is not None)
            if self.position != old_page:
                self.remember()
        else:
            for i in indexes:
                if i in self.cards:
                    self.cards[i]['status'].configure(text=self.status(i), foreground='#176139')
                    self.cards[i]['confirm'].configure(state='disabled')
            self.update_counter()
        notice = 'บันทึกสถานะแล้ว'
        if advance:
            remaining = sum(self.status(i) == 'รอตรวจ' for i in self.indexes)
            notice += (f' • แสดงชุดรอตรวจถัดไป เหลือ {remaining} คำ' if remaining
                       else ' • ตรวจครบแล้วในรายการที่เลือก')
        self.notice.configure(text=notice)

    def load_preview(self, index):
        with self.loading.task('กำลังเปิดรูป'):
            picture = read_picture(self.workspace, self.rows[index])
            self.loading.step(1)
            return picture

    def expand(self, index):
        picture = self.load_preview(index)
        if picture is None: return
        popup = tk.Toplevel(self); popup.title('ขยายภาพ — ' + self.rows[index]['word'])
        bound = min(self.winfo_screenwidth()-100, self.winfo_screenheight()-150)
        ratio = min(bound/picture.width, bound/picture.height)
        picture = picture.resize((round(picture.width*ratio), round(picture.height*ratio)), Image.Resampling.LANCZOS)
        photo = ImageTk.PhotoImage(picture, master=popup)
        label = ttk.Label(popup, image=photo); label.image = photo; label.pack(padx=12, pady=12)
        popup.bind('<Escape>', lambda _: popup.destroy())

    def delete(self, index):
        self.check_current(index)
        level, word = self.level_key, self.rows[index]['word']
        plan = deletion_plan(self.workspace, level, word)
        popup = tk.Toplevel(self); popup.title('ตรวจผลกระทบก่อนลบรูป'); popup.transient(self.winfo_toplevel())
        popup.grab_set()
        popup.bind('<Escape>', lambda _: popup.destroy())
        im = self.load_preview(index)
        if im:
            im.thumbnail((200, 200)); photo = ImageTk.PhotoImage(im, master=popup)
            label = ttk.Label(popup, image=photo); label.image=photo; label.pack(pady=8)
        ttk.Label(popup, text=plan['picture'].name + '\nคำที่ใช้ภาพนี้ทั้งหมด', padding=8).pack()
        listing = tk.Text(popup, width=60, height=min(10, len(plan['shared'])+1))
        listing.insert('1.0', '\n'.join(l+': '+w for l,w in plan['shared'])); listing.configure(state='disabled'); listing.pack(padx=12)
        def execute(all_shared):
            plan['repo'].ensure_current()
            self.check_current(index)
            fresh = deletion_plan(self.workspace, level, word, True) if all_shared else plan
            if fresh['shared'] != plan['shared'] or fresh['picture'] != plan['picture'] or fresh['image_hash'] != plan['image_hash']:
                raise ValueError('รายการที่ใช้ภาพเปลี่ยนแล้ว กรุณาเปิดหน้าสรุปใหม่')
            detail = f"ถอนภาพจาก {len(fresh['selected'])} คำ" + (' และลบไฟล์รูป' if fresh['delete_file'] else ' โดยเก็บไฟล์รูปให้คำอื่น')
            if fresh['prune']: detail += f"\nเพื่อจำกัดสำรอง 10 ครั้ง/100 MB จะทิ้งสำรองเก่า {len(fresh['prune'])} ครั้ง"
            if messagebox.askyesno('ยืนยันการลบ', detail + '\nดำเนินการหรือไม่?', parent=popup):
                apply_delete(self.workspace, fresh); popup.destroy(); self.refresh_cards()
                self.event_generate('<<QuickImagesChanged>>')
        StudioButton(popup, text='ถอนเฉพาะคำนี้' if len(plan['shared'])>1 else 'ถอนการผูกและลบรูป', command=lambda:self.run(lambda:execute(False))).pack(pady=6)
        if len(plan['shared'])>1:
            StudioButton(popup, text='ถอนทุกคำที่ใช้และลบไฟล์รูป', command=lambda:self.run(lambda:execute(True))).pack(pady=6)
        StudioButton(popup, text='ยกเลิก', command=popup.destroy).pack(pady=6)

    def undo(self):
        undo_delete(self.workspace); self.refresh_cards()
        self.event_generate('<<QuickImagesChanged>>')
        self.notice.configure(text='ย้อนกลับการลบล่าสุดแล้ว')

    def edit_word(self, index):
        self.repo.ensure_current()
        level = self.level_key
        WordEditor(self, level, LEVEL_NAMES[level], self.rows[index],
                   self.fingerprints.get(self.key(index)), lambda: self.run(self.word_saved))

    def word_saved(self):
        self.refresh_cards()
        self.event_generate('<<QuickImagesChanged>>')

    def check_current(self, index):
        row = self.rows[index]
        current = Repository(self.workspace).unique(self.level_key, row['word'])['data']
        if current != row or fingerprint(self.workspace, current) != self.fingerprints.get(self.key(index)):
            raise ValueError('ข้อมูลหรือรูปเปลี่ยนหลังเปิดชุด กรุณาโหลดล่าสุดก่อน')

    def refresh_cards(self):
        with self.loading.task('กำลังอ่านรายการรูป'):
            self.refresh_catalog()

    def refresh_catalog(self):
        self.repo = Repository(self.workspace)
        self.rows = catalog_rows(self.repo, self.level_key)
        self.state = ReviewState(self.workspace)
        self.fingerprints = {self.key(i): fingerprint(self.workspace,row) for i,row in enumerate(self.rows)}
        self.show(reset_scroll=False)


