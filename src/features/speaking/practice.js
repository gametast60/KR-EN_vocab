(function (root) {
  'use strict';
  const modes = ['word', 'sentence', 'both'],
    kinds = ['mixed', 'repair', 'general'];
  const S = root.FiveStageScheduler,
    P = root.FiveStageSpeaking;
  const defaults = () => ({
    choices: {
      mode: 'both',
      kind: 'mixed',
      levels: [...root.PersonalTeacher.levels],
      count: 10,
      sentenceBatchSize: 3,
    },
    visits: { word: {}, sentence: {}, both: {} },
    attempts: {},
    session: null,
  });
  const version = (c, mode) =>
    JSON.stringify(
      mode === 'word' ? [c.displayWord, c.meaning] : [c.displayWord, c.meaning, c.exercise],
    );
  function choices(c) {
    if (
      !c ||
      !Object.keys(c).every((k) =>
        ['mode', 'kind', 'levels', 'count', 'sentenceBatchSize'].includes(k),
      ) ||
      !modes.includes(c.mode) ||
      !kinds.includes(c.kind) ||
      !Number.isInteger(c.count) ||
      c.count < 1 ||
      c.count > 200 ||
      (c.sentenceBatchSize !== undefined &&
        (!Number.isInteger(c.sentenceBatchSize) ||
          c.sentenceBatchSize < 1 ||
          c.sentenceBatchSize > 200)) ||
      !Array.isArray(c.levels) ||
      !c.levels.length ||
      new Set(c.levels).size !== c.levels.length ||
      !c.levels.every((l) => root.PersonalTeacher.levels.includes(l))
    )
      throw Error('ตรวจรูปแบบ ระดับ และจำนวนคำ 1–200');
    return c;
  }
  function validate(p) {
    if (
      !p ||
      typeof p !== 'object' ||
      Array.isArray(p) ||
      !Object.keys(p).every((k) => ['choices', 'visits', 'attempts', 'session'].includes(k))
    )
      throw Error('ข้อมูลชุดฝึกไม่ถูกต้อง');
    choices(p.choices);
    if (
      !p.visits ||
      !modes.every(
        (m) =>
          p.visits[m] &&
          typeof p.visits[m] === 'object' &&
          !Array.isArray(p.visits[m]) &&
          Object.values(p.visits[m]).every((v) => typeof v === 'string'),
      ) ||
      !p.attempts ||
      typeof p.attempts !== 'object' ||
      Array.isArray(p.attempts) ||
      !Object.values(p.attempts).every(Number.isFinite)
    )
      throw Error('ประวัติชุดฝึกไม่ถูกต้อง');
    const s = p.session;
    if (s === null) return;
    if (!s || typeof s !== 'object' || Array.isArray(s)) throw Error('คิวฝึกไม่ถูกต้อง');
    choices(s.options);
    if (
      !['lesson', 'random'].includes(s.source) ||
      typeof s.id !== 'string' ||
      !Array.isArray(s.cards) ||
      !s.cards.length ||
      s.cards.length > 200 ||
      new Set(s.cards.map((c) => c.id)).size !== s.cards.length ||
      !s.cards.every(
        (c) =>
          typeof c.id === 'string' &&
          typeof c.displayWord === 'string' &&
          typeof c.meaning === 'string' &&
          c.exercise &&
          typeof c.exercise.status === 'string',
      ) ||
      !Array.isArray(s.tasks) ||
      !Number.isInteger(s.cursor) ||
      s.cursor < 0 ||
      s.cursor > s.tasks.length ||
      !['question', 'feedback', 'summary'].includes(s.phase) ||
      !Array.isArray(s.pending)
    )
      throw Error('คิวฝึกไม่ถูกต้อง');
    const ids = new Set(s.cards.map((c) => c.id));
    if (
      new Set(s.tasks.map((t) => t.key)).size !== s.tasks.length ||
      !s.tasks.every(
        (t, n) =>
          typeof t.key === 'string' &&
          ids.has(t.id) &&
          ['word', 'learn', 'order', 'sentence'].includes(t.kind) &&
          Number.isInteger(t.attempt) &&
          t.attempt >= 0 &&
          t.attempt <= 2 &&
          [
            'pending',
            'done',
            'skipped',
            'unavailable',
            'correct',
            'incorrect',
            'revealed',
          ].includes(t.status) &&
          (n < s.cursor ? t.status !== 'pending' : n > s.cursor ? t.status === 'pending' : true),
      )
    )
      throw Error('กิจกรรมในคิวไม่ถูกต้อง');
    for (const t of s.tasks)
      if (t.kind === 'order') {
        const c = s.cards.find((c) => c.id === t.id),
          tokens = c.exercise.tokens;
        if (
          !Array.isArray(tokens) ||
          !t.ordering ||
          !Array.isArray(t.ordering.order) ||
          t.ordering.order.length !== tokens.length ||
          new Set(t.ordering.order).size !== tokens.length ||
          !t.ordering.order.every((i) => Number.isInteger(i) && i >= 0 && i < tokens.length) ||
          !Array.isArray(t.ordering.selected) ||
          new Set(t.ordering.selected).size !== t.ordering.selected.length ||
          !t.ordering.selected.every((i) => t.ordering.order.includes(i))
        )
          throw Error('ลำดับคำในประโยคไม่ถูกต้อง');
      }
    if (
      !s.pending.every(
        (p) =>
          ids.has(p.id) &&
          Number.isInteger(p.attempt) &&
          p.attempt >= 0 &&
          p.attempt <= 2 &&
          Array.isArray(p.seen) &&
          new Set(p.seen).size === p.seen.length &&
          p.seen.every((id) => ids.has(id) && id !== p.id),
      )
    )
      throw Error('คิวประโยครอเว้นระยะไม่ถูกต้อง');
    if (s.phase === 'feedback' && s.tasks[s.cursor]?.kind !== 'order') throw Error('ผลเกมไม่ถูกต้อง');
    if (s.phase === 'question' && s.tasks[s.cursor]?.status !== 'pending')
      throw Error('ตำแหน่งคำถามไม่ถูกต้อง');
    if (
      s.phase === 'feedback' &&
      !['correct', 'incorrect', 'revealed'].includes(s.tasks[s.cursor]?.status)
    )
      throw Error('ผลเกมยังไม่ครบ');
    if (s.phase === 'summary' && (s.cursor !== s.tasks.length || s.pending.length))
      throw Error('ชุดฝึกยังไม่จบ');
    // Never persist recordings or arbitrary binary fields in this namespace.
    const allowed = (x, keys) => Object.keys(x).every((k) => keys.includes(k));
    if (
      !allowed(p, ['choices', 'visits', 'attempts', 'session']) ||
      !allowed(s, ['id', 'source', 'options', 'cards', 'tasks', 'pending', 'cursor', 'phase']) ||
      !s.tasks.every(
        (t) =>
          allowed(t, [
            'key',
            'id',
            'kind',
            'attempt',
            'status',
            'ordering',
            'exposed',
            'inlineResult',
          ]) &&
          (t.inlineResult === undefined ||
            (['sentence', 'order'].includes(t.kind) &&
              ['done', 'skipped'].includes(t.inlineResult))),
      )
    )
      throw Error('ฟิลด์ชุดฝึกไม่รองรับ');
  }
  function eligible(state, cards, options) {
    return [...new Map(cards.map((c) => [c.id, c])).values()].filter(
      (c) =>
        options.levels.includes(c.levelId) &&
        root.PersonalTeacher.started(state.items[c.id]) &&
        (options.mode === 'word' || options.mode === 'both' || c.exercise.status === 'ready'),
    );
  }
  function preview(state, cards, options) {
    choices(options);
    const p = state.speaking?.combined || defaults(),
      pool = eligible(state, cards, options),
      ranks = new Map((state.speaking?.order || []).map((id, n) => [id, n]));
    const repair = (c) =>
      options.mode !== 'word' && c.exercise.status === 'ready' && state.items[c.id]?.needsContext;
    const priority = (a, b) =>
      (p.attempts[a.id] || 0) - (p.attempts[b.id] || 0) ||
      (ranks.get(a.id) ?? 1e9) - (ranks.get(b.id) ?? 1e9) ||
      root.PersonalTeacher.randomFor(S.date(Date.now()) + a.id)() -
        root.PersonalTeacher.randomFor(S.date(Date.now()) + b.id)();
    const repairs = pool.filter(repair).sort(priority),
      general = pool.filter((c) => !repair(c));
    let fresh = general.filter((c) => p.visits[options.mode][c.id] !== version(c, options.mode));
    const reset = general.length > 0 && !fresh.length;
    if (reset) fresh = general;
    fresh = fresh.slice().sort(priority);
    const share = root.PersonalTeacher.settings(state).koreanShare;
    // Balance language without reordering older attempts within each language.
    function take(rows, n) {
      const queues = ['ko', 'en'].map((lang) => rows.filter((c) => c.language === lang)),
        out = [];
      for (let i = 0; i < n; i++) {
        const lang = Math.round(((i + 1) * share) / 100) > Math.round((i * share) / 100) ? 0 : 1;
        const c = queues[lang].shift() || queues[1 - lang].shift();
        if (!c) break;
        out.push(c);
      }
      return out;
    }
    let chosen = [];
    if (options.mode === 'word' || options.kind === 'general') chosen = take(fresh, options.count);
    else if (options.kind === 'repair') chosen = take(repairs, options.count);
    else {
      const first = take(repairs, Math.ceil(options.count * 0.6));
      const normal = take(fresh, options.count - first.length);
      chosen = [
        ...first,
        ...normal,
        ...take(
          repairs.filter((c) => !first.includes(c)),
          options.count - first.length - normal.length,
        ),
      ];
    }
    return {
      cards: chosen,
      available:
        options.mode === 'word' || options.kind === 'general'
          ? fresh.length
          : options.kind === 'repair'
            ? repairs.length
            : fresh.length + repairs.length,
      repair: chosen.filter(repair).length,
      sentences:
        options.mode === 'word' ? 0 : chosen.filter((c) => c.exercise.status === 'ready').length,
      reset,
      resetIds: reset ? general.map((c) => c.id) : [],
    };
  }
  function add(s, c, kind, attempt = 0) {
    let n = s.tasks.length;
    while (s.tasks.some((t) => t.key === s.id + ':' + n)) n++;
    const t = { key: s.id + ':' + n, id: c.id, kind, attempt, status: 'pending' };
    if (kind === 'order') t.ordering = root.SentenceEngine.makeOrder(c.exercise);
    s.tasks.push(t);
  }
  const usesSentenceBatches = (s) =>
    ['sentence', 'both'].includes(s.options.mode) && s.options.sentenceBatchSize !== undefined;
  function begin(state, cards, options, source = 'random', now = Date.now()) {
    choices(options);
    const selected =
      source === 'lesson'
        ? {
            cards: cards.filter(
              (c) => options.mode !== 'sentence' || c.exercise.status === 'ready',
            ),
            resetIds: [],
          }
        : preview(state, cards, options);
    if (!selected.cards.length) throw Error('ไม่มีคำพร้อมในระดับที่เลือก');
    state.speaking ||= P.defaults();
    P.sync(state.speaking, selected.cards);
    const p = (state.speaking.combined ||= defaults());
    p.choices = JSON.parse(JSON.stringify(options));
    for (const id of selected.resetIds) delete p.visits[options.mode][id];
    const s = {
      id: root.FiveStageSession.uid(),
      source,
      options: JSON.parse(JSON.stringify(options)),
      cards: JSON.parse(JSON.stringify(selected.cards)),
      tasks: [],
      pending: [],
      cursor: 0,
      phase: 'question',
    };
    if (usesSentenceBatches(s)) {
      for (let i = 0; i < s.cards.length; i += options.sentenceBatchSize) {
        const batch = s.cards.slice(i, i + options.sentenceBatchSize);
        if (options.mode === 'both') for (const c of batch) add(s, c, 'word');
        const sentenceBatch = batch.filter((c) => c.exercise.status === 'ready');
        for (const c of sentenceBatch) add(s, c, 'learn');
        for (const c of sentenceBatch) add(s, c, 'order');
      }
    } else {
      for (const c of s.cards) if (options.mode !== 'sentence') add(s, c, 'word');
      for (const c of s.cards)
        if (options.mode !== 'word' && c.exercise.status === 'ready') add(s, c, 'learn');
    }
    p.session = s;
    for (const c of s.cards) p.attempts[c.id] = now;
    return s;
  }
  function expose(state, c, now) {
    root.FiveStageSession.exposeWord(state, c.id);
    state.items[c.id] ||= S.blank();
    state.items[c.id].lastExposure = now;
    state.items[c.id].contextExposure = now;
  }
  function next(state) {
    const p = state.speaking.combined,
      s = p.session,
      t = s.tasks[s.cursor];
    s.cursor++;
    s.phase = 'question';
    if (!usesSentenceBatches(s)) {
      for (const wait of s.pending)
        if (
          wait.id !== t.id &&
          !['skipped', 'unavailable'].includes(t.status) &&
          !wait.seen.includes(t.id)
        )
          wait.seen.push(t.id);
      const gap = root.FiveStageSession.contextGap(s.cards);
      let ready = s.pending.filter((p) => p.seen.length >= gap);
      if (!ready.length && s.cursor >= s.tasks.length && s.pending.length) ready = [s.pending[0]];
      for (const wait of ready)
        add(
          s,
          s.cards.find((c) => c.id === wait.id),
          'order',
          wait.attempt,
        );
      s.pending = s.pending.filter((p) => !ready.includes(p));
    }
    if (s.cursor >= s.tasks.length) s.phase = 'summary';
    const c = s.cards.find((c) => c.id === t.id),
      tasks = s.tasks.filter((x) => x.id === t.id);
    const wordDone = tasks.some((x) => x.kind === 'word' && x.status === 'done');
    const orderDone = tasks.some((x) => x.kind === 'order' && x.status === 'correct');
    if (
      (s.options.mode === 'sentence' || wordDone) &&
      (s.options.mode === 'word' || c.exercise.status !== 'ready' || orderDone)
    )
      p.visits[s.options.mode][c.id] = version(c, s.options.mode);
  }
  function finish(state, status, now = Date.now()) {
    const s = state.speaking.combined.session,
      t = s.tasks[s.cursor];
    if (!t || s.phase !== 'question') return;
    const c = s.cards.find((c) => c.id === t.id);
    if (!['done', 'skipped', 'unavailable', 'correct', 'incorrect', 'revealed'].includes(status))
      throw Error('ผลฝึกไม่ถูกต้อง');
    if (t.kind === 'order' && !['skipped', 'unavailable'].includes(status)) {
      if (!['correct', 'incorrect', 'revealed'].includes(status)) throw Error('ผลเกมไม่ถูกต้อง');
      state.items[c.id] = S.assess(state.items[c.id], {
        id: t.key,
        at: now,
        skill: 'context',
        status,
        assess: false,
        answer: t.ordering.selected.map((i) => c.exercise.tokens[i]).join(' '),
      });
      t.status = status;
      s.phase = 'feedback';
      if (status !== 'correct' && t.attempt < 2) add(s, c, 'learn', t.attempt + 1);
      return;
    }
    if (!['done', 'skipped', 'unavailable'].includes(status)) throw Error('ผลกิจกรรมไม่ถูกต้อง');
    t.status = status;
    if (status === 'done') {
      if (t.kind === 'learn') {
        if (usesSentenceBatches(s)) {
          if (t.attempt > 0) add(s, c, 'order', t.attempt);
        } else s.pending.push({ id: t.id, attempt: t.attempt, seen: [] });
      }
      if (['word', 'sentence'].includes(t.kind) && t.inlineResult !== 'done') {
        const r = state.speaking.records[c.id];
        r[t.kind] = true;
        r[t.kind + 'Count']++;
      }
    } else if (t.kind === 'learn' && usesSentenceBatches(s)) {
      const orderIndex = s.tasks.findIndex(
        (next, index) =>
          index > s.cursor &&
          next.id === t.id &&
          next.kind === 'order' &&
          next.attempt === t.attempt,
      );
      if (orderIndex >= 0) s.tasks.splice(orderIndex, 1);
    }
    next(state);
  }
  function inlineSpeech(state, status, now = Date.now()) {
    const s = state.speaking.combined.session,
      t = s.tasks[s.cursor];
    if (
      s.phase !== 'feedback' ||
      t?.kind !== 'order' ||
      !['correct', 'incorrect'].includes(t.status) ||
      !['done', 'skipped'].includes(status)
    )
      return;
    const queued = s.tasks
      .slice(s.cursor + 1)
      .find((x) => x.id === t.id && x.kind === 'sentence' && x.attempt === t.attempt);
    if (t.inlineResult || queued?.inlineResult) return;
    t.inlineResult = status;
    if (queued) queued.inlineResult = status;
    if (status === 'done') {
      const r = state.speaking.records[t.id];
      r.sentence = true;
      r.sentenceCount++;
      expose(
        state,
        s.cards.find((c) => c.id === t.id),
        now,
      );
    }
  }
  function removeCard(p, id) {
    const s = p.session;
    if (!s?.cards.some((c) => c.id === id)) return;
    const current = s.tasks[s.cursor]?.id === id;
    s.cards = s.cards.filter((c) => c.id !== id);
    if (!s.cards.length) {
      p.session = null;
      return;
    }
    s.cursor = s.tasks.slice(0, s.cursor).filter((t) => t.id !== id).length;
    s.tasks = s.tasks.filter((t) => t.id !== id);
    s.pending = s.pending.filter((t) => t.id !== id);
    for (const t of s.pending) t.seen = t.seen.filter((k) => k !== id);
    if (current) {
      if (s.cursor === s.tasks.length && s.pending.length) {
        const wait = s.pending.shift();
        add(
          s,
          s.cards.find((c) => c.id === wait.id),
          'order',
          wait.attempt,
        );
      }
      s.phase = s.cursor === s.tasks.length ? 'summary' : 'question';
    }
  }
  root.SpeakingPractice = {
    removeCard,
    inlineSpeech,
    defaults,
    validate,
    choices,
    preview,
    begin,
    finish,
    next,
    expose,
    version,
  };
})(typeof window !== 'undefined' ? window : globalThis);
