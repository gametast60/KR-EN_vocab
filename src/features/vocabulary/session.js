(function (root) {
  'use strict';
  const S = root.FiveStageScheduler;
  const uid = () =>
    globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const fingerprint = (card) =>
    JSON.stringify([
      card.word,
      card.displayWord,
      card.meaning,
      card.file,
      card.exercise,
      ...(card.wordAcceptedAnswers?.length || card.wordAlternatives?.length
        ? [card.wordAcceptedAnswers || [], card.wordAlternatives || []]
        : []),
    ]);
  const shuffle = (rows) => {
    const result = rows.slice();
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  };
  function add(session, card, stage, assess = false, attempt = 0) {
    session.tasks.push({
      id: `${session.id}:${session.compacted ? uid() : session.tasks.length}`,
      cardId: card.id,
      stage,
      assess,
      attempt,
      skill: stage === 4 || stage === 5 ? 'context' : 'word',
    });
    if (stage === 4 && !session.batches) session.tasks.at(-1).spacedContext = true;
  }
  const contextGap = (cards) =>
    Math.min(
      Math.max(0, new Set(cards.map((c) => c.id)).size - 1),
      Math.max(2, Math.min(5, Math.ceil(cards.length * 0.2))),
    );
  function releaseContext(session, drain = false) {
    const pending = session.pendingContext || [];
    const gap = contextGap(session.cards);
    const ready = pending.filter((p) => p.seen.length >= gap);
    // Drain one oldest waiting question only when no ordinary task remains.
    if (!ready.length && (drain || session.cursor >= session.tasks.length) && pending.length)
      ready.push(pending[0]);
    for (const p of ready) {
      add(
        session,
        session.cards.find((c) => c.id === p.cardId),
        5,
        false,
        p.attempt,
      );
      session.tasks.at(-1).spacedContext = true;
    }
    session.pendingContext = pending.filter((p) => !ready.includes(p));
  }
  const batchState = () => ({ version: 2, phase: 'review', active: [], round: [] });
  // Snapshot each round before selecting groups of three. Newly appended failures
  // cannot enter that snapshot, so they wait until every group in the round ends.
  function selectBatch(session) {
    // Upgrade the previous batch format only at a next-question boundary. Never
    // recreate tasks or change completed history, feedback, drafts or assessment.
    if (session.batches.version !== 2) session.batches = batchState();
    const b = session.batches;
    const remaining = session.tasks.slice(session.cursor);
    const outstanding = new Set(remaining.map((t) => t.id));
    b.active = b.active.filter((id) => outstanding.has(id));
    b.round = b.round.filter((id) => outstanding.has(id));
    if (!b.active.length && b.phase === 'review') {
      b.active = remaining.filter((t) => t.stage === 3 && t.attempt === 0).map((t) => t.id);
      if (!b.active.length) b.phase = 'green';
    }
    if (!b.active.length) {
      const firstResults = new Map();
      for (const e of session.events)
        if (e.stage === 3 && !firstResults.has(e.cardId)) firstResults.set(e.cardId, e.status);
      const isGreen = (t) => firstResults.get(t.cardId) === 'correct';
      const eligible = (t) => {
        if (b.phase === 'green') return [4, 5].includes(t.stage) && isGreen(t);
        if (b.phase === 'black') return [4, 5].includes(t.stage) && !isGreen(t);
        return t.stage <= 3 && (b.phase === 'yellow' ? t.attempt === 1 : t.attempt > 1);
      };
      while (!b.round.length) {
        const seen = new Set();
        for (const t of remaining.filter(eligible)) {
          const key = t.cardId + ':' + t.attempt;
          if (!seen.has(key)) {
            seen.add(key);
            b.round.push(t.id);
          }
        }
        if (b.round.length || b.phase === 'black') break;
        b.phase = { green: 'yellow', yellow: 'red', red: 'black' }[b.phase];
      }
      for (const id of b.round.splice(0, 3)) {
        const first = remaining.find((t) => t.id === id);
        b.active.push(
          ...remaining
            .filter(
              (t) =>
                t.cardId === first.cardId &&
                t.attempt === first.attempt &&
                (first.stage <= 3 ? t.stage <= 3 : t.stage >= 4),
            )
            .map((t) => t.id),
        );
      }
    }
    const selected = remaining
      .filter((t) => b.active.includes(t.id))
      .sort((a, c) => a.stage - c.stage)[0];
    if (selected) {
      const index = session.tasks.indexOf(selected);
      session.tasks.splice(session.cursor, 0, session.tasks.splice(index, 1)[0]);
    }
  }
  // Keep task IDs and completed history intact, including saved rounds from older versions.
  function upgradeWordSpacing(state) {
    const s = state.session;
    if (!s || s.batches || s.wordSpacingVersion === 1) return;
    const previous = new Map();
    for (const t of s.tasks) {
      const key = `${t.cardId}:${t.attempt || 0}`;
      const before = previous.get(key);
      if ([2, 3].includes(t.stage) && before?.stage === t.stage - 1) {
        t.wordSpacing = { after: before.id, started: false, seen: [], released: false };
        for (const e of s.events) updateWordWait(t, e);
      }
      previous.set(key, t);
    }
    s.wordSpacingVersion = 1;
  }
  function updateWordWait(t, event) {
    const wait = t.wordSpacing;
    if (!wait) return;
    if (event.id === wait.after) {
      wait.started = true;
      wait.seen = [];
    } else if (wait.started && !['skipped', 'invalidated'].includes(event.status)) {
      if (event.cardId === t.cardId) {
        wait.seen = [];
        wait.released = false;
      } else if (!wait.seen.includes(event.cardId)) wait.seen.push(event.cardId);
    }
  }
  function exposeWord(state, cardId) {
    upgradeWordSpacing(state);
    const s = state.session;
    if (!s) return;
    for (const t of s.tasks.slice(s.cursor + 1)) {
      if (t.cardId === cardId && t.wordSpacing?.started) {
        t.wordSpacing.seen = [];
        t.wordSpacing.released = false;
      }
    }
  }
  function releaseWords(session) {
    const start = session.cursor;
    // Newly eligible work joins the tail; it never jumps ahead of existing work.
    const ready = session.tasks
      .slice(start)
      .filter(
        (t) =>
          !t.invalidated &&
          t.wordSpacing?.started &&
          t.wordSpacing.seen.length >= 2 &&
          !t.wordSpacing.released,
      );
    for (const t of ready) {
      session.tasks.splice(session.tasks.indexOf(t), 1);
      t.wordSpacing.released = true;
      delete t.shortWordGap;
      session.tasks.push(t);
    }
    const blocked = (t) => !t.invalidated && t.wordSpacing && !t.wordSpacing.released;
    const select = () => {
      const available = session.tasks.findIndex((t, i) => i >= start && !blocked(t));
      if (available < 0) return false;
      const waiting = session.tasks.splice(start, available - start);
      session.tasks.push(...waiting);
      return true;
    };
    if (select()) return;
    // A waiting sentence can supply a real intervening word before we shorten the gap.
    releaseContext(session, true);
    if (select()) return;
    const oldest = session.tasks
      .slice(start)
      .filter((t) => t.wordSpacing?.started)
      .sort(
        (a, b) =>
          session.events.findIndex((e) => e.id === a.wordSpacing.after) -
          session.events.findIndex((e) => e.id === b.wordSpacing.after),
      )[0];
    if (oldest) {
      oldest.wordSpacing.released = true;
      oldest.shortWordGap = true;
      select();
    }
  }
  function create(cards, items, options, now) {
    const session = {
      id: uid(),
      level: options.level,
      mode: options.mode,
      format: options.format || 'adaptive',
      startedAt: now,
      cards: cards.map((card) => ({ ...card, fingerprint: fingerprint(card) })),
      tasks: [],
      cursor: 0,
      phase: 'question',
      draft: '',
      events: [],
      before: {},
      contextStarted: [],
      suspended: false,
    };
    if (options.levels) session.levels = [...options.levels];
    if (session.format === 'adaptive') session.batches = batchState();
    if (options.teacher) session.teacher = true;
    if (options.mode === 'mixed')
      for (const card of session.cards)
        card.studyMode = options.newIds?.includes(card.id) ? 'new' : 'due';
    else for (const card of session.cards) delete card.studyMode;
    for (const card of session.cards) {
      const mode = card.studyMode || options.mode;
      if (session.format === 'listen') add(session, card, 6);
      else if (session.format === 'sentence') {
        if (card.exercise.status === 'ready') {
          add(session, card, 5, mode === 'due');
          session.contextStarted.push(card.id);
        }
      } else add(session, card, 3, mode === 'due' || mode === 'new');
    }
    return session;
  }
  function upgradeSentences(state, catalog) {
    const session = state.session;
    if (!session) return;
    for (const old of session.cards) {
      if (old.exercise?.kind === 'ordering') continue;
      const current = catalog.find((c) => c.id === old.id);
      if (
        !current ||
        current.word !== old.word ||
        current.meaning !== old.meaning ||
        current.displayWord !== old.displayWord ||
        current.file !== old.file ||
        current.exercise.sentence !== old.exercise.sentence ||
        current.exercise.translation !== old.exercise.translation ||
        current.exercise.status !== old.exercise.status
      )
        continue;
      old.exercise = JSON.parse(JSON.stringify(current.exercise));
      old.fingerprint = fingerprint(old);
    }
  }
  function complete(state, status, answer, now) {
    const session = state.session,
      task = session?.tasks[session.cursor];
    if (!task || session.phase !== 'question') return;
    upgradeWordSpacing(state);
    const card = session.cards.find((c) => c.id === task.cardId),
      previous = state.items[card.id] || S.blank();
    if (!['skipped', 'invalidated'].includes(status))
      root.PersonalTeacher?.markStarted(previous, now);
    session.before ||= {};
    session.before[task.id] = JSON.parse(JSON.stringify(previous));
    if (status === 'invalidated') {
      session.events.push({
        id: task.id,
        cardId: card.id,
        stage: task.stage,
        status,
        at: now,
        rated: false,
      });
    } else if ([1, 4].includes(task.stage)) {
      state.items[card.id] = { ...previous, lastExposure: now, contextExposure: now };
      session.events.push({
        id: task.id,
        cardId: card.id,
        stage: task.stage,
        status: status === 'skipped' ? 'skipped' : 'learned',
        at: now,
        rated: false,
      });
      if (task.stage === 4 && session.batches && status !== 'skipped') {
        add(session, card, 5, false, task.attempt);
        session.batches.active.push(session.tasks.at(-1).id);
      } else if (task.stage === 4 && task.spacedContext && status !== 'skipped') {
        (session.pendingContext ||= []).push({ cardId: card.id, attempt: task.attempt, seen: [] });
      }
    } else if (task.stage === 2) {
      state.items[card.id] = { ...previous, lastExposure: now, contextExposure: now };
      session.events.push({
        id: task.id,
        cardId: card.id,
        stage: 2,
        status,
        at: now,
        rated: false,
      });
    } else {
      const event = {
        id: task.id,
        cardId: card.id,
        stage: task.stage,
        skill: task.skill,
        status,
        answer,
        at: now,
        assess: task.assess,
        enroll: ['new', 'due'].includes(card.studyMode || session.mode),
        tainted: task.tainted || task.stage === 5 || task.stage === 6,
      };
      state.items[card.id] = S.assess(previous, event);
      session.events.push(state.items[card.id].history.at(-1));
      if (!['skipped', 'invalidated'].includes(status)) {
        if (status !== 'correct' && (session.batches || task.attempt < 2) && task.stage !== 6) {
          if (task.stage === 3) {
            add(session, card, 1, false, task.attempt + 1);
            const learned = session.tasks.at(-1);
            add(session, card, 2, false, task.attempt + 1);
            const recognition = session.tasks.at(-1);
            if (!session.batches)
              recognition.wordSpacing = {
                after: learned.id,
                started: false,
                seen: [],
                released: false,
              };
            add(session, card, 3, false, task.attempt + 1);
            if (!session.batches)
              session.tasks.at(-1).wordSpacing = {
                after: recognition.id,
                started: false,
                seen: [],
                released: false,
              };
          }
          if (task.stage === 5) {
            add(session, card, 4, false, task.attempt + 1);
          }
        }
        if (
          task.stage === 3 &&
          status === 'correct' &&
          session.format === 'adaptive' &&
          card.exercise.status === 'ready' &&
          !session.contextStarted.includes(card.id)
        ) {
          session.contextStarted.push(card.id);
          add(session, card, 4);
          if (session.batches && task.attempt > 0)
            session.batches.active.push(session.tasks.at(-1).id);
        }
      }
    }
    session.phase = 'feedback';
    session.draft = '';
  }
  function reportAnswer(state, now) {
    const s = state.session,
      t = s?.tasks[s.cursor],
      event = s?.events.find((e) => e.id === t?.id);
    if (
      s?.phase !== 'feedback' ||
      t?.stage !== 3 ||
      event?.status !== 'incorrect' ||
      !s.before?.[t.id]
    )
      return;
    const current = state.items[t.cardId],
      restored = JSON.parse(JSON.stringify(s.before[t.id]));
    // Undo this result only; revealing the target remains a learning exposure.
    restored.lastExposure = current.lastExposure;
    restored.contextExposure = current.contextExposure;
    restored.answerReports = [
      ...(current.answerReports || []),
      { id: t.id, answer: event.answer, at: now },
    ];
    const neutral = {
      ...event,
      status: 'invalidated',
      rated: false,
      score: null,
      parts: undefined,
      to: restored.box,
    };
    restored.history.push(neutral);
    state.items[t.cardId] = restored;
    s.events[s.events.indexOf(event)] = neutral;
  }
  function next(state) {
    const session = state.session;
    if (!session || session.phase !== 'feedback') return;
    upgradeWordSpacing(state);
    // Rollback is available only while the current feedback is open; do not duplicate old histories.
    session.before = {};
    const task = session.tasks[session.cursor],
      event = session.events.find((e) => e.id === task.id);
    if (event) {
      for (const waiting of session.tasks.slice(session.cursor + 1)) updateWordWait(waiting, event);
    }
    if (event && !task.invalidated && !['skipped', 'invalidated'].includes(event.status)) {
      for (const p of session.pendingContext || [])
        if (p.cardId !== task.cardId && !p.seen.includes(task.cardId)) p.seen.push(task.cardId);
    }
    session.cursor++;
    if (session.batches) selectBatch(session);
    else {
      // Saved rounds without batch metadata and the standalone word/sentence
      // formats retain their append-and-spacing rules.
      releaseContext(session);
      releaseWords(session);
    }
    session.phase = session.cursor >= session.tasks.length ? 'summary' : 'question';
    root.PersonalTeacher?.finished(state);
    session.draft = '';
    root.FiveStageSpeaking?.trackLesson(state);
  }
  function invalidate(state, cardId) {
    const session = state.session;
    if (!session || session.phase === 'summary') return;
    session.pendingContext = (session.pendingContext || []).filter((p) => p.cardId !== cardId);
    const current = session.tasks[session.cursor],
      result = session.events.find((e) => e.id === current?.id);
    // A faulty question reported while its feedback is still open must not keep a penalty/reward.
    if (current?.cardId === cardId && result?.rated && session.before?.[current.id]) {
      const restored = JSON.parse(JSON.stringify(session.before[current.id]));
      // Undo the assessment, not the answer the learner has already seen.
      const exposed = state.items[cardId];
      for (const key of ['lastExposure', 'contextExposure']) {
        if (exposed?.[key] != null) restored[key] = Math.max(restored[key] || 0, exposed[key]);
      }
      const invalid = {
        ...result,
        status: 'invalidated',
        rated: false,
        score: null,
        parts: undefined,
        to: restored.box,
      };
      restored.history.push(invalid);
      state.items[cardId] = restored;
      session.events[session.events.indexOf(result)] = invalid;
    }
    for (let i = session.cursor; i < session.tasks.length; i++)
      if (session.tasks[i].cardId === cardId) session.tasks[i].invalidated = true;
  }
  // Remove only the selected custom card. Keep surviving task IDs and their order.
  function removeCard(state, id) {
    delete state.items[id];
    const s = state.session;
    if (s?.cards.some((c) => c.id === id)) {
      const removed = new Set(s.tasks.filter((t) => t.cardId === id).map((t) => t.id));
      const currentRemoved = removed.has(s.tasks[s.cursor]?.id);
      s.cursor = s.tasks.slice(0, s.cursor).filter((t) => !removed.has(t.id)).length;
      s.compacted = true;
      s.cards = s.cards.filter((c) => c.id !== id);
      s.tasks = s.tasks.filter((t) => !removed.has(t.id));
      s.events = s.events.filter((e) => e.cardId !== id && !removed.has(e.id));
      for (const key of removed) delete s.before?.[key];
      s.contextStarted = s.contextStarted.filter((key) => key !== id);
      for (const key of ['active', 'round'])
        if (s.batches?.[key]) s.batches[key] = s.batches[key].filter((k) => !removed.has(k));
      for (const t of s.tasks)
        if (t.wordSpacing) t.wordSpacing.seen = t.wordSpacing.seen.filter((k) => k !== id);
      s.pendingContext = (s.pendingContext || []).filter((p) => p.cardId !== id);
      for (const p of s.pendingContext) p.seen = p.seen.filter((k) => k !== id);
      if (!s.cards.length) state.session = null;
      else if (currentRemoved) {
        s.draft = '';
        s.recognition = false;
        if (s.phase !== 'summary') {
          if (s.batches) selectBatch(s);
          else {
            releaseContext(s);
            releaseWords(s);
          }
          s.phase = s.cursor >= s.tasks.length ? 'summary' : 'question';
        }
      }
    }
    const p = state.speaking;
    if (!p) return;
    delete p.records[id];
    p.order = p.order.filter((k) => k !== id);
    const combined = p.combined;
    if (combined) {
      delete combined.attempts[id];
      for (const visits of Object.values(combined.visits)) delete visits[id];
      root.SpeakingPractice.removeCard(combined, id);
    }
    const voice = p.session;
    if (voice?.ids.includes(id)) {
      voice.ids = voice.ids.filter((k) => k !== id);
      voice.cursor = voice.tasks.slice(0, voice.cursor).filter((t) => t.id !== id).length;
      voice.tasks = voice.tasks.filter((t) => t.id !== id);
      if (!voice.tasks.length) p.session = null;
    }
  }
  root.FiveStageSession = Object.freeze({
    removeCard,
    contextGap,
    create,
    complete,
    next,
    invalidate,
    reportAnswer,
    upgradeSentences,
    upgradeWordSpacing,
    exposeWord,
    fingerprint,
    shuffle,
    uid,
  });
  if (typeof module !== 'undefined') module.exports = root.FiveStageSession;
})(typeof window !== 'undefined' ? window : globalThis);
