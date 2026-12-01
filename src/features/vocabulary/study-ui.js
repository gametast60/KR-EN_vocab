/* Study presentation, including the existing exposure and stale-card checks. */
(function (root) {
  'use strict';
  const { button, labels, scoreExplanation } = root.VocabularyViewHelpers;
  const esc = root.AppHtml.escape;

  function create({ read, cards, main, current, stop, save, go, item, autoNext, speakCurrent }) {
    const S = root.FiveStageScheduler,
      Session = root.FiveStageSession;
    function renderStudy() {
      const data = read(),
        catalog = cards();
      stop();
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
        5: 'เติมคำในประโยค',
        6: 'ฟังแล้วพิมพ์คำ',
      };
      let content = '';
      if (t.stage === 1 || t.stage === 3)
        content = `${c.file ? `<img src="${esc(c.file)}" alt="ภาพประกอบโจทย์" width="210" height="210">` : ''}${t.stage === 1 ? `<p class="word" lang="${c.language}">${esc(c.displayWord)}</p>` : ''}<p class="meaning">${esc(c.meaning)}</p>`;
      if (t.stage === 2)
        content = `<p class="word" lang="${c.language}">${esc(c.displayWord)}</p><p class="muted">ลองนึกความหมายก่อนเปิดเฉลย</p>${s.recognition ? `<p class="meaning">${esc(c.meaning)}</p>` : ''}`;
      if (t.stage === 4)
        content = `<p class="word" lang="${c.language}">${esc(c.displayWord)} → ${esc(c.exercise.targetAnswer)}</p><p class="sentence" lang="${c.language}">${esc(c.exercise.before)}<mark>${esc(c.exercise.targetAnswer)}</mark>${esc(c.exercise.after)}</p><p>${esc(c.exercise.translation)}</p>`;
      if (t.stage === 5)
        content = `<p class="sentence" lang="${c.language}">${esc(feedback ? c.exercise.sentence : c.exercise.blankedSentence)}</p><p>${esc(c.exercise.translation)}</p>`;
      if (t.stage === 6)
        content = `<p class="word" aria-hidden="true">♫</p><p>ฟังคำศัพท์ แล้วลองพิมพ์</p>${button('ฟังอีกครั้ง', 'speak')}`;
      main.innerHTML = `<div class="study-head"><div><p class="eyebrow">${esc(labels[s.level])}</p><p class="small muted">เรียนครบแล้ว ${finished}/${s.cards.length} คำ</p></div><div class="study-tools">${button('เพิ่มเติม', 'study-menu', '', 'quiet')}${button('พัก', 'pause', '', 'quiet')}</div></div><div class="study-progress" role="progressbar" aria-label="คำที่เรียนครบแล้วในรอบนี้" aria-valuemin="0" aria-valuemax="${s.cards.length}" aria-valuenow="${finished}"><span style="width:${(finished / s.cards.length) * 100}%"></span></div><p class="small muted study-retry" role="status">รอฝึกซ้ำ ${retryCount} คำ</p><div class="study-label"><h2>${titles[t.stage]}</h2><span class="badge">${t.stage === 6 ? 'ฝึกฟัง' : 'Stage ' + t.stage}</span></div><p class="study-context muted small">${t.assess ? 'ทวนตามกำหนด · ประเมินก่อนเห็นเฉลย' : s.mode === 'new' ? 'เรียนคำใหม่ · ฝึกให้คุ้นเคย' : 'ฝึกเพิ่มเติม · ไม่เลื่อนกล่องซ้ำ'}</p><section class="panel study-card">${content}</section><p id="audio-status" class="muted small" role="status"></p>`;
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
          `<section class="feedback ${status}" role="status"><h3 class="${status === 'correct' ? 'success' : status === 'incorrect' ? 'error' : ''}">${title}</h3>${['skipped', 'invalidated'].includes(status) ? '<p class="muted">ไม่เปลี่ยนกล่องจากข้อนี้</p>' : `<p class="answer" lang="${c.language}">${esc(t.stage >= 4 && t.stage !== 6 ? c.exercise.targetAnswer : c.displayWord)}</p><p>${esc(c.meaning)}</p>${event?.answer && status === 'incorrect' ? `<p class="muted small">คุณตอบ: ${esc(event.answer)}</p>` : ''}<p class="small">${status === 'alternative' ? 'ไม่เพิ่มหรือลดกล่อง · ฝึกคำเป้าหมายต่อ' : event?.rated && t.skill === 'word' ? `กล่อง ${event.from} → ${event.to} · ทวน ${esc(i.nextReview)}` : t.skill === 'context' ? `ฝึกประโยคอีกครั้ง ${esc(i.contextDue || '—')}` : event?.enrolled ? 'เริ่มกล่อง 1 · ทวนพรุ่งนี้' : 'บันทึกการฝึกแล้ว'}</p>${scoreExplanation(event || {})}`}</section><div class="study-footer">${button('ฟังคำตอบ', 'speak', '', 'quiet')}${button(status === 'correct' ? 'คำถัดไป' : 'ฝึกต่อ', 'next', '', 'primary')}</div>${status === 'incorrect' && t.stage === 3 ? button('คำตอบนี้ใช้ได้ · ขอทบทวนผล', 'report-answer', '', 'quiet wide section-title') : ''}`,
        );
        if (!['skipped', 'invalidated'].includes(status) && data.settings.autoAudio)
          speakCurrent(() => autoNext(event));
        else autoNext(event);
      } else if ([3, 5, 6].includes(t.stage)) {
        main.insertAdjacentHTML(
          'beforeend',
          `<form id="answer-form" class="answer-form"><label for="answer">${t.stage === 5 ? 'เติมรูปคำตามประโยค' : 'พิมพ์คำศัพท์'}</label><input id="answer" lang="${c.language}" value="${esc(s.draft)}" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" aria-describedby="answer-error"><p id="answer-error" class="error small" role="status"></p><button type="submit" class="primary">ตรวจคำตอบ</button></form><div class="study-secondary">${t.stage === 3 ? button('ฟังคำแปล', 'speak') : ''}${button('ดูเฉลย', 'reveal')}${button('ข้ามไว้ก่อน', 'skip')}</div>`,
        );
        if ([3, 6].includes(t.stage) && data.settings.autoAudio) speakCurrent();
      } else if (t.stage === 2) {
        main.insertAdjacentHTML(
          'beforeend',
          s.recognition
            ? `<div class="grid section-title">${button('ยังนึกไม่ออก', 'recognition-no')}${button('นึกออก', 'recognition-yes', '', 'primary')}</div>`
            : button('เปิดความหมาย', 'recognition', '', 'primary wide section-title'),
        );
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
      if (!feedback && [1, 2, 4, 6].includes(t.stage))
        save((d) => {
          const i = d.items[c.id] || S.blank();
          i.lastExposure = Date.now();
          i.contextExposure = Date.now();
          d.items[c.id] = i;
        });
    }

    return { renderStudy };
  }
  root.VocabularyStudyUI = Object.freeze({ create });
})(window);
