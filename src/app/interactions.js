(() => {
  const find = (s) => document.querySelector(s);
  function make(tag, text, cls = 'quiet') {
    const e = document.createElement(tag);
    e.textContent = text;
    e.className = cls;
    if (tag === 'button') e.type = 'button';
    return e;
  }
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button:not(:disabled)');
    if (!b) return;
    const r = b.getBoundingClientRect();
    b.style.setProperty('--tap-x', e.clientX - r.left + 'px');
    b.style.setProperty('--tap-y', e.clientY - r.top + 'px');
    b.classList.remove('tap-wave');
    void b.offsetWidth;
    b.classList.add('tap-wave');
  });
  function enhance(el) {
    if (el.matches('#edit-form textarea[name=sentence]')) {
      const note = make('small', '', 'muted');
      el.after(note);
      const count = () => (note.textContent = Array.from(el.value).length + ' ตัวอักษร');
      el.addEventListener('input', count);
      count();
    }
    if (el.matches('#edit-form input[required]')) {
      const note = make('small', '', 'error');
      el.after(note);
      note.setAttribute('role', 'status');
      for (const type of ['blur', 'input', 'invalid'])
        el.addEventListener(type, () => {
          note.textContent = el.value.trim()
            ? ''
            : el.name === 'word'
              ? 'กรุณากรอกคำศัพท์'
              : 'กรุณากรอกความหมาย';
          el.setAttribute('aria-invalid', String(!!note.textContent));
        });
    }
    if (
      el.matches(
        '#setting-count,#setting-warning,#teacher-count,#teacher-new-goal,#teacher-new-count',
      ) &&
      !el.closest('.amount-controls')
    ) {
      const group = make('span', '', 'amount-controls'),
        down = make('button', '−'),
        up = make('button', '+'),
        note = make('small', '', 'error');
      el.before(group);
      group.append(down, el, up);
      group.after(note);
      function refresh() {
        const n = el.valueAsNumber;
        note.textContent =
          Number.isInteger(n) && el.validity.valid ? '' : 'กรอกจำนวนเต็ม ' + el.min + '–' + el.max;
        el.setAttribute('aria-invalid', String(!!note.textContent));
        down.disabled = el.disabled || n <= +el.min;
        up.disabled = el.disabled || n >= +el.max;
      }
      for (const b of [down, up]) {
        b.setAttribute('aria-label', b === down ? 'ลดจำนวน' : 'เพิ่มจำนวน');
        b.onclick = () => {
          if (b === down) el.stepDown();
          else el.stepUp();
          for (const type of ['input', 'change'])
            el.dispatchEvent(new Event(type, { bubbles: true }));
        };
      }
      el.addEventListener('input', refresh);
      refresh();
    }
    if (el.matches('.study-card img,dialog img') && !el.complete) {
      el.classList.add('waiting-picture');
      for (const type of ['load', 'error'])
        el.addEventListener(type, () => el.classList.remove('waiting-picture'), { once: true });
    }
    if (el.matches('.study-progress span')) {
      const width = parseFloat(el.style.width);
      if (width > lastWidth && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
        el.animate?.([{ width: lastWidth + '%' }, { width: el.style.width }], 300);
      lastWidth = width;
    }
    if (el.matches('.selected-bar > span') && el.textContent !== lastCount) {
      lastCount = el.textContent;
      el.classList.add('count-pop');
    }
  }
  let lastWidth = 0,
    lastCount = '';
  const targets =
    'input[type=number],textarea[name=sentence],input[required],img,.study-progress span,.selected-bar > span';
  new MutationObserver((records) => {
    for (const r of records)
      for (const el of r.addedNodes) {
        if (el.nodeType !== 1 || !el.isConnected) continue;
        if (el.matches(targets)) enhance(el);
        el.querySelectorAll(targets).forEach(enhance);
      }
    if (!find('.selected-bar')) lastCount = '';
    if (!find('.study-progress')) lastWidth = 0;
  }).observe(document.body, { childList: true, subtree: true });
  window.VocabMotion = {
    copyButtons(word, sentence) {
      function add(action, value, label) {
        const anchor = find('dialog [data-action="' + action + '"]');
        if (!anchor) return;
        const b = make('button', label);
        anchor.after(b);
        b.onclick = async () => {
          b.disabled = true;
          try {
            await navigator.clipboard.writeText(value);
            b.textContent = '✓ คัดลอกแล้ว';
          } catch {
            const field = make('textarea', value, '');
            field.readOnly = true;
            field.setAttribute('aria-label', 'คัดลอกเอง');
            b.after(field);
            field.focus();
            field.select();
            field.onblur = () => field.remove();
            b.textContent = 'เลือกข้อความเพื่อคัดลอกเอง';
          } finally {
            setTimeout(() => {
              b.textContent = label;
              b.disabled = false;
            }, 1600);
          }
        };
      }
      add('detail-speak', word, 'คัดลอกคำ');
      if (sentence) add('sentence-speak', sentence, 'คัดลอกประโยค');
    },
    undoSelection(undo) {
      const list = find('#library-results');
      if (!list) return;
      const toast = make('div', 'ล้างรายการที่เลือกแล้ว ', 'selection-toast'),
        b = make('button', 'ย้อนกลับ');
      toast.setAttribute('role', 'status');
      toast.append(b);
      list.prepend(toast);
      b.onclick = () => {
        if (toast.isConnected) undo();
      };
      setTimeout(() => toast.remove(), 6000);
    },
  };
})();
