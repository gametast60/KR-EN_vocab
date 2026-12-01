(function (root) {
  'use strict';
  function validate(data) {
    if (data.schemaVersion !== 1 || !Array.isArray(data.lessons) || !Array.isArray(data.sources))
      throw Error('คลังไวยากรณ์เวอร์ชันนี้ไม่รองรับ');
    const ids = new Set(),
      questionIds = new Set(),
      sources = new Set(data.sources.flatMap((s) => s.rows.map((r) => r.id)));
    for (const l of data.lessons) {
      if (!/^[a-z][a-z0-9.-]+$/.test(l.id) || ids.has(l.id))
        throw Error('รหัสบทซ้ำ/ไม่ถูกต้อง: ' + l.id);
      ids.add(l.id);
      if (
        !['topik1', 'topik2'].includes(l.track) ||
        l.status !== 'ready' ||
        !l.title ||
        !l.form ||
        !Array.isArray(l.prerequisites) ||
        !Array.isArray(l.rules) ||
        !l.rules.length ||
        !Array.isArray(l.examples) ||
        !l.examples.length ||
        !Array.isArray(l.questions) ||
        !Array.isArray(l.sourceRefs) ||
        l.sourceRefs.some((id) => !sources.has(id))
      )
        throw Error('บทเรียนไม่ครบ: ' + l.id);
      if (l.learningPath) {
        const p = l.learningPath,
          text = (x) => typeof x === 'string' && x.trim();
        if (
          !Number.isInteger(p.version) ||
          p.version < 1 ||
          !text(p.goal) ||
          !Number.isFinite(p.minutes) ||
          typeof p.selfContained !== 'boolean' ||
          !Array.isArray(p.steps) ||
          p.steps.length < 2 ||
          p.steps.length > 30 ||
          new Set(p.steps.map((s) => s.id)).size !== p.steps.length
        )
          throw Error('เส้นทางเรียนไม่ครบ: ' + l.id);
        for (const s of p.steps) {
          if (!text(s.id) || !text(s.title) || !Array.isArray(s.body) || !s.body.every(text))
            throw Error('หน้าเรียนไม่ครบ: ' + l.id);
          if (
            s.table &&
            (!Array.isArray(s.table.headers) ||
              !s.table.headers.every(text) ||
              !Array.isArray(s.table.rows) ||
              !s.table.rows.every(
                (r) => Array.isArray(r) && r.length === s.table.headers.length && r.every(text),
              ))
          )
            throw Error('ตารางบทเรียนไม่ครบ');
          if (
            s.examples &&
            !s.examples.every(
              (e) =>
                text(e.ko) &&
                text(e.th) &&
                text(e.focus) &&
                e.ko.includes(e.focus) &&
                (!e.parts || e.parts.every((t) => text(t.ko) && text(t.th))),
            )
          )
            throw Error('ตัวอย่างและส่วนเน้นไม่ถูกต้อง');
          if (s.mistakes && !s.mistakes.every((m) => text(m.wrong) && text(m.right) && text(m.why)))
            throw Error('ตัวอย่างข้อผิดไม่ครบ');
        }
        if (
          !Array.isArray(p.references) ||
          !p.references.every((r) => text(r.title) && /^https:\/\//.test(r.url))
        )
          throw Error('แหล่งอ้างอิงไม่ถูกต้อง');
      }
      for (const q of l.questions) {
        if (
          questionIds.has(q.id) ||
          !q.id.startsWith(l.id + '.') ||
          !['use', 'understand'].includes(q.skill) ||
          !['guided', 'checkpoint', 'review'].includes(q.pool) ||
          !['type', 'choice'].includes(q.type) ||
          !q.sentence ||
          !q.prompt ||
          !q.contextId ||
          !q.explanation ||
          !Array.isArray(q.accepted) ||
          !q.accepted.length ||
          !q.accepted.every((x) => typeof x === 'string' && x.trim()) ||
          !Array.isArray(q.choices) ||
          !Array.isArray(q.glossary)
        )
          throw Error('โจทย์ไม่ครบ/รหัสซ้ำ: ' + q.id);
        if (q.skill === 'use' && q.type !== 'type') throw Error('การสร้างรูปต้องไม่มีตัวเลือก');
        if (
          q.type === 'choice' &&
          (new Set(q.choices).size !== q.choices.length ||
            q.choices.length < 2 ||
            !q.accepted.every((a) => q.choices.includes(a)))
        )
          throw Error('ตัวเลือกไม่ถูกต้อง: ' + q.id);
        if (
          q.knownMistakes &&
          (!Object.values(q.knownMistakes).every((x) => typeof x === 'string') ||
            Object.keys(q.knownMistakes).some((x) => q.accepted.includes(x)))
        )
          throw Error('ข้อผิดที่รู้จักต้องไม่เป็นคำตอบที่ยอมรับ');
        if (
          q.choiceExplanations &&
          !q.choices.every((c) => typeof q.choiceExplanations[c] === 'string')
        )
          throw Error('เหตุผลตัวเลือกไม่ครบ');
        if (
          q.wordBank &&
          (q.pool !== 'guided' ||
            !Array.isArray(q.wordBank) ||
            !q.wordBank.every((x) => typeof x === 'string' && x.trim()))
        )
          throw Error('ชุดคำช่วยใช้ได้เฉพาะตอนฝึก');
        questionIds.add(q.id);
      }
      if (l.learningPath && l.questions.filter((q) => q.pool === 'guided').length < 6)
        throw Error('บทเรียนต้องมีการฝึกพร้อมคำอธิบายอย่างน้อย 6 ข้อ');
      for (const skill of ['use', 'understand'])
        for (const [pool, n] of [
          ['checkpoint', 10],
          ['review', 8],
        ])
          if (l.questions.filter((q) => q.skill === skill && q.pool === pool).length < n)
            throw Error('คลังโจทย์ไม่พอ: ' + l.id + ' ' + pool + ' ' + skill);
    }
    const visit = (id, stack = new Set()) => {
      if (stack.has(id)) throw Error('บทพื้นฐานวนซ้ำ');
      const l = data.lessons.find((l) => l.id === id);
      if (!l) throw Error('ไม่พบบทพื้นฐาน ' + id);
      for (const p of l.prerequisites) visit(p, new Set([...stack, id]));
    };
    for (const id of ids) visit(id);
    return data;
  }
  root.GrammarCatalog = Object.freeze({ validate });
  if (typeof module !== 'undefined') module.exports = root.GrammarCatalog;
})(typeof window !== 'undefined' ? window : globalThis);
