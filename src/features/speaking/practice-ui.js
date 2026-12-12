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
      confirm = false,
      autoAudioKey = null,
      voiceBusy = false,
      inlineTask = null;
    let audio = { state: 'idle', hasAudio: false, elapsed: 0, error: '' };
    const recorder = root.FiveStageRecorder.create((info) => {
      audio = info;
      controls();
    });
    const busy = () => ['requesting', 'recording', 'stopping'].includes(audio.state);
    const session = () => read().speaking?.combined?.session;
    const ongoing = (s) => s && s.cursor < s.tasks.length;
    const locked = new Set();
    A.onBusyChange((value) => {
      voiceBusy = value;
      if (view !== 'exercise') return;
      if (value)
        main
          .querySelectorAll(
            '[data-practice]:not(:disabled):not([data-practice="home"]):not([data-practice="sample"]):not([data-practice="play"])',
          )
          .forEach((el) => {
            locked.add(el);
            el.disabled = true;
          });
      else {
        for (const el of locked) el.disabled = false;
        locked.clear();
      }
      const status = main.querySelector('#combined-audio-status');
      if (status) status.textContent = value ? 'กำลังอ่านออกเสียง · กดฟังซ้ำเพื่อเริ่มใหม่ได้' : '';
    });
    function stop() {
      inlineTask = null;
      recorder.clear();
      A.stop();
      exposed = null;
      autoAudioKey = null;
    }
    function leave() {
      stop();
      view = 'home';
      document.body.classList.remove('vocab-study');
      main.classList.remove('sentence-study');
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
      document.body.classList.remove('vocab-study');
      main.classList.remove('sentence-study');
      view = 'home';
      stop();
      const d = read();
      options ||= JSON.parse(JSON.stringify(d.speaking?.combined?.choices || E.defaults().choices));
      options.sentenceBatchSize ??= E.defaults().choices.sentenceBatchSize;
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
        )}<label class="field">ลักษณะชุด<select name="kind"><option value="mixed">ผสม · ซ่อม 60% / ทั่วไป 40%</option><option value="repair">เฉพาะประโยคที่ยังต้องฝึก</option><option value="general">ฝึกทั่วไป</option></select></label><label class="field">จำนวนคำต่อรอบ<input type="number" name="count" min="1" max="200" value="${options.count}"></label><label class="field" data-sentence-batch-field ${options.mode === 'word' ? 'hidden' : ''}>จำนวนคำต่อชุด<input type="number" name="sentenceBatchSize" min="1" max="200" step="1" value="${options.sentenceBatchSize}" ${options.mode === 'word' ? 'disabled' : ''}></label><div class="row">${[5, 10, 20].map((n) => b(n + ' คำ', 'count', false, `data-count="${n}"`)).join('')}</div><div id="combined-preview" aria-live="polite"></div><p id="combined-error" class="error" role="alert"></p>${b('เริ่มฝึก', 'start', false, 'class="primary wide"')}</form><p class="small muted">เลือกจากคำที่เคยเริ่มเรียน · เห็นคำตอบแล้ว ต้องเว้นระยะก่อนทวนแบบประเมิน · อัดเสียงข้ามได้ ไม่มีคะแนนออกเสียง</p>${b('กลับหน้าหลัก', 'home')}`;
      main.querySelector('[name=kind]').value = options.kind;
      refresh();
    }
    function refresh() {
      const form = main.querySelector('#combined-setup');
      if (!form) return;
      const data = read(),
        catalog = cards();
      options.count = Number(form.elements.count.value);
      if (options.mode !== 'word')
        options.sentenceBatchSize = Number(form.elements.sentenceBatchSize.value);
      options.kind = options.mode === 'word' ? 'general' : form.elements.kind.value;
      form.elements.kind.value = options.kind;
      form.elements.kind.disabled = options.mode === 'word';
      form.elements.sentenceBatchSize.disabled = options.mode === 'word';
      form.querySelector('[data-sentence-batch-field]').hidden = options.mode === 'word';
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
      if (t.kind === 'order' && current().s?.phase !== 'feedback') return;
      recorder.pausePlayback();
      const parts =
        t.kind === 'learn'
          ? root.VocabularyViewHelpers.sentenceAudio(c, 4)
          : t.kind === 'word'
            ? [{ text: c.headword || c.displayWord, lang: c.language === 'en' ? 'en-US' : 'ko-KR' }]
            : root.VocabularyViewHelpers.sentenceAudio(c, 5);
      let failed = false;
      A.play(
        parts,
        () => {
          if (failed) {
            const status = main.querySelector('#combined-audio-status');
            if (status) status.textContent = 'ยังเล่นเสียงไม่ได้ คุณเรียนต่อได้หรือกดฟังอีกครั้ง';
          }
        },
        () => {
          failed = true;
        },
      );
    }
    function automatic(t, c, s) {
      const key = t.key + ':' + s.phase;
      if (
        read().settings.autoAudio &&
        autoAudioKey !== key &&
        (t.kind === 'word' || t.kind === 'learn' || (t.kind === 'order' && s.phase === 'feedback'))
      ) {
        autoAudioKey = key;
        sample(t, c);
      }
    }
    function controls() {
      if (view !== 'exercise') return;
      const el = main.querySelector('#combined-audio');
      if (!el) return;
      el.innerHTML = `<p role="status">${esc(audio.error || (audio.state === 'recording' ? `กำลังอัด ${audio.elapsed} วินาที` : audio.hasAudio ? 'อัดแล้ว · ฟังเทียบได้' : 'พร้อมลองพูด'))}</p><div class="speaking-actions">${b('ฟังตัวอย่าง', 'sample', busy())}${b(audio.hasAudio ? 'อัดใหม่' : 'เริ่มอัดเสียง', 'record', busy(), `class="${audio.hasAudio ? 'record-again' : 'record-start'}"`)}${audio.state === 'recording' ? b('หยุดอัด', 'stop', false, 'class="record-stop"') : ''}${b('ฟังเสียงฉัน', 'play', !audio.hasAudio || busy(), 'class="record-playback"')}${b('บันทึกการฝึกและไปต่อ', 'spoken', !audio.hasAudio || busy())}${b('ข้ามการฝึกพูด', 'skip')}</div>`;
    }
    function exercise() {
      let { s, t, c } = current();
      if (!s) {
        home();
        return;
      }
      if (s.phase === 'summary' || !t) {
        document.body.classList.remove('vocab-study');
        main.classList.remove('sentence-study');
        stop();
        const word = s.tasks.filter((t) => t.kind === 'word' && t.status === 'done').length,
          sentence = new Set(
            s.tasks
              .filter(
                (t) =>
                  (t.kind === 'order' && t.inlineResult === 'done') ||
                  (t.kind === 'sentence' && t.status === 'done'),
              )
              .map((t) => t.id + ':' + t.attempt),
          ).size;
        main.innerHTML = `<section class="panel stack"><h1>จบชุดฝึกแล้ว</h1><p>ฝึกพูดศัพท์ ${word} ครั้ง · ฝึกพูดประโยค ${sentence} ครั้ง</p><p>เรียงผ่าน ${new Set(s.tasks.filter((t) => t.kind === 'order' && t.status === 'correct').map((t) => t.id)).size} ประโยค · ยังต้องฝึก ${s.cards.filter((c) => read().items[c.id]?.needsContext).length} ประโยค</p><p class="muted">ผ่านกิจกรรม ไม่ใช่คะแนนความจำหรือการออกเสียง · เสียงอัดไม่ถูกเก็บ</p>${b('เลือกชุดใหม่', 'choose')}${b('กลับหน้าหลัก', 'home')}</section>`;
        return;
      }
      // Old saved rounds may still contain separate speech tasks. Keep their
      // history, but do not ask for another recording at the end of the queue.
      if (t.kind === 'sentence') {
        save((d) => E.finish(d, t.inlineResult || 'skipped'));
        exercise();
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
      const feedback = s.phase === 'feedback',
        stage = t.kind === 'learn' ? 4 : t.kind === 'order' ? 5 : null;
      main.classList.toggle('sentence-study', stage === 5);
      document.body.classList.toggle('vocab-study', !!stage);
      const pending = [...s.tasks.slice(s.cursor + (feedback ? 1 : 0)), ...s.pending],
        remaining = new Set(pending.map((t) => t.id)),
        finished = s.cards.filter((c) => !remaining.has(c.id)).length;
      main.innerHTML = `<div class="study-head"><div><p class="eyebrow">${esc(labels[c.levelId])} · ฝึกพูดและประโยค</p><p class="small muted">เรียนครบแล้ว ${finished}/${s.cards.length} คำ</p></div><div class="study-tools">${b('พัก', 'home', false, 'class="quiet"')}</div></div><div class="study-progress" role="progressbar" aria-label="คำที่เรียนครบแล้วในรอบนี้" aria-valuemin="0" aria-valuemax="${s.cards.length}" aria-valuenow="${finished}"><span style="width:${(finished / s.cards.length) * 100}%"></span></div><p class="small muted study-retry" role="status">รอฝึกซ้ำ ${new Set(pending.filter((t) => t.attempt > 0).map((t) => t.id)).size} คำ</p><div class="study-label"><h1>${{ word: 'ฝึกพูดศัพท์', learn: 'Stage 4 · เรียนประโยค', order: 'Stage 5 · เรียงประโยค', sentence: 'ฝึกพูดประโยค' }[t.kind]}</h1>${stage ? '<span class="badge">Stage ' + stage + '</span>' : ''}</div><p class="study-context muted small">ฝึกเพิ่มเติม · ไม่เลื่อนกล่องซ้ำ</p><section id="combined-exercise" class="panel study-card"></section><p id="combined-audio-status" class="muted small" role="status"></p>`;
      const area = main.querySelector('#combined-exercise');
      if (stage) area.innerHTML = root.VocabularyViewHelpers.sentenceContent(c, stage, feedback);
      if (t.kind === 'order') {
        if (feedback) {
          const title = { correct: 'ถูกต้อง', incorrect: 'ยังต้องฝึก', revealed: 'เปิดเฉลยแล้ว' }[
            t.status
          ];
          main.insertAdjacentHTML(
            'beforeend',
            `<section class="feedback ${t.status}" role="status"><h3 class="${t.status === 'correct' ? 'success' : 'error'}">${title}</h3><p class="answer" lang="${c.language}">${esc(c.exercise.sentence)}</p><p>${esc(c.meaning)}</p><p class="small">${t.status === 'correct' ? 'ผ่านการฝึกประโยคในรอบนี้' : 'ประโยคยังต้องฝึก'} · ไม่เปลี่ยนกล่องหรือวันทวนคำศัพท์</p></section><div class="study-footer">${b('ฟังคำตอบ', 'sample', false, 'class="quiet"')}${b(t.status === 'correct' ? 'คำถัดไป' : 'ฝึกต่อ', 'next', false, 'class="primary"')}</div>`,
          );
          const queued = s.tasks
            .slice(s.cursor + 1)
            .find((x) => x.id === t.id && x.kind === 'sentence' && x.attempt === t.attempt);
          if (
            ['correct', 'incorrect'].includes(t.status) &&
            !t.inlineResult &&
            !queued?.inlineResult
          )
            main.insertAdjacentHTML(
              'beforeend',
              b('ฝึกพูดประโยคนี้', 'inline-open', false, 'class="primary wide section-title"') +
                '<section id="combined-inline" class="section-title"></section>',
            );
          automatic(t, c, s);
          return;
        }
        main.insertAdjacentHTML(
          'beforeend',
          root.VocabularyViewHelpers.sentenceTiles(c, t.ordering, b),
        );
        return;
      }
      if (t.kind === 'learn') {
        main.insertAdjacentHTML(
          'beforeend',
          '<div class="study-footer">' +
            b('ฟังอีกครั้ง', 'sample', false, 'class="quiet"') +
            b('เรียนต่อ', 'learned', false, 'class="primary"') +
            '</div>',
        );
        automatic(t, c, s);
      } else {
        area.innerHTML = `<p class="${t.kind === 'word' ? 'word' : 'sentence'}" lang="${c.language}">${esc(t.kind === 'word' ? c.displayWord : c.exercise.sentence)}</p><p>${esc(t.kind === 'word' ? c.meaning : c.exercise.translation)}</p>`;
        main.insertAdjacentHTML(
          'beforeend',
          '<p class="small muted">อัดได้สูงสุด 20 วินาที · ฟังเปรียบเทียบด้วยตัวเอง ไม่มีคะแนนออกเสียง · ออกจากข้อแล้วทิ้งเสียง</p><div id="combined-audio"></div>',
        );
        controls();
        if (t.kind === 'word') automatic(t, c, s);
      }
    }
    async function action(name, el) {
      if (voiceBusy && !['home', 'sample', 'play'].includes(name)) return;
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
      if (name === 'inline-open' && s.phase === 'feedback') {
        A.stop();
        inlineTask = t.key;
        main.querySelector('.study-footer').hidden = true;
        main.querySelector('[data-practice="inline-open"]').hidden = true;
        main.querySelector('#combined-inline').innerHTML =
          '<h3>ลองพูดประโยคนี้</h3><p class="small muted">อัดได้สูงสุด 20 วินาที · ฟังเปรียบเทียบด้วยตัวเอง ไม่มีคะแนนออกเสียง</p><div id="combined-audio"></div>' +
          b('กลับ', 'inline-back');
        controls();
        return;
      }
      if (name === 'inline-back') {
        inlineTask = null;
        recorder.clear();
        A.stop();
        exercise();
        return;
      }
      if (
        inlineTask === t.key &&
        s.phase === 'feedback' &&
        (name === 'skip' || (name === 'spoken' && recorder.hasAudio() && !busy()))
      ) {
        save((d) => {
          E.inlineSpeech(d, name === 'spoken' ? 'done' : 'skipped');
          E.next(d);
        });
        stop();
        exercise();
        return;
      }
      if (name === 'next' && s.phase === 'feedback') {
        save(E.next);
        stop();
        exercise();
        return;
      }
      if (name === 'sample' && (t.kind !== 'order' || s.phase === 'feedback')) {
        sample(t, c);
        return;
      }
      if (s.phase !== 'question' && inlineTask !== t.key) return;
      if (
        name === 'record' &&
        (['word', 'sentence'].includes(t.kind) || inlineTask === t.key) &&
        !busy()
      ) {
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
      if (
        e.target.matches('#combined-setup [name=count]') ||
        e.target.matches('#combined-setup [name=sentenceBatchSize]')
      )
        refresh();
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
