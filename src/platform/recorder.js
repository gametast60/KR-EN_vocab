(function (root) {
  'use strict';
  // Blob, stream and object URL stay inside this controller, never in app state.
  function create(onChange = () => {}, env = root) {
    let generation = 0,
      stream = null,
      recorder = null,
      url = null,
      player = null,
      chunks = [],
      timeout = null,
      tick = null,
      state = 'idle',
      elapsed = 0;
    const emit = (error) => onChange({ state, elapsed, hasAudio: !!url, error: error || '' });
    const releaseStream = () => {
      stream?.getTracks().forEach((t) => t.stop());
      stream = null;
    };
    const timers = () => {
      env.clearTimeout(timeout);
      env.clearInterval(tick);
      timeout = tick = null;
    };
    function clear() {
      generation++;
      timers();
      if (recorder) {
        recorder.ondataavailable = recorder.onstop = recorder.onerror = null;
        if (recorder.state !== 'inactive')
          try {
            recorder.stop();
          } catch (_) {}
      }
      recorder = null;
      releaseStream();
      if (player) {
        player.pause();
        player.removeAttribute('src');
        player.load?.();
        player = null;
      }
      if (url) env.URL.revokeObjectURL(url);
      url = null;
      chunks = [];
      state = 'idle';
      elapsed = 0;
      emit();
    }
    function fail(message) {
      clear();
      emit(message);
    }
    async function start(limit) {
      clear();
      const token = generation;
      if (!env.navigator?.mediaDevices?.getUserMedia || !env.MediaRecorder) {
        emit('เบราว์เซอร์นี้ยังอัดเสียงไม่ได้ กรุณาใช้ HTTPS และเบราว์เซอร์ที่รองรับ หรือข้ามข้อนี้');
        return;
      }
      state = 'requesting';
      emit();
      try {
        const granted = await env.navigator.mediaDevices.getUserMedia({ audio: true });
        if (token !== generation) {
          granted.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = granted;
        recorder = new env.MediaRecorder(stream);
        recorder.ondataavailable = (e) => {
          if (token === generation && e.data.size) chunks.push(e.data);
        };
        recorder.onerror = () => {
          if (token === generation) fail('อัดเสียงไม่สำเร็จ ลองใหม่หรือข้ามข้อนี้');
        };
        recorder.onstop = () => {
          if (token !== generation) return;
          timers();
          releaseStream();
          const blob = new env.Blob(chunks, {
            type: recorder.mimeType || chunks[0]?.type || 'audio/webm',
          });
          chunks = [];
          recorder = null;
          if (!blob.size) {
            fail('ไม่มีข้อมูลเสียง ลองอัดใหม่หรือข้าม');
            return;
          }
          url = env.URL.createObjectURL(blob);
          state = 'ready';
          emit();
        };
        recorder.start();
        state = 'recording';
        emit();
        tick = env.setInterval(() => {
          if (token !== generation) return;
          elapsed++;
          emit();
        }, 1000);
        timeout = env.setTimeout(stop, limit * 1000);
      } catch (error) {
        if (token === generation)
          fail(
            error.name === 'NotAllowedError'
              ? 'ไม่ได้รับสิทธิ์ไมโครโฟน อนุญาตไมค์ในการตั้งค่าเบราว์เซอร์ หรือต้องการข้ามก็ได้'
              : 'เปิดไมโครโฟนไม่ได้ ลองใหม่หรือข้ามข้อนี้',
          );
      }
    }
    function stop() {
      if (state !== 'recording') return;
      timers();
      state = 'stopping';
      emit();
      try {
        recorder.stop();
        releaseStream();
      } catch (_) {
        fail('หยุดอัดไม่สำเร็จ กรุณาอัดใหม่');
      }
    }
    async function play() {
      if (!url) return;
      const token = generation;
      if (player) {
        player.pause();
        player.removeAttribute('src');
      }
      player = new env.Audio(url);
      state = 'playing';
      emit();
      player.onended = () => {
        if (token === generation) {
          state = 'ready';
          emit();
        }
      };
      try {
        await player.play();
      } catch (_) {
        if (token === generation) {
          state = 'ready';
          emit('เล่นเสียงไม่ได้ ลองอีกครั้งหรืออัดใหม่');
        }
      }
    }
    function pausePlayback() {
      if (player) player.pause();
      if (state === 'playing') {
        state = 'ready';
        emit();
      }
    }
    return { start, stop, play, pausePlayback, clear, hasAudio: () => !!url };
  }
  root.FiveStageRecorder = { create };
  if (typeof module !== 'undefined') module.exports = root.FiveStageRecorder;
})(typeof window !== 'undefined' ? window : globalThis);
