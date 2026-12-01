/* Reading/teaching progress is separate from SRS evidence and never grants a pass. */
(function (root) {
  'use strict';
  function progress(lesson, item) {
    const saved = item?.learning,
      valid = !!(lesson.learningPath && saved?.version === lesson.learningPath.version);
    return valid
      ? { ...saved, step: Math.min(saved.step, lesson.learningPath.steps.length - 1) }
      : {
          version: lesson.learningPath?.version || 0,
          step: 0,
          readSteps: [],
          startedAt: null,
          readAt: null,
          guidedAt: null,
        };
  }
  function begin(g, lesson, now) {
    g.items[lesson.id] ||= root.GrammarScheduler.blank();
    const p = { ...progress(lesson, g.items[lesson.id]) };
    p.startedAt ??= now;
    g.items[lesson.id].learning = p;
    return p;
  }
  function move(g, lesson, direction, now) {
    const p = begin(g, lesson, now),
      steps = lesson.learningPath.steps;
    if (direction > 0) {
      p.readSteps = [...new Set([...p.readSteps, steps[p.step].id])];
      if (p.step === steps.length - 1 && steps.every((s) => p.readSteps.includes(s.id)))
        p.readAt = now;
    }
    p.step = Math.max(0, Math.min(steps.length - 1, p.step + direction));
    return p;
  }
  function status(lesson, item, now) {
    const i = item || root.GrammarScheduler.blank(),
      p = progress(lesson, i);
    if (root.GrammarScheduler.ready(i, now)) return { key: 'due', label: 'ถึงเวลาทวน' };
    if (i.passedAt)
      return { key: 'passed', label: i.needsPractice ? 'ผ่านแล้ว · ควรฝึกเพิ่ม' : 'ผ่านแบบทดสอบแล้ว' };
    if (lesson.learningPath) {
      if (p.guidedAt && p.readAt) return { key: 'ready', label: 'ฝึกจบ · พร้อมทดสอบ' };
      if (p.guidedAt) return { key: 'learning', label: 'ฝึกจบ · ยังอ่านไม่ครบ' };
      if (p.readAt) return { key: 'read', label: 'อ่านจบ · รอฝึก' };
      if (p.startedAt) return { key: 'learning', label: 'กำลังเรียน' };
    } else if (i.learnedAt) return { key: 'ready', label: 'ฝึกจบ · พร้อมทดสอบ' };
    else if (i.lastExposure) return { key: 'learning', label: 'กำลังเรียน' };
    return { key: 'new', label: 'ยังไม่เริ่ม' };
  }
  root.GrammarLearning = Object.freeze({ progress, begin, move, status });
})(typeof window !== 'undefined' ? window : globalThis);
