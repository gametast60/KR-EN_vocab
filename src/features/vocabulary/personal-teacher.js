/* Read-only recommendations and initial selection. The existing session owns all scoring/queues. */
(function (root) {
  'use strict';
  const S = root.FiveStageScheduler;
  const levels = ['topik1', 'topik2', 'english_a1', 'english_a2', 'english_b1', 'english_b2'];
  const language = (level) => (level.startsWith('english') ? 'en' : 'ko');
  const defaults = () => ({
    scope: 'all',
    count: 20,
    newLimit: 5, // Retained for old backups; no longer a cap.
    newGoal: 10,
    koreanShare: 50,
    reviewDay: null,
    newChoice: { mode: 'mixed', levels: [...levels], single: 'topik1' },
    allocation: { language: 0, ko: 0, en: 0 },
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
    return S.eligibility(item, now).reviewReady ? item.nextReview : '';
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
  function recentFailures(item) {
    return (item?.history || [])
      .filter((e) => e.rated && e.skill === 'word')
      .slice(-5)
      .filter((e) => ['incorrect', 'revealed'].includes(e.status)).length;
  }
  function select(
    cards,
    items,
    mode,
    count,
    now = Date.now(),
    random = Math.random,
    koreanShare = 50,
  ) {
    const unique = [...new Map(cards.map((c) => [c.id, c])).values()];
    if (mode === 'due') {
      const dates = new Map(unique.map((c) => [c.id, readyDate(c, items, now)]));
      return [...new Set(dates.values())]
        .filter(Boolean)
        .sort()
        .flatMap((day) => {
          const rows = unique.filter((c) => dates.get(c.id) === day);
          const failures = new Map(rows.map((c) => [c.id, recentFailures(items[c.id])]));
          return [...new Set(failures.values())]
            .sort((a, b) => b - a)
            .flatMap((n) => {
              const group = rows.filter((c) => failures.get(c.id) === n);
              return koreanShare === 50
                ? balanced(group, count, random)
                : allocate(group, items, count, levels, {}, random, koreanShare).cards;
            });
        })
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
  function eligibleNew(card, items, now = Date.now()) {
    const item = items[card.id] || S.blank(),
      gate = S.eligibility(item, now);
    return item.box === 0 && gate.independent && !gate.sameDay && !readyDate(card, items, now);
  }
  function advanceAllocation(allocation, cards) {
    const next = { language: 0, ko: 0, en: 0, ...allocation };
    for (const card of cards) {
      const lang = language(card.levelId),
        group = levels.filter((l) => language(l) === lang);
      next.language = (['ko', 'en'].indexOf(lang) + 1) % 2;
      next[lang] = (group.indexOf(card.levelId) + 1) % group.length;
      next.mixCursor = ((next.mixCursor || 0) + 1) % 10;
    }
    return next;
  }
  function allocate(
    cards,
    items,
    count,
    selected,
    allocation = {},
    random = Math.random,
    koreanShare = 50,
  ) {
    const next = { language: 0, ko: 0, en: 0, ...allocation };
    const unique = [
      ...new Map(cards.filter((c) => selected.includes(c.levelId)).map((c) => [c.id, c])).values(),
    ];
    const queues = new Map(
      levels.map((level) => {
        const pool = unique.filter((c) => c.levelId === level);
        return [
          level,
          [
            ...shuffle(
              pool.filter((c) => started(items[c.id])),
              random,
            ),
            ...shuffle(
              pool.filter((c) => !started(items[c.id])),
              random,
            ),
          ],
        ];
      }),
    );
    const chosen = [];
    while (chosen.length < count) {
      let found;
      const phase = next.mixCursor || 0;
      const preferred =
        koreanShare === 50
          ? next.language
          : Math.round(((phase + 1) * koreanShare) / 100) > Math.round((phase * koreanShare) / 100)
            ? 0
            : 1;
      for (let offset = 0; offset < 2 && !found; offset++) {
        const lang = ['ko', 'en'][(preferred + offset) % 2];
        const group = levels.filter((l) => language(l) === lang);
        for (let i = 0; i < group.length; i++) {
          const level = group[(next[lang] + i) % group.length];
          if (queues.get(level).length) {
            found = queues.get(level).shift();
            break;
          }
        }
      }
      if (!found) break;
      chosen.push(found);
      Object.assign(next, advanceAllocation(next, [found]));
    }
    return { cards: chosen, allocation: next };
  }
  function selection(state) {
    const saved = state.settings.teacher?.newChoice;
    return saved
      ? { ...saved, levels: [...saved.levels] }
      : { mode: 'mixed', levels: [...levels], single: state.settings.level };
  }
  function remember(state, cards, choice) {
    const cfg = settings(state);
    state.settings.teacher = { ...cfg, allocation: advanceAllocation(cfg.allocation, cards) };
    if (choice) state.settings.teacher.newChoice = { ...choice, levels: [...choice.levels] };
  }
  function finished(state, now = Date.now()) {
    const s = state.session;
    if (!s || s.phase !== 'summary' || s.cursor < s.tasks.length) return;
    if (
      s.events.some(
        (e) => useful(e) && (s.cards.find((c) => c.id === e.cardId)?.studyMode || s.mode) === 'due',
      )
    ) {
      state.settings.teacher = { ...settings(state), reviewDay: S.date(now) };
    }
  }
  function progress(cards, state, now = Date.now()) {
    const known = cards.filter((c) => started(state.items[c.id]));
    const dates = cards
      .map((c) => state.items[c.id] && firstStart(state.items[c.id]))
      .filter(Boolean);
    const since = S.addDays(now, -6),
      day = S.date(now);
    const recent = dates.filter((at) => S.date(at) >= since && S.date(at) <= day).length;
    const enough = dates.some((at) => S.date(at) <= since);
    return {
      total: cards.length,
      started: known.length,
      remaining: cards.length - known.length,
      recent,
      estimate: enough && recent ? Math.ceil(((cards.length - known.length) * 7) / recent) : null,
    };
  }
  function plan(cards, state, now = Date.now(), options = {}) {
    const cfg = settings(state),
      day = S.date(now),
      items = state.items;
    const pool = cards.filter((c) => inScope(c, cfg.scope));
    const random = randomFor(
      day + ':' + cfg.scope + ':' + Object.values(items).reduce((n, i) => n + i.history.length, 0),
    );
    const due = select(pool, items, 'due', pool.length, now, random, cfg.koreanShare);
    const waiting = pool.filter((c) => {
      const i = items[c.id] || S.blank();
      return !readyDate(c, items, now) && i.box > 0 && i.nextReview && i.nextReview <= day;
    }).length;
    const newToday = Object.values(items).filter(
      (i) => firstStart(i) && S.date(firstStart(i)) === day,
    ).length;
    const burden = cards.filter((c) => items[c.id]?.nextReview === S.addDays(now, 1)).length;
    const available = cards.some((c) => eligibleNew(c, items, now));
    const result = {
      kind: 'done',
      cards: [],
      newIds: [],
      newWanted: 0,
      scope: cfg.scope,
      due: due.length,
      waiting,
      newToday,
      burden,
      mode: 'due',
    };
    if (state.session && state.session.phase !== 'summary') return { ...result, kind: 'resume' };
    if (cfg.restDay === day && !options.more && !options.reviewOnly)
      return { ...result, kind: 'rest' };
    const newRound =
      !options.reviewOnly &&
      available &&
      (options.more || (cfg.reviewDay === day && newToday < cfg.newGoal));
    const reviews = newRound ? [] : due.slice(0, cfg.count);
    const wanted =
      options.reviewOnly || (!reviews.length && !newRound && newToday >= cfg.newGoal)
        ? 0
        : cfg.count - reviews.length;
    const newWanted = available ? wanted : 0;
    return {
      ...result,
      cards: reviews,
      newWanted,
      kind: reviews.length
        ? newWanted
          ? 'mixed'
          : 'due'
        : newWanted
          ? 'new'
          : waiting
            ? 'waiting'
            : 'done',
      mode: reviews.length ? (newWanted ? 'mixed' : 'due') : 'new',
    };
  }
  root.PersonalTeacher = Object.freeze({
    randomFor,
    eligibleNew,
    advanceAllocation,
    allocate,
    selection,
    remember,
    finished,
    progress,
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
