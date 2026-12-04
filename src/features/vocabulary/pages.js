/* Vocabulary presentation. State mutations stay in the application workflows. */
(function (root) {
  'use strict';
  const { button, heading, labels, scoreExplanation, scopeLabel, sessionLabel } =
    root.VocabularyViewHelpers;
  const esc = root.AppHtml.escape;

  function create({ read, main, allCards, levelCards, words, due, ready, item, today, go }) {
    const S = root.FiveStageScheduler;
    const T = root.PersonalTeacher;
    function teacherCard(summary = false) {
      const d = read(),
        p = T.plan(allCards(), d),
        cfg = T.settings(d);
      const n = p.newWanted,
        reviews = p.cards.length;
      const text = {
        resume: ['มาเรียนต่อจากครั้งก่อนกัน', 'คำตอบและลำดับเดิมยังอยู่ครบ ไม่ต้องเริ่มใหม่', 'เรียนต่อ'],
        due: [
          `มี ${p.due} คำพร้อมทวนแล้ว`,
          `เริ่มจากคำที่ถึงกำหนดก่อน รอบนี้จัดให้ ${reviews} คำ`,
          'เริ่มทวนด้วยกัน',
        ],
        mixed: [
          'ทวนอีกนิด แล้วรู้จักคำใหม่',
          `ทวน ${reviews} คำ แล้วต่อด้วยคำใหม่ ${n} คำในรอบเดียว`,
          'เริ่มชุดวันนี้',
        ],
        new: [
          'มารู้จักคำใหม่กัน',
          `รอบนี้เรียนคำใหม่ได้ ${n} คำ เลือกภาษาและระดับก่อนเริ่ม${p.due ? ` · ยังมีคำพร้อมทวนอีก ${p.due} คำ` : ''}`,
          'เลือกคำใหม่และเริ่มเรียน',
        ],
        waiting: [
          'ให้คำเหล่านี้ได้เว้นระยะอีกนิด',
          `มี ${p.waiting} คำถึงวันทวน แต่ยังรอเว้นระยะหรือประเมินแล้ววันนี้`,
          'พักไว้ก่อน',
        ],
        done: [
          'วันนี้พักได้เลย',
          p.newToday
            ? `วันนี้เริ่มคำใหม่แล้ว ${p.newToday} คำ ไม่มีคำพร้อมทวนในขอบเขตนี้ตอนนี้`
            : 'ยังไม่มีชุดที่ครูแนะนำตอนนี้ เลือกเรียนเองได้ตามต้องการ',
          'เสร็จสำหรับวันนี้',
        ],
        rest: [
          'พักแล้วกลับมาต่อได้เสมอ',
          p.due
            ? `ยังมี ${p.due} คำพร้อมทวนในขอบเขตนี้ เก็บไว้เรียนต่อเมื่อพร้อม`
            : 'วันนี้พอแค่นี้ได้ กลับมาครั้งหน้าเราจะดูให้ว่าควรเรียนอะไรต่อ',
          'ดูคำแนะนำอีกครั้ง',
        ],
      }[p.kind];
      const scope = p.kind === 'resume' ? sessionLabel(d.session) : scopeLabel(p.scope);
      const action =
        p.kind === 'resume'
          ? 'resume'
          : p.kind === 'rest'
            ? 'teacher-again'
            : p.cards.length || p.newWanted
              ? 'teacher-start'
              : 'teacher-rest';
      const note =
        p.burden >= d.settings.warning
          ? `พรุ่งนี้มีนัดทวน ${p.burden} คำ · ยังเรียนใหม่ได้ และลดจำนวนก่อนเริ่มได้`
          : `วันนี้เริ่มคำใหม่แล้ว ${p.newToday}/${cfg.newGoal} คำตามเป้าหมาย · เรียนเกินได้`;
      if (summary) {
        const hasRound = p.cards.length || p.newWanted;
        const next = hasRound
          ? `${reviews ? `ทวน ${reviews} คำ` : ''}${reviews && n ? ' + ' : ''}${n ? `คำใหม่สูงสุด ${n} คำ` : ''}`
          : `พรุ่งนี้มีนัดทวน ${p.burden} คำ`;
        const primaryLabel = hasRound
          ? p.kind === 'new'
            ? 'เรียนคำใหม่ต่อ'
            : 'เริ่มรอบถัดไป'
          : p.kind === 'rest'
            ? text[2]
            : 'จบวันนี้';
        const secondary =
          p.due && p.kind !== 'due'
            ? button('ทวนอย่างเดียว', 'teacher-review-only', '', 'quiet')
            : !hasRound
              ? button('เรียนคำใหม่เพิ่ม', 'teacher-more', '', 'quiet')
              : '';
        return `<section class="teacher-card summary-teacher" data-teacher-kind="${p.kind}"><p class="teacher-kicker">✦ The Personal Teacher</p><p class="small muted">แนะนำถัดไป</p><h2>${esc(text[0])}</h2><p class="teacher-reason">${esc(text[1])}</p><div class="summary-next"><p class="small muted">${hasRound ? 'รอบถัดไป' : 'นัดทวนถัดไป'}</p><p>${esc(next)}</p><p class="small muted">${esc(scope)}${n ? ' · เลือกภาษาและระดับของคำใหม่ก่อนเริ่มได้' : ''}</p></div><p class="small muted teacher-note">${esc(note)}</p>${button(primaryLabel, action, '', 'primary wide')}</section><div class="summary-secondary">${secondary}${hasRound || p.kind === 'rest' ? button('พักก่อน', 'teacher-rest', '', 'quiet') : ''}</div>`;
      }
      return `<section class="teacher-card" data-teacher-kind="${p.kind}"><p class="teacher-kicker">แนะนำสำหรับคุณตอนนี้</p><h2>${esc(text[0])}</h2><p class="teacher-reason">${esc(text[1])}</p><div class="row teacher-tags"><span class="badge">${esc(scope)}</span>${p.cards.length || p.newWanted ? `<span class="badge">${reviews ? `ทวน ${reviews} คำ` : ''}${reviews && n ? ' · ' : ''}${n ? `ใหม่ ${n} คำ` : ''}</span>` : ''}</div>${button(esc(text[2]), action, '', 'primary wide')}${p.kind === 'new' && p.due ? button('ทวนต่อก่อน', 'teacher-review-only', '', 'quiet wide') : ''}${!p.cards.length && !p.newWanted && p.kind !== 'resume' ? button('เรียนคำใหม่เพิ่ม', 'teacher-more', '', 'quiet wide') : ''}<p class="small muted teacher-note">${esc(note)}</p></section>${p.cards.length || p.newWanted ? `<p class="teacher-next"><span>หลังจากรอบนี้</span>ตรวจคำที่เหลือและภาระทวนให้อีกครั้ง ก่อนแนะนำก้าวถัดไป</p>` : ''}`;
    }
    function reviewLevels() {
      const groups = Object.entries(labels).map(([level, label]) => {
        const cards = allCards().filter((c) => c.levelId === level);
        const readyCards = cards.filter(ready);
        const dates = (c) => {
          const i = item(c.id);
          return [i.box > 0 && i.nextReview, c.exercise.status === 'ready' && i.contextDue]
            .filter(Boolean)
            .sort();
        };
        const upcoming = cards
          .flatMap(dates)
          .filter((d) => d > today())
          .sort()[0];
        return {
          level,
          label,
          count: readyCards.length,
          waiting: cards.filter((c) => due(c) && !ready(c)).length,
          overdue: readyCards.filter((c) => dates(c).some((d) => d < today())).length,
          oldest: readyCards.flatMap(dates).sort()[0] || '',
          upcoming,
          scheduled: cards.some((c) => dates(c).length),
          learned: cards.some((c) => T.started(item(c.id))),
        };
      });
      return groups.sort(
        (a, b) =>
          Number(b.count > 0) - Number(a.count > 0) ||
          (a.count && b.count ? a.oldest.localeCompare(b.oldest) : 0),
      );
    }
    function levelRow(g) {
      const status = g.count
        ? `${g.count} คำพร้อมทวน`
        : g.waiting
          ? 'รอเว้นระยะก่อนทวน'
          : g.upcoming
            ? `รอบถัดไป ${g.upcoming === S.addDays(Date.now(), 1) ? 'พรุ่งนี้' : g.upcoming}`
            : g.scheduled
              ? 'ประเมินวันนี้แล้ว'
              : 'ยังไม่มีนัดทวน';
      return `<div class="home-level-row" data-review-level="${g.level}"><div class="grow"><h3>${esc(g.label)}</h3><p>${esc(status)}</p>${g.overdue ? `<p class="small muted">ในนี้เลยกำหนด ${g.overdue} คำ</p>` : ''}${g.waiting ? `<p class="small muted">รอเว้นระยะอีก ${g.waiting} คำ</p>` : ''}</div>${g.count ? button('ทวนชุดนี้', 'review-level', `data-level="${g.level}" aria-label="ทวน ${esc(g.label)} ${g.count} คำ"`, 'primary') : ''}</div>`;
    }
    function renderToday() {
      const data = read();
      const groups = reviewLevels(),
        available = groups.filter((g) => g.count),
        later = groups.filter((g) => !g.count && (g.learned || g.waiting || g.scheduled)),
        total = groups.reduce((n, g) => n + g.count, 0),
        waiting = groups.reduce((n, g) => n + g.waiting, 0);
      main.innerHTML =
        '<div class="learning-trail teacher-home">' +
        heading('ก้าวเล็ก ๆ ของวันนี้', 'The Personal teacher', 'ค่อย ๆ เรียนไปด้วยกัน ทีละก้าว') +
        teacherCard() +
        `<details class="teacher-manual"><summary>เลือกเรียนเอง</summary><div class="grid section-title">${button('ทวนรวมทุกระดับ', 'setup', 'data-mode="due" data-scope="all"', 'shortcut')}${button('เรียนคำใหม่รวมทุกระดับ', 'setup', 'data-mode="new" data-scope="all"', 'shortcut')}</div><p class="small muted section-title">ทุกระดับมี <span data-review-total>${total}</span> คำพร้อมทวน · เลือกทวนแยกระดับด้านล่างได้</p>
        ${available.length ? `<section class="trail-stops" aria-label="ระดับที่มีคำพร้อมทวน"><p class="small muted trail-hint">เลือกชุดไหนก่อนก็ได้ · ไม่ต้องปลดล็อก</p><ol>${available.map((g, index) => `<li data-review-level="${g.level}"><span class="trail-node" aria-hidden="true">${index + 1}</span>${button(`<span class="trail-stop-label">${index === 0 ? 'เริ่มตรงนี้' : 'จุดแวะถัดไป'}</span><span class="trail-stop-title"><strong>${esc(g.label)}</strong><span class="trail-pill">${g.count} คำ <span aria-hidden="true">→</span></span></span><span class="small muted">พร้อมทวน${g.overdue ? ` · ในนี้เลยกำหนด ${g.overdue} คำ` : ''}</span>${g.waiting ? `<span class="small muted">รอเว้นระยะอีก ${g.waiting} คำ</span>` : ''}`, 'review-level', `data-level="${g.level}" aria-label="ทวน ${esc(g.label)} ${g.count} คำ"`, `trail-stop${index === 0 ? ' trail-first' : ''}`)}</li>`).join('')}</ol></section>` : ''}
        ${waiting ? '<p class="notice">มีคำถึงกำหนด ' + waiting + ' คำที่รอเว้นระยะ 24 ชั่วโมงหลังเห็นคำตอบ หรือประเมินแล้ววันนี้ วันทวนเดิมยังคงอยู่</p>' : ''}
        ${later.length ? '<section class="section-title trail-later"><h2>นัดครั้งถัดไป</h2><div class="panel">' + later.map(levelRow).join('') + '</div></section>' : ''}
        <section class="section-title trail-extras"><h2>เรียนคำใหม่ / ฝึกเพิ่มเติม</h2><label class="field">เลือกระดับ<select id="home-level">${Object.entries(
          labels,
        )
          .map(
            ([level, label]) =>
              '<option value="' +
              level +
              '" ' +
              (level === data.settings.level ? 'selected' : '') +
              '>' +
              esc(label) +
              '</option>',
          )
          .join('')}</select></label>
        <p class="small muted">เครื่องมือด้านล่างสำหรับ ${esc(labels[data.settings.level])}</p><div class="grid section-title">${button('เรียนคำใหม่', 'setup', 'data-mode="new"', 'shortcut')}${button('ฝึกเพิ่มเติม<small>เลือกคำ กล่อง หรือฝึกฟัง · ไม่เพิ่ม–ลดกล่อง SRS</small>', 'setup', 'data-mode="practice"', 'shortcut')}</div>
        ${button('ฝึกพูด', 'speaking', '', 'wide section-title')}<div class="row section-title">${button('คำที่ยังต้องฝึก', 'needs')}${button('ดูความก้าวหน้า', 'progress')}</div></section>
        </details><details class="teacher-evidence"><summary>ครูเห็นอะไรจากการเรียนของคุณ</summary>${groups.map((g) => `<p class="small">${esc(g.label)} · ${g.count ? `พร้อมทวน ${g.count} คำ` : g.learned ? 'มีประวัติการเรียนแล้ว' : 'ยังไม่พบประวัติการเรียน'}${g.waiting ? ` · รอเว้นระยะ ${g.waiting} คำ` : ''}</p>`).join('')}<p class="small muted">ไม่รวมการเปิดดูพจนานุกรม · ปรับขอบเขตและจำนวนคำได้ในตั้งค่า</p></details>${teacherProgress()}<p class="teacher-gentle">เรียนเท่าที่ไหว พักแล้วกลับมาต่อได้เสมอ</p>
        ${data.migrationNotes.length ? '<p class="notice">พบข้อมูลเดิมบางรายการที่อ่านไม่ได้ ต้นฉบับยังอยู่ในเครื่อง ดูรายละเอียดในตั้งค่า</p>' : ''}</div>`;
    }

    function teacherProgress() {
      const stats = T.progress(allCards(), read());
      return `<section class="panel section-title teacher-progress"><h2>ก้าวไปในคลังคำศัพท์</h2><p>เริ่มเรียนแล้ว <strong>${stats.started.toLocaleString()} / ${stats.total.toLocaleString()}</strong> คำ</p><p class="small muted">ยังไม่เคยเริ่ม ${stats.remaining.toLocaleString()} คำ · ทุกภาษาทุกระดับ</p>${stats.estimate !== null ? `<p class="small muted">เริ่มใหม่เฉลี่ย ${(stats.recent / 7).toFixed(1)} คำ/วันใน 7 วันล่าสุด รวมวันที่ไม่ได้เรียน · หากเรียนด้วยอัตรานี้ จะเริ่มครบประมาณอีก ${stats.estimate.toLocaleString()} วัน</p>` : '<p class="small muted">ประมาณเวลาเมื่อมีวันที่เริ่มเรียนบันทึกไว้อย่างน้อย 7 วัน</p>'}<p class="small muted">เริ่มเรียนครบ ไม่ได้หมายถึงจำได้ครบ</p></section>`;
    }
    function renderProgress() {
      const data = read();
      const cards = levelCards(),
        counts = Array.from(
          { length: 6 },
          (_, n) => cards.filter((c) => item(c.id).box === n).length,
        );
      const retention = S.retention(cards.map((c) => item(c.id)));
      const events = cards
          .flatMap((c) => item(c.id).history)
          .filter((e) => e.rated && e.skill === 'word'),
        correct = events.filter((e) => e.status === 'correct').length;
      const max = Math.max(
        1,
        ...Array.from(
          { length: 7 },
          (_, n) =>
            cards.filter(
              (c) =>
                item(c.id).nextReview === S.addDays(Date.now(), n) ||
                item(c.id).contextDue === S.addDays(Date.now(), n),
            ).length,
        ),
      );
      main.innerHTML =
        heading('YOUR PROGRESS', 'ความก้าวหน้า', esc(labels[data.settings.level])) +
        teacherProgress() +
        `<h2 class="section-title">คำศัพท์ในแต่ละกล่อง</h2><div class="box-grid">${counts.map((n, box) => button(`<small>${box ? 'กล่อง ' + box : 'คำใหม่'}</small><strong>${n.toLocaleString()}</strong><small>${box ? S.intervals[box] + ' วัน' : 'ยังไม่เริ่ม'}</small>`, 'box', `data-box="${box}"`, 'box-button')).join('')}</div><p class="muted small section-title">กล่อง 5 เป็นการทวนระยะยาว 30 วัน ยังกลับมาทบทวนได้</p><h2 class="section-title">ตารางทวน 7 วัน</h2><div class="panel">${Array.from(
          { length: 7 },
          (_, n) => {
            const day = S.addDays(Date.now(), n),
              count = cards.filter(
                (c) => item(c.id).nextReview === day || item(c.id).contextDue === day,
              ).length;
            return `<div class="trend-row"><span>${n === 0 ? 'วันนี้' : n === 1 ? 'พรุ่งนี้' : day.slice(5)}</span><div class="bar"><span style="width:${(count / max) * 100}%"></span></div><span>${count}</span></div>`;
          },
        ).join(
          '',
        )}<p class="muted small">ถึงกำหนดและค้างทวนรวม ${words().length} คำ</p>${button('ดูคำถึงกำหนด', 'due-list', '', 'wide quiet')}</div><h2 class="section-title">ความจำก่อนเห็นเฉลย</h2><div class="panel"><p class="number">${events.length ? Math.round((correct / events.length) * 100) + '%' : '—'}</p><p class="muted">ตอบถูก ${correct} จาก ${events.length} ครั้ง · ไม่รวมฝึกซ้ำ</p><details><summary>ผลแยกตามการเลื่อนกล่อง</summary>${[
          1, 2, 3,
        ]
          .map((j) => {
            const g = retention[j];
            return `<p class="small">หลังเลื่อน ${j} กล่อง: ${g.tested ? `กลับมาทวนแล้วถูก ${g.correct}/${g.tested} ครั้ง (${Math.round((g.correct / g.tested) * 100)}%)` : 'ยังไม่มีผลทวนครั้งถัดไป'}</p>`;
          })
          .join('')}<p class="muted small">คะแนนเป็นเกณฑ์ MVP ไม่ใช่เปอร์เซ็นต์ความจำ</p></details></div>`;
    }

    function renderSettings() {
      const data = read();
      const teacher = T.settings(data);
      main.innerHTML =
        heading('MAKE IT YOURS', 'ตั้งค่า', '5 Stage · MVP 6.1') +
        `<section class="settings-group"><h2>The Personal teacher</h2><label class="field">ขอบเขตที่ให้ครูจัดชุด<select id="teacher-scope">${T.scopes.map((scope) => `<option value="${scope}" ${teacher.scope === scope ? 'selected' : ''}>${esc(scopeLabel(scope))}</option>`).join('')}</select></label><label class="field">จำนวนคำที่ต้องการต่อรอบ<input id="teacher-count" type="number" min="1" max="200" value="${teacher.count}"></label><label class="field">เป้าหมายคำใหม่ต่อวัน (เรียนเกินได้)<input id="teacher-new-goal" type="number" min="0" max="200" value="${teacher.newGoal}"></label><p class="small muted">นับรวมคำใหม่ที่เลือกเรียนเอง · เป้าหมายไม่ใช่เพดาน · ตั้ง 0 เพื่อปิดการชวนเรียนใหม่ตามเป้าหมาย ยังเติมคำใหม่ในรอบได้</p>${button('บันทึกการตั้งค่าครู', 'save-teacher', '', 'primary')}</section>` +
        `<section class="settings-group"><h2 class="section-title">การเรียนและเสียง</h2><label class="field">จำนวนคำต่อรอบ<input id="setting-count" type="number" min="1" max="200" value="${data.settings.count}"></label><label class="field">เตือนเมื่อพรุ่งนี้มีคำทวนตั้งแต่<input id="setting-warning" type="number" min="1" max="9999" value="${data.settings.warning}"></label><label class="check">อ่านเสียงอัตโนมัติ<input id="setting-audio" type="checkbox" ${data.settings.autoAudio ? 'checked' : ''}></label><label class="check">เลื่อนอัตโนมัติเมื่อตอบถูก<input id="setting-next" type="checkbox" ${data.settings.autoNext ? 'checked' : ''}></label>${button('บันทึกการตั้งค่า', 'save-settings', '', 'primary')}</section><section class="settings-group"><h2 class="section-title">คลังคำศัพท์</h2>${button('คำตอบรอตรวจ', 'answer-reports')}${button('เพิ่มคำศัพท์ <span>＋</span>', 'add')}${button(`รายการแก้ไขและส่งออก <span>${Object.keys(data.pending).length}</span>`, 'pending')}${button('ซิงก์และตรวจคลังคำศัพท์ <span>↻</span>', 'sync')}</section><section class="settings-group"><h2 class="section-title">ข้อมูลและแอป</h2>${button('สำรองข้อมูลทั้งหมด <span>↓</span>', 'backup')}${button('กู้คืนจากไฟล์สำรอง <span>↑</span>', 'restore')}${button('อัปเดตแอป <span>↻</span>', 'update')}<p class="muted small section-title">ข้อมูลเก็บในเบราว์เซอร์ของเครื่องนี้ ควรสำรองก่อนย้ายเครื่องหรือล้างข้อมูลเว็บไซต์</p>${data.migrationNotes.length ? `<details><summary>รายการที่ย้ายไม่ได้ ${data.migrationNotes.length}</summary><p class="small">${data.migrationNotes.map(esc).join('<br>')}</p>${button('สำรองข้อมูลดิบเดิม', 'raw-backup')}</details>` : ''}</section><section class="settings-group"><h2 class="section-title">รีเซ็ตข้อมูล</h2>${button('รีเซ็ตกล่องที่เลือก', 'reset-boxes', '', 'danger')}${button('ล้างรายการยังต้องฝึกของระดับนี้', 'clear-needs', '', 'danger')}${button('คืนค่าความคืบหน้าทั้งหมด', 'reset-all', '', 'danger')}</section>`;
    }

    function renderSummary() {
      const data = read();
      const s = data.session;
      if (!s) {
        go('today');
        return;
      }
      const tested = s.events.filter((e) => [3, 5, 6].includes(e.stage)),
        promoted = tested.filter((e) => e.to > e.from),
        needs = new Set(
          tested
            .filter((e) => ['incorrect', 'revealed', 'unknown'].includes(e.status))
            .map((e) => e.cardId),
        );
      const completed = new Set(
        s.events.filter((e) => !['skipped', 'invalidated'].includes(e.status)).map((e) => e.cardId),
      );
      const newCompleted = s.cards.filter(
        (c) => completed.has(c.id) && (c.studyMode || s.mode) === 'new',
      ).length;
      main.innerHTML =
        heading(
          'SESSION COMPLETE',
          'จบรอบนี้แล้ว',
          `${esc(sessionLabel(s))} · เริ่มรอบ ${Math.max(1, Math.round((Date.now() - s.startedAt) / 60000))} นาทีที่แล้ว`,
        ) +
        `<div class="summary-metrics"><div><p class="number">${completed.size}</p><small>คำที่ได้ฝึก</small></div><div><p class="number">${promoted.length}</p><small>เลื่อนกล่อง</small></div><div><p class="number">${needs.size}</p><small>คำที่ติดขัด</small></div></div><p class="small muted section-title">${s.mode === 'mixed' || s.mode === 'new' || s.mode === 'due' ? `คำทวน ${completed.size - newCompleted} คำ · คำใหม่ ${newCompleted} คำ` : 'ฝึกเพิ่มเติม'}</p>${teacherCard(true)}<details class="summary-options"><summary>ตัวเลือกการเรียนอื่น</summary><div class="stack section-title">${needs.size ? button('ฝึกคำที่ยังติดขัด · ' + needs.size + ' คำ', 'retry', '', 'wide quiet') : ''}${button('เรียนคำใหม่เพิ่ม', 'teacher-more', '', 'wide quiet')}${button('เลือกภาษาและระดับเอง', 'setup', 'data-mode="new" data-scope="all"', 'wide quiet')}${s.cursor >= s.tasks.length ? button('ฝึกพูดชุดนี้ · ' + s.cards.length + ' คำ', 'speaking-lesson', '', 'wide quiet') : ''}${button('ฝึกชุดนี้อีกครั้ง', 'replay', '', 'wide quiet')}${button('กลับหน้าวันนี้', 'today', '', 'wide quiet')}</div></details>${
          reviewLevels().some((g) => g.count && !(s.levels || [s.level]).includes(g.level))
            ? `<details class="summary-options"><summary>ระดับอื่นที่ยังพร้อมทวน</summary><div class="panel">${reviewLevels()
                .filter((g) => g.count && !(s.levels || [s.level]).includes(g.level))
                .map(levelRow)
                .join('')}</div></details>`
            : ''
        }<h2 class="section-title">ผลรายคำ</h2><ul class="list">${s.cards
          .map((c) => {
            const e = tested.find((x) => x.cardId === c.id && x.rated),
              i = item(c.id);
            return `<li class="word-row" data-exposure="${esc(c.id)}"><div class="grow"><h3 class="gold">${esc(c.displayWord)}</h3><p class="muted small">${esc(c.meaning)}</p><p class="small">${e?.skill === 'word' ? `กล่อง ${e.from} → ${e.to}` : completed.has(c.id) ? 'บันทึกการฝึกแล้ว' : 'ยังไม่ได้ทำ · ไม่เปลี่ยนกล่อง'}${i.nextReview ? ' · ทวน ' + esc(i.nextReview) : ''}</p>${i.contextDue ? `<p class="small ${i.needsContext ? 'error' : 'muted'}">ประโยค: ${i.needsContext ? 'ยังต้องฝึก' : 'นัดฝึก'} ${esc(i.contextDue)}</p>` : ''}${scoreExplanation(e || {})}</div>${button('ดู', 'detail', `data-id="${esc(c.id)}"`, 'quiet')}</li>`;
          })
          .join('')}</ul>`;
    }

    return { renderToday, renderProgress, renderSettings, renderSummary };
  }
  root.VocabularyPages = Object.freeze({ create });
})(window);
