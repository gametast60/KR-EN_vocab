(function (root) {
  'use strict';
  let generation = 0;
  let busy = false,
    watchdog = null;
  const listeners = new Set();
  function setBusy(value) {
    if (busy === value) return;
    busy = value;
    for (const listener of listeners) listener(value);
  }
  function onBusyChange(listener) {
    listeners.add(listener);
    listener(busy);
    return () => listeners.delete(listener);
  }
  function stop() {
    generation++;
    root.clearTimeout?.(watchdog);
    watchdog = null;
    root.speechSynthesis?.cancel();
    setBusy(false);
  }
  function play(parts, done = () => {}, failed = () => {}) {
    stop();
    const token = generation;
    if (!root.speechSynthesis || !root.SpeechSynthesisUtterance) {
      failed();
      done();
      return;
    }
    let index = 0;
    setBusy(true);
    function next() {
      if (token !== generation) return;
      if (index >= parts.length) {
        setBusy(false);
        done();
        return;
      }
      const part = parts[index++];
      if (!part.text?.trim()) {
        next();
        return;
      }
      const u = new root.SpeechSynthesisUtterance(part.text);
      u.lang = part.lang;
      u.rate = 0.9;
      let settled = false;
      const end = () => {
        if (settled || token !== generation) return;
        settled = true;
        root.clearTimeout?.(watchdog);
        watchdog = null;
        next();
      };
      u.onend = end;
      u.onerror = () => {
        if (settled || token !== generation) return;
        failed();
        end();
      };
      // Some speech engines never deliver an end/error event. Release the UI
      // only after cancelling stalled speech, with ample time for long text.
      watchdog = root.setTimeout?.(
        () => {
          if (settled || token !== generation) return;
          settled = true;
          stop();
          failed();
          done();
        },
        Math.max(15000, part.text.length * 1000),
      );
      try {
        root.speechSynthesis.speak(u);
      } catch (_) {
        u.onerror();
      }
    }
    next();
  }
  root.FiveStageAudio = Object.freeze({ stop, play, onBusyChange });
})(typeof window !== 'undefined' ? window : globalThis);
