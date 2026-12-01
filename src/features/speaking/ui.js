(function (root) {
  'use strict';
  function create({ read, save, cards, main, go, notify }) {
    const P = root.FiveStageSpeaking,
      A = root.FiveStageAudio,
      S = root.FiveStageScheduler;
    const esc = root.AppHtml.escape;
    const button = (text, action, disabled = false, kind = '') =>
      `<button type="button" data-speaking="${action}" class="${kind}" ${disabled ? 'disabled' : ''}>${text}</button>`;
    let active = false,
      view = 'home',
      boxes = [1, 2, 3, 4, 5],
      count = 10,
      exposed = null;
    let recording = { state: 'idle', elapsed: 0, hasAudio: false, error: '' };
    const recorder = root.FiveStageRecorder.create((info) => {
      recording = info;
      controls();
    });
    const busy = () => ['requesting', 'recording', 'stopping'].includes(recording.state);
    function controls() {
      if (!active || view !== 'exercise') return;
      const area = main.querySelector('#speaking-controls');
      if (!area) return;
      const status = {
        idle: 'พร้อมอัดเสียง',
        requesting: 'กำลังขอสิทธิ์ไมโครโฟน…',
        recording: `กำลังอัด · ${recording.elapsed} วินาที`,
        stopping: 'กำลังเตรียมเสียง…',
        ready: 'อัดแล้ว · ฟังเปรียบเทียบหรือฝึกต่อได้',
        playing: 'กำลังเล่นเสียงของคุณ',
      };
      area.innerHTML = `<p role="status" aria-live="polite">${esc(recording.error || status[recording.state])}</p><div class="speaking-actions">${button('ฟังตัวอย่าง', 'sample', busy())}${button(recording.hasAudio ? 'อัดใหม่' : 'เริ่มอัดเสียง', 'record', busy(), 'primary')}${recording.state === 'recording' ? button('หยุดอัด', 'stop-record', false, 'danger') : ''}${button('ฟังเสียงฉัน', 'play', !recording.hasAudio || busy())}${button('ฝึกต่อ', 'next', !recording.hasAudio || busy(), 'primary')}${button('ข้ามข้อนี้', 'skip')}</div>`;
    }
    function leave() {
      active = false;
      recorder.clear();
      A.stop();
      exposed = null;
      view = 'home';
    }
    function suspend() {
      recorder.clear();
      A.stop();
    }
    const pool = () => cards();
    function playSample(t, c) {
      A.play(
        [
          {
            text: t.kind === 'word' ? c.displayWord : c.exercise.sentence,
            lang: c.language === 'en' ? 'en-US' : 'ko-KR',
          },
        ],
        () => {},
        () => notify('ยังเล่นเสียงตัวอย่างไม่ได้ ตรวจเสียงภาษานี้ในอุปกรณ์'),
      );
    }
    function sync() {
      save((d) => {
        d.speaking ||= P.defaults();
        P.sync(
          d.speaking,
          pool().filter((c) => d.items[c.id]?.box > 0 || d.speaking.records[c.id]),
        );
      });
    }
    function render() {
      active = true;
      if (view === 'exercise') exercise();
      else home();
    }
    function home() {
      view = 'home';
      recorder.clear();
      A.stop();
      exposed = null;
      sync();
      const d = read(),
        p = d.speaking,
        st = P.stats(d, pool(), d.settings.level, boxes),
        s = p.session,
        ongoing = s && s.cursor < s.tasks.length;
      main.innerHTML = `<div class="stack"><p class="eyebrow">LISTEN · RECORD · COMPARE</p><h1>ฝึกพูด</h1><p class="muted">ฟังแล้วลองพูด ไม่มีคะแนน · ไม่เลื่อนกล่อง</p></div>${ongoing ? `<section class="panel stack"><h2>ชุดฝึกที่ค้างไว้</h2><p>${s.source === 'lesson' ? 'ชุดจากบทเรียน' : 'ชุดสุ่ม'} · ${esc(s.level)} · ทำแล้ว ${s.cursor}/${s.tasks.length} กิจกรรม</p>${button('ฝึกต่อจากที่ค้าง', 'resume', false, 'primary')}</section>` : ''}<section class="panel stack section-title"><h2>จัดชุดจากกล่อง 1–5</h2><p class="muted small">ฝึกครบในกล่องที่เลือก ${st.done}/${st.total} คำ · พร้อมเลือก ${st.ready} คำ<br>รอทวนก่อน ${st.due} คำ · ยังเรียนไม่จบ ${st.learning} คำ</p><form id="speaking-setup"><label class="field">จำนวนคำ<select name="count">${[5, 10, 15, 20].map((n) => `<option value="${n}" ${n === count ? 'selected' : ''}>${n} คำ</option>`).join('')}</select></label><fieldset><legend>กล่องที่จะฝึก</legend><div class="row">${[1, 2, 3, 4, 5].map((n) => `<label class="check"><input type="checkbox" name="box" value="${n}" ${boxes.includes(n) ? 'checked' : ''}>${n}</label>`).join('')}</div></fieldset><p class="muted small">จำคิวแม้ออกจากโหมด · คำที่ยังไม่ครบได้ฝึกก่อนวนซ้ำ</p>${button(ongoing ? 'เลือกชุดใหม่แทนชุดค้าง' : 'เริ่มฝึกชุดสุ่ม', 'start', !st.ready, 'primary wide')}${st.total && st.done === st.total ? button('เริ่มรอบหมุนถัดไป', 'round', false, 'wide') : ''}</form></section><p class="notice">เสียงอัดอยู่เฉพาะข้อปัจจุบัน เปลี่ยนข้อหรือกลับหน้าหลักแล้วทิ้งทันที เก็บเฉพาะความคืบหน้า การเห็นคำตอบยังนับเป็นการพบคำระหว่างเรียน</p>${button('กลับหน้าหลัก', 'home', false, 'wide quiet')}`;
    }
    function startLesson() {
      const d = read(),
        lesson = d.session;
      if (!lesson || lesson.cursor < lesson.tasks.length) throw Error('จบรอบเรียนทั้งหมดก่อนฝึกพูดชุดนี้');
      const live = new Map(pool().map((c) => [c.id, c]));
      const selected = lesson.cards
        .filter((c) => !lesson.tasks.some((t) => t.cardId === c.id && t.invalidated))
        .map((c) => live.get(c.id))
        .filter(Boolean);
      if (!selected.length) throw Error('ชุดนี้ไม่มีคำที่พร้อมฝึกพูด');
      sync();
      save((next) => {
        P.sync(next.speaking, selected);
        P.begin(next.speaking, selected, 'lesson', lesson.level);
      });
      view = 'exercise';
      exposed = null;
      go('speaking');
      if (selected.length < lesson.cards.length)
        notify(`พร้อมฝึก ${selected.length} คำ · พักคำที่ข้อมูลมีปัญหาหรือไม่พบในคลัง`);
    }
    function exercise() {
      const d = read(),
        s = d.speaking.session;
      if (!s) {
        home();
        return;
      }
      let t = s.tasks[s.cursor];
      if (!t) {
        summary();
        return;
      }
      const c = pool().find((c) => c.id === t.id);
      if (!c || P.versions(c)[t.kind] !== t.version || (s.source === 'random' && P.reason(d, c))) {
        save((next) => P.finish(next.speaking, 'unavailable'));
        exercise();
        return;
      }
      if (t.kind === 'sentence' && !s.sentenceStarted) {
        recorder.clear();
        main.innerHTML = `<section class="panel stack"><p class="eyebrow">ช่วงที่ 2</p><h1>ต่อด้วยประโยค</h1><p>เหลือ ${s.tasks.length - s.cursor} ประโยคจากคำชุดเดิม</p>${button('เริ่มฝึกประโยค', 'sentences', false, 'primary')}${button('พักไว้ กลับหน้าหลัก', 'home')}</section>`;
        return;
      }
      const key = s.source + ':' + s.ids.join('|') + ':' + s.cursor + ':' + t.version;
      const newExercise = exposed !== key;
      if (newExercise) {
        recorder.clear();
        A.stop();
        save((next) => {
          next.items[c.id] ||= S.blank();
          next.items[c.id].lastExposure = Date.now();
          next.items[c.id].contextExposure = Date.now();
        });
        exposed = key;
      }
      const word = t.kind === 'word',
        ex = c.exercise;
      const text = word
        ? esc(c.displayWord)
        : `${esc(ex.before)}<mark>${esc(ex.targetAnswer)}</mark>${esc(ex.after)}`;
      main.innerHTML = `<div class="row between"><p class="eyebrow">${s.source === 'lesson' ? 'ชุดจากบทเรียน' : 'คิวสุ่มถาวร'}</p>${button('พัก / กลับหน้าหลัก', 'home')}</div><h1>${word ? 'ช่วงที่ 1 · พูดคำศัพท์' : 'ช่วงที่ 2 · พูดประโยค'}</h1><p class="muted small">กิจกรรม ${s.cursor + 1}/${s.tasks.length} · ชุดนี้ ${s.ids.length} คำ / ${s.tasks.filter((t) => t.kind === 'sentence').length} ประโยค</p><progress class="speaking-progress" max="${s.tasks.length}" value="${s.cursor}" aria-label="ความคืบหน้าฝึกพูด"></progress><section class="panel speaking-card"><p class="${word ? 'word' : 'sentence'}" lang="${esc(c.language)}">${text}</p><p>${esc(word ? c.meaning : ex.translation)}</p></section><p class="muted small">อัดได้ไม่เกิน ${word ? 10 : 20} วินาที · ไม่ตรวจถูกผิด · เปลี่ยนข้อแล้วเสียงจะถูกทิ้ง</p><div id="speaking-controls"></div>`;
      controls();
      if (newExercise) playSample(t, c);
    }
    function summary() {
      recorder.clear();
      A.stop();
      const s = read().speaking.session;
      main.innerHTML = `<section class="panel stack"><p class="eyebrow">SPEAKING PRACTICE</p><h1>จบชุดฝึกพูดแล้ว</h1><p>ได้ฝึก ${s.tasks.filter((t) => t.status === 'done').length} กิจกรรม · ข้าม ${s.tasks.filter((t) => t.status === 'skipped').length} · พักเพราะเนื้อหาเปลี่ยนหรือรอเรียน/ทวน ${s.tasks.filter((t) => t.status === 'unavailable').length}</p><p class="muted">บันทึกความคืบหน้าแล้ว ไม่มีเสียงอัดเก็บไว้ งานที่ข้ามหรือพักยังรอฝึกในคิว</p>${button('เลือกชุดฝึกอีกชุด', 'choose', false, 'primary')}${button('กลับหน้าหลัก', 'home')}</section>`;
    }
    async function action(name) {
      if (name === 'home') {
        leave();
        go('today');
        return;
      }
      if (name === 'choose') {
        home();
        return;
      }
      if (name === 'resume') {
        view = 'exercise';
        exercise();
        return;
      }
      if (name === 'start' || name === 'round') {
        const form = main.querySelector('#speaking-setup');
        count = Number(form.elements.count.value);
        boxes = [...form.querySelectorAll('[name=box]:checked')].map((x) => Number(x.value));
        if (!boxes.length) throw Error('เลือกอย่างน้อยหนึ่งกล่อง');
        sync();
        if (name === 'round') {
          save((d) => P.nextRound(d, pool(), d.settings.level, boxes));
          home();
          return;
        }
        const d = read(),
          selected = P.select(d, pool(), d.settings.level, boxes, count);
        if (!selected.length) {
          home();
          notify('ยังไม่มีคำพร้อมฝึก ลองทวนที่ถึงกำหนดก่อน');
          return;
        }
        save((next) => P.begin(next.speaking, selected, 'random', d.settings.level));
        view = 'exercise';
        exposed = null;
        exercise();
        return;
      }
      const s = read().speaking.session,
        t = s?.tasks[s.cursor],
        c = pool().find((c) => c.id === t?.id);
      if (!t || !c) return;
      if (name === 'sentences') {
        save((d) => (d.speaking.session.sentenceStarted = true));
        exercise();
      }
      if (name === 'sample') {
        recorder.pausePlayback();
        playSample(t, c);
      }
      if (name === 'record') {
        A.stop();
        await recorder.start(t.kind === 'word' ? 10 : 20);
      }
      if (name === 'stop-record') recorder.stop();
      if (name === 'play') {
        A.stop();
        await recorder.play();
      }
      if (name === 'next' || name === 'skip') {
        if (name === 'next' && (!recorder.hasAudio() || busy())) return;
        save((d) => P.finish(d.speaking, name === 'next' ? 'done' : 'skipped'));
        recorder.clear();
        A.stop();
        exposed = null;
        exercise();
      }
    }
    main.addEventListener('click', (event) => {
      const b = event.target.closest('[data-speaking]');
      if (!b || b.disabled) return;
      action(b.dataset.speaking).catch((error) => {
        suspend();
        notify(error.message);
      });
    });
    main.addEventListener('submit', (event) => {
      if (event.target.id === 'speaking-setup') event.preventDefault();
    });
    main.addEventListener('change', (event) => {
      const form = event.target.closest('#speaking-setup');
      if (form) {
        count = Number(form.elements.count.value);
        boxes = [...form.querySelectorAll('[name=box]:checked')].map((x) => Number(x.value));
        home();
      }
    });
    return { render, leave, suspend, startLesson };
  }
  root.FiveStageSpeakingUI = { create };
})(typeof window !== 'undefined' ? window : globalThis);
