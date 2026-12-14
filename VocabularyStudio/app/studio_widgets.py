"""Consistent desktop-button feedback and scoped image loading status."""
from contextlib import contextmanager
from tkinter import TclError, ttk


class StudioButton(ttk.Button):
    def __init__(self, master, *, emphasis=False, **options):
        style = ttk.Style(master)
        if 'Studio.Button.border' not in style.element_names():
            style.element_create('Studio.Button.border', 'from', 'clam', 'Button.border')
            style.element_create('Studio.Button.focus', 'from', 'clam', 'Button.focus')
            for name, base, hover, press, ink, muted in (
                ('Studio.TButton', '#f5f7fa', '#dceafa', '#c1d8f2', '#162e46', '#687786'),
                ('Confirm.Studio.TButton', '#137443', '#0e5f36', '#084b29', '#ffffff', '#52675b'),
            ):
                style.layout(name, [('Studio.Button.border', {'sticky': 'nswe', 'children': [
                    ('Studio.Button.focus', {'sticky': 'nswe', 'children': [
                        ('Button.padding', {'sticky': 'nswe', 'children': [
                            ('Button.label', {'sticky': 'nswe'})]})]})]})])
                style.configure(name, background=base, foreground=ink, padding=(8, 4),
                                bordercolor='#626f7a', focuscolor=ink, relief='raised')
                style.map(name, background=[('disabled', '#e4e8e8'), ('pressed', press), ('active', hover)],
                          foreground=[('disabled', muted)])
        options.setdefault('style', 'Confirm.Studio.TButton' if emphasis else 'Studio.TButton')
        super().__init__(master, **options)
        self.pointer_inside = False
        self.bind('<Enter>', lambda _: self.set_pointer(True), add='+')
        self.bind('<Leave>', lambda _: self.set_pointer(False), add='+')

    def set_pointer(self, inside):
        self.pointer_inside = inside
        super().configure(cursor='hand2' if inside and not self.instate(['disabled']) else '')

    def configure(self, cnf=None, **kw):
        result = super().configure(cnf, **kw)
        if 'state' in kw or isinstance(cnf, dict) and 'state' in cnf:
            self.set_pointer(self.pointer_inside)
        return result

    config = configure

    def state(self, statespec=None):
        result = super().state(statespec)
        if statespec is not None:
            self.set_pointer(self.pointer_inside)
        return result


class StudioNotebook(ttk.Notebook):
    """Main page tabs with visible mouse and current-page states."""
    def __init__(self, master, **options):
        style = ttk.Style(master)
        if 'Studio.Notebook.tab' not in style.element_names():
            style.element_create('Studio.Notebook.tab', 'from', 'clam', 'Notebook.tab')
            style.element_create('Studio.Notebook.focus', 'from', 'clam', 'Notebook.focus')
            name = 'Studio.TNotebook.Tab'
            style.layout(name, [('Studio.Notebook.tab', {'sticky': 'nswe', 'children': [
                ('Studio.Notebook.focus', {'sticky': 'nswe', 'children': [
                    ('Notebook.padding', {'sticky': 'nswe', 'children': [
                        ('Notebook.label', {'sticky': 'nswe'})]})]})]})])
            style.configure(name, padding=(14, 8), background='#f3f6fa',
                            foreground='#183047', bordercolor='#7c91a5',
                            lightcolor='#ffffff', darkcolor='#a1b2c2',
                            focuscolor='#123152', relief='raised')
            style.map(name,
                      background=[('disabled', '#e5e9ee'), ('selected', 'active', '#b2d6ff'),
                                  ('selected', '#c7e2ff'), ('active', '#e1eeff')],
                      foreground=[('disabled', '#596878'), ('selected', '#123152')],
                      bordercolor=[('selected', '#3e6c99'), ('active', '#557da5')],
                      lightcolor=[('selected', '#e6f2ff')],
                      darkcolor=[('selected', '#6a92bf')],
                      padding=[('selected', (14, 8))])
            style.configure('Studio.TNotebook', tabmargins=(4, 3, 4, 0))
        options.setdefault('style', 'Studio.TNotebook')
        super().__init__(master, **options)
        self.bind('<Enter>', self.pointer_over_page, add='+')
        self.bind('<Motion>', self.pointer_over_page, add='+')
        self.bind('<Leave>', lambda _: self.configure(cursor=''), add='+')

    def pointer_over_page(self, event):
        try:
            index = self.index(f'@{event.x},{event.y}')
        except TclError:
            cursor = ''
        else:
            cursor = 'hand2' if self.tab(index, 'state') == 'normal' else ''
        if str(self.cget('cursor')) != cursor:
            self.configure(cursor=cursor)


class ImageLoading:
    def __init__(self, owner):
        self.panel = ttk.Frame(owner, padding=12, relief='ridge')
        self.label = ttk.Label(self.panel, anchor='center')
        self.label.pack(fill='x')
        self.bar = ttk.Progressbar(self.panel, mode='determinate', length=260)
        self.bar.pack(fill='x', pady=(6, 0))
        self.depth = 0

    @contextmanager
    def task(self, title, total=1):
        self.depth += 1
        try:
            self.panel.place(relx=.5, rely=.45, anchor='center')
            self.panel.lift()
            self.phase(title, total)
            yield
        finally:
            self.depth -= 1
            if not self.depth:
                self.panel.place_forget()

    def phase(self, title, total):
        self.title = title
        self.total = max(1, total)
        self.bar.configure(maximum=self.total)
        self.step(0)

    def step(self, value):
        self.label.configure(text=f'{self.title} {value}/{self.total}')
        self.bar.configure(value=value)
        # Paint progress without letting input callbacks re-enter a partial render.
        self.panel.update_idletasks()
