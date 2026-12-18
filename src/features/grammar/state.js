// Progress belongs to stable lesson IDs, never to array offsets or vocabulary boxes.
(function (root) {
  'use strict';
  function fresh() {
    return {
      cursor: 0,
      answers: [],
      draft: '',
      order: [],
      wrong: false,
      feedback: '',
      pool: null,
      retry: false,
    };
  }
  function defaults() {
    return { version: 1, course: 'ko', group: 'topik1', selected: {}, records: {} };
  }
  function validate(data) {
    const check = (value) => {
      if (!value) throw Error('ข้อมูล Grammar Lab ไม่ถูกต้อง กรุณาตรวจไฟล์สำรอง โดยข้อมูลเดิมยังอยู่');
    };
    const obj = (v) => v && typeof v === 'object' && !Array.isArray(v);
    const key = (v) => typeof v === 'string' && /^[a-z0-9.-]+$/.test(v);
    const num = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
    check(
      obj(data) &&
        data.version === 1 &&
        key(data.course) &&
        key(data.group) &&
        obj(data.selected) &&
        obj(data.records),
    );
    for (const [k, v] of Object.entries(data.selected)) check(key(k) && key(v));
    const kinds = ['ok', 'fixed', 'skip', 'show'];
    for (const [id, record] of Object.entries(data.records)) {
      check(
        key(id) &&
          obj(record) &&
          num(record.stage, 4) &&
          Array.isArray(record.runs) &&
          record.runs.length === 5,
      );
      const lesson = root.GrammarContent?.lessons.find((x) => x.id === id);
      record.runs.forEach((r, s) => {
        check(
          obj(r) &&
            num(r.cursor, 6) &&
            typeof r.retry === 'boolean' &&
            typeof r.draft === 'string' &&
            typeof r.wrong === 'boolean' &&
            ['', 'empty', 'bad', 'ok', 'fixed', 'show'].includes(r.feedback),
        );
        check(
          Array.isArray(r.answers) &&
            (r.retry ? r.cursor < 6 && r.answers.length === 6 : r.answers.length === r.cursor),
        );
        for (const answer of r.answers)
          check(obj(answer) && kinds.includes(answer.kind) && typeof answer.text === 'string');
        check(
          Array.isArray(r.order) &&
            r.order.every((v) => num(v, 99)) &&
            new Set(r.order).size === r.order.length,
        );
        check(
          r.pool === null ||
            (Array.isArray(r.pool) && r.pool.every((v) => typeof v === 'string' || num(v, 99))),
        );
        const q = lesson?.tasks[s][r.cursor];
        if (q) {
          const expected =
            q.mode === 'order'
              ? q.tokens.map((_, k) => k)
              : q.mode === 'choice'
                ? [q.key, ...q.distractors]
                : [];
          check(r.order.every((k) => q.mode === 'order' && k < expected.length));
          if (r.pool)
            check(r.pool.length === expected.length && expected.every((x) => r.pool.includes(x)));
          if (['ok', 'fixed'].includes(r.feedback)) {
            const answer =
              q.mode === 'order'
                ? r.order.map((i) => q.tokens[i]).join(' ')
                : r.draft.normalize().trim().replace(/\s+/g, ' ');
            check([q.key, ...(q.alternatives || [])].includes(answer));
          }
        }
      });
    }
    return data;
  }
  root.GrammarLabState = { fresh, defaults, validate };
})(typeof window !== 'undefined' ? window : globalThis);
