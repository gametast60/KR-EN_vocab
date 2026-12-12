"""Paged image review grid in vocabulary source order."""
import re
import tkinter as tk
from tkinter import ttk, messagebox
from pathlib import Path
from PIL import Image, ImageTk, UnidentifiedImageError
from vocab_studio_data import Repository, FILES
from studio_review import saved_batches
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


def review_groups(rows, batches):
    groups = []
    known = {image_id for batch in batches for image_id in batch['ids']
             if isinstance(image_id, str) and re.fullmatch(r'\d+', image_id)}
    linked = {r['imageId'] for r in rows if re.fullmatch(r'\d+', str(r.get('imageId', '')))}
    # Direct additions have no Studio journal. Use the newest unrecorded IDs to
    # locate a source span, never to order the displayed vocabulary. No mtime or
    # metadata is written, and missing files still count as linked rows.
    newer = {i for i in linked if i not in known and int(i) > max(map(int, known), default=-1)}
    if newer:
        ids = set(sorted(newer, key=int)[-25:])
        groups.append(('ล่าสุดจากคลัง (ช่วงรูปใหม่และคำถัดไป)', span_for_ids(rows, ids)))
    for batch in batches:
        indexes = span_for_ids(rows, set(batch['ids']))
        if indexes and not any(indexes == group[1] for group in groups):
            groups.append(('ชุดบันทึก ' + batch['label'], indexes))
    if not groups:
        ids = set(sorted(linked, key=int)[-25:])
        indexes = span_for_ids(rows, ids) if ids else list(range(min(25, len(rows))))
        groups.append(('ช่วงล่าสุดในคลัง', indexes))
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
        self.card_size = tk.StringVar(value='กลาง')
        bar = ttk.Frame(self, padding=6); bar.pack(fill='x')
        self.level_box = ttk.Combobox(bar, textvariable=self.level, values=list(LEVEL_NAMES.values()), state='readonly', width=17)
        self.level_box.pack(side='left')
        self.level_box.bind('<<ComboboxSelected>>', lambda _: self.run(lambda: self.reload(reset=True)))
        self.batch_box = ttk.Combobox(bar, state='readonly', width=40)
        self.batch_box.pack(side='left', padx=6, fill='x', expand=True)
        self.batch_box.bind('<<ComboboxSelected>>', lambda _: self.run(self.select_group))
        ttk.Button(bar, text='โหลดล่าสุด', command=lambda: self.run(lambda: self.reload(reset=True))).pack(side='left')
        options = ttk.Frame(self, padding=6); options.pack(fill='x')
        for label, variable, values, width in [('แสดง', self.filter, ['รอตรวจ', 'ยืนยันแล้ว', 'ไม่มีรูป', 'ทั้งหมด'], 12),
                                               ('คำต่อชุด', self.page_size, ['25', '50'], 5),
                                               ('ขนาดภาพ', self.card_size, ['เล็ก', 'กลาง', 'ใหญ่'], 7)]:
            ttk.Label(options, text=label).pack(side='left', padx=(6, 3))
            box = ttk.Combobox(options, textvariable=variable, values=values, state='readonly', width=width)
            box.pack(side='left')
            box.bind('<<ComboboxSelected>>', lambda _, v=variable: self.run(self.layout_change if v is self.card_size else self.select_group))
        ttk.Button(options, text='ย้อนกลับการลบล่าสุด', command=lambda: self.run(self.undo)).pack(side='right')
        nav = ttk.Frame(self, padding=6); nav.pack(fill='x')
        self.previous = ttk.Button(nav, text='ก่อนหน้า', command=lambda: self.run(lambda: self.move(-1))); self.previous.pack(side='left')
        self.next = ttk.Button(nav, text='ถัดไป', command=lambda: self.run(lambda: self.move(1))); self.next.pack(side='left', padx=6)
        self.counter = ttk.Label(nav); self.counter.pack(side='left', padx=10)
        self.confirm_all = ttk.Button(nav, command=lambda: self.run(self.confirm_page)); self.confirm_all.pack(side='right')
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
        self.bind_class('QuickReviewWheel', '<MouseWheel>', lambda e: self.canvas.yview_scroll(-int(e.delta / 120), 'units'))
        self.resize_job = None

    @property
    def level_key(self):
        return next(k for k, v in LEVEL_NAMES.items() if v == self.level.get())

    def run(self, action):
        try:
            action()
        except Exception as exc:
            messagebox.showerror('ตรวจรูปไว', str(exc), parent=self)

    def reload(self, reset=False):
        recover(self.workspace)
        self.state = ReviewState(self.workspace)
        saved = self.state.data['view']
        if not self.loaded and not reset:
            if saved.get('level') in LEVEL_NAMES:
                self.level.set(LEVEL_NAMES[saved['level']])
            for variable, name, allowed in [(self.filter, 'filter', ['รอตรวจ','ยืนยันแล้ว','ไม่มีรูป','ทั้งหมด']),
                                            (self.page_size, 'page_size', ['25','50']), (self.card_size, 'card_size', ['เล็ก','กลาง','ใหญ่'])]:
                if saved.get(name) in allowed: variable.set(saved[name])
        repo = Repository(self.workspace)
        self.rows = catalog_rows(repo, self.level_key)
        try: batches = saved_batches(repo)
        except (OSError, ValueError, KeyError, TypeError): batches = []
        self.groups = review_groups(self.rows, batches)
        previous_group = self.batch_box.get() if self.loaded else saved.get('group')
        self.batch_box.configure(values=[g[0] for g in self.groups])
        choice = next((i for i, g in enumerate(self.groups) if g[0] == previous_group), 0) if not reset else 0
        self.batch_box.current(choice)
        self.fingerprints = {self.key(i): fingerprint(self.workspace, row) for i, row in enumerate(self.rows)}
        old_page = self.position if self.loaded else max(0, int(saved.get('page', 0)))
        self.loaded = True
        self.select_group(page=old_page if not reset else 0, remember=False)
        if not reset and saved.get('group') == self.batch_box.get():
            anchor = next((i for i,r in enumerate(self.rows) if r['word']==saved.get('anchor')), None)
            if anchor is not None:
                place = next((n for n,i in enumerate(self.indexes) if i>=anchor), 0)
                self.position = place // int(self.page_size.get())
                self.show()

    def key(self, index):
        return self.level_key + ':' + self.rows[index]['word']

    def status(self, index):
        fp = self.fingerprints.get(self.key(index))
        if not fp: return 'ไม่มีรูป'
        return 'ยืนยันแล้ว' if self.state.data['confirmed'].get(self.key(index)) == fp else 'รอตรวจ'

    def remember(self):
        self.state.remember(dict(level=self.level_key, group=self.batch_box.get(), filter=self.filter.get(),
                                 page_size=self.page_size.get(), card_size=self.card_size.get(), page=self.position,
                                 anchor=self.rows[self.page_indexes[0]]['word'] if self.page_indexes else ''))

    def select_group(self, page=0, remember=True):
        source = self.groups[self.batch_box.current()][1]
        self.indexes = [i for i in source if self.filter.get() == 'ทั้งหมด' or self.status(i) == self.filter.get()]
        self.position = min(page, max(0, (len(self.indexes) - 1) // int(self.page_size.get())))
        self.show()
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

    def reflow(self):
        self.resize_job = None
        self.show(reset_scroll=False)

    def show(self, reset_scroll=True):
        for child in self.grid_frame.winfo_children(): child.destroy()
        self.photos, self.cards = [], {}
        size = {'เล็ก': 140, 'กลาง': 180, 'ใหญ่': 250}[self.card_size.get()]
        width = max(250, self.canvas.winfo_width())
        columns = max(1, width // (size + 40))
        for col in range(12): self.grid_frame.columnconfigure(col, weight=0)
        for col in range(columns): self.grid_frame.columnconfigure(col, weight=1, uniform='cards')
        start = self.position * int(self.page_size.get())
        self.page_indexes = self.indexes[start:start + int(self.page_size.get())]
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
            status_label = ttk.Label(card, text=self.status(index), anchor='center'); status_label.pack(fill='x')
            buttons = ttk.Frame(card); buttons.pack(pady=(5, 0))
            confirm = ttk.Button(buttons, text='ยืนยัน', width=7, command=lambda i=index: self.run(lambda: self.confirm([i])))
            confirm.pack(side='left')
            confirm.configure(state='normal' if self.status(index)=='รอตรวจ' else 'disabled')
            delete = ttk.Button(buttons, text='ลบรูป', width=7, command=lambda i=index: self.run(lambda: self.delete(i)))
            delete.pack(side='left', padx=(4, 0)); delete.configure(state='normal' if row.get('imageId') else 'disabled')
            self.cards[index] = dict(status=status_label, confirm=confirm, image=label)
            def wheel_tags(widget):
                widget.bindtags(('QuickReviewWheel',) + widget.bindtags())
                for child in widget.winfo_children(): wheel_tags(child)
            wheel_tags(card)
        if not self.page_indexes: ttk.Label(self.grid_frame, text='ไม่มีรายการในตัวกรองนี้', padding=30).pack()
        self.update_counter()
        if reset_scroll: self.canvas.yview_moveto(0)

    def update_counter(self):
        pages = max(1, (len(self.indexes)+int(self.page_size.get())-1)//int(self.page_size.get()))
        pending = sum(self.status(i)=='รอตรวจ' for i in self.page_indexes)
        self.counter.configure(text=f'ชุด {self.position+1}/{pages} · {len(self.page_indexes)} คำ · รอตรวจ {pending}')
        self.confirm_all.configure(text=f'ยืนยันชุดนี้ {pending} คำ', state='normal' if pending else 'disabled')
        self.previous.configure(state='normal' if self.position else 'disabled')
        self.next.configure(state='normal' if self.position+1<pages else 'disabled')

    def confirm_page(self):
        self.confirm([i for i in self.page_indexes if self.status(i)=='รอตรวจ'])

    def confirm(self, indexes):
        self.state.confirm(self.level_key, [self.rows[i] for i in indexes], self.fingerprints)
        for i in indexes:
            if i in self.cards:
                self.cards[i]['status'].configure(text=self.status(i))
                self.cards[i]['confirm'].configure(state='disabled')
        self.update_counter(); self.remember()
        self.notice.configure(text='บันทึกสถานะแล้ว • การ์ดอยู่ที่เดิมจนเปลี่ยนตัวกรองหรือโหลดใหม่')

    def expand(self, index):
        picture = read_picture(self.workspace, self.rows[index])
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
        plan = deletion_plan(self.workspace, self.level_key, self.rows[index]['word'])
        popup = tk.Toplevel(self); popup.title('ตรวจผลกระทบก่อนลบรูป'); popup.transient(self.winfo_toplevel())
        im = read_picture(self.workspace, self.rows[index])
        if im:
            im.thumbnail((200, 200)); photo = ImageTk.PhotoImage(im, master=popup)
            label = ttk.Label(popup, image=photo); label.image=photo; label.pack(pady=8)
        ttk.Label(popup, text=plan['picture'].name + '\nคำที่ใช้ภาพนี้ทั้งหมด', padding=8).pack()
        listing = tk.Text(popup, width=60, height=min(10, len(plan['shared'])+1))
        listing.insert('1.0', '\n'.join(l+': '+w for l,w in plan['shared'])); listing.configure(state='disabled'); listing.pack(padx=12)
        def execute(all_shared):
            plan['repo'].ensure_current()
            self.check_current(index)
            fresh = deletion_plan(self.workspace, self.level_key, self.rows[index]['word'], all_shared)
            detail = f"ถอนภาพจาก {len(fresh['selected'])} คำ" + (' และลบไฟล์รูป' if fresh['delete_file'] else ' โดยเก็บไฟล์รูปให้คำอื่น')
            if fresh['prune']: detail += f"\nเพื่อจำกัดสำรอง 10 ครั้ง/100 MB จะทิ้งสำรองเก่า {len(fresh['prune'])} ครั้ง"
            if messagebox.askyesno('ยืนยันการลบ', detail + '\nดำเนินการหรือไม่?', parent=popup):
                apply_delete(self.workspace, fresh); popup.destroy(); self.refresh_cards()
                self.event_generate('<<QuickImagesChanged>>')
        ttk.Button(popup, text='ถอนเฉพาะคำนี้' if len(plan['shared'])>1 else 'ถอนการผูกและลบรูป', command=lambda:self.run(lambda:execute(False))).pack(pady=6)
        if len(plan['shared'])>1:
            ttk.Button(popup, text='ถอนทุกคำที่ใช้และลบไฟล์รูป', command=lambda:self.run(lambda:execute(True))).pack(pady=6)
        ttk.Button(popup, text='ยกเลิก', command=popup.destroy).pack(pady=6)

    def undo(self):
        undo_delete(self.workspace); self.refresh_cards()
        self.event_generate('<<QuickImagesChanged>>')
        self.notice.configure(text='ย้อนกลับการลบล่าสุดแล้ว')

    def check_current(self, index):
        row = self.rows[index]
        current = Repository(self.workspace).unique(self.level_key, row['word'])['data']
        if current != row or fingerprint(self.workspace, current) != self.fingerprints.get(self.key(index)):
            raise ValueError('ข้อมูลหรือรูปเปลี่ยนหลังเปิดชุด กรุณาโหลดล่าสุดก่อน')

    def refresh_cards(self):
        self.rows = catalog_rows(Repository(self.workspace), self.level_key)
        self.state = ReviewState(self.workspace)
        self.fingerprints = {self.key(i): fingerprint(self.workspace,row) for i,row in enumerate(self.rows)}
        self.show(reset_scroll=False)


