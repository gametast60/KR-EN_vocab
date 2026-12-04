/* New-word source selection. Opening, editing and cancelling this dialog never mutate learning. */
(function (root) {
  'use strict';
  const T = root.PersonalTeacher;
  const { labels, scopeLabel } = root.VocabularyViewHelpers;
  const esc = root.AppHtml.escape;
  function create({ read, cards, showDialog, start }) {
    let pending = null;
    const element = (id) => document.getElementById(id);
    const langOf = (level) => (level.startsWith('english') ? 'en' : 'ko');
    function open(plan) {
      const choice = T.selection(read());
      pending = { plan, seed: String(Date.now()), preview: null };
      showDialog(
        `เติมคำใหม่อีก ${plan.newWanted} คำ`,
        `<form id="teacher-source-form">
        <p>รอบนี้ทวน ${plan.cards.length} คำ + เรียนใหม่ได้อีก ${plan.newWanted} คำ</p>
        <p class="small muted">คำทวน: ${esc(scopeLabel(plan.scope))} · ตัวเลือกด้านล่างใช้กับคำใหม่เท่านั้น</p>
        <fieldset class="section-title"><legend>รูปแบบ</legend>
          <label class="check"><input type="radio" name="new-mode" value="single" ${choice.mode === 'single' ? 'checked' : ''}>ระดับเดียว</label>
          <label class="check"><input type="radio" name="new-mode" value="mixed" ${choice.mode === 'mixed' ? 'checked' : ''}>รวมมิตรหลายระดับ</label>
        </fieldset>
        <div id="teacher-single"><label class="field">ภาษา<select id="teacher-single-language"><option value="ko" ${langOf(choice.single) === 'ko' ? 'selected' : ''}>เกาหลี</option><option value="en" ${langOf(choice.single) === 'en' ? 'selected' : ''}>อังกฤษ</option></select></label><label class="field">ระดับ<select id="teacher-single-level">${T.levels.map((l) => `<option value="${l}" ${l === choice.single ? 'selected' : ''}>${esc(labels[l])}</option>`).join('')}</select></label></div>
        <div id="teacher-mixed">${['ko', 'en']
          .map(
            (lang) =>
              `<fieldset class="teacher-language"><legend><label class="check"><input type="checkbox" data-new-language="${lang}">${lang === 'ko' ? 'เกาหลี' : 'อังกฤษ'}</label></legend><div class="teacher-levels">${T.levels
                .filter((l) => langOf(l) === lang)
                .map(
                  (l) =>
                    `<label class="check"><input type="checkbox" name="new-level" value="${l}" ${choice.levels.includes(l) ? 'checked' : ''}>${esc(labels[l])}</label>`,
                )
                .join('')}</div></fieldset>`,
          )
          .join('')}</div>
        <details class="section-title"><summary>ลดคำใหม่รอบนี้</summary><label class="field">จำนวนคำใหม่<input id="teacher-new-count" type="number" min="0" max="${plan.newWanted}" value="${plan.newWanted}" required></label></details>
        <div id="teacher-source-note" class="section-title" role="status" aria-live="polite"></div>
        <div class="actions"><button id="teacher-source-start" class="primary wide" type="submit">เริ่มเรียน</button><button type="button" data-action="close-dialog" class="quiet wide">ยกเลิก</button></div>
      </form>`,
      );
      singleOptions(choice.single);
      refresh();
    }
    function singleOptions(selected) {
      const lang = element('teacher-single-language').value;
      const pool = T.levels.filter((l) => langOf(l) === lang);
      element('teacher-single-level').innerHTML = pool
        .map(
          (l) =>
            `<option value="${l}" ${l === selected ? 'selected' : ''}>${esc(labels[l])}</option>`,
        )
        .join('');
    }
    function chosen() {
      const form = element('teacher-source-form');
      const mode = form.querySelector('[name=new-mode]:checked').value;
      const mixed = [...form.querySelectorAll('[name=new-level]:checked')].map((el) => el.value);
      const single = element('teacher-single-level').value;
      return { mode, single, levels: mode === 'single' && !mixed.length ? [single] : mixed };
    }
    function refresh() {
      if (!pending || !element('teacher-source-form')) return null;
      const state = read(),
        choice = chosen(),
        now = Date.now();
      element('teacher-single').hidden = choice.mode !== 'single';
      element('teacher-mixed').hidden = choice.mode !== 'mixed';
      for (const lang of ['ko', 'en']) {
        const parent = document.querySelector(`[data-new-language="${lang}"]`);
        const pool = T.levels.filter((l) => langOf(l) === lang),
          selected = pool.filter((l) => choice.levels.includes(l)).length;
        parent.checked = selected === pool.length;
        parent.indeterminate = selected > 0 && selected < pool.length;
      }
      const selected = choice.mode === 'single' ? [choice.single] : choice.levels;
      const count = Number(element('teacher-new-count').value);
      const valid =
        Number.isInteger(count) &&
        count >= 0 &&
        count <= pending.plan.newWanted &&
        selected.length > 0;
      const catalog = cards(),
        reviewIds = new Set(pending.plan.cards.map((c) => c.id));
      const reviews = catalog.filter(
        (c) => reviewIds.has(c.id) && T.readyDate(c, state.items, now),
      );
      // Preserve the already chosen urgency order.
      reviews.sort(
        (a, b) =>
          pending.plan.cards.findIndex((c) => c.id === a.id) -
          pending.plan.cards.findIndex((c) => c.id === b.id),
      );
      const available = catalog.filter(
        (c) => !reviewIds.has(c.id) && T.eligibleNew(c, state.items, now),
      );
      const fresh = valid
        ? T.allocate(
            available,
            state.items,
            count,
            selected,
            T.settings(state).allocation,
            T.randomFor(pending.seed),
          ).cards
        : [];
      const total = reviews.length + fresh.length;
      const distribution = T.levels
        .map((l) => ({ level: l, count: fresh.filter((c) => c.levelId === l).length }))
        .filter((g) => g.count);
      const unknown = distribution.filter(
        (g) => !catalog.some((c) => c.levelId === g.level && T.started(state.items[c.id])),
      );
      const note = element('teacher-source-note');
      note.innerHTML = !selected.length
        ? '<p class="error">เลือกอย่างน้อยหนึ่งระดับ</p>'
        : !valid
          ? '<p class="error">ตรวจจำนวนคำใหม่</p>'
          : `<p>ทวน ${reviews.length} คำ + ใหม่ ${fresh.length} คำ · รวม ${total} คำ</p><p class="small muted">${distribution.map((g) => `${esc(labels[g.level])} ${g.count} คำ`).join(' · ') || 'รอบนี้ไม่เพิ่มคำใหม่'}</p>
        ${fresh.length < count ? `<p class="notice">ระดับที่เลือกมีคำใหม่ที่พร้อมเรียนเพียง ${fresh.length} คำ เปลี่ยนระดับหรือเลือกเพิ่มได้ หรือเริ่มรอบสั้น ${total} คำตามที่มี</p>` : ''}
        ${unknown.length ? `<p class="small muted">ยังไม่พบประวัติการเรียน: ${unknown.map((g) => esc(labels[g.level])).join(', ')}</p>` : ''}
        ${pending.plan.burden + fresh.length >= state.settings.warning && fresh.length ? `<p class="notice">พรุ่งนี้มีนัดทวน ${pending.plan.burden} คำ รอบนี้อาจเพิ่มอีก ${fresh.length} คำ · เรียนต่อได้ หรือลดคำใหม่รอบนี้</p>` : ''}`;
      const button = element('teacher-source-start');
      button.textContent = `เริ่มเรียน ${total} คำ`;
      button.disabled = !valid || !total;
      pending.preview = { reviews, fresh, choice, total, valid };
      return pending.preview;
    }
    function change(event) {
      if (!event.target.closest('#teacher-source-form')) return;
      if (event.target.dataset.newLanguage) {
        const lang = event.target.dataset.newLanguage;
        for (const el of element('teacher-source-form').querySelectorAll('[name=new-level]'))
          if (langOf(el.value) === lang) el.checked = event.target.checked;
      }
      if (event.target.id === 'teacher-single-language') singleOptions('');
      refresh();
    }
    function submit() {
      const before = pending?.preview;
      const latest = refresh();
      if (!latest?.valid || !latest.total) return;
      const signature = (p) => [...p.reviews, ...p.fresh].map((c) => c.id).join('\n');
      if (!before || signature(before) !== signature(latest)) {
        element('teacher-source-note').insertAdjacentHTML(
          'beforeend',
          '<p class="notice">ชุดที่พร้อมเรียนเปลี่ยนแล้ว ตรวจจำนวนล่าสุดและกดเริ่มอีกครั้ง</p>',
        );
        return;
      }
      start(latest.reviews, latest.fresh, latest.choice);
      pending = null;
    }
    return { open, change, submit, refresh };
  }
  root.PersonalTeacherUI = Object.freeze({ create });
})(window);
