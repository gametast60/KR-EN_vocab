(function (root) {
  'use strict';
  function create({ read, save, cards, main, go, notify, legacyResume, activate }) {
    const E = root.SpeakingPractice,
      A = root.FiveStageAudio,
      esc = root.AppHtml.escape,
      T = root.PersonalTeacher,
      labels = root.VocabularyViewHelpers.labels;
    const b = (text, action, disabled = false, extra = '') =>
      `<button type="button" data-practice="${action}" ${disabled ? 'disabled' : ''} ${extra}>${text}</button>`;
    let options = null,
      view = 'home',
      preview = null,
      lesson = null,
      exposed = null,
      confirm = false;
    let audio = { state: 'idle', hasAudio: false, elapsed: 0, error: '' };
    const recorder = root.FiveStageRecorder.create((info) => {
      audio = info;
      controls();
    });
    const busy = () => ['requesting', 'recording', 'stopping'].includes(audio.state);
    const session = () => read().speaking?.combined?.session;
    const ongoing = (s) => s && s.cursor < s.tasks.length;
    function stop() {
      recorder.clear();
      A.stop();
      exposed = null;
    }
    function leave() {
      stop();
      view = 'home';
      lesson = null;
      confirm = false;
    }
    function suspend() {
      stop();
    }
    function show() {
      activate();
      if (view === 'exercise') exercise();
      else home();
    }
    function beginLesson(selected, mode) {
      lesson = selected;
      options = {
        mode,
        kind: 'general',
        levels: [...new Set(selected.map((c) => c.levelId))],
        count: selected.length,
      };
      start(true);
    }
    function home() {
      view = 'home';
      stop();
      const d = read();
      options ||= JSON.parse(JSON.stringify(d.speaking?.combined?.choices || E.defaults().choices));
      const s = session(),
        old = d.speaking?.session;
      main.innerHTML = `<div class="stack"><p class="eyebrow">LISTEN · ARRANGE · SPEAK</p><h1>ฝึกพูดและประโยค</h1><p class="muted">เลือกชุดที่อยากฝึก · ไม่มีนัดแยก · ไม่เลื่อนกล่องคำศัพท์</p></div>${ongoing(s) ? `<section class="panel stack section-title"><h2>ชุดฝึกที่ค้างไว้</h2><p>ทำแล้ว ${s.cursor}/${s.tasks.length} กิจกรรม</p>${b('เรียนต่อ', 'resume')}</section>` : ''}${ongoing(old) ? `<section class="panel stack section-title"><h2>คิวฝึกพูดเดิม</h2>${b('เรียนต่อคิวเดิม', 'legacy')}</section>` : ''}<form id="combined-setup" class="panel stack section-title"><h2>วันนี้อยากฝึกอะไร?</h2><div class="row">${['word', 'sentence', 'both'].map((m, n) => b(['ศัพท์', 'ประโยค', 'ทั้งสอง'][n], 'mode', false, `data-mode="${m}" aria-pressed="${options.mode === m}" class="${options.mode === m ? 'primary' : ''}"`)).join('')}</div><h2>ภาษาและระดับ</h2>${[
        'ko',
        'en',
      ]
        .map(
          (lang) =>
            `<fieldset><legend><label class="check"><input type="checkbox" data-language="${lang}">${lang === 'ko' ? 'เกาหลี' : 'อังกฤษ'}</label></legend><div class="teacher-levels">${T.levels
              .filter((l) => (l.startsWith('english') ? 'en' : 'ko') === lang)
              .map(
                (l) =>
                  `<label class="check"><input type="checkbox" name="practice-level" value="${l}" ${options.levels.includes(l) ? 'checked' : ''}><span>${esc(labels[l])}</span><small data-count-level="${l}"></small></label>`,
              )
              .join('')}</div></fieldset>`,
        )
        .join(
          '',
        )}<label class="field">ลักษณะชุด<select name="kind"><option value="mixed">ผสม · ซ่อม 60% / ทั่วไป 40%</option><option value="repair">เฉพาะประโยคที่ยังต้องฝึก</option><option value="general">ฝึกทั่วไป</option></select></label><label class="field">จำนวนคำต่อรอบ<input type="number" name="count" min="1" max="200" value="${options.count}"></label><div class="row">${[5, 10, 20].map((n) => b(n + ' คำ', 'count', false, `data-count="${n}"`)).join('')}</div><div id="combined-preview" aria-live="polite"></div><p id="combined-error" class="error" role="alert"></p>${b('เริ่มฝึก', 'start', false, 'class="primary wide"')}</form><p class="small muted">เลือกจากคำที่เคยเริ่มเรียน · เห็นคำตอบแล้ว ต้องเว้นระยะก่อนทวนแบบประเมิน · อัดเสียงข้ามได้ ไม่มีคะแนนออกเสียง</p>${b('กลับหน้าหลัก', 'home')}`;
      main.querySelector('[name=kind]').value = options.kind;
      refresh();
    }
    function refresh() {
      const form = main.querySelector('#combined-setup');
      if (!form) return;
      const data = read(),
        catalog = cards();
      options.count = Number(form.elements.count.value);
      options.kind = options.mode === 'word' ? 'general' : form.elements.kind.value;
      form.elements.kind.value = options.kind;
      form.elements.kind.disabled = options.mode === 'word';
      options.levels = [...form.querySelectorAll('[name=practice-level]:checked')].map(
        (el) => el.value,
      );
      for (const input of form.querySelectorAll('[name=practice-level]')) {
        const n = E.preview(data, catalog, {
          ...options,
          levels: [input.value],
          count: 1,
        }).available;
        form.querySelector(`[data-count-level="${input.value}"]`).textContent = n + ' คำ';
      }
      for (const lang of ['ko', 'en']) {
        const inputs = [...form.querySelectorAll('[name=practice-level]')].filter(
            (el) => (el.value.startsWith('english') ? 'en' : 'ko') === lang,
          ),
          checked = inputs.filter((el) => el.checked).length,
          parent = form.querySelector(`[data-language="${lang}"]`);
        parent.checked = checked === inputs.length;
        parent.indeterminate = checked > 0 && checked < inputs.length;
      }
      try {
        preview = E.preview(data, catalog, options);
        main.querySelector('#combined-error').textContent = '';
        main.querySelector('#combined-preview').innerHTML = summary(preview);
        form.querySelector('[data-practice=start]').disabled = !preview.cards.length;
      } catch (error) {
        preview = null;
        main.querySelector('#combined-preview').textContent = '';
        main.querySelector('#combined-error').textContent = error.message;
        form.querySelector('[data-practice=start]').disabled = true;
      }
    }
    function summary(p) {
      const n = p.cards.length;
      return `<p>ชุดนี้ ${n} คำ · ฝึกศัพท์ ${options.mode === 'sentence' ? 0 : n} คำ · มีประโยค ${p.sentences} คำ</p><p>ยังต้องฝึก ${p.repair} คำ · ทั่วไป ${n - p.repair} คำ</p>${n < options.count ? `<p class="notice">มีพร้อม ${p.available} คำ ไม่ดึงจากระดับอื่น</p>` : ''}${options.mode === 'both' && n > p.sentences ? `<p class="small muted">${n - p.sentences} คำไม่มีประโยค ฝึกเฉพาะศัพท์</p>` : ''}${p.reset ? '<p class="small muted">หมุนคำทั่วไปครบแล้ว เริ่มรอบหมุนใหม่ในระดับที่เลือก</p>' : ''}`;
    }
    function start(force = false) {
      if (!lesson) {
        const before = preview;
        refresh();
        if (!preview?.cards.length) return;
        if (
          before &&
          before.cards.map((c) => c.id).join() !== preview.cards.map((c) => c.id).join()
        ) {
          notify('คำพร้อมเปลี่ยนแล้ว ตรวจชุดล่าสุดแล้วกดเริ่มอีกครั้ง');
          return;
        }
      }
      if (!force && (ongoing(session()) || ongoing(read().speaking?.session))) {
        confirm = true;
        main.querySelector('#combined-preview').innerHTML =
          summary(preview) +
          `<p class="notice">ชุดใหม่จะแทนคิวที่ค้าง เก็บประวัติที่ทำแล้ว</p>${b('ยืนยันเริ่มชุดใหม่', 'confirm')}${b('ยกเลิก', 'cancel')}`;
        return;
      }
      save((d) => {
        E.begin(d, lesson || cards(), options, lesson ? 'lesson' : 'random');
        if (d.speaking.session) d.speaking.session = null;
      });
      lesson = null;
      confirm = false;
      view = 'exercise';
      activate();
      exercise();
    }
    function current() {
      const s = session(),
        t = s?.tasks[s.cursor],
        c = s?.cards.find((c) => c.id === t?.id);
      return { s, t, c };
    }
    function sample(t, c) {
      A.play(
        [
          {
            text: t.kind === 'word' ? c.displayWord : c.exercise.sentence,
            lang: c.language === 'en' ? 'en-US' : 'ko-KR',
          },
        ],
        () => {},
        () => notify('ยังเล่นเสียงไม่ได้ ตรวจเสียงภาษานี้ในอุปกรณ์'),
      );
    }
    function controls() {
      if (view !== 'exercise') return;
      const el = main.querySelector('#combined-audio');
      if (!el) return;
      el.innerHTML = `<p role="status">${esc(audio.error || (audio.state === 'recording' ? `กำลังอัด ${audio.elapsed} วินาที` : audio.hasAudio ? 'อัดแล้ว · ฟังเทียบได้' : 'พร้อมลองพูด'))}</p><div class="speaking-actions">${b('ฟังตัวอย่าง', 'sample', busy())}${b(audio.hasAudio ? 'อัดใหม่' : 'เริ่มอัดเสียง', 'record', busy())}${audio.state === 'recording' ? b('หยุดอัด', 'stop') : ''}${b('ฟังเสียงฉัน', 'play', !audio.hasAudio || busy())}${b('ฝึกต่อ', 'spoken', !audio.hasAudio || busy())}${b('ข้ามการพูด', 'skip')}</div>`;
    }
    function exercise() {
      let { s, t, c } = current();
      if (!s) {
        home();
        return;
      }
      if (s.phase === 'summary' || !t) {
        stop();
        const word = s.tasks.filter((t) => t.kind === 'word' && t.status === 'done').length,
          sentence = s.tasks.filter((t) => t.kind === 'sentence' && t.status === 'done').length;
        main.innerHTML = `<section class="panel stack"><h1>จบชุดฝึกแล้ว</h1><p>ฝึกพูดศัพท์ ${word} ครั้ง · ฝึกพูดประโยค ${sentence} ครั้ง</p><p>เรียงผ่าน ${new Set(s.tasks.filter((t) => t.kind === 'order' && t.status === 'correct').map((t) => t.id)).size} ประโยค · ยังต้องฝึก ${s.cards.filter((c) => read().items[c.id]?.needsContext).length} ประโยค</p><p class="muted">ผ่านกิจกรรม ไม่ใช่คะแนนความจำหรือการออกเสียง · เสียงอัดไม่ถูกเก็บ</p>${b('เลือกชุดใหม่', 'choose')}${b('กลับหน้าหลัก', 'home')}</section>`;
        return;
      }
      const live = cards().find((x) => x.id === c.id);
      if (!live || E.version(live, s.options.mode) !== E.version(c, s.options.mode)) {
        save((d) => {
          const x = d.speaking.combined.session;
          if (x.phase === 'feedback') {
            x.phase = 'question';
          }
          E.finish(d, 'unavailable');
        });
        exercise();
        return;
      }
      if (exposed !== t.key) {
        stop();
        save((d) => {
          E.expose(d, c, Date.now());
          d.speaking.combined.session.tasks[s.cursor].exposed = true;
        });
        exposed = t.key;
      }
      main.innerHTML = `<div class="row between"><p class="eyebrow">${esc(labels[c.levelId])} · กิจกรรม ${s.cursor + 1}/${s.tasks.length}</p>${b('พัก / กลับหน้าหลัก', 'home')}</div><h1>${{ word: 'ฝึกพูดศัพท์', learn: 'Stage 4 · เรียนประโยค', order: 'Stage 5 · เรียงประโยค', sentence: 'ฝึกพูดประโยค' }[t.kind]}</h1><div id="combined-exercise" class="panel stack section-title"></div>`;
      const area = main.querySelector('#combined-exercise');
      if (t.kind === 'order') {
        if (s.phase === 'feedback') {
          area.innerHTML = `<h2>${t.status === 'correct' ? 'ผ่านการฝึกประโยค' : 'ประโยคยังต้องฝึก'}</h2><p class="sentence" lang="${c.language}">${esc(c.exercise.sentence)}</p><p>${esc(c.exercise.translation)}</p><p class="muted">ไม่เปลี่ยนกล่องหรือวันทวนคำศัพท์</p>${b('ต่อไป', 'next')}`;
          return;
        }
        const o = t.ordering;
        area.innerHTML = `<p>${esc(c.exercise.translation || 'เรียงให้ตรงประโยคที่เรียน')}</p><div class="row" aria-live="polite">${o.selected.map((i) => b(esc(c.exercise.tokens[i]), 'remove', false, `data-token="${i}"`)).join('') || '<p class="muted">เลือกคำด้านล่าง</p>'}</div><div class="row">${o.order.map((i) => b(esc(c.exercise.tokens[i]), 'tile', o.selected.includes(i), `data-token="${i}"`)).join('')}</div>${b('ตรวจคำตอบ', 'check', o.selected.length !== o.order.length)}${b('เรียงใหม่', 'reset')}${b('ดูเฉลย', 'reveal')}${b('ข้ามข้อนี้', 'skip')}`;
        return;
      }
      area.innerHTML = `<p class="${t.kind === 'word' ? 'word' : 'sentence'}" lang="${c.language}">${esc(t.kind === 'word' ? c.displayWord : c.exercise.sentence)}</p><p>${esc(t.kind === 'word' ? c.meaning : c.exercise.translation)}</p>`;
      if (t.kind === 'learn') {
        area.innerHTML += `<p class="small muted">เกมเรียงจะตามมาหลังคั่นด้วยคำอื่นเมื่อมีคำพอ</p>${b('ฟังตัวอย่าง', 'sample')}${b('เรียนต่อ', 'learned')}${b('ข้าม', 'skip')}`;
      } else {
        area.innerHTML +=
          '<p class="small muted">อัดได้ไม่เกิน 20 วินาที · เปลี่ยนข้อแล้วทิ้งเสียง</p><div id="combined-audio"></div>';
        controls();
      }
    }
    async function action(name, el) {
      if (name === 'home') {
        leave();
        go('today');
        return;
      }
      if (name === 'legacy') {
        leave();
        legacyResume();
        return;
      }
      if (name === 'choose') {
        lesson = null;
        home();
        return;
      }
      if (name === 'resume') {
        view = 'exercise';
        activate();
        exercise();
        return;
      }
      if (name === 'mode') {
        options.mode = el.dataset.mode;
        if (options.mode === 'word') options.kind = 'general';
        home();
        return;
      }
      if (name === 'count') {
        main.querySelector('[name=count]').value = el.dataset.count;
        refresh();
        return;
      }
      if (name === 'start') {
        start();
        return;
      }
      if (name === 'confirm' && confirm) {
        start(true);
        return;
      }
      if (name === 'cancel') {
        confirm = false;
        refresh();
        return;
      }
      const { s, t, c } = current();
      if (!t || !c) return;
      if (
        ['tile', 'remove', 'reset'].includes(name) &&
        t.kind === 'order' &&
        s.phase === 'question'
      ) {
        save((d) => {
          const o = d.speaking.combined.session.tasks[s.cursor].ordering,
            i = Number(el.dataset.token);
          if (name === 'reset') o.selected = [];
          if (name === 'tile' && o.order.includes(i) && !o.selected.includes(i)) o.selected.push(i);
          if (name === 'remove') o.selected = o.selected.filter((n) => n !== i);
        });
        exercise();
        return;
      }
      if (name === 'next' && s.phase === 'feedback') {
        save(E.next);
        stop();
        exercise();
        return;
      }
      if (s.phase !== 'question') return;
      if (name === 'sample' && t.kind !== 'order') {
        sample(t, c);
        return;
      }
      if (name === 'record' && ['word', 'sentence'].includes(t.kind) && !busy()) {
        A.stop();
        await recorder.start(20);
        return;
      }
      if (name === 'stop') {
        recorder.stop();
        return;
      }
      if (name === 'play') {
        A.stop();
        await recorder.play();
        return;
      }
      let result;
      if (name === 'skip') result = 'skipped';
      if (name === 'learned' && t.kind === 'learn') result = 'done';
      if (
        name === 'spoken' &&
        ['word', 'sentence'].includes(t.kind) &&
        recorder.hasAudio() &&
        !busy()
      )
        result = 'done';
      if (name === 'reveal' && t.kind === 'order') result = 'revealed';
      if (
        name === 'check' &&
        t.kind === 'order' &&
        t.ordering.selected.length === t.ordering.order.length
      )
        result = root.SentenceEngine.checkAnswer(
          c.exercise,
          t.ordering.selected.map((i) => c.exercise.tokens[i]),
        ).status;
      if (result) {
        save((d) => E.finish(d, result));
        stop();
        exercise();
      }
    }
    main.addEventListener('click', (e) => {
      const el = e.target.closest('[data-practice]');
      if (el && !el.disabled)
        action(el.dataset.practice, el).catch((err) => {
          suspend();
          notify(err.message);
        });
    });
    main.addEventListener('change', (e) => {
      if (!e.target.closest('#combined-setup')) return;
      if (e.target.dataset.language)
        for (const el of main.querySelectorAll('[name=practice-level]'))
          if ((el.value.startsWith('english') ? 'en' : 'ko') === e.target.dataset.language)
            el.checked = e.target.checked;
      refresh();
    });
    main.addEventListener('input', (e) => {
      if (e.target.matches('#combined-setup [name=count]')) refresh();
    });
    main.addEventListener('submit', (e) => {
      if (e.target.id === 'combined-setup') {
        e.preventDefault();
        start();
      }
    });
    return { home, render: show, leave, suspend, beginLesson };
  }
  root.SpeakingPracticeUI = { create };
})(window);
