(function (root) {
  'use strict';
  const KEY = 'five_stage_draft_v2';
  function create({ read, getStore, current, save, storage }) {
    function restoreDraft() {
      const data = read();
      try {
        const draft = JSON.parse(storage.getItem(KEY) || 'null');
        const s = data.session;
        if (
          draft &&
          typeof draft.text === 'string' &&
          s?.phase === 'question' &&
          draft.session === s.id &&
          draft.task === s.tasks[s.cursor]?.id
        )
          s.draft = draft.text;
      } catch (_) {
        /* An invalid draft cannot replace persisted progress. */
      }
    }
    function flushDraft() {
      const data = read(),
        store = getStore();
      if (!store || !data?.session || data.session.phase !== 'question') return;
      if (store.read().session?.draft !== data.session.draft) save(() => {});
    }
    function keepDraft(text) {
      const { s, t } = current();
      if (s?.phase !== 'question' || !t) return;
      s.draft = text;
      storage.setItem(KEY, JSON.stringify({ session: s.id, task: t.id, text }));
    }

    return { restoreDraft, flushDraft, keepDraft };
  }
  root.VocabularyDraft = Object.freeze({ KEY, create });
})(window);
