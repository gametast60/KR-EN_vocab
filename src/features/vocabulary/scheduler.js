/* Pure, versioned MVP policy. Scores are evidence bands, not retention probabilities. */
(function (root) {
  'use strict';
  const DAY = 86400000,
    intervals = [0, 1, 3, 7, 14, 30];
  const date = (time) => {
    const d = new Date(time);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  function addDays(time, days) {
    const d = new Date(time);
    d.setDate(d.getDate() + days);
    return date(d);
  }
  const blank = () => ({
    box: 0,
    nextReview: null,
    contextDue: null,
    contextStep: 0,
    needsWord: false,
    needsContext: false,
    history: [],
  });
  function eligibility(item = blank(), now = Date.now(), skill = 'word') {
    const context = skill === 'context',
      today = date(now);
    const exposure = context ? item.contextExposure : item.lastExposure;
    const elapsed = exposure ? Math.max(0, now - exposure) : 0;
    const due = !!(context
      ? false // Legacy sentence dates are retained for recovery, never scheduled.
      : item.box === 0 || (item.nextReview && item.nextReview <= today));
    const sameDay = (context ? item.contextRatedDay : item.ratedDay) === today;
    const independent = !exposure || elapsed >= DAY;
    return {
      due,
      sameDay,
      independent,
      elapsed,
      exposure,
      eligible: due && !sameDay && independent,
      reviewReady: due && !sameDay && independent && (context || item.box > 0),
    };
  }
  function assess(previous, event) {
    if (
      !event ||
      typeof event.id !== 'string' ||
      !Number.isFinite(event.at) ||
      !['word', 'context'].includes(event.skill) ||
      !['correct', 'incorrect', 'revealed', 'skipped', 'invalidated', 'alternative'].includes(
        event.status,
      )
    )
      throw Error('Invalid assessment event');
    const item = JSON.parse(JSON.stringify(previous || blank()));
    item.history ||= [];
    if (item.history.some((row) => row.id === event.id)) return item;
    const now = event.at,
      today = date(now),
      context = event.skill === 'context';
    const { exposure, elapsed, eligible } = eligibility(item, now, event.skill);
    const rated = !!(event.assess && eligible && !event.tainted && event.status !== 'alternative');
    const skipped = event.status === 'skipped' || event.status === 'invalidated';
    const result = {
      ...event,
      rated: rated && !skipped,
      score: null,
      from: item.box,
      to: item.box,
    };
    if (!skipped) {
      // Any feedback/answer exposure is recorded, including voluntary early practice.
      item.lastExposure = now;
      item.contextExposure = now;
      if (event.status === 'alternative') {
        /* Exposure only; retain schedule and flags. */
      } else if (context) {
        // Practice completion, not a retention assessment. Preserve legacy scheduling data.
        if (event.status === 'correct') item.needsContext = false;
        else if (['incorrect', 'revealed'].includes(event.status)) item.needsContext = true;
      } else if (rated) {
        if (event.status === 'correct') {
          const prior = item.lastCold;
          const historyPoints = prior?.correct && date(prior.at) !== today ? 20 : 0;
          const gapPoints = exposure ? (elapsed >= 7 * DAY ? 20 : elapsed >= DAY ? 10 : 0) : 0;
          result.parts = [60, historyPoints, gapPoints];
          result.score = result.parts.reduce((a, b) => a + b, 0);
          const jump = result.score === 100 ? 3 : result.score >= 80 ? 2 : 1;
          item.box = Math.min(5, item.box + jump);
          item.needsWord = false;
        } else {
          item.box = 1;
          item.needsWord = true;
          result.score = 0;
        }
        item.nextReview = addDays(now, intervals[item.box]);
        item.lastCold = { at: now, correct: event.status === 'correct' };
        item.ratedDay = today;
      } else {
        if (event.status !== 'correct') item.needsWord = true;
        // Initial learning can start box 1, but cannot fast-track or reward retries.
        if (event.enroll && item.box === 0 && event.status === 'correct') {
          item.box = 1;
          item.nextReview = addDays(now, 1);
          item.ratedDay = today;
          item.needsWord = false;
          result.enrolled = true;
        }
      }
    }
    result.to = item.box;
    item.history.push(result);
    return item;
  }
  // Read-only explanation of the existing date / 24-hour gates.
  function readyAt(item = blank(), now = Date.now(), skill = 'word') {
    if (skill === 'context') return null;
    const context = skill === 'context';
    const due = context ? item.contextDue : item.nextReview;
    if (!due || (!context && !item.box)) return null;
    const midnight = new Date(due + 'T00:00:00').getTime();
    const exposure = context ? item.contextExposure : item.lastExposure;
    const ratedDay = context ? item.contextRatedDay : item.ratedDay;
    const tomorrow = new Date(now);
    tomorrow.setHours(24, 0, 0, 0);
    return Math.max(
      midnight,
      exposure ? exposure + DAY : 0,
      ratedDay === date(now) ? tomorrow.getTime() : 0,
    );
  }
  function evidence(items) {
    const groups = {
      word: { tested: 0, correct: 0 },
      context: { tested: 0, correct: 0 },
      practice: { tested: 0, correct: 0 },
    };
    for (const item of items)
      for (const e of item.history || []) {
        if (!['word', 'context'].includes(e.skill)) continue;
        if (!['correct', 'incorrect', 'revealed'].includes(e.status)) continue;
        const group =
          e.skill === 'word' && e.rated
            ? groups.word
            : e.skill === 'context'
              ? groups.context
              : groups.practice;
        group.tested++;
        if (e.status === 'correct') group.correct++;
      }
    return groups;
  }
  function retention(items) {
    const groups = {
      1: { tested: 0, correct: 0 },
      2: { tested: 0, correct: 0 },
      3: { tested: 0, correct: 0 },
    };
    for (const item of items) {
      let previous;
      for (const event of item.history || []) {
        if (!event.rated || event.skill !== 'word') continue;
        const jump = previous?.status === 'correct' ? previous.to - previous.from : 0;
        if (groups[jump]) {
          groups[jump].tested++;
          if (event.status === 'correct') groups[jump].correct++;
        }
        previous = event;
      }
    }
    return groups;
  }
  root.FiveStageScheduler = Object.freeze({
    DAY,
    intervals,
    date,
    addDays,
    blank,
    eligibility,
    readyAt,
    evidence,
    assess,
    retention,
  });
  if (typeof module !== 'undefined') module.exports = root.FiveStageScheduler;
})(typeof window !== 'undefined' ? window : globalThis);
