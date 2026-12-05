/* Study presentation, including the existing exposure and stale-card checks. */
(function (root) {
  'use strict';
  const { button, labels, scoreExplanation, sessionLabel } = root.VocabularyViewHelpers;
  const esc = root.AppHtml.escape;

  function create({
    read,
    cards,
    main,
    current,
    stop,
    save,
    go,
    item,
    autoNext,
    speakCurrent,
    submit,
    advance,
  }) {
    const S = root.FiveStageScheduler,
      Session = root.FiveStageSession;
    let inlineTask = null;
    let recording = { state: 'idle', hasAudio: false, elapsed: 0, error: '' };
    const recorder = root.FiveStageRecorder.create((info) => {
      recording = info;
      renderSpeaking();
    });
    const busy = () => ['recording', 'requesting', 'stopping'].includes(recording.state);
    function sentenceSchedule(i, event, previous) {
      const now = Date.now(),
        today = S.date(now),
        due = i.contextDue;
      const displayDate = (value) =>
        value === today
          ? 'วันนี้'
          : new Intl.DateTimeFormat('th-TH', {
              calendar: 'gregory',
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            }).format(new Date(value + 'T12:00:00'));
      const scheduled =
        event?.skill === 'context' &&
        ['correct', 'incorrect', 'revealed'].includes(event.status) &&
        (event.rated || event.status !== 'correct' || (previous && !previous.contextDue));
      let message;
      if (!due) message = 'ยังไม่มีนัดฝึกประโยค';
      else if (due < today && scheduled)
        message = `นัดฝึกประโยค: ${esc(displayDate(due))} · เลยกำหนด`;
      else if (due < today)
        message = `${event?.status === 'correct' ? 'ฝึกถูกแล้ว · การฝึกครั้งนี้ไม่เลื่อนวันนัด<br>' : ''}นัดเดิม: ${esc(displayDate(due))} · เลยกำหนด`;
      else if (scheduled) message = `นัดฝึกประโยคครั้งถัดไป: ${esc(displayDate(due))}`;
      else
        message = `${event?.status === 'correct' ? 'ฝึกถูกแล้ว · ' : ''}คงนัดเดิม: ${esc(displayDate(due))}`;
      if (!S.eligibility(i, now, 'context').independent)
        message += '<br><span class="muted">เพิ่งเห็นคำตอบ · รอเว้นระยะก่อนทวนอีกครั้ง</span>';
      return message;
    }
    function leaveStudy() {
      inlineTask = null;
      recorder.clear();
      main.querySelectorAll('.study-footer,[data-action="inline-open"]').forEach((el) => {
        el.hidden = false;
      });
      const area = main.querySelector('#inline-speaking');
      if (area) area.innerHTML = '';
    }
    function renderSpeaking() {
      const area = main.querySelector('#inline-speaking');
      if (!area || !inlineTask) return;
      main.querySelectorAll('.study-footer,[data-action="inline-open"]').forEach((el) => {
        el.hidden = true;
      });
      const control = (text, action, disabled = false, kind = 'quiet') =>
        button(text, 'inline-' + action, disabled ? 'disabled' : '', kind);
      area.innerHTML =
        '<h3>ลองพูดประโยคนี้</h3><p class="small muted">อัดได้สูงสุด 20 วินาที · ฟังเปรียบเทียบด้วยตัวเอง ไม่มีคะแนนออกเสียง · ออกจากข้อแล้วทิ้งเสียง</p>' +
        '<p role="status">' +
        esc(
          recording.error ||
            {
              idle: 'พร้อมอัดเสียง',
              requesting: 'กำลังขอสิทธิ์ไมโครโฟน',
              recording: 'กำลังอัด · ' + recording.elapsed + ' วินาที',
              stopping: 'กำลังเตรียมเสียง',
              ready: 'อัดเสียงแล้ว',
              playing: 'กำลังเล่นเสียงของคุณ',
            }[recording.state],
        ) +
        '</p><div class="speaking-actions">' +
        control('ฟังตัวอย่าง', 'sample', busy()) +
        control(
          recording.hasAudio ? 'อัดใหม่' : 'เริ่มอัดเสียง',
          'record',
          busy(),
          recording.hasAudio ? 'record-again' : 'record-start',
        ) +
        (recording.state === 'recording' ? control('หยุดอัด', 'stop', false, 'record-stop') : '') +
        control('ฟังเสียงฉัน', 'play', !recording.hasAudio || busy(), 'record-playback') +
        control('บันทึกการฝึกและไปต่อ', 'save', !recording.hasAudio || busy()) +
        control('ข้ามการฝึกพูด', 'skip') +
        control('กลับ', 'back') +
        '</div>';
    }
    async function studyAction(b) {
      const name = b.dataset.action;
      if (!name.startsWith('order-') && !name.startsWith('inline-')) return false;
      const { s, t, c } = current();
      if (!t || t.stage !== 5 || t.invalidated) return true;
      if (name.startsWith('order-')) {
        if (s.phase !== 'question' || !t.ordering) return true;
        if (name === 'order-check') {
          const words = t.ordering.selected.map((id) => c.exercise.tokens[id]);
          if (words.length !== c.exercise.tokens.length) return true;
          submit(root.SentenceEngine.checkAnswer(c.exercise, words).status, words.join(' '));
        } else {
          save((d) => {
            const o = d.session.tasks[d.session.cursor].ordering,
              id = Number(b.dataset.token);
            if (name === 'order-reset') o.selected = [];
            if (name === 'order-add' && o.order.includes(id) && !o.selected.includes(id))
              o.selected.push(id);
            if (name === 'order-remove') o.selected = o.selected.filter((v) => v !== id);
          });
          renderStudy();
        }
        return true;
      }
      if (
        s.phase !== 'feedback' ||
        !s.events.some((e) => e.id === t.id && ['correct', 'incorrect'].includes(e.status))
      )
        return true;
      if (name === 'inline-open') {
        stop();
        inlineTask = t.id;
        renderSpeaking();
      } else if (inlineTask === t.id) {
        if (name === 'inline-back') leaveStudy();
        if (name === 'inline-skip') {
          leaveStudy();
          advance();
        }
        if (name === 'inline-sample' && !busy()) {
          recorder.pausePlayback();
          speakCurrent();
        }
        if (name === 'inline-record' && !busy()) {
          root.FiveStageAudio.stop();
          await recorder.start(20);
        }
        if (name === 'inline-stop') recorder.stop();
        if (name === 'inline-play' && !busy()) {
          root.FiveStageAudio.stop();
          await recorder.play();
        }
        if (name === 'inline-save' && recorder.hasAudio() && !busy()) {
          save((d) => root.FiveStageSpeaking.finishInline(d, c, t.id, Date.now()));
          leaveStudy();
          advance();
        }
      }
      return true;
    }
    function renderStudy() {
      const data = read(),
        catalog = cards();
      stop();
      if (
        data.session?.cards.some(
          (c) => c.exercise?.kind !== 'ordering' && c.exercise?.status === 'ready',
        )
      )
        save((d) => Session.upgradeSentences(d, catalog));
      let { s, t, c } = current();
      if (s.phase === 'summary' || !t) {
        go('summary');
        return;
      }
      const actual = catalog.find((x) => x.id === c.id);
      if (
        s.phase === 'question' &&
        (t.invalidated || !actual || Session.fingerprint(actual) !== c.fingerprint)
      ) {
        save((d) => Session.complete(d, 'invalidated', '', Date.now()));
        ({ s, t, c } = current());
      }
      if (s.phase === 'question' && t.stage === 5 && !t.ordering) {
        save((d) => {
          d.session.tasks[d.session.cursor].ordering = root.SentenceEngine.makeOrder(c.exercise);
        });
        ({ s, t, c } = current());
      }
      const feedback = s.phase === 'feedback',
        event = s.events.find((e) => e.id === t.id);
      const pendingTasks = [
        ...s.tasks.slice(s.cursor + (feedback ? 1 : 0)),
        ...(s.pendingContext || []),
      ];
      const remaining = new Set(pendingTasks.map((x) => x.cardId)),
        finished = s.cards.filter((x) => !remaining.has(x.id)).length;
      const retryCount = new Set(
        pendingTasks.filter((x) => x.attempt > 0 && !x.invalidated).map((x) => x.cardId),
      ).size;
      const titles = {
        1: 'เรียนคำศัพท์',
        2: 'ลองนึกความหมาย',
        3: 'พิมพ์คำศัพท์',
        4: 'เรียนประโยค',
        5: 'เรียงประโยค',
        6: 'ฟังแล้วพิมพ์คำ',
      };
      main.classList.toggle('sentence-study', t.stage === 5);
      let content = '';
      if (t.stage === 1 || t.stage === 3)
        content = `${c.file ? `<img src="${esc(c.file)}" alt="ภาพประกอบโจทย์" width="210" height="210">` : ''}${t.stage === 1 ? `<p class="word" lang="${c.language}">${esc(c.displayWord)}</p>` : ''}<p class="meaning">${esc(c.meaning)}</p>`;
      if (t.stage === 2)
        content = `<p class="word" lang="${c.language}">${esc(c.displayWord)}</p><p class="muted">${s.recognition ? 'อีกสักครู่จะได้ลองพิมพ์คำนี้' : 'ลองนึกความหมายก่อนเปิดเฉลย'}</p>${s.recognition ? `<p class="meaning">${esc(c.meaning)}</p>` : ''}`;
      if (t.stage === 4)
        content = `<p class="word" lang="${c.language}">${esc(c.displayWord)}</p><p class="sentence" lang="${c.language}">${esc(c.exercise.sentence)}</p><p>${esc(c.exercise.translation)}</p>`;
      if (t.stage === 5)
        content = feedback
          ? `<p class="sentence" lang="${c.language}">${esc(c.exercise.sentence)}</p><p>${esc(c.exercise.translation)}</p>`
          : `<p class="small muted">เรียงคำให้ตรงกับประโยคนี้</p><p class="meaning">${esc(c.exercise.translation || 'เรียงประโยคที่ได้เรียนไป')}</p>`;
      if (t.stage === 6)
        content = `<p class="word" aria-hidden="true">♫</p><p>ฟังคำศัพท์ แล้วลองพิมพ์</p>${button('ฟังอีกครั้ง', 'speak')}`;
      main.innerHTML = `<div class="study-head"><div><p class="eyebrow">${esc(sessionLabel(s))}${s.levels?.length > 1 ? ` · ${esc(labels[c.levelId])}` : ''}</p><p class="small muted">เรียนครบแล้ว ${finished}/${s.cards.length} คำ</p></div><div class="study-tools">${button('เพิ่มเติม', 'study-menu', '', 'quiet')}${button('พัก', 'pause', '', 'quiet')}</div></div><div class="study-progress" role="progressbar" aria-label="คำที่เรียนครบแล้วในรอบนี้" aria-valuemin="0" aria-valuemax="${s.cards.length}" aria-valuenow="${finished}"><span style="width:${(finished / s.cards.length) * 100}%"></span></div><p class="small muted study-retry" role="status">รอฝึกซ้ำ ${retryCount} คำ</p><div class="study-label"><h2>${titles[t.stage]}</h2><span class="badge">${t.stage === 6 ? 'ฝึกฟัง' : 'Stage ' + t.stage}</span></div><p class="study-context muted small">${(c.studyMode || s.mode) === 'new' ? 'เรียนคำใหม่ · ฝึกให้คุ้นเคย' : t.assess && t.stage !== 5 ? 'ทวนตามกำหนด · ประเมินก่อนเห็นเฉลย' : 'ฝึกเพิ่มเติม · ไม่เลื่อนกล่องซ้ำ'}</p><section class="panel study-card">${content}</section><p id="audio-status" class="muted small" role="status"></p>`;
      if (!feedback && t.shortWordGap)
        main.insertAdjacentHTML(
          'beforeend',
          '<p class="small muted" role="status">ไม่มีคำอื่นให้คั่นแล้ว ฝึกคำนี้ต่อได้เลย</p>',
        );
      if (feedback) {
        const i = item(c.id),
          status = event?.status;
        const title = {
          correct: 'ถูกต้อง',
          incorrect: 'ยังต้องฝึก',
          revealed: 'เปิดเฉลยแล้ว',
          skipped: 'ข้ามไว้ก่อน',
          invalidated: 'ข้อมูลโจทย์เปลี่ยนแล้ว',
          learned: 'เรียนแล้ว',
          known: 'นึกออก',
          unknown: 'ยังนึกไม่ออก',
          alternative: 'ความหมายใช้ได้ ข้อนี้ฝึกคำว่า',
        }[status];
        main.insertAdjacentHTML(
          'beforeend',
          `<section class="feedback ${status}" role="status"><h3 class="${status === 'correct' ? 'success' : status === 'incorrect' ? 'error' : ''}">${title}</h3>${['skipped', 'invalidated'].includes(status) ? '<p class="muted">ไม่เปลี่ยนกล่องจากข้อนี้</p>' : `<p class="answer" lang="${c.language}">${esc(t.stage >= 4 && t.stage !== 6 ? c.exercise.sentence : c.displayWord)}</p><p>${esc(c.meaning)}</p>${event?.answer && status === 'incorrect' ? `<p class="muted small">คุณตอบ: ${esc(event.answer)}</p>` : ''}<p class="small">${status === 'alternative' ? 'ไม่เพิ่มหรือลดกล่อง · ฝึกคำเป้าหมายต่อ' : event?.rated && t.skill === 'word' ? `กล่อง ${event.from} → ${event.to} · ทวน ${esc(i.nextReview)}` : t.skill === 'context' ? sentenceSchedule(i, event, s.before?.[t.id]) : event?.enrolled ? 'เริ่มกล่อง 1 · ทวนพรุ่งนี้' : 'บันทึกการฝึกแล้ว'}</p>${scoreExplanation(event || {})}`}</section><div class="study-footer">${button('ฟังคำตอบ', 'speak', '', 'quiet')}${button(status === 'correct' ? 'คำถัดไป' : 'ฝึกต่อ', 'next', '', 'primary')}</div>${['correct', 'incorrect'].includes(status) && t.stage === 5 ? button('ฝึกพูดประโยคนี้', 'inline-open', '', 'primary wide section-title') + '<section id="inline-speaking" class="section-title"></section>' : ''}${status === 'incorrect' && t.stage === 3 ? button('คำตอบนี้ใช้ได้ · ขอทบทวนผล', 'report-answer', '', 'quiet wide section-title') : ''}`,
        );
        if (!['skipped', 'invalidated'].includes(status) && data.settings.autoAudio)
          speakCurrent(() => autoNext(event));
        else autoNext(event);
      } else if (t.stage === 5) {
        const o = t.ordering,
          words = c.exercise.tokens;
        const tile = (id, action) =>
          button(
            words[id],
            action,
            'data-token="' + id + '" lang="' + c.language + '"',
            'sentence-token',
          );
        main.insertAdjacentHTML(
          'beforeend',
          '<div class="sentence-order" aria-label="คำตอบที่เรียง">' +
            (o.selected.map((id) => tile(id, 'order-remove')).join('') ||
              '<span class="muted">แตะคำเพื่อเพิ่มคำตอบ</span>') +
            '</div><div class="sentence-bank" aria-label="คำให้เลือก">' +
            o.order
              .filter((id) => !o.selected.includes(id))
              .map((id) => tile(id, 'order-add'))
              .join('') +
            '</div><p class="small muted" role="status">เลือกแล้ว ' +
            o.selected.length +
            ' / ' +
            words.length +
            ' คำ · แตะคำที่เลือกเพื่อคืนกลับ</p><div class="study-footer">' +
            button('เริ่มใหม่', 'order-reset', '', 'quiet') +
            button(
              'ตรวจคำตอบ',
              'order-check',
              o.selected.length !== words.length ? 'disabled' : '',
              'primary',
            ) +
            '</div><div class="study-secondary">' +
            button('ดูเฉลย', 'reveal') +
            button('ข้ามไว้ก่อน', 'skip') +
            '</div>',
        );
      } else if ([3, 6].includes(t.stage)) {
        main.insertAdjacentHTML(
          'beforeend',
          `<form id="answer-form" class="answer-form"><label for="answer">พิมพ์คำศัพท์</label><input id="answer" lang="${c.language}" value="${esc(s.draft)}" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" aria-describedby="answer-error"><p id="answer-error" class="error small" role="status"></p><button type="submit" class="primary">ตรวจคำตอบ</button></form><div class="study-secondary">${t.stage === 3 ? button('ฟังคำแปล', 'speak') : ''}${button('ดูเฉลย', 'reveal')}${button('ข้ามไว้ก่อน', 'skip')}</div>`,
        );
        if ([3, 6].includes(t.stage) && data.settings.autoAudio) speakCurrent();
      } else if (t.stage === 2) {
        main.insertAdjacentHTML(
          'beforeend',
          `<div class="study-footer">${button('ฟังอีกครั้ง', 'speak', '', 'quiet')}${s.recognition ? button('ฝึกต่อ', 'recognition-next', '', 'primary') : button('เปิดความหมาย', 'recognition', '', 'primary')}</div>`,
        );
        if (data.settings.autoAudio) speakCurrent();
      } else {
        main.insertAdjacentHTML(
          'beforeend',
          `<div class="study-footer">${button('ฟังอีกครั้ง', 'speak', '', 'quiet')}${button('เรียนต่อ', 'learned', '', 'primary')}</div>`,
        );
        if (data.settings.autoAudio) speakCurrent();
      }
      main
        .querySelectorAll('img')
        .forEach((img) => img.addEventListener('error', () => (img.hidden = true)));
      if (!feedback && [1, 2, 4, 5, 6].includes(t.stage))
        save((d) => {
          Session.exposeWord(d, c.id);
          const i = d.items[c.id] || S.blank();
          root.PersonalTeacher?.markStarted(i, Date.now());
          i.lastExposure = Date.now();
          i.contextExposure = Date.now();
          d.items[c.id] = i;
        });
    }

    return { renderStudy, studyAction, leaveStudy };
  }
  root.VocabularyStudyUI = Object.freeze({ create });
})(window);
