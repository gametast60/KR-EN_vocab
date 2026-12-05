(function (root) {
  'use strict';
  const defaults = () => ({ version: 1, records: {}, order: [], round: 1, session: null });
  const shuffle = (rows, random = Math.random) => {
    const a = rows.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const versions = (c) => ({
    word: JSON.stringify([c.displayWord, c.meaning, c.language]),
    sentence:
      c.exercise?.status === 'ready'
        ? JSON.stringify([c.exercise.sentence, c.exercise.translation])
        : null,
  });
  function validate(p) {
    if (p.combined !== undefined) {
      if (!root.SpeakingPractice) throw Error('เปิดระบบฝึกประโยคไม่ได้');
      root.SpeakingPractice.validate(p.combined);
    }
    const obj = (x) => x && typeof x === 'object' && !Array.isArray(x);
    const integer = (x) => Number.isInteger(x) && x >= 0;
    if (
      !obj(p) ||
      p.version !== 1 ||
      !obj(p.records) ||
      !Array.isArray(p.order) ||
      !p.order.every((x) => typeof x === 'string') ||
      new Set(p.order).size !== p.order.length ||
      !integer(p.round) ||
      p.round < 1
    )
      throw Error('ข้อมูลคิวฝึกพูดไม่ถูกต้อง');
    const ordered = new Set(p.order);
    for (const [id, r] of Object.entries(p.records)) {
      if (
        !obj(r) ||
        typeof r.wordVersion !== 'string' ||
        !(r.sentenceVersion === null || typeof r.sentenceVersion === 'string') ||
        typeof r.learningPending !== 'boolean' ||
        !['word', 'sentence'].every((k) => typeof r[k] === 'boolean' && integer(r[k + 'Count'])) ||
        !ordered.has(id)
      )
        throw Error('ประวัติฝึกพูดไม่ถูกต้อง');
    }
    if (p.order.some((id) => !p.records[id])) throw Error('ลำดับฝึกพูดไม่ตรงกับประวัติ');
    if (p.session !== null) {
      const s = p.session;
      if (
        !obj(s) ||
        !['random', 'lesson'].includes(s.source) ||
        typeof s.level !== 'string' ||
        !Array.isArray(s.ids) ||
        !s.ids.every((id) => typeof id === 'string' && p.records[id]) ||
        new Set(s.ids).size !== s.ids.length ||
        !Array.isArray(s.tasks) ||
        !integer(s.cursor) ||
        s.cursor > s.tasks.length ||
        typeof s.sentenceStarted !== 'boolean'
      )
        throw Error('ชุดฝึกพูดไม่ถูกต้อง');
      if (
        !s.tasks.every(
          (t) =>
            obj(t) &&
            s.ids.includes(t.id) &&
            ['word', 'sentence'].includes(t.kind) &&
            typeof t.version === 'string' &&
            ['pending', 'done', 'skipped', 'unavailable'].includes(t.status),
        )
      )
        throw Error('กิจกรรมฝึกพูดไม่ถูกต้อง');
      if (s.tasks.some((t, i) => (i < s.cursor ? t.status === 'pending' : t.status !== 'pending')))
        throw Error('ตำแหน่งฝึกพูดไม่ถูกต้อง');
    }
    // Only metadata belongs here. Recordings never enter the persistence layer.
    const allowed = (x, keys) => Object.keys(x).every((k) => keys.includes(k));
    if (
      !allowed(p, ['version', 'records', 'order', 'round', 'session', 'combined']) ||
      Object.values(p.records).some(
        (r) =>
          !allowed(r, [
            'wordVersion',
            'sentenceVersion',
            'word',
            'sentence',
            'wordCount',
            'sentenceCount',
            'learningPending',
          ]),
      ) ||
      (p.session &&
        (!allowed(p.session, ['source', 'level', 'ids', 'tasks', 'cursor', 'sentenceStarted']) ||
          p.session.tasks.some((t) => !allowed(t, ['id', 'kind', 'version', 'status']))))
    )
      throw Error('ข้อมูลฝึกพูดมีฟิลด์ที่ไม่รองรับ');
    return p;
  }
  function sync(p, cards, random = Math.random) {
    const fresh = [];
    for (const c of cards) {
      const v = versions(c);
      let r = p.records[c.id];
      if (!r) {
        r = p.records[c.id] = {
          wordVersion: v.word,
          sentenceVersion: v.sentence,
          word: false,
          sentence: false,
          wordCount: 0,
          sentenceCount: 0,
          learningPending: false,
        };
        fresh.push(c.id);
      }
      if (r.wordVersion !== v.word) {
        r.wordVersion = v.word;
        r.word = false;
      }
      if (r.sentenceVersion !== v.sentence) {
        // Removing the old cloze target does not invalidate speaking history or a saved queue.
        let sameSentence = false;
        try {
          const old = JSON.parse(r.sentenceVersion);
          sameSentence =
            Array.isArray(old) &&
            old.length === 3 &&
            JSON.stringify(old.slice(0, 2)) === v.sentence;
        } catch (_) {
          /* A genuinely different version is refreshed below. */
        }
        if (sameSentence) {
          for (const task of p.session?.tasks || [])
            if (task.id === c.id && task.kind === 'sentence' && task.version === r.sentenceVersion)
              task.version = v.sentence;
        }
        r.sentenceVersion = v.sentence;
        if (!sameSentence) r.sentence = false;
      }
    }
    p.order.push(...shuffle(fresh, random));
  }
  const complete = (r) => !!(r?.word && (!r.sentenceVersion || r.sentence));
  function trackLesson(state) {
    const s = state.session;
    if (!s) return;
    state.speaking ||= defaults();
    sync(state.speaking, s.cards);
    const pending = new Set(
      [...s.tasks.slice(s.cursor), ...(s.pendingContext || [])]
        .filter((t) => !t.invalidated)
        .map((t) => t.cardId),
    );
    for (const c of s.cards) state.speaking.records[c.id].learningPending = pending.has(c.id);
  }
  function reason(state, c, now = Date.now()) {
    const i = state.items[c.id];
    if (!i || i.box < 1) return 'new';
    const s = state.session;
    if (
      state.speaking?.records[c.id]?.learningPending ||
      (s &&
        s.cursor < s.tasks.length &&
        s.tasks.slice(s.cursor).some((t) => t.cardId === c.id && !t.invalidated))
    )
      return 'learning';
    const day = root.FiveStageScheduler.date(now);
    if (i.nextReview && i.nextReview <= day) return 'due';
    return null;
  }
  function scope(state, cards, level, boxes) {
    return cards.filter((c) => c.levelId === level && boxes.includes(state.items[c.id]?.box));
  }
  function stats(state, cards, level, boxes, now = Date.now()) {
    const all = scope(state, cards, level, boxes),
      p = state.speaking;
    return {
      total: all.length,
      done: all.filter((c) => complete(p.records[c.id])).length,
      ready: all.filter((c) => !reason(state, c, now) && !complete(p.records[c.id])).length,
      due: all.filter((c) => reason(state, c, now) === 'due').length,
      learning: all.filter((c) => reason(state, c, now) === 'learning').length,
    };
  }
  function select(state, cards, level, boxes, count, now = Date.now(), random = Math.random) {
    const p = state.speaking,
      eligible = scope(state, cards, level, boxes).filter(
        (c) => !reason(state, c, now) && !complete(p.records[c.id]),
      );
    const ranks = new Map(p.order.map((id, i) => [id, i]));
    eligible.sort((a, b) => ranks.get(a.id) - ranks.get(b.id));
    const isNew = (c) => p.records[c.id].wordCount + p.records[c.id].sentenceCount === 0;
    const old = eligible.filter((c) => !isNew(c));
    const newLimit = old.length ? Math.max(Math.ceil(count / 2), count - old.length) : count;
    const result = [],
      counts = Object.fromEntries(boxes.map((b) => [b, 0]));
    let newUsed = 0;
    while (result.length < count) {
      const pool = eligible.filter((c) => !result.includes(c) && (!isNew(c) || newUsed < newLimit));
      if (!pool.length) break;
      const available = shuffle(boxes, random)
        .filter((b) => pool.some((c) => state.items[c.id].box === b))
        .sort((a, b) => counts[a] - counts[b]);
      const candidates = pool.filter((c) => state.items[c.id].box === available[0]);
      const c = candidates.find(isNew) || candidates[0];
      result.push(c);
      counts[available[0]]++;
      if (isNew(c)) newUsed++;
    }
    return result;
  }
  function begin(p, cards, source, level, mode = 'both') {
    if (!['word', 'sentence', 'both'].includes(mode)) throw Error('รูปแบบฝึกพูดไม่ถูกต้อง');
    const unique = [...new Map(cards.map((c) => [c.id, c])).values()];
    const tasks = [];
    for (const kind of ['word', 'sentence'])
      for (const c of unique) {
        if (mode !== 'both' && mode !== kind) continue;
        const v = versions(c)[kind],
          r = p.records[c.id];
        if (v && (source === 'lesson' || !r[kind]))
          tasks.push({ id: c.id, kind, version: v, status: 'pending' });
      }
    if (!tasks.length) throw Error('ชุดนี้ไม่มีเนื้อหาที่พร้อมฝึกในรูปแบบที่เลือก');
    p.session = {
      source,
      level,
      ids: unique.map((c) => c.id),
      tasks,
      cursor: 0,
      sentenceStarted: mode === 'sentence',
    };
    return p.session;
  }
  function finish(p, status) {
    const s = p.session,
      t = s?.tasks[s.cursor];
    if (!t) return;
    if (!['done', 'skipped', 'unavailable'].includes(status)) throw Error('ผลฝึกพูดไม่ถูกต้อง');
    t.status = status;
    const r = p.records[t.id];
    if (status === 'done' && r[t.kind + 'Version'] === t.version) {
      r[t.kind] = true;
      r[t.kind + 'Count']++;
    }
    if (status === 'skipped') {
      p.order = p.order.filter((id) => id !== t.id);
      p.order.push(t.id);
    }
    s.cursor++;
  }
  function finishInline(state, card, taskId, now) {
    const s = state.session,
      t = s?.tasks[s.cursor];
    if (
      s?.phase !== 'feedback' ||
      t?.id !== taskId ||
      t.stage !== 5 ||
      t.inlineSpoken ||
      t.invalidated ||
      !s.events.some((e) => e.id === taskId && ['correct', 'incorrect'].includes(e.status))
    )
      return;
    state.speaking ||= defaults();
    sync(state.speaking, [card]);
    const record = state.speaking.records[card.id];
    record.sentence = true;
    record.sentenceCount++;
    t.inlineSpoken = true;
    root.FiveStageSession?.exposeWord(state, card.id);
    state.items[card.id] ||= root.FiveStageScheduler.blank();
    state.items[card.id].lastExposure = now;
    state.items[card.id].contextExposure = now;
  }
  function nextRound(state, cards, level, boxes, random = Math.random) {
    const all = scope(state, cards, level, boxes),
      p = state.speaking;
    if (!all.length || !all.every((c) => complete(p.records[c.id])))
      throw Error('ยังมีคำรอฝึกในกล่องที่เลือก');
    const ids = new Set(all.map((c) => c.id));
    for (const id of ids) {
      p.records[id].word = false;
      p.records[id].sentence = false;
    }
    p.order = [...p.order.filter((id) => !ids.has(id)), ...shuffle([...ids], random)];
    p.round++;
  }
  root.FiveStageSpeaking = {
    defaults,
    validate,
    sync,
    versions,
    complete,
    reason,
    stats,
    select,
    begin,
    finish,
    finishInline,
    nextRound,
    trackLesson,
  };
  if (typeof module !== 'undefined') module.exports = root.FiveStageSpeaking;
})(typeof window !== 'undefined' ? window : globalThis);
