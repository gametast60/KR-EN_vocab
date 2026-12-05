/* Source selection is read-only until the learner confirms the round. */
(function (root) {
  'use strict';
  const T = root.PersonalTeacher;
  const { labels } = root.VocabularyViewHelpers;
  const esc = root.AppHtml.escape;
  const langOf = (level) => (level.startsWith('english') ? 'en' : 'ko');
  function create({ read, cards, showDialog, start }) {
    let pending = null;
    const element = (id) => document.getElementById(id);
    function available(mode = pending.mode) {
      const state = read(),
        now = Date.now();
      return [...new Map(cards().map((c) => [c.id, c])).values()].filter((c) =>
        mode === 'due' ? T.readyDate(c, state.items, now) : T.eligibleNew(c, state.items, now),
      );
    }
    function open(mode = 'new', levels = null) {
      pending = { mode, seed: String(Date.now()), preview: null };
      const pool = available(),
        review = mode === 'due';
      const saved = T.selection(read());
      const selected =
        levels || (review ? T.levels : saved.mode === 'single' ? [saved.single] : saved.levels);
      showDialog(
        review ? 'เลือกชุดทวน' : 'เลือกคำใหม่',
        `<form id="teacher-source-form" data-mode="${mode}">
        <p>เลือกได้หลายระดับ หรือเพียงระดับเดียว</p><p class="small muted">สัดส่วนที่ตั้งไว้: เกาหลี ${T.settings(read()).koreanShare}% / อังกฤษ ${100 - T.settings(read()).koreanShare}% · คำค้างเก่าและคำที่ผิดบ่อยมาก่อน ปรับสัดส่วนได้ในตั้งค่า</p>
        <p class="small muted" id="teacher-source-total"></p>
        ${['ko', 'en']
          .map(
            (lang) =>
              `<fieldset class="teacher-language"><legend><label class="check"><input type="checkbox" data-new-language="${lang}">${lang === 'ko' ? 'เกาหลี' : 'อังกฤษ'} <span data-language-count="${lang}"></span></label></legend><div class="teacher-levels">${T.levels
                .filter((l) => langOf(l) === lang)
                .map(
                  (l) =>
                    `<label class="check"><input type="checkbox" name="new-level" value="${l}" ${selected.includes(l) && pool.some((c) => c.levelId === l) ? 'checked' : ''}><span>${esc(labels[l])}</span><span class="small muted" data-level-count="${l}"></span></label>`,
                )
                .join('')}</div></fieldset>`,
          )
          .join('')}
        <label class="field section-title">จำนวนคำต่อรอบ<input id="teacher-new-count" type="number" min="1" max="200" value="${T.settings(read()).count}" required></label>
        ${
          review
            ? `<section id="teacher-topup" class="teacher-topup section-title" hidden>
          <p id="teacher-topup-shortage" role="status" aria-live="polite"></p>
          <label class="check"><input id="teacher-topup-enabled" type="checkbox">เติมคำใหม่ให้ครบจำนวนรอบนี้</label>
          <div id="teacher-topup-sources" hidden>
            <h3>เติมคำใหม่จากระดับไหน?</h3><p class="small muted">เลือกได้หลายระดับ แยกจากระดับที่ทวน</p>
            ${['ko', 'en']
              .map(
                (lang) =>
                  `<fieldset class="teacher-language"><legend>${lang === 'ko' ? 'เกาหลี' : 'อังกฤษ'}</legend><div class="teacher-levels">${T.levels
                    .filter((l) => langOf(l) === lang)
                    .map(
                      (l) =>
                        `<label class="check"><input type="checkbox" name="topup-level" value="${l}"><span>${esc(labels[l])}</span><span class="small muted" data-topup-count="${l}"></span></label>`,
                    )
                    .join('')}</div></fieldset>`,
              )
              .join('')}
            <p class="small muted">กระจายคำสลับภาษาและระดับ ตามการเรียนคำใหม่</p>
          </div>
        </section>`
            : ''
        }
        <div id="teacher-source-note" class="section-title" role="status" aria-live="polite"></div>
        <div class="actions"><button id="teacher-source-start" class="primary wide" type="submit"></button><button type="button" data-action="close-dialog" class="quiet wide">ยกเลิก</button></div>
        </form>`,
      );
      refresh();
    }
    function refresh() {
      const form = element('teacher-source-form');
      if (!pending || !form) return null;
      const state = read(),
        pool = available(),
        review = pending.mode === 'due';
      for (const input of form.querySelectorAll('[name=new-level]')) {
        const count = pool.filter((c) => c.levelId === input.value).length;
        input.disabled = !count;
        if (!count) input.checked = false;
        form.querySelector(`[data-level-count="${input.value}"]`).textContent = `${count} คำ`;
      }
      const selected = [...form.querySelectorAll('[name=new-level]:checked')].map((el) => el.value);
      for (const lang of ['ko', 'en']) {
        const parent = form.querySelector(`[data-new-language="${lang}"]`);
        const active = T.levels.filter(
          (l) => langOf(l) === lang && pool.some((c) => c.levelId === l),
        );
        const chosen = active.filter((l) => selected.includes(l)).length;
        parent.disabled = !active.length;
        parent.checked = !!active.length && chosen === active.length;
        parent.indeterminate = chosen > 0 && chosen < active.length;
        form.querySelector(`[data-language-count="${lang}"]`).textContent =
          `· ${pool.filter((c) => langOf(c.levelId) === lang).length} คำ`;
      }
      element('teacher-source-total').textContent =
        `${review ? 'พร้อมทวน' : 'คำใหม่พร้อมเรียน'}ทั้งหมด ${pool.length} คำ · ทุกภาษาและทุกระดับ`;
      const count = Number(element('teacher-new-count').value);
      const valid = Number.isInteger(count) && count >= 1 && count <= 200 && selected.length > 0;
      const chosenPool = pool.filter((c) => selected.includes(c.levelId));
      const random = T.randomFor(pending.seed);
      const chosen = !valid
        ? []
        : review
          ? T.select(
              chosenPool,
              state.items,
              'due',
              count,
              Date.now(),
              random,
              T.settings(state).koreanShare,
            )
          : T.allocate(
              chosenPool,
              state.items,
              count,
              selected,
              T.settings(state).allocation,
              random,
              T.settings(state).koreanShare,
            ).cards;
      const distribution = T.levels
        .map((level) => ({ level, count: chosen.filter((c) => c.levelId === level).length }))
        .filter((g) => g.count);
      let fresh = review ? [] : chosen;
      let freshLevels = selected;
      let needsSource = false;
      if (review) {
        const gap = valid ? Math.max(0, count - chosen.length) : 0;
        const freshPool = available('new');
        for (const input of form.querySelectorAll('[name=topup-level]')) {
          const availableCount = freshPool.filter((c) => c.levelId === input.value).length;
          input.disabled = !availableCount;
          if (!availableCount) input.checked = false;
          form.querySelector(`[data-topup-count="${input.value}"]`).textContent =
            `${availableCount} คำ`;
        }
        freshLevels = [...form.querySelectorAll('[name=topup-level]:checked')].map(
          (el) => el.value,
        );
        const enabled = element('teacher-topup-enabled').checked;
        element('teacher-topup').hidden = !gap;
        element('teacher-topup-sources').hidden = !enabled;
        element('teacher-topup-shortage').textContent =
          `พร้อมทวน ${chosen.length} จาก ${count} คำ · ขาดอีก ${gap} คำ`;
        needsSource = !!gap && enabled && !freshLevels.length;
        if (gap && enabled && !needsSource) {
          fresh = T.allocate(
            freshPool,
            state.items,
            gap,
            freshLevels,
            T.settings(state).allocation,
            T.randomFor(pending.seed + ':topup'),
            T.settings(state).koreanShare,
          ).cards;
        }
      }
      element('teacher-source-note').innerHTML = !selected.length
        ? `<p class="notice">${pool.length ? 'เลือกอย่างน้อยหนึ่งระดับ' : review ? 'ตอนนี้ไม่มีคำพร้อมทวนแล้ว' : 'ตอนนี้ไม่มีคำใหม่พร้อมเรียน'}</p>`
        : !valid
          ? '<p class="error">เลือกจำนวนคำระหว่าง 1–200</p>'
          : `<p>เลือก ${selected.length} ระดับ · ${review ? 'พร้อมทวน' : 'คำใหม่พร้อมเรียน'} ${chosenPool.length} คำ</p><p>รอบนี้${review ? 'ทวน' : 'เรียนคำใหม่'} ${chosen.length} คำ</p><p class="small muted">${distribution.map((g) => `${esc(labels[g.level])} ${g.count} คำ`).join(' · ')}</p>${chosen.length < count ? `<p class="notice">ระดับที่เลือกมีคำพร้อมเรียนเพียง ${chosen.length} คำ เริ่มรอบสั้นตามที่มี หรือเลือกระดับเพิ่มได้</p>` : ''}${review ? '<p class="small muted">รอบนี้ทวนอย่างเดียว ไม่มีคำใหม่แทรก</p>' : ''}`;
      if (review && valid) {
        const total = chosen.length + fresh.length;
        const freshDistribution = T.levels
          .map((level) => ({ level, count: fresh.filter((c) => c.levelId === level).length }))
          .filter((g) => g.count);
        element('teacher-source-note').innerHTML =
          `<p>เลือก ${selected.length} ระดับ · พร้อมทวน ${chosenPool.length} คำ</p>
          <p>รอบนี้ทวน ${chosen.length} คำ + คำใหม่ ${fresh.length} คำ = รวม ${total} คำ</p>
          ${fresh.length ? `<p class="small muted">คำใหม่: ${freshDistribution.map((g) => `${esc(labels[g.level])} ${g.count} คำ`).join(' · ')}</p>` : ''}
          ${needsSource ? '<p class="notice">เลือกระดับสำหรับคำใหม่อย่างน้อย 1 ระดับ หรือปิดการเติมคำใหม่เพื่อทวนอย่างเดียว</p>' : total < count ? `<p class="notice">${element('teacher-topup-enabled').checked ? `คำใหม่ในระดับที่เลือกมีเพียง ${fresh.length} คำ รอบนี้จึงได้ ${total} จาก ${count} คำ` : `รอบนี้ทวน ${chosen.length} คำได้เลย โดยไม่ต้องเติมคำใหม่`}</p>` : ''}
          <p class="small muted">${fresh.length ? 'ทวนก่อน แล้วต่อด้วยคำใหม่ในรอบเดียว' : 'รอบนี้ทวนอย่างเดียว ไม่มีคำใหม่แทรก'}</p>`;
      }
      if (!review || fresh.length) {
        const plan = T.plan(cards(), state),
          cfg = T.settings(state);
        element('teacher-source-note').insertAdjacentHTML(
          'beforeend',
          `<p class="small muted">วันนี้เริ่มคำใหม่แล้ว ${plan.newToday}/${cfg.newGoal} คำตามเป้าหมาย · เรียนเกินได้</p>${fresh.length && plan.burden + fresh.length >= state.settings.warning ? `<p class="notice">พรุ่งนี้มีนัดทวน ${plan.burden} คำ รอบนี้อาจเพิ่มอีก ${fresh.length} คำ · ลดจำนวนก่อนเริ่มได้</p>` : ''}`,
        );
      }
      const button = element('teacher-source-start');
      const reviews = review ? chosen : [];
      const combined = [...reviews, ...fresh];
      button.textContent = `${review ? (fresh.length ? 'เริ่มรอบ' : 'เริ่มทวน') : 'เริ่มเรียน'} ${combined.length} คำ`;
      button.disabled = !valid || needsSource || !combined.length;
      pending.preview = {
        chosen: combined,
        reviews,
        fresh,
        valid: valid && !needsSource,
        choice: { mode: 'mixed', levels: freshLevels, single: freshLevels[0] || T.levels[0] },
      };
      return pending.preview;
    }
    function change(event) {
      if (!event.target.closest('#teacher-source-form')) return;
      if (event.target.dataset.newLanguage) {
        for (const el of element('teacher-source-form').querySelectorAll('[name=new-level]'))
          if (!el.disabled && langOf(el.value) === event.target.dataset.newLanguage)
            el.checked = event.target.checked;
      }
      refresh();
    }
    function submit() {
      const before = pending?.preview,
        latest = refresh();
      if (!latest?.valid || !latest.chosen.length) return;
      const signature = (p) =>
        JSON.stringify([p.reviews.map((c) => c.id), p.fresh.map((c) => c.id)]);
      if (!before || signature(before) !== signature(latest)) {
        element('teacher-source-note').insertAdjacentHTML(
          'beforeend',
          '<p class="notice">ชุดที่พร้อมเรียนเปลี่ยนแล้ว ตรวจจำนวนล่าสุดและกดเริ่มอีกครั้ง</p>',
        );
        return;
      }
      start(latest.reviews, latest.fresh, latest.fresh.length ? latest.choice : undefined);
      pending = null;
    }
    return { open, change, submit, refresh };
  }
  root.PersonalTeacherUI = Object.freeze({ create });
})(window);
