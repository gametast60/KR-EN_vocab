/* Read-only recommendations and initial selection. The existing session owns all scoring/queues. */
(function (root) {
  'use strict';
  const S = root.FiveStageScheduler;
  const levels = ['topik1', 'topik2', 'english_a1', 'english_a2', 'english_b1', 'english_b2'];
  const language = (level) => (level.startsWith('english') ? 'en' : 'ko');
  const defaults = () => ({
    scope: 'all',
    count: 20,
    newLimit: 5,
    deferredDay: null,
    restDay: null,
    trials: {},
  });
  const settings = (state) => ({ ...defaults(), ...state.settings.teacher });
  const scopes = ['all', 'ko', 'en', ...levels];
  const inScope = (card, scope) =>
    scope === 'all' || card.levelId === scope || language(card.levelId) === scope;
  const useful = (event) => !['skipped', 'invalidated'].includes(event.status);
  function started(item) {
    return !!(
      item &&
      (item.box > 0 ||
        item.learningStartedAt ||
        item.lastExposure ||
        item.contextExposure ||
        item.needsWord ||
        item.needsContext ||
        item.history.some(useful))
    );
  }
  function markStarted(item, now) {
    if (!started(item)) item.learningStartedAt = now;
  }
  function firstStart(item) {
    if (item.learningStartedAt) return item.learningStartedAt;
    // Legacy dates without evidence of initial learning are unknown, not today's new words.
    const event = item.history.find((e) => useful(e) && e.skill === 'word' && e.from === 0);
    return event?.at;
  }
  function readyDate(card, items, now) {
    const item = items[card.id] || S.blank();
    return (
      [
        S.eligibility(item, now).reviewReady && item.nextReview,
        card.exercise.status === 'ready' &&
          S.eligibility(item, now, 'context').reviewReady &&
          item.contextDue,
      ]
        .filter(Boolean)
        .sort()[0] || ''
    );
  }
  function randomFor(seed) {
    let n = 2166136261;
    for (const char of seed) n = Math.imul(n ^ char.charCodeAt(0), 16777619);
    return () => {
      n += 0x6d2b79f5;
      let t = Math.imul(n ^ (n >>> 15), 1 | n);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(rows, random) {
    const result = rows.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }
  function balanced(cards, count, random = Math.random) {
    const groups = shuffle(['ko', 'en'], random)
      .map((lang) =>
        shuffle(
          levels.filter((level) => language(level) === lang),
          random,
        )
          .map((level) =>
            shuffle(
              cards.filter((card) => card.levelId === level),
              random,
            ),
          )
          .filter((rows) => rows.length),
      )
      .filter((group) => group.length);
    const result = [];
    while (groups.length && result.length < count) {
      const group = groups.shift(),
        rows = group.shift();
      result.push(rows.shift());
      if (rows.length) group.push(rows);
      if (group.length) groups.push(group);
    }
    return result;
  }
  function select(cards, items, mode, count, now = Date.now(), random = Math.random) {
    const unique = [...new Map(cards.map((c) => [c.id, c])).values()];
    if (mode === 'due') {
      const dates = new Map(unique.map((c) => [c.id, readyDate(c, items, now)]));
      return [...new Set(dates.values())]
        .filter(Boolean)
        .sort()
        .flatMap((day) =>
          balanced(
            unique.filter((c) => dates.get(c.id) === day),
            count,
            random,
          ),
        )
        .slice(0, count);
    }
    const pool = mode === 'new' ? unique.filter((c) => !(items[c.id]?.box > 0)) : unique;
    if (mode !== 'new') return balanced(pool, count, random);
    const unfinished = pool.filter((c) => started(items[c.id]));
    return [
      ...balanced(unfinished, count, random),
      ...balanced(
        pool.filter((c) => !started(items[c.id])),
        count,
        random,
      ),
    ].slice(0, count);
  }
  function plan(cards, state, now = Date.now()) {
    const cfg = settings(state),
      day = S.date(now),
      items = state.items;
    const pool = cards.filter((c) => inScope(c, cfg.scope));
    const random = randomFor(
      day + ':' + cfg.scope + ':' + Object.values(items).reduce((n, i) => n + i.history.length, 0),
    );
    const due = select(pool, items, 'due', pool.length, now, random);
    const dueIds = new Set(due.map((c) => c.id));
    const waiting = pool.filter((c) => {
      const i = items[c.id] || S.blank();
      return (
        !readyDate(c, items, now) &&
        ((i.box > 0 && i.nextReview && i.nextReview <= day) ||
          (c.exercise.status === 'ready' && i.contextDue && i.contextDue <= day))
      );
    }).length;
    const newToday = Object.values(items).filter(
      (i) => firstStart(i) && S.date(firstStart(i)) === day,
    ).length;
    const tomorrow = S.addDays(now, 1);
    const burden = cards.filter(
      (c) =>
        items[c.id]?.nextReview === tomorrow ||
        (c.exercise.status === 'ready' && items[c.id]?.contextDue === tomorrow),
    ).length;
    const room = Math.max(0, Math.min(cfg.newLimit - newToday, state.settings.warning - burden));
    const seenLevels = new Set(pool.filter((c) => started(items[c.id])).map((c) => c.levelId));
    const unknown = levels.filter(
      (level) => pool.some((c) => c.levelId === level) && !seenLevels.has(level),
    );
    const result = {
      kind: 'done',
      cards: [],
      newIds: [],
      scope: cfg.scope,
      due: due.length,
      waiting,
      newToday,
      burden,
      unknown,
      mode: 'mixed',
    };
    if (state.session && state.session.phase !== 'summary') return { ...result, kind: 'resume' };
    if (cfg.restDay === day) return { ...result, kind: 'rest' };
    const reviews = due.slice(0, cfg.count);
    const overdue = due.some((c) => readyDate(c, items, now) < day);
    const trials = cfg.trials;
    const confirmed = (level) =>
      new Set(
        pool
          .filter((c) => c.levelId === level)
          .flatMap((c) =>
            (items[c.id]?.history || [])
              .filter((e) => e.skill === 'word' && e.rated && e.from > 0 && e.status === 'correct')
              .map((e) => S.date(e.at)),
          ),
      ).size >= 2;
    const active = [...seenLevels].filter((level) => !trials[level] || confirmed(level));
    const pendingTrial = Object.keys(trials).some(
      (level) => seenLevels.has(level) && !confirmed(level),
    );
    const fresh = pool.filter((c) => {
      const i = items[c.id] || S.blank(),
        eligibility = S.eligibility(i, now);
      return i.box === 0 && eligibility.independent && !eligibility.sameDay && !dueIds.has(c.id);
    });
    let newCards = [];
    if (room && !overdue && reviews.length < cfg.count) {
      newCards = select(
        fresh.filter((c) => active.includes(c.levelId)),
        items,
        'new',
        Math.min(room, cfg.count - reviews.length),
        now,
        random,
      );
    }
    // Offer one explicitly named trial after reviews, never silently insert an unseen level.
    if (
      !reviews.length &&
      room >= Math.min(3, cfg.newLimit) &&
      unknown.length &&
      cfg.deferredDay !== day &&
      !pendingTrial &&
      !Object.values(trials).includes(day)
    ) {
      const preferred = language(state.settings.level);
      const level = unknown.find((l) => language(l) === preferred) || unknown[0];
      const trial = select(
        fresh.filter((c) => c.levelId === level),
        items,
        'new',
        Math.min(3, room, cfg.count),
        now,
        random,
      );
      if (trial.length)
        return {
          ...result,
          kind: 'explore',
          trialLevel: level,
          cards: trial,
          newIds: trial.map((c) => c.id),
          mode: 'new',
        };
    }
    if (reviews.length || newCards.length)
      return {
        ...result,
        kind: reviews.length ? (newCards.length ? 'mixed' : 'due') : 'new',
        cards: [...reviews, ...newCards],
        newIds: newCards.map((c) => c.id),
        mode: reviews.length ? (newCards.length ? 'mixed' : 'due') : 'new',
      };
    return { ...result, kind: waiting ? 'waiting' : 'done' };
  }
  root.PersonalTeacher = Object.freeze({
    defaults,
    settings,
    scopes,
    levels,
    inScope,
    started,
    markStarted,
    readyDate,
    balanced,
    select,
    plan,
  });
  if (typeof module !== 'undefined') module.exports = root.PersonalTeacher;
})(typeof window !== 'undefined' ? window : globalThis);
