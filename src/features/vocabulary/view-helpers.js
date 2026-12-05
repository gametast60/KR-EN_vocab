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
  root.VocabularyViewHelpers = Object.freeze({
    labels,
    button,
    heading,
    scoreExplanation,
    readiness,
    scopeLabel,
    sessionLabel,
  });
})(window);
