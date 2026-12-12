(function (root) {
  'use strict';
  const labels = {
    topik1: 'TOPIK 1',
    topik2: 'TOPIK 2',
    english_a1: 'English A1',
    english_a2: 'English A2',
    english_b1: 'English B1',
    english_b2: 'English B2',
  };
  const button = (text, action, extra = '', kind = '') =>
    `<button type="button" data-action="${action}" ${extra} class="${kind}">${text}</button>`;
  const scopeLabel = (scope) =>
    ({ all: 'รวมทุกระดับ', ko: 'เกาหลี · ทุกระดับ', en: 'อังกฤษ · ทุกระดับ' })[scope] || labels[scope];
  const sessionLabel = (session) =>
    session.levels?.length > 1
      ? `รวม ${session.levels.length} ระดับ`
      : labels[session.levels?.[0] || session.level];
  function heading(kicker, title, description = '') {
    return `<div class="stack"><p class="eyebrow">${kicker}</p><h1>${title}</h1>${description ? `<p class="muted">${description}</p>` : ''}</div>`;
  }
  function scoreExplanation(e) {
    return e.parts
      ? `<details><summary>คะแนนประเมิน ${e.score} · ดูเหตุผล</summary><p class="small">ตอบก่อนเห็นเฉลย ${e.parts[0]}<br>ประวัติครั้งก่อน ${e.parts[1]}<br>ช่วงเวลาที่เว้น ${e.parts[2]}</p></details>`
      : '';
  }

  function readiness(item, skill = 'word', now = Date.now()) {
    const at = root.FiveStageScheduler.readyAt(item, now, skill);
    if (at === null) return '';
    return at <= now
      ? 'พร้อมทวนแล้ว'
      : 'พร้อมประเมิน ' +
          new Intl.DateTimeFormat('th-TH', {
            calendar: 'gregory',
            day: 'numeric',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          }).format(at);
  }
  function sentenceContent(card, stage, feedback = false) {
    const esc = root.AppHtml.escape,
      ex = card.exercise;
    if (stage === 4)
      return `<p class="word" lang="${card.language}">${esc(card.displayWord)}</p><p class="sentence" lang="${card.language}">${esc(ex.sentence)}</p><p>${esc(ex.translation)}</p>`;
    return feedback
      ? `<p class="sentence" lang="${card.language}">${esc(ex.sentence)}</p><p>${esc(ex.translation)}</p>`
      : `<p class="small muted">เรียงคำให้ตรงกับประโยคนี้</p><p class="meaning">${esc(ex.translation || 'เรียงประโยคที่ได้เรียนไป')}</p>`;
  }
  function sentenceAudio(card, stage) {
    const lang = card.language === 'en' ? 'en-US' : 'ko-KR';
    return (
      stage === 4
        ? [card.headword || card.displayWord, card.exercise.sentence]
        : [card.exercise.sentence]
    ).map((text) => ({ text, lang }));
  }
  function sentenceTiles(card, ordering, control) {
    const esc = root.AppHtml.escape;
    const tile = (id, action) =>
      control(
        esc(card.exercise.tokens[id]),
        action,
        false,
        `data-token="${id}" lang="${card.language}" class="sentence-token"`,
      );
    return (
      '<div class="sentence-order" aria-label="คำตอบที่เรียง">' +
      (ordering.selected.map((id) => tile(id, 'remove')).join('') ||
        '<span class="muted">แตะคำเพื่อเพิ่มคำตอบ</span>') +
      '</div><div class="sentence-bank" aria-label="คำให้เลือก">' +
      ordering.order
        .filter((id) => !ordering.selected.includes(id))
        .map((id) => tile(id, 'tile'))
        .join('') +
      `</div><p class="small muted" role="status">เลือกแล้ว ${ordering.selected.length} / ${card.exercise.tokens.length} คำ · แตะคำที่เลือกเพื่อคืนกลับ</p><div class="study-footer">` +
      control('เริ่มใหม่', 'reset', false, 'class="quiet"') +
      control(
        'ตรวจคำตอบ',
        'check',
        ordering.selected.length !== card.exercise.tokens.length,
        'class="primary"',
      ) +
      '</div><div class="study-secondary">' +
      control('ดูเฉลย', 'reveal') +
      control('ข้ามไว้ก่อน', 'skip') +
      '</div>'
    );
  }
  root.VocabularyViewHelpers = Object.freeze({
    sentenceContent,
    sentenceAudio,
    sentenceTiles,
    labels,
    button,
    heading,
    scoreExplanation,
    readiness,
    scopeLabel,
    sessionLabel,
  });
})(window);
