(function (root) {
  'use strict';
  function create({ read, save, go, main, handleError }) {
    const { lessons, courses } = GrammarContent;
    const { fresh, defaults } = GrammarLabState;
    const copy = (value) => JSON.parse(JSON.stringify(value));
    let pending = null;
    function flush() {
      if (pending) pending();
    }
    function route(page) {
      const host = document.createElement('div');
      host.id = 'grammar-lab';
      const panel = host.attachShadow({ mode: 'open' });
      panel.innerHTML =
        '<link rel="stylesheet" href="src/styles/grammar.css"><main id="app"></main><dialog id="guide" aria-labelledby="guide-title"></dialog>';
      const guideButton =
        '<button class="guide-button" data-cmd="guide" aria-haspopup="dialog" aria-controls="guide"><span aria-hidden="true">?</span>วิธีฝึก</button>';
      main.replaceChildren(host);
      const $ = (id) => panel.getElementById(id);
      const state = copy(read().grammarLab || defaults());
      const [, requested, stageNo] = page.split('/');
      const target = page.startsWith('grammar-study/')
        ? lessons.findIndex((item) => item.id === requested)
        : -1;
      const course =
        courses.find((c) => c.key === (lessons[target]?.language || state.course)) || courses[0];
      let level = Math.max(
        0,
        course.levels.findIndex((g) =>
          target >= 0 ? g.ids.includes(requested) : g.key === state.group,
        ),
      );
      const currentKey = () => course.key + '.' + course.levels[level].key;
      const selected = course.levels.map((group) => {
        const id = state.selected[course.key + '.' + group.key];
        return lessons.findIndex(
          (item) => item.id === (group.ids.includes(id) ? id : group.ids[0]),
        );
      });
      const runs = lessons.map(
        (item) => state.records[item.id]?.runs || Array.from({ length: 5 }, fresh),
      );
      const recent = lessons.map((item) => state.records[item.id]?.stage);
      const seen = new Set(lessons.map((_, i) => i).filter((i) => recent[i] !== undefined));
      let timer;
      function commit() {
        clearTimeout(timer);
        pending = null;
        state.course = course.key;
        state.group = course.levels[level].key;
        state.selected[currentKey()] = lessons[selected[level]].id;
        if (l >= 0) state.records[lessons[l].id] = { stage: s, runs: runs[l] };
        try {
          save((d) => {
            d.grammarLab = copy(state);
          });
        } catch (error) {
          host.inert = true;
          handleError(error);
        }
      }
      function queueDraft() {
        clearTimeout(timer);
        pending = commit;
        timer = setTimeout(commit, 300);
      }
      const stages = [
        {
          title: 'กฎและตัวอย่าง',
          short: 'เรียน',
          games: lessons[0].tasks[0].map((t) => t.mode),
          goal: 'เรียนรูปผัน ดูตัวอย่าง 7 ประโยค บทสนทนา และข้อควรระวัง แล้วลองเล่น 6 ข้อ',
        },
        {
          title: 'เลือกตามบริบท',
          short: 'เลือก',
          games: lessons[0].tasks[1].map((t) => t.mode),
          goal: 'อ่านสถานการณ์ 6 แบบ แล้วเลือกคำที่สื่อความหมายตรงที่สุด',
        },
        {
          title: 'พิมพ์รูปผัน',
          short: 'พิมพ์',
          games: lessons[0].tasks[2].map((t) => t.mode),
          goal: 'ดูคำที่ให้มา เติมเฉพาะส่วนที่ขาด 6 ข้อ',
        },
        {
          title: 'เรียงประโยค',
          short: 'เรียง',
          games: lessons[0].tasks[3].map((t) => t.mode),
          goal: 'เรียงกลุ่มคำ 6 ประโยค แตะคำในช่องคำตอบเพื่อนำออก',
        },
        {
          title: 'ทวนแบบผสม',
          short: 'ทวน',
          games: lessons[0].tasks[4].map((t) => t.mode),
          goal: 'ลองโจทย์ใหม่ 6 ข้อ ทั้งเลือก พิมพ์ และเรียงคำ',
        },
      ];
      const paths = [
        'M3 4Q8 2 12 6Q16 2 21 4V20Q16 18 12 21Q8 18 3 20Z M12 6V21',
        'M4 6L6 8L10 3M13 6H21M4 16L6 18L10 13M13 16H21',
        'M3 5H21V19H3Z M7 10H7.1M12 10H12.1M17 10H17.1M9 15H15',
        'M3 4H11V12H3ZM15 4H21V12H15ZM3 16H21V20H3Z',
        'M20 9A8 8 0 1 0 20 16M20 3V9H14',
        'M5 12H19M13 6L19 12L13 18',
        'M19 12H5M11 6L5 12L11 18',
        'M4 12L10 18L21 6',
      ];
      const icon = (k) =>
        `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[k]}"/></svg>`;
      $('guide').innerHTML =
        `<div class="row"><h2 id="guide-title">วิธีฝึก 5 Stage</h2><button data-cmd="close">ปิด</button></div>` +
        stages.map((v, j) => `<p><em>${j + 1} · ${v.title}</em><br>${v.goal}</p>`).join('') +
        '<p>เลือกด่านได้อิสระ ใช้ Tab เพื่อย้ายตำแหน่ง กด Enter เพื่อเลือกหรือตรวจ และใช้เลข 1–3 เลือกตัวเลือกได้</p><p>ระบบบันทึกผลในเครื่องนี้ เลือกบทแล้วกดฝึกต่อได้ทุกเมื่อ</p>';
      let l = -1,
        s = -1,
        r,
        q,
        lesson;
      function bar(n) {
        return (
          '<nav aria-label="เลือกด่าน ' +
          lessons[n].title +
          '">' +
          stages
            .map(({ title, short, games }, j) => {
              const a = runs[n][j].answers.length;
              return `<button class="stage ${a === games.length ? 'past' : ''} ${s === j ? 'active' : ''}" ${s === j ? 'aria-current="step"' : ''} data-cmd="start" data-args="${n},${j}"><span class="num">0${j + 1}</span>${icon(j)}<span class="long">${title}</span><span class="short">${short}</span><small>${a === games.length ? 'ครบแล้ว ✓' : a ? a + ' / ' + games.length : games.length + ' ข้อ'}</small></button>`;
            })
            .join('') +
          '</nav>'
        );
      }
      function track(count, total) {
        return (
          '<div class="track" aria-hidden="true">' +
          Array.from(
            { length: total },
            (_, k) => '<i class="' + (k < count ? 'fill' : '') + '"></i>',
          ).join('') +
          '</div>'
        );
      }
      function mount(html) {
        $('app').className = l < 0 ? '' : course.levels[level].theme;
        $('app').innerHTML = html;
        window.scrollTo(0, 0);
        const h = panel.querySelector('main h1');
        h.tabIndex = -1;
        h.focus({ preventScroll: true });
        h.style.outline = 'none';
      }
      function progress(n) {
        return runs[n].reduce((sum, r) => sum + r.answers.length, 0);
      }
      function home() {
        s = l = -1;
        q = null;
        const group = course.levels[level],
          n = selected[level],
          current = lessons[n];
        const ids = group.ids.map((id) => lessons.findIndex((item) => item.id === id));
        const language =
          courses.length === 1
            ? `<div class="language"><b>${course.mark}</b> ภาษา${course.name}</div>`
            : `<select id="course" aria-label="ภาษา">${courses.map((c, i) => '<option value="' + i + '" ' + (c === course ? 'selected' : '') + '>' + c.name + '</option>').join('')}</select>`;
        const filters = `<div class="levels" role="group" aria-label="ระดับภาษา">${course.levels.map((v, k) => `<button class="${v.theme}" aria-pressed="${level === k}" data-cmd="chooseLevel" data-args="${k}">${v.name}<small>ระดับ ${v.range}</small></button>`).join('')}</div>`;
        if (page === 'grammar-library' || page === 'grammar-progress')
          return listPage(ids, group, filters);
        let j = recent[n];
        if (j === undefined || runs[n][j].cursor === 6) j = runs[n].findIndex((v) => v.cursor < 6);
        let count = progress(n);
        const full = ids.filter((i) => progress(i) === 30).length;
        const numbers = ids
          .map((i, k) => {
            const c = progress(i),
              state = c === 30 ? 'finished' : seen.has(i) || c ? 'begun' : '',
              label = c === 30 ? 'ครบแล้ว' : state ? 'กำลังฝึก' : 'ยังไม่เริ่ม';
            return `<button class="stop ${state}" aria-label="บท ${k + 1} ${lessons[i].title} ${label}" id="lesson${i}" aria-pressed="${i === n}" data-cmd="chooseLesson" data-args="${i}">${String(k + 1).padStart(2, '0')}${state ? '<span>' + (c === 30 ? '✓' : '•') + '</span>' : ''}</button>`;
          })
          .join('');
        mount(`<div class="library ${group.theme}">
                  <div class="row"><h1>เลือกบทเรียน</h1>${guideButton}</div>
                  ${filters}
                  <div class="row sub">${language}<small>เรียนครบ ${full} / ${ids.length} บท</small></div>
                  <div class="pathway"><div class="rail" role="group" aria-label="หมายเลขบท">${numbers}</div>
                  <article class="card">
                  <div class="cover"><span class="tag">บทที่ ${ids.indexOf(n) + 1} · ${group.name}</span><h2 lang="${course.key}">${current.title}</h2><p>${current.meaning}</p></div>
                  <div class="inner"><div class="row"><small>${count === 30 ? 'เรียนครบแล้ว' : seen.has(n) ? 'กำลังฝึก' : 'ยังไม่เริ่ม'}</small><strong>${count} / 30 ข้อ</strong></div>${track(count, 30)}
                  <button class="primary full" data-cmd="start" data-args="${n},${j < 0 ? 4 : j}">${j < 0 ? 'ดูผลการทวน' : seen.has(n) ? 'ฝึกต่อ · Stage ' + (j + 1) : 'เริ่มบทเรียน'} ${icon(5)}</button>
                  <div class="stageLabel">เลือก Stage</div>${bar(n)}</div></article></div>
                  <div class="legend"><span>○ ยังไม่เริ่ม</span><em>● กำลังฝึก</em><em>✓ เรียนครบ</em></div>
                  <footer>บันทึกความคืบหน้าในเครื่องนี้</footer></div>`);
        const rail = panel.querySelector('.rail');
        const currentButton = $('lesson' + n);
        rail.scrollTop = Math.max(0, currentButton.offsetTop - rail.clientHeight / 2);
      }
      function start(n, j) {
        seen.add(n);
        recent[n] = j;
        l = n;
        s = j;
        r = runs[l][s];
        lesson = lessons[l];
        if (s === 0 && !r.playing) return intro();
        render();
      }
      const topics = ['หลักการผัน', 'ตัวอย่าง 7 ประโยค', 'บทสนทนา', 'ข้อควรระวัง / เปรียบเทียบ'];
      function vocab(words) {
        return words ? `<small class="vocab">${words}</small>` : '';
      }
      function chapter(k) {
        const pair = ([a, b, words]) =>
          `<div class="example"><b>${a}</b><small>${b}</small>${vocab(words)}</div>`;
        if (k === 0)
          return (
            '<p>' +
            lesson.rule +
            '</p>' +
            lesson.steps.map(pair).join('') +
            '<h3>สรุปรูปผัน 6 คำ</h3><div class="forms">' +
            lesson.forms.map(([a, b]) => `<span lang="${course.key}">${a} → ${b}</span>`).join('') +
            '</div>'
          );
        if (k === 1)
          return lesson.examples
            .map(
              ([a, b, words], j) =>
                `<div class="example"><b lang="${course.key}"><em>${j + 1}. </em>${a}</b><small>${b}</small>${vocab(words)}</div>`,
            )
            .join('');
        if (k === 2)
          return lesson.scenes
            .map(
              (name, j) =>
                `<h3>${j + 1} · ${name}</h3>` +
                lesson.dialog
                  .slice(j * 2, j * 2 + 2)
                  .map(
                    ([ko, th, words], i) =>
                      `<div class="bubble b${i}"><b lang="${course.key}">${ko}</b><small>${th}</small>${vocab(words)}</div>`,
                  )
                  .join(''),
            )
            .join('');
        return lesson.notes.map(pair).join('');
      }
      function book(first) {
        return topics
          .map(
            (title, k) =>
              `<details class="chapter" ${k === first ? 'open' : ''}><summary>0${k + 1} · ${title}</summary>${chapter(k)}</details>`,
          )
          .join('');
      }
      function intro() {
        q = null;
        const label =
          r.cursor >= lesson.tasks[0].length
            ? 'ดูผลเกม'
            : r.cursor || r.draft
              ? 'เล่นเกมต่อ'
              : 'เริ่มเกม';
        shell(
          `<span class="tag">Stage 1 · กฎและตัวอย่าง</span><h2 style="margin:10px 0">${lesson.meaning}</h2><div class="contents">${topics.map((name, k) => `<button data-cmd="jump" data-args="${k}">${k + 1} · ${name}</button>`).join('')}</div><button class="full primary" data-cmd="render">${label} · ${lesson.tasks[0].length} ข้อ ${icon(5)}</button>${book(0)}<button class="primary full" data-cmd="render">${label} ${icon(5)}</button>`,
        );
      }
      function jump(k) {
        const d = panel.querySelectorAll('.chapter')[k];
        d.open = true;
        d.querySelector('summary').focus({ preventScroll: true });
        d.scrollIntoView?.({ block: 'start' });
      }
      function rules() {
        return `<details class="reference"><summary>ทวน Stage 1 · ${topics[q.topic]}</summary>${book(q.topic)}<button class="full" data-cmd="back">กลับไปทำโจทย์</button></details>`;
      }
      function shell(content) {
        mount(
          `<div class="row lesson-heading"><button class="flat" data-cmd="home" aria-label="กลับหน้าเลือกบทเรียน">${icon(6)}<span>บทเรียน</span></button><h1 lang="${course.key}">${lesson.title}</h1>${guideButton}</div><div class="layout"><aside class="card"><h2>เส้นทางฝึก</h2>${bar(l)}</aside><section class="card pad">${content}</section></div>`,
        );
      }
      function shuffle(a) {
        const orig = a.join('|');
        for (let k = a.length - 1; k > 0; k--) {
          let j = Math.floor(Math.random() * (k + 1));
          [a[k], a[j]] = [a[j], a[k]];
        }
        if (orig === a.join('|') && q.mode === 'order') a.push(a.shift());
        return a;
      }
      function sentence(key) {
        return q.frame ? q.frame.replace('___', key) : key;
      }
      function render() {
        r.playing = true;
        q = lesson.tasks[s][r.cursor];
        if (!q) return summary();
        const total = lesson.tasks[s].length;
        r.pool ??= shuffle(
          q.mode === 'choice'
            ? [q.key, ...q.distractors]
            : q.mode === 'order'
              ? q.tokens.map((_, k) => k)
              : [],
        );
        shell(
          `<div class="row"><span class="tag">Stage ${s + 1} · ${stages[s].title}</span><small>ข้อ ${r.cursor + 1} / ${total}</small></div>${track(r.cursor + 1, total)}${rules()}<h2 id="question" style="margin-top:12px;font-size:22px">${{ choice: q.frame ? 'เลือกคำเติมช่องว่าง' : 'เลือกคำตอบที่ตรงกับโจทย์', type: 'พิมพ์เฉพาะส่วนที่ขาด', order: 'เรียงคำให้ตรงกับความหมาย' }[q.mode]}</h2><p class="context">${q.context}</p><small class="hint">${q.note || ''}</small>${q.frame ? `<div class="prompt" lang="${course.key}">${sentence('<span class="blank">…</span>')}</div>` : ''}<div id="play"></div><div id="result" class="feedback" role="status"></div><div class="actions"><button id="skip" class="flat" data-cmd="skip">ข้าม</button><button id="reveal" data-cmd="reveal">ดูเฉลย</button><button id="go" class="primary" data-cmd="advance">ตรวจคำตอบ ${icon(7)}</button></div>`,
        );
        if (q.mode === 'type') {
          $('play').innerHTML =
            `<input aria-label="คำตอบภาษา${course.name}" lang="${course.key}" autocomplete="off" placeholder="พิมพ์คำตอบภาษา${course.name}" maxlength="160">`;
          const input = panel.querySelector('input');
          input.value = r.draft;
          input.focus({ preventScroll: true });
        } else if (q.mode === 'choice') {
          $('play').innerHTML = r.pool
            .map(
              (a, k) =>
                `<button class="option" data-cmd="pick" data-args="${k}"><span>${k + 1}</span><span lang="${course.key}">${AppHtml.escape(a)}</span></button>`,
            )
            .join('');
          mark();
        } else tiles();
        feedback(r.feedback);
      }
      function mark() {
        panel.querySelectorAll('.option').forEach((el, j) => {
          const on = r.draft === r.pool[j];
          el.classList.toggle('selected', on);
          el.setAttribute('aria-pressed', on);
        });
      }
      function pick(k) {
        r.draft = r.pool[k];
        mark();
        feedback();
      }
      function tiles(k) {
        if (k !== undefined) {
          r.order =
            k === -1 ? [] : r.order.includes(k) ? r.order.filter((x) => x !== k) : [...r.order, k];
          feedback();
        }
        const tile = (v) =>
          `<button id="t${v}" lang="${course.key}" data-cmd="tiles" data-args="${v}">${q.tokens[v]}</button>`;
        $('play').innerHTML =
          `<div class="row"><small>แตะคำที่เลือกเพื่อนำออก</small><button id="clear" class="flat" data-cmd="tiles" data-args="-1">ล้าง</button></div><div class="chips tray">${r.order.map(tile).join('') || '<small>แตะคำด้านล่างเพื่อเริ่มเรียง</small>'}</div><div class="chips">${r.pool
            .filter((v) => !r.order.includes(v))
            .map(tile)
            .join('')}</div>`;
        if (k !== undefined) $(k === -1 ? 'clear' : 't' + k).focus({ preventScroll: true });
      }
      const statuses = {
        ok: 'ถูกตั้งแต่ครั้งแรก',
        fixed: 'แก้จนถูก',
        show: 'ดูเฉลย',
        skip: 'ข้าม',
      };
      function response() {
        return q.mode === 'order'
          ? r.order.map((v) => q.tokens[v]).join(' ')
          : r.draft.normalize().trim().replace(/\s+/g, ' ');
      }
      function feedback(kind = '') {
        r.feedback = kind;
        const solved = kind in statuses,
          el = $('result');
        $('play').inert = solved;
        el.className = 'feedback ' + kind;
        el.innerHTML = !kind
          ? ''
          : kind === 'empty'
            ? 'ใส่คำตอบก่อนตรวจ หรือเลือกดูเฉลย'
            : kind === 'bad'
              ? '<strong>ยังไม่ถูก ลองแก้ดูอีกครั้ง</strong><p>' + q.why + '</p>'
              : `<strong>${kind === 'show' ? 'เฉลย' : 'ถูกต้อง ✓'}</strong><b lang="${course.key}">${AppHtml.escape(sentence(kind === 'show' ? q.key : response()))}</b><p>${q.why}</p>`;
        $('go').innerHTML = solved
          ? 'ไปต่อ ' + icon(5)
          : kind === 'bad'
            ? 'ตรวจอีกครั้ง'
            : 'ตรวจคำตอบ ' + icon(7);
        $('skip').hidden = $('reveal').hidden = solved;
        if (kind) {
          if (solved) $('go').focus({ preventScroll: true });
          else if (q.mode === 'type') panel.querySelector('input').focus({ preventScroll: true });
          $('go').scrollIntoView?.({ block: 'nearest' });
        }
      }
      function advance() {
        if (r.feedback in statuses) return next(r.feedback);
        const a = response();
        if (!a) return feedback('empty');
        if ([q.key, ...(q.alternatives || [])].includes(a)) feedback(r.wrong ? 'fixed' : 'ok');
        else {
          r.wrong = true;
          feedback('bad');
        }
      }
      function next(kind) {
        r.answers[r.cursor] = {
          kind,
          text: kind === 'skip' ? '' : sentence(kind === 'show' ? q.key : response()),
        };
        const answers = r.answers;
        Object.assign(r, fresh(), {
          answers,
          cursor: r.retry ? lesson.tasks[s].length : r.cursor + 1,
          pool: null,
          retry: false,
        });
        render();
      }
      function retry(j) {
        const answers = r.answers;
        Object.assign(r, fresh(), { cursor: j, answers, pool: null, retry: true });
        render();
      }
      function summary() {
        const list = lesson.tasks[s];
        shell(
          `<span class="tag">สรุป Stage ${s + 1} · ${stages[s].title}</span><h2>ฝึกครบ ${list.length} ข้อแล้ว</h2>${s === 0 ? '<button class="flat" data-cmd="intro">อ่านบทเรียนอีกครั้ง</button>' : ''}<p class="muted">เลือกฝึกซ้ำได้ทุกข้อ</p>` +
            `<div class="actions"><button data-cmd="restart">เริ่มด่านใหม่</button><button class="primary" data-cmd="forward">${s === 4 ? 'เลือกบท' : 'ไป Stage ' + (s + 2)} ${icon(5)}</button></div>` +
            list
              .map(
                (item, j) =>
                  `<div class="review"><em>ข้อ ${j + 1} · ${statuses[r.answers[j].kind]}</em><p>${item.context}</p>${vocab(item.note || '')}<b lang="${course.key}">${AppHtml.escape(r.answers[j].text)}</b><button data-cmd="retry" data-args="${j}">ฝึกข้อนี้อีกครั้ง</button></div>`,
              )
              .join(''),
        );
      }
      panel.addEventListener('keydown', (e) => {
        if (
          !q ||
          $('guide').open ||
          e.isComposing ||
          e.keyCode === 229 ||
          e.ctrlKey ||
          e.metaKey ||
          e.altKey ||
          e.repeat
        )
          return;
        if (
          Number(e.key) <= r.pool.length &&
          !(r.feedback in statuses) &&
          q.mode === 'choice' &&
          /^[123]$/.test(e.key)
        ) {
          act('pick', [Number(e.key) - 1]);
          $('go').focus();
        }
        if (e.key === 'Enter' && !e.target.closest('button,summary')) {
          e.preventDefault();
          act('advance');
        }
      });
      function openStage(n, j) {
        if (l === n && s === j) {
          start(n, j);
          commit();
          return;
        }
        go('grammar-study/' + lessons[n].id + '/' + j);
      }
      function chooseLevel(k) {
        level = k;
        commit();
        home();
      }
      function chooseLesson(n) {
        selected[level] = n;
        commit();
        if (page !== 'grammar-today') return go('grammar-today');
        home();
        $('lesson' + n).focus({ preventScroll: true });
      }
      function listPage(ids, group, filters) {
        const stats = page === 'grammar-progress';
        const count = ids.reduce((sum, n) => sum + progress(n), 0);
        const entries = ids
          .map((n, i) => {
            const total = progress(n),
              item = lessons[n];
            const done = runs[n].filter((stage) => stage.answers.length === 6).length;
            return `<button data-cmd="chooseLesson" data-args="${n}"><span>${String(i + 1).padStart(2, '0')} · <b lang="${course.key}">${item.title}</b><small>${item.meaning}</small>${stats ? '<small>ฝึกครบ ' + done + ' จาก 5 ด่าน</small>' : ''}</span><em>${total}/30</em></button>`;
          })
          .join('');
        mount(
          `<div class="library ${group.theme}"><div class="row"><h1>${stats ? 'ความก้าวหน้า' : 'คลังไวยากรณ์'}</h1>${guideButton}</div>${filters}<div class="row"><span>ภาษา${course.name} · ${group.name}</span><strong>${count} / ${ids.length * 30} ข้อ</strong></div><div class="course-list">${entries}</div></div>`,
        );
      }
      const actions = {
        home: () => go('grammar-today'),
        guide: () => $('guide').showModal(),
        close: () => $('guide').close(),
        chooseLesson,
        chooseLevel,
        start: openStage,
        jump,
        back: () => {
          panel.querySelector('.reference').open = false;
          $('question').scrollIntoView?.();
        },
        restart: () => {
          runs[l][s] = fresh();
          start(l, s);
        },
        forward: () => (s === 4 ? go('grammar-today') : openStage(l, s + 1)),
        render,
        intro,
        pick,
        tiles,
        retry,
        skip: () => next('skip'),
        reveal: () => feedback('show'),
        advance,
      };
      function act(name, args = []) {
        try {
          actions[name](...args);
          if (name === 'pick' || name === 'tiles') queueDraft();
          else if (['restart', 'retry', 'skip', 'reveal', 'advance', 'render'].includes(name))
            commit();
        } catch (error) {
          handleError(error);
        }
      }
      panel.addEventListener('click', (e) => {
        const button = e.target.closest('[data-cmd]');
        if (button && !button.closest('[inert]'))
          act(button.dataset.cmd, button.dataset.args?.split(',').map(Number));
      });
      panel.addEventListener('input', (e) => {
        if (e.target.tagName === 'INPUT' && q?.mode === 'type') {
          r.draft = e.target.value;
          feedback();
          queueDraft();
        }
      });
      panel.addEventListener('change', (e) => {
        if (e.target.id === 'course') {
          state.course = courses[Number(e.target.value)].key;
          state.group = courses[Number(e.target.value)].levels[0].key;
          try {
            save((d) => {
              d.grammarLab = copy(state);
            });
            route(page);
          } catch (error) {
            handleError(error);
          }
        }
      });
      if (target >= 0 && /^[0-4]$/.test(stageNo)) {
        selected[level] = target;
        start(target, Number(stageNo));
        if (
          state.records[requested]?.stage !== s ||
          state.selected[currentKey()] !== requested ||
          state.group !== course.levels[level].key ||
          state.course !== course.key ||
          (!read().grammarLab?.records[requested]?.runs[s].pool && q)
        )
          commit();
      } else if (page.startsWith('grammar-study/')) go('grammar-today');
      else home();
    }
    return { render: route, flush };
  }
  root.GrammarUI = { create };
})(window);
