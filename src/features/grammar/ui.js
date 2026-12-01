/* UI adapter: shared shell/storage, grammar-specific content and assessment. */
(function (root) {
  'use strict';
  function create({
    read,
    save,
    go,
    notify,
    main,
    showDialog,
    closeDialog,
    exposeWords = () => {},
  }) {
    const L = root.GrammarLearning,
      S = root.GrammarScheduler,
      Q = root.GrammarSession,
      C = root.GrammarCatalog.validate(root.GrammarContent);
    const byId = new Map(C.lessons.map((l) => [l.id, l]));
    const esc = root.AppHtml.escape;
    const button = (text, action, id = '', kind = '') =>
      `<button type="button" data-g-action="${action}" data-id="${esc(id)}" class="${kind}">${text}</button>`;
    const g = () => read().grammar,
      item = (id) => g().items[id] || S.blank(),
      state = () => g().session;
    const mutate = (fn) => save((d) => fn(d.grammar)),
      track = () => g().track,
      lessons = () =>
        C.lessons.filter((l) => l.track === track()).sort((a, b) => a.order - b.order);
    const missing = (l) => l.prerequisites.filter((id) => !item(id).passedAt);
    const fmt = (t) =>
      t
        ? new Date(t).toLocaleString('th-TH', {
            month: 'short',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
          })
        : '—';
    const status = (i) =>
      S.continuous(i)
        ? 'ใช้ได้ต่อเนื่อง'
        : i.needsPractice
          ? 'ควรฝึกเพิ่ม'
          : i.passedAt
            ? 'ผ่านแบบทดสอบแล้ว'
            : i.learnedAt
              ? 'ฝึกจบ · พร้อมทดสอบ'
              : 'ยังไม่เริ่ม';
    let page = 'grammar-today',
      query = '',
      filter = 'all',
      guided = g().guided || null;
    const expose = (x, id) =>
      root.GrammarIntegration.recordExposure(x, { lessonId: id, at: Date.now(), source: 'lesson' });
    const guidedQuestions = (l) =>
      guided.questionIds
        ? guided.questionIds.map((id) => l.questions.find((q) => q.id === id)).filter(Boolean)
        : l.questions.filter((q) => q.pool === 'guided');
    const intro = (title, description = '') =>
      `<p class="eyebrow">KOREAN GRAMMAR</p><h1>${esc(title)}</h1><p class="muted g-description">${esc(description)}</p>`;
    const picker = () =>
      `<label class="field g-track">หลักสูตร<select id="grammar-track"><option value="topik1" ${track() === 'topik1' ? 'selected' : ''}>TOPIK I · ระดับสอบ 1–2</option><option value="topik2" ${track() === 'topik2' ? 'selected' : ''}>TOPIK II · ระดับสอบ 3–6</option></select></label>`;
    const sourceNotice = () =>
      track() === 'topik2'
        ? '<p class="notice">เก็บดัชนีต้นฉบับ TOPIK II ไว้แล้ว บทเรียนยังอยู่ระหว่างเตรียม จึงยังไม่มีรายการให้ทวนจากระดับนี้</p>'
        : '';
    function overview(id) {
      const l = byId.get(id);
      if (!l) throw Error('ไม่พบบทเรียน');
      go('grammar-lesson/' + id);
    }
    function leaveExisting(fn) {
      const s = state();
      if (s && s.phase === 'question') {
        showDialog(
          'มีรอบไวยากรณ์ที่ค้างไว้',
          `<p>กลับไปทำต่อ หรือเก็บการข้ามรอบเดิมก่อนเริ่มชุดใหม่</p><div class="actions">${button('กลับไปทำต่อ', 'resume', '', 'primary')}${button('ข้ามรอบเดิม', 'replace')}</div>`,
        );
        pending = fn;
      } else fn();
    }
    let pending = null;
    function start(id, mode) {
      const l = byId.get(id);
      if (!l) throw Error('ไม่พบบทเรียน');
      if (mode === 'checkpoint' && !l.learningPath?.selfContained && missing(l).length)
        throw Error('ผ่านบทพื้นฐานที่ระบุไว้ก่อนเริ่มแบบทดสอบ');
      leaveExisting(() => {
        mutate((x) => {
          x.session = Q.create(l, x.items[id], mode, Date.now());
        });
        closeDialog();
        go('grammar-study');
      });
    }

    const learning = (l) => L.progress(l, item(l.id));
    function nextAction(l) {
      const i = item(l.id),
        p = learning(l),
        s = state();
      if (s?.phase === 'question' && s.lessonId === l.id)
        return { label: 'ทำแบบทดสอบต่อ', action: 'resume' };
      if (S.ready(i, Date.now())) return { label: 'เริ่มทวน 4 ข้อ', action: 'review' };
      if (l.learningPath) {
        if (g().guided?.id === l.id && g().guided.contentVersion === l.fingerprint)
          return { label: 'ฝึกต่อจากที่ค้าง', action: 'resume-guided' };
        if (!p.readAt)
          return {
            label: p.startedAt
              ? 'เรียนต่อหน้า ' + (p.step + 1) + '/' + l.learningPath.steps.length
              : 'เริ่มเรียนทีละขั้น',
            action: 'learn',
          };
        if (!p.guidedAt) return { label: 'เริ่มฝึกพร้อมคำใบ้', action: 'guided' };
        if (!i.passedAt) return { label: 'ทำแบบทดสอบจบบท 10 ข้อ', action: 'checkpoint' };
        return { label: 'ฝึกเพิ่มเติม 4 ข้อ', action: 'practice' };
      }
      return {
        label:
          i.learnedAt && !i.passedAt && !missing(l).length
            ? 'ทำแบบทดสอบจบบท 10 ข้อ'
            : i.passedAt
              ? 'เปิดทบทวนบทเรียน'
              : i.lastExposure
                ? 'เรียนต่อ'
                : 'เริ่มเรียน',
        action: i.learnedAt && !i.passedAt && !missing(l).length ? 'checkpoint' : 'overview',
      };
    }
    function journey(l, active = '') {
      const p = learning(l),
        i = item(l.id),
        checks = l.learningPath
          ? [!!p.readAt, !!p.guidedAt, !!i.passedAt]
          : [!!i.learnedAt, !!i.learnedAt, !!i.passedAt];
      return (
        '<ol class="g-journey" aria-label="ขั้นตอนของบท">' +
        ['เรียน', 'ฝึก', 'ทดสอบ']
          .map(
            (label, n) =>
              '<li class="' +
              (checks[n] ? 'done' : active === String(n) ? 'current' : '') +
              '" ' +
              (active === String(n) ? 'aria-current="step"' : '') +
              '><span>' +
              (checks[n] ? '✓' : n + 1) +
              '</span>' +
              label +
              '</li>',
          )
          .join('') +
        '</ol>'
      );
    }
    function lessonRows(rows) {
      return rows
        .map((l) => {
          const i = item(l.id),
            st = L.status(l, i, Date.now()),
            next = nextAction(l),
            p = learning(l);
          return (
            '<li class="g-lesson panel" data-lesson="' +
            esc(l.id) +
            '"><div class="row between"><span class="g-state ' +
            st.key +
            '">' +
            esc(st.label) +
            '</span><span class="small muted">บท ' +
            l.order +
            '</span></div><h2 lang="ko">' +
            esc(l.form) +
            '</h2><p>' +
            esc(l.title) +
            '</p>' +
            (l.learningPath
              ? '<span class="small gold">เรียนทีละขั้น · ประมาณ ' +
                l.learningPath.minutes +
                ' นาที</span>'
              : '') +
            journey(l) +
            (i.passedAt && l.learningPath && !p.guidedAt
              ? '<p class="small muted">เก็บผลผ่านเดิมไว้แล้ว · มีเนื้อหาใหม่ให้ลองเรียน</p>'
              : '') +
            (i.dueAt ? '<p class="small muted">นัดทวน ' + fmt(i.dueAt) + '</p>' : '') +
            '<div class="g-card-actions">' +
            button(next.label, next.action, l.id, 'primary wide') +
            (next.action !== 'overview'
              ? button('ดูเส้นทางบทนี้', 'overview', l.id, 'quiet wide')
              : '') +
            '</div></li>'
          );
        })
        .join('');
    }
    function today() {
      const list = lessons(),
        due = list
          .filter((l) => S.ready(item(l.id), Date.now()))
          .sort((a, b) => item(a.id).dueAt - item(b.id).dueAt),
        waiting = list.filter(
          (l) =>
            item(l.id).dueAt && item(l.id).dueAt <= Date.now() && !S.ready(item(l.id), Date.now()),
        ),
        s = state();
      const course = list.filter((l) => l.learningPath),
        passed = list.filter((l) => item(l.id).passedAt).length;
      const resumed =
        course.find((l) => g().guided?.id === l.id) ||
        course
          .filter((l) => learning(l).startedAt && (!learning(l).guidedAt || !item(l.id).passedAt))
          .sort((a, b) => (item(b.id).lastExposure || 0) - (item(a.id).lastExposure || 0))[0];
      const next =
          resumed ||
          course.find((l) => !item(l.id).passedAt) ||
          course.find((l) => !learning(l).guidedAt) ||
          list.find((l) => !item(l.id).passedAt && !missing(l).length),
        action = next && nextAction(next);
      const suggested = [
        ...(next ? [next] : []),
        ...course.filter((l) => l.id !== next?.id && !item(l.id).passedAt),
      ].slice(0, 3);
      main.innerHTML =
        intro('ต่อคำให้เป็นประโยค', 'เลือกบท → เรียนทีละขั้น → ฝึก → ทดสอบ → กลับมาทวน') +
        picker() +
        sourceNotice() +
        '<div class="g-overview-counts"><span>ผ่านแบบทดสอบ <strong>' +
        passed +
        '/' +
        list.length +
        '</strong></span><span>พร้อมทวน <strong>' +
        due.length +
        '</strong></span></div>' +
        (s?.phase === 'question'
          ? '<section class="hero"><p class="eyebrow">ทำต่อจากที่ค้าง</p><h2>' +
            esc(byId.get(s.lessonId)?.title || s.lessonId) +
            '</h2><p>ตอบแล้ว ' +
            s.cursor +
            '/' +
            s.questions.length +
            ' ข้อ · คำตอบเดิมยังอยู่</p>' +
            button('ทำแบบทดสอบต่อ', 'resume', '', 'primary wide') +
            '</section>'
          : due.length
            ? '<section class="hero"><p class="eyebrow">ถึงเวลาทวน</p><h2>' +
              esc(due[0].title) +
              '</h2><p>4 ข้อ · เข้าทวนได้ทันที ไม่ต้องเปิดบทเรียนก่อน</p>' +
              button('เริ่มทวน 4 ข้อ', 'review', due[0].id, 'primary wide') +
              '</section>'
            : next
              ? '<section class="hero"><p class="eyebrow">ขั้นถัดไปของคุณ</p><h2>' +
                esc(next.title) +
                '</h2><p>' +
                esc(L.status(next, item(next.id), Date.now()).label) +
                '</p>' +
                button(action.label, action.action, next.id, 'primary wide') +
                '</section>'
              : '<section class="panel section-title"><h2>ผ่านบทที่พร้อมเรียนแล้ว</h2><p>กลับมาทวนตามวันนัด หรือเลือกบทเพื่อฝึกเพิ่มเติม</p></section>') +
        (waiting.length
          ? '<p class="notice">' +
            waiting.length +
            ' บทถึงวันนัด แต่เพิ่งเห็นคำอธิบาย พร้อมประเมินเร็วสุด ' +
            fmt(Math.min(...waiting.map((l) => S.eligibleAt(item(l.id))))) +
            '</p>'
          : '') +
        (suggested.length
          ? '<h2 class="section-title">บทเรียนที่แนะนำต่อ</h2><p class="muted">หลักสูตร ' +
            course.length +
            ' บท · เรียนทีละขั้นและกลับมาต่อได้ ดูทุกบทได้ในคลังไวยากรณ์</p><ul class="list g-lessons section-title">' +
            lessonRows(suggested) +
            '</ul>'
          : '') +
        '<div class="grid section-title">' +
        button('ดูหลักสูตรทั้งหมด', 'library', '', 'shortcut') +
        button('ดูความก้าวหน้า', 'progress', '', 'shortcut') +
        '</div>';
    }
    function library() {
      main.innerHTML =
        intro('คลังไวยากรณ์', 'บทพร้อมเรียนและดัชนีต้นฉบับ แยกตามการใช้งาน') +
        picker() +
        `<div class="filterbar"><input id="grammar-search" type="search" value="${esc(query)}" placeholder="ค้นหารูปไวยากรณ์หรือคำอธิบายไทย" aria-label="ค้นหาไวยากรณ์"><select id="grammar-filter" aria-label="กรองสถานะ"><option value="all">ทุกบท</option><option value="new">ยังไม่เริ่ม</option><option value="learning">กำลังเรียน / ฝึก</option><option value="ready">พร้อมทดสอบ</option><option value="due">ถึงเวลาทวน</option><option value="passed">ผ่านพื้นฐานแล้ว</option><option value="needs">ควรทวนเพิ่ม</option></select></div><div id="grammar-list"></div>`;
      document.getElementById('grammar-filter').value = filter;
      libraryResults();
    }
    function libraryResults() {
      const search = query.trim().normalize('NFC').toLowerCase(),
        list = lessons()
          .filter((l) => `${l.form} ${l.title}`.normalize('NFC').toLowerCase().includes(search))
          .filter(
            (l) =>
              filter === 'all' ||
              (filter === 'new' && L.status(l, item(l.id), Date.now()).key === 'new') ||
              (filter === 'learning' &&
                ['learning', 'read'].includes(L.status(l, item(l.id), Date.now()).key)) ||
              (filter === 'ready' && L.status(l, item(l.id), Date.now()).key === 'ready') ||
              (filter === 'due' && S.ready(item(l.id), Date.now())) ||
              (filter === 'passed' && item(l.id).passedAt) ||
              (filter === 'needs' && item(l.id).needsPractice),
          );
      const src = C.sources.find((s) => s.id === (track() === 'topik1' ? 'topik-i' : 'topik-ii')),
        sourceRows = src.rows.filter((r) =>
          `${r.form} ${r.number}`.normalize('NFC').includes(search),
        );
      document.getElementById('grammar-list').innerHTML =
        sourceNotice() +
        `<p class="muted">พร้อมเรียน ${list.length} บท</p><ul class="list g-lessons section-title">${lessonRows(list)}</ul>${!list.length ? '<p class="empty muted">ไม่มีบทพร้อมเรียนที่ตรงตัวกรอง</p>' : ''}<details class="panel section-title"><summary>ดัชนีต้นฉบับ ${src.rows.length} รายการ</summary><p class="muted small">รายการต้นฉบับอาจมีรูปซ้ำหรือหลายความหมาย ยังไม่เท่ากับจำนวนบทที่พร้อมเรียน</p><ul class="list">${sourceRows.map((r) => `<li class="word-row"><div><strong lang="ko">${esc(r.form)}</strong><p class="muted small">รายการ ${r.number} · หน้า ${r.page} · ${C.lessons.some((l) => l.sourceRefs.includes(r.id)) ? 'มีบทนำร่องอ้างอิงรายการนี้' : 'รอจัดทำบทเรียน'}</p></div></li>`).join('')}</ul></details>`;
    }
    function lesson(id) {
      const l = byId.get(id);
      if (!l) {
        main.innerHTML = intro('ไม่พบบทเรียน');
        return;
      }
      const i = item(id),
        prereqs = missing(l);
      if (l.learningPath) {
        courseOverview(l);
        return;
      }
      main.innerHTML =
        button('กลับหลักสูตร', 'library', '', 'quiet') +
        intro(l.title, l.scope) +
        `<section class="panel stack section-title"><div class="row between"><h2 lang="ko">${esc(l.form)}</h2><span class="badge accent">${esc(status(i))}</span></div>${l.rules.map((r) => `<p>${esc(r)}</p>`).join('')}${l.examples.map((e) => `<div class="g-example"><p class="g-korean" lang="ko">${esc(e.ko)}</p><p class="muted">${esc(e.th)}</p></div>`).join('')}</section>` +
        (prereqs.length
          ? `<section class="notice"><p>ก่อนทดสอบบทนี้ ให้ผ่านพื้นฐาน:</p>${prereqs.map((id) => button(esc(byId.get(id).title), 'overview', id, 'quiet')).join('')}</section>`
          : '') +
        `<div class="stack section-title">${button('ฝึกพร้อมคำอธิบาย', 'guided', id, 'primary')}${!prereqs.length ? button('ทำแบบทดสอบจบบท 10 ข้อ', 'checkpoint', id) : ''}${button('ฝึกเพิ่มเติม 4 ข้อ', 'practice', id, 'quiet')}</div><p class="muted small section-title">แบบทดสอบจบบทต้องได้อย่างน้อยด้านละ 4/5 · การเปิดคำอธิบายบันทึกเป็นการทบทวนครั้งล่าสุด</p>`;
    }

    function courseOverview(l) {
      const i = item(l.id),
        p = learning(l),
        next = nextAction(l),
        st = L.status(l, i, Date.now());
      main.innerHTML =
        button('กลับหลักสูตร', 'library', '', 'quiet') +
        intro(l.title, l.learningPath.goal) +
        '<section class="panel stack section-title"><span class="g-state ' +
        st.key +
        '">' +
        esc(st.label) +
        '</span>' +
        journey(l) +
        (i.passedAt
          ? '<p class="small muted">ผ่านแบบทดสอบแล้ว · นัดทวน ' +
            fmt(i.dueAt) +
            (p.guidedAt ? '' : ' · เนื้อหาใหม่ยังเรียนไม่ครบ') +
            '</p>'
          : '') +
        '<p>เรียน ' +
        l.learningPath.steps.length +
        ' หน้าสั้น ๆ · ฝึก ' +
        l.questions.filter((q) => q.pool === 'guided').length +
        ' ข้อ · ทดสอบ 10 ข้อ</p>' +
        button(next.label, next.action, l.id, 'primary wide') +
        '<p class="small muted">' +
        (l.learningPath.selfContained ? 'มีพื้นฐานที่ต้องใช้ในบทนี้ เริ่มอ่านได้เลย' : '') +
        ' · อ่านหรือฝึกจบยังไม่เท่ากับผ่านแบบทดสอบ</p></section>' +
        '<h2 class="section-title">คุณจะเรียนอะไรบ้าง</h2><ol class="g-outline">' +
        l.learningPath.steps
          .map(
            (step, n) =>
              '<li><span class="' +
              (p.readSteps.includes(step.id) ? 'success' : 'muted') +
              '">' +
              (p.readSteps.includes(step.id) ? '✓' : n + 1) +
              '</span><div><strong>' +
              esc(step.title) +
              '</strong><small>' +
              (p.readSteps.includes(step.id)
                ? 'อ่านจบแล้ว'
                : p.startedAt && p.step === n
                  ? 'ค้างอยู่หน้านี้'
                  : 'ยังไม่ได้อ่าน') +
              '</small></div></li>',
          )
          .join('') +
        '</ol>' +
        '<details class="panel section-title"><summary>ทบทวนหรือฝึกแบบอื่น</summary><div class="stack">' +
        button('เปิดอ่านบทเรียน', 'learn', l.id, 'quiet') +
        button('ฝึกพร้อมคำอธิบายอีกครั้ง', 'guided', l.id, 'quiet') +
        button('ฝึกเพิ่มเติม 4 ข้อ · ไม่เปลี่ยน SRS', 'practice', l.id, 'quiet') +
        '</div></details>' +
        '<details class="panel section-title"><summary>ขอบเขตและแหล่งตรวจเนื้อหา</summary><p>' +
        esc(l.scope) +
        '</p><p class="small muted">ตัวอย่างและคำอธิบายไทยเรียบเรียงสำหรับบทเรียนนี้ ไม่ใช่คำแปลตรงจากแหล่งอ้างอิง</p>' +
        l.learningPath.references
          .map(
            (r) =>
              '<p><a class="g-source" href="' +
              esc(r.url) +
              '" target="_blank" rel="noopener noreferrer">' +
              esc(r.title) +
              '</a></p>',
          )
          .join('') +
        '</details>';
    }
    function learningView(id) {
      const l = byId.get(id);
      if (!l?.learningPath) {
        go('grammar-library');
        return;
      }
      mutate((x) => {
        L.begin(x, l, Date.now());
        expose(x, id);
      });
      const p = learning(l),
        steps = l.learningPath.steps,
        step = steps[Math.min(p.step, steps.length - 1)];
      const highlight = (e) => {
        const at = e.ko.indexOf(e.focus);
        return (
          esc(e.ko.slice(0, at)) +
          '<mark>' +
          esc(e.focus) +
          '</mark>' +
          esc(e.ko.slice(at + e.focus.length))
        );
      };
      main.innerHTML =
        '<div class="study-head"><div><p class="eyebrow">เรียนทีละขั้น</p><p class="small">' +
        esc(l.form) +
        ' · หน้า ' +
        (p.step + 1) +
        '/' +
        steps.length +
        '</p></div>' +
        button('พัก / กลับเส้นทาง', 'overview', id, 'quiet') +
        '</div>' +
        journey(l, '0') +
        '<section class="g-reading panel stack"><h1>' +
        esc(step.title) +
        '</h1>' +
        step.body.map((t) => '<p>' + esc(t) + '</p>').join('') +
        (step.table
          ? '<div class="g-table-wrap"><table class="g-table"><thead><tr>' +
            step.table.headers.map((h) => '<th scope="col">' + esc(h) + '</th>').join('') +
            '</tr></thead><tbody>' +
            step.table.rows
              .map((row) => '<tr>' + row.map((v) => '<td>' + esc(v) + '</td>').join('') + '</tr>')
              .join('') +
            '</tbody></table></div>'
          : '') +
        (step.examples || [])
          .map(
            (e, n) =>
              '<section class="g-example"><p class="g-korean" lang="ko">' +
              highlight(e) +
              '</p><p>' +
              esc(e.th) +
              '</p>' +
              (e.parts?.length
                ? '<dl class="g-parts">' +
                  e.parts
                    .map(
                      (part) =>
                        '<div><dt lang="ko">' +
                        esc(part.ko) +
                        '</dt><dd>' +
                        esc(part.th) +
                        '</dd></div>',
                    )
                    .join('') +
                  '</dl>'
                : '') +
              button('ฟังประโยค', 'read-example', id + '|' + p.step + '|' + n, 'quiet') +
              '</section>',
          )
          .join('') +
        (step.thaiNote
          ? '<aside class="g-thai-note"><strong>สำหรับคนไทย</strong><p>' +
            esc(step.thaiNote) +
            '</p></aside>'
          : '') +
        (step.mistakes || [])
          .map(
            (m) =>
              '<aside class="g-mistake"><p><span class="error">ไม่ใช้ในโจทย์นี้:</span> <span lang="ko">' +
              esc(m.wrong) +
              '</span></p><p><span class="success">ใช้:</span> <span lang="ko">' +
              esc(m.right) +
              '</span></p><p>' +
              esc(m.why) +
              '</p></aside>',
          )
          .join('') +
        '</section><p id="g-audio-status" class="small muted" role="status"></p><div class="g-reading-nav">' +
        (p.step
          ? button('หน้าก่อน', 'learn-back', id, 'quiet')
          : '<button type="button" disabled>หน้าก่อน</button>') +
        button(
          p.step === steps.length - 1 ? 'อ่านจบ ไปฝึก' : 'เข้าใจแล้ว หน้าถัดไป',
          'learn-next',
          id,
          'primary',
        ) +
        '</div>';
    }
    function beginGuided(id, repairIds = null) {
      const l = byId.get(id);
      if (!l) return;
      const qs = repairIds
        ? repairIds.map((id) => l.questions.find((q) => q.id === id)).filter(Boolean)
        : l.questions.filter((q) => q.pool === 'guided');
      if (!qs.length) {
        notify('ไม่พบโจทย์ฝึกในเนื้อหาปัจจุบัน');
        return;
      }
      guided = {
        id,
        cursor: 0,
        answer: '',
        feedback: false,
        repair: !!repairIds,
        questionIds: qs.map((q) => q.id),
        contentVersion: l.fingerprint,
        choiceOrder: Object.fromEntries(
          qs
            .filter((q) => q.type === 'choice')
            .map((q) => [q.id, root.FiveStageSession.shuffle(q.choices)]),
        ),
      };
      mutate((x) => {
        expose(x, id);
        if (l.learningPath) L.begin(x, l, Date.now());
        x.guided = guided;
      });
      closeDialog();
      go('grammar-guided');
    }
    function feedbackText(q, answer) {
      const mistake = Object.entries(q.knownMistakes || {}).find(
        ([wrong]) => Q.normalize(wrong) === Q.normalize(answer),
      );
      return (
        (mistake ? '<p class="g-targeted-feedback">' + esc(mistake[1]) + '</p>' : '') +
        '<p>' +
        esc(q.explanation) +
        '</p>' +
        (q.choiceExplanations
          ? '<details><summary>ทำไมตัวเลือกอื่นไม่เหมาะ</summary>' +
            q.choices
              .map(
                (c) =>
                  '<p><strong>' + esc(c) + '</strong> — ' + esc(q.choiceExplanations[c]) + '</p>',
              )
              .join('') +
            '</details>'
          : '')
      );
    }

    function guidedView() {
      const l = byId.get(guided.id);
      if (!l) {
        guided = null;
        go('grammar-today');
        return;
      }
      if (
        (l.learningPath && !guided.contentVersion) ||
        (guided.contentVersion && guided.contentVersion !== l.fingerprint)
      ) {
        mutate((x) => (x.guided = null));
        guided = null;
        notify('บทเรียนปรับปรุงแล้ว เริ่มชุดฝึกใหม่ได้จากเส้นทางบท');
        go('grammar-lesson/' + l.id);
        return;
      }
      const repair = guided.repair ?? !!guided.questionIds,
        qs = guidedQuestions(l),
        q = qs[guided.cursor];
      if (!q) {
        mutate((x) => {
          expose(x, l.id);
          if (!repair) {
            x.items[l.id].learnedAt ??= Date.now();
            if (l.learningPath) {
              const p = L.begin(x, l, Date.now());
              p.guidedAt = Date.now();
            }
          }
          x.guided = null;
        });
        guided = null;
        go('grammar-lesson/' + l.id);
        notify(repair ? 'ฝึกจุดที่ติดขัดแล้ว เลือกขั้นต่อไปได้' : 'ฝึกครบแล้ว พร้อมทดสอบจบบท');
        return;
      }
      mutate((x) => expose(x, l.id));
      const shown = { ...q, choices: guided.choiceOrder?.[q.id] || q.choices };
      main.innerHTML =
        '<div class="study-head"><div><p class="eyebrow">' +
        (repair ? 'ฝึกจุดที่ติดขัด' : 'ฝึกพร้อมคำอธิบาย') +
        '</p><p class="small">' +
        esc(l.form) +
        ' · ข้อ ' +
        (guided.cursor + 1) +
        '/' +
        qs.length +
        '</p></div>' +
        button('พัก / กลับเส้นทาง', 'overview', l.id, 'quiet') +
        '</div>' +
        journey(l, '1') +
        question(shown, 'guided-answer', guided.answer || '', guided.feedback) +
        (guided.feedback
          ? '<section class="feedback" role="status"><h2>' +
            (guided.correct ? 'ถูกต้อง' : 'มาดูวิธีคิดกัน') +
            '</h2><p lang="ko">' +
            esc(q.accepted[0]) +
            '</p>' +
            feedbackText(q, guided.answer) +
            button(
              guided.cursor === qs.length - 1 ? 'ฝึกจบ ดูขั้นถัดไป' : 'ฝึกข้อต่อไป',
              'guided-next',
              '',
              'primary wide',
            ) +
            '</section>'
          : '');
    }
    function question(q, formId, value, answered = false) {
      const guidedMode = formId === 'guided-answer';
      return (
        '<section class="panel stack section-title"><p>' +
        esc(q.prompt) +
        '</p><p class="g-korean" lang="ko">' +
        esc(q.sentence) +
        '</p></section><form id="' +
        formId +
        '" class="answer-form">' +
        (q.type === 'type'
          ? '<label for="g-answer">' +
            (q.objective === 'sentence' || (q.objective === 'repair' && q.accepted[0].includes(' '))
              ? 'พิมพ์ประโยคตามโจทย์'
              : 'พิมพ์เฉพาะคำตอบ') +
            '</label><input id="g-answer" value="' +
            esc(value) +
            '" lang="ko" autocomplete="off" autocorrect="off" autocapitalize="none" spellcheck="false" enterkeyhint="done" ' +
            (answered ? 'disabled' : '') +
            '>'
          : '<fieldset class="g-options" ' +
            (answered ? 'disabled' : '') +
            '><legend>เลือกคำตอบ</legend>' +
            q.choices
              .map(
                (a) =>
                  '<label class="check"><input type="radio" name="grammar-choice" value="' +
                  esc(a) +
                  '" ' +
                  (value === a ? 'checked' : '') +
                  '><span>' +
                  esc(a) +
                  '</span></label>',
              )
              .join('') +
            '</fieldset>') +
        (answered
          ? ''
          : '<button class="primary" type="submit">' +
            (guidedMode ? 'ตรวจคำตอบ' : 'บันทึกคำตอบ ไปข้อถัดไป') +
            '</button>') +
        '</form>' +
        (guidedMode && !answered && q.wordBank
          ? '<div class="g-word-bank" aria-label="แตะคำตามลำดับ">' +
            q.wordBank
              .map((word, n) => button(esc(word), 'word-token', String(n), 'quiet'))
              .join('') +
            button('ล้างคำตอบ', 'clear-guided', '', 'quiet') +
            '</div>'
          : '') +
        (guidedMode && !answered && q.hint
          ? '<details class="panel section-title"><summary>ขอคำใบ้</summary><p>' +
            esc(q.hint) +
            '</p></details>'
          : '') +
        (q.glossary.length
          ? '<details class="panel section-title g-glossary"><summary>ดูความหมายคำศัพท์</summary>' +
            q.glossary
              .map((w) => '<p><span lang="ko">' + esc(w.ko) + '</span> · ' + esc(w.th) + '</p>')
              .join('') +
            '</details>'
          : '')
      );
    }
    function study() {
      const s = state();
      if (!s) {
        go('grammar-today');
        return;
      }
      const l = byId.get(s.lessonId);
      if (s.phase === 'question' && (!l || l.fingerprint !== s.contentVersion)) {
        mutate((x) => Q.invalidate(x, Date.now()));
      }
      if (state().phase === 'result') {
        result();
        return;
      }
      const q = s.questions[s.cursor],
        mode = { checkpoint: 'แบบทดสอบจบบท', review: 'ทวนตามกำหนด', practice: 'ฝึกเพิ่มเติม' }[s.mode];
      main.innerHTML =
        `<div class="study-head"><div><p class="eyebrow">${mode}</p><p>ข้อ ${s.cursor + 1} / ${s.questions.length}</p></div>${button('พัก', 'pause', '', 'quiet')}</div><div class="study-progress" role="progressbar" aria-label="ข้อที่ทำแล้ว" aria-valuenow="${s.cursor}" aria-valuemin="0" aria-valuemax="${s.questions.length}"><span style="width:${(s.cursor / s.questions.length) * 100}%"></span></div><h1>${q.skill === 'use' ? 'สร้างรูปและนำไปใช้' : 'เข้าใจและเลือกใช้'}</h1>${journey(l, '2')}<p class="muted small">${s.mode === 'practice' ? 'ฝึกได้เต็มที่ ไม่เปลี่ยนช่วงทวน' : 'เฉลยหลังจบชุด · ใช้คำตอบแรกประเมินผล'}</p>` +
        question(q, 'grammar-answer', s.draft) +
        `<div class="g-study-actions">${button('ยังนึกไม่ออก', 'unknown', '', 'quiet')}${button('ตัวเลือกของรอบนี้', 'study-options', '', 'quiet')}</div>`;
    }
    function result() {
      const s = state(),
        r = s.result,
        i = item(s.lessonId),
        l = byId.get(s.lessonId),
        ok =
          r.status === 'completed' &&
          !r.tainted &&
          !r.assisted &&
          (r.mode === 'checkpoint'
            ? r.use >= 4 && r.understand >= 4
            : r.use === 2 && r.understand === 2);
      const remaining = l
        ? C.lessons
            .filter(
              (x) => x.track === l.track && x.learningPath && x.id !== l.id && !item(x.id).passedAt,
            )
            .sort((a, b) => a.order - b.order)
        : [];
      const nextLesson =
          l?.learningPath && i.passedAt
            ? remaining.find((x) => x.order > l.order) || remaining[0]
            : null,
        nextStep = nextLesson && nextAction(nextLesson);
      const reasons = {
        enrolled: 'เริ่มตารางทวนแล้ว',
        advanced: 'ผ่านทั้งสองด้าน ขยายช่วงทวนแล้ว',
        'short-gap': 'ตอบได้ครบ แต่ช่วงห่างจริงยังสั้น จึงนัดช่วงเดิมอีกครั้ง',
        repair: 'ลดช่วงทวนหนึ่งขั้น แล้วฝึกจุดที่ยังสับสน',
        relearn: 'กลับมาทวนอีกครั้งหลัง 1 วัน',
        'not-independent': 'บันทึกเป็นการฝึก เพราะยังไม่ครบเงื่อนไขการเว้นช่วง',
        practice: 'บันทึกการฝึกแล้ว',
        skipped: 'ข้ามรอบนี้ วันนัดเดิมยังอยู่',
        invalidated: 'ยกเลิกผลชุดนี้และคืนตารางก่อนประเมินแล้ว',
      };
      main.innerHTML =
        (l ? journey(l) : '') +
        intro(
          ['skipped', 'invalidated'].includes(r.status)
            ? 'เก็บรอบนี้ไว้ก่อน'
            : ok
              ? 'ทำได้แล้วในชุดนี้'
              : 'มาฝึกจุดที่ยังสับสน',
          l?.title || s.lessonId,
        ) +
        `<div class="grid section-title"><section class="panel"><p>เข้าใจและเลือกใช้</p><p class="number">${r.understand} / ${r.perSkill}</p></section><section class="panel"><p>สร้างรูปและนำไปใช้</p><p class="number">${r.use} / ${r.perSkill}</p></section></div><p class="notice">${esc(reasons[r.reason] || 'บันทึกผลแล้ว')}${r.tainted ? '<br>มีการเปิดคำอธิบายระหว่างรอบ จึงไม่นับเป็นการทำได้เอง' : ''}</p>${r.mode === 'checkpoint' && !r.enrolled && !i.passedAt ? '<p>เกณฑ์ผ่านพื้นฐาน: อย่างน้อย 4/5 ทั้งสองด้าน</p>' : ''}${i.dueAt ? `<p>นัดทวนครั้งถัดไป <strong>${fmt(i.dueAt)}</strong></p>` : ''}` +
        (!['skipped', 'invalidated'].includes(r.status)
          ? `<details class="section-title" data-grammar-exposure="${esc(s.lessonId)}" ${ok ? '' : 'open'}><summary>ดูคำตอบและจุดที่ควรฝึก</summary>${s.questions.map((q, n) => `<section class="panel stack g-answer-review"><p class="${s.answers[n]?.correct ? 'success' : 'muted'}">ข้อ ${n + 1} · ${s.answers[n]?.correct ? 'ถูกต้อง' : 'ฝึกเพิ่ม'}</p><p lang="ko">${esc(q.sentence)}</p><p>คุณตอบ: ${esc(s.answers[n]?.answer || 'ยังไม่ได้ตอบ')}</p><p>คำตอบ: <strong>${esc(q.accepted[0])}</strong></p>${feedbackText(q, s.answers[n]?.answer || '')}</section>`).join('')}</details>`
          : '') +
        `<div class="stack section-title">${ok ? (nextLesson ? button((nextLesson.order > l.order ? 'บทถัดไป: ' : 'บทที่ยังไม่ผ่าน: ') + esc(nextLesson.title) + ' · ' + esc(nextStep.label), nextStep.action, nextLesson.id, 'primary') : button('กลับหน้าวันนี้ · ดูขั้นถัดไป', 'today', '', 'primary')) : ''}${l && !ok && !['skipped', 'invalidated'].includes(r.status) ? button('ฝึกเฉพาะข้อที่ยังสับสน', 'repair', l.id, 'primary') : ''}${l ? button('ฝึกพร้อมคำอธิบาย', 'guided', l.id, 'quiet') : ''}${l && r.mode === 'checkpoint' && !i.passedAt ? button('ลองแบบทดสอบอีกชุด', 'checkpoint', l.id) : ''}${!ok ? button('กลับหน้าวันนี้', 'today') : ''}${r.status !== 'invalidated' ? button('แจ้งโจทย์มีปัญหา / ยกเลิกผลชุดนี้', 'report', '', 'quiet') : ''}</div>`;
    }
    function progress() {
      const list = lessons(),
        records = list.map((l) => item(l.id)),
        events = records.flatMap((i) => i.history).filter((e) => e.rated),
        passed = records.filter((i) => i.passedAt).length;
      main.innerHTML =
        intro('ใช้ได้มากขึ้น ทีละประโยค') +
        picker() +
        `<section class="panel section-title"><p>ผ่านพื้นฐาน</p><p class="number">${passed} / ${list.length}</p><p class="muted">ใช้ได้ต่อเนื่อง ${records.filter(S.continuous).length} เรื่อง</p></section><div class="grid section-title">${[
          'understand',
          'use',
        ]
          .map((skill) => {
            const right = events.reduce((n, e) => n + e[skill], 0);
            return `<section class="panel"><p>${skill === 'use' ? 'สร้างรูปและนำไปใช้' : 'เข้าใจและเลือกใช้'}</p><p class="number">${events.length ? Math.round((right / (events.length * 2)) * 100) + '%' : '—'}</p><p class="muted small">ถูก ${right} / ${events.length * 2} ข้อที่นัดทวน</p></section>`;
          })
          .join(
            '',
          )}</div><h2 class="section-title">ตารางทวน 7 วัน</h2><section class="panel">${Array.from(
          { length: 7 },
          (_, n) => {
            const day = root.FiveStageScheduler.addDays(Date.now(), n),
              count = records.filter(
                (i) => i.dueAt && root.FiveStageScheduler.date(i.dueAt) === day,
              ).length;
            return `<div class="row between"><span>${n === 0 ? 'วันนี้' : day}</span><span>${count} เรื่อง</span></div>`;
          },
        ).join(
          '',
        )}</section><ul class="list g-lessons section-title">${lessonRows(list.filter((l) => item(l.id).learning?.startedAt || item(l.id).learnedAt || item(l.id).passedAt || item(l.id).history.length))}</ul><details class="panel section-title"><summary>สถานะหมายถึงอะไร</summary><p>ผ่านพื้นฐาน: ผ่านแบบทดสอบจบบททั้งสองด้าน</p><p>ใช้ได้ต่อเนื่อง: ผ่านการทวนสองครั้งติดต่อกัน และครั้งล่าสุดเว้นจากเฉลยอย่างน้อย 7 วัน</p><p>ตัวเลขนี้วัดแบบฝึกเขียนและเข้าใจประโยค ยังไม่วัดการพูดสด</p><p>ช่วงทวน 1 / 3 / 7 / 14 / 30 วัน เป็นกติกาทดลองของ MVP</p></details>`;
    }
    const actions = {
      today: () => go('grammar-today'),
      library: () => go('grammar-library'),
      progress: () => go('grammar-progress'),
      overview: (b) => overview(b.dataset.id),
      checkpoint: (b) => start(b.dataset.id, 'checkpoint'),
      review: (b) => start(b.dataset.id, 'review'),
      practice: (b) => start(b.dataset.id, 'practice'),
      learn: (b) => go('grammar-learn/' + b.dataset.id),
      'learn-back': (b) => {
        const l = byId.get(b.dataset.id);
        mutate((x) => L.move(x, l, -1, Date.now()));
        go('grammar-learn/' + l.id);
      },
      'learn-next': (b) => {
        const l = byId.get(b.dataset.id),
          last = learning(l).step === l.learningPath.steps.length - 1;
        mutate((x) => L.move(x, l, 1, Date.now()));
        if (last) {
          if (learning(l).guidedAt) overview(l.id);
          else beginGuided(l.id);
        } else go('grammar-learn/' + l.id);
      },
      'resume-guided': () => {
        guided = g().guided;
        go('grammar-guided');
      },
      'read-example': (b) => {
        const [id, step, n] = b.dataset.id.split('|'),
          example = byId.get(id)?.learningPath.steps[Number(step)]?.examples?.[Number(n)];
        if (example)
          root.FiveStageAudio.play(
            [{ text: example.ko, lang: 'ko-KR' }],
            () => {},
            () => {
              const el = document.getElementById('g-audio-status');
              if (el) el.textContent = 'ยังเล่นเสียงไม่ได้ อ่านตัวอย่างต่อได้';
            },
          );
      },
      'word-token': (b) => {
        const q = guidedQuestions(byId.get(guided.id))[guided.cursor],
          word = q.wordBank?.[Number(b.dataset.id)];
        if (!word || guided.feedback) return;
        guided.answer = [guided.answer, word].filter(Boolean).join(' ');
        mutate((x) => (x.guided = guided));
        guidedView();
      },
      'clear-guided': () => {
        guided.answer = '';
        mutate((x) => (x.guided = guided));
        guidedView();
      },
      resume: () => {
        mutate((x) => (x.session.suspended = false));
        closeDialog();
        go('grammar-study');
      },
      replace: () => {
        mutate((x) => Q.finish(x, 'skipped', Date.now()));
        const fn = pending;
        pending = null;
        closeDialog();
        fn?.();
      },
      guided: (b) => beginGuided(b.dataset.id),
      repair: () => {
        const s = state();
        beginGuided(
          s.lessonId,
          s.questions.filter((q, n) => !s.answers[n]?.correct).map((q) => q.id),
        );
      },
      'guided-next': () => {
        guided.cursor++;
        guided.feedback = false;
        guided.answer = '';
        mutate((x) => (x.guided = guided));
        guidedView();
      },
      pause: () => {
        mutate((x) => (x.session.suspended = true));
        go('grammar-today');
      },
      'study-options': () =>
        showDialog(
          'ตัวเลือกของรอบนี้',
          `<p class="muted">การดูเฉลยระหว่างประเมินถือว่ายังตอบเองไม่ได้ ส่วนข้ามจะคงวันนัดเดิม</p><div class="stack section-title">${button('ดูเฉลยทั้งชุด', 'reveal')}${button('ข้ามรอบนี้', 'skip')}${button('แจ้งโจทย์มีปัญหา', 'report')}${button('กลับไปทำต่อ', 'close-options', '', 'primary')}</div>`,
        ),
      'close-options': closeDialog,
      unknown: () => {
        mutate((x) => Q.answer(x, 'ยังนึกไม่ออก', Date.now()));
        study();
      },
      reveal: () => {
        closeDialog();
        mutate((x) => {
          x.session.assisted = true;
          Q.finish(x, 'revealed', Date.now());
        });
        study();
      },
      skip: () => {
        closeDialog();
        mutate((x) => Q.finish(x, 'skipped', Date.now()));
        study();
      },
      report: () => {
        closeDialog();
        mutate((x) => Q.invalidate(x, Date.now()));
        study();
        notify('บันทึกรายงานไว้ในข้อมูลสำรอง และยกเลิกผลชุดนี้แล้ว');
      },
    };
    document.addEventListener('click', (e) => {
      const b = e.target.closest('[data-g-action]');
      if (!b || b.disabled) return;
      try {
        actions[b.dataset.gAction]?.(b);
      } catch (error) {
        notify(error.message);
      }
    });
    document.addEventListener('submit', (e) => {
      if (!['grammar-answer', 'guided-answer'].includes(e.target.id)) return;
      e.preventDefault();
      try {
        const value =
          e.target.querySelector('#g-answer')?.value ??
          e.target.querySelector('[name=grammar-choice]:checked')?.value ??
          '';
        if (!value.trim()) throw Error('เลือกหรือพิมพ์คำตอบก่อน');
        if (e.target.id === 'guided-answer' && guided?.feedback) return;
        if (e.target.id === 'grammar-answer') {
          mutate((x) => Q.answer(x, value, Date.now()));
          study();
        } else {
          const q = guidedQuestions(byId.get(guided.id))[guided.cursor];
          guided.answer = value;
          guided.correct = Q.check(q, value);
          guided.feedback = true;
          mutate((x) => {
            expose(x, guided.id);
            x.guided = guided;
          });
          guidedView();
        }
      } catch (error) {
        notify(error.message);
      }
    });
    document.addEventListener('input', (e) => {
      try {
        if (e.target.id === 'g-answer' && e.target.form?.id === 'grammar-answer')
          mutate((x) => (x.session.draft = e.target.value));
        if (e.target.id === 'g-answer' && e.target.form?.id === 'guided-answer') {
          guided.answer = e.target.value;
          mutate((x) => (x.guided = guided));
        }
        if (e.target.id === 'grammar-search') {
          query = e.target.value;
          libraryResults();
        }
      } catch (error) {
        notify(error.message);
      }
    });
    document.addEventListener('change', (e) => {
      try {
        if (e.target.name === 'grammar-choice' && e.target.form?.id === 'guided-answer') {
          guided.answer = e.target.value;
          mutate((x) => (x.guided = guided));
        }
        if (e.target.name === 'grammar-choice' && e.target.form?.id === 'grammar-answer')
          mutate((x) => (x.session.draft = e.target.value));
        if (e.target.id === 'grammar-track') {
          mutate((x) => (x.track = e.target.value));
          render(page);
        }
        if (e.target.id === 'grammar-filter') {
          filter = e.target.value;
          libraryResults();
        }
      } catch (error) {
        notify(error.message);
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.target.id === 'g-answer' && e.key === 'Enter' && (e.isComposing || e.keyCode === 229))
        e.preventDefault();
    });
    document.addEventListener(
      'toggle',
      (e) => {
        if (!e.target.open || !main.contains(e.target)) return;
        try {
          const id = e.target.dataset.grammarExposure;
          if (id) mutate((x) => expose(x, id));
          if (e.target.classList.contains('g-glossary')) {
            const s = state(),
              q =
                page === 'grammar-guided' && guided
                  ? guidedQuestions(byId.get(guided.id))[guided.cursor]
                  : s?.questions[s.cursor];
            if (q) exposeWords(q.glossary.map((w) => w.ko));
          }
        } catch (error) {
          notify(error.message);
        }
      },
      true,
    );
    function render(target) {
      page = target;
      if (target === 'grammar-study') study();
      else if (target === 'grammar-guided') {
        guided = g().guided;
        if (guided) {
          guidedView();
        } else go('grammar-today');
      } else if (target.startsWith('grammar-learn/')) learningView(target.slice(14));
      else if (target.startsWith('grammar-lesson/')) {
        const id = target.slice(15);
        if (byId.has(id) && !byId.get(id).learningPath) mutate((x) => expose(x, id));
        lesson(id);
      } else if (target === 'grammar-library') library();
      else if (target === 'grammar-progress') progress();
      else today();
    }
    return { render };
  }
  root.GrammarUI = Object.freeze({ create });
})(typeof window !== 'undefined' ? window : globalThis);
