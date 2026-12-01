/* Vocabulary presentation. State mutations stay in the application workflows. */
(function (root) {
  'use strict';
  const { button, heading, labels, scoreExplanation } = root.VocabularyViewHelpers;
  const esc = root.AppHtml.escape;

  function create({ read, main, levelCards, words, due, ready, item, today, go }) {
    const S = root.FiveStageScheduler;
    function renderToday() {
      const data = read();
      const cards = levelCards(),
        dueCards = words(),
        waiting = cards.filter((c) => due(c) && !ready(c)).length,
        context = dueCards.filter(
          (c) => item(c.id).contextDue && item(c.id).contextDue <= today(),
        ).length;
      const needs = cards.filter((c) => item(c.id).needsWord || item(c.id).needsContext).length,
        fresh = cards.filter((c) => item(c.id).box === 0).length;
      const tomorrow = S.addDays(Date.now(), 1),
        tomorrowCount = cards.filter(
          (c) => item(c.id).nextReview === tomorrow || item(c.id).contextDue === tomorrow,
        ).length;
      const ongoing = data.session && data.session.phase !== 'summary';
      main.innerHTML =
        heading(
          'YOUR DAILY PRACTICE',
          'ค่อย ๆ จำได้ มากขึ้นทุกวัน',
          `${esc(labels[data.settings.level])} · คลัง ${cards.length.toLocaleString()} คำ`,
        ) +
        (ongoing
          ? `<section class="panel section-title"><div class="row between"><div><span class="badge accent">รอบที่ค้างไว้ · ${esc(labels[data.session.level])}</span><h2>กลับมาเรียนต่อได้เลย</h2><p class="muted small">บันทึกคำตอบและตำแหน่งไว้แล้ว</p></div>${button('เรียนต่อ', 'resume', '', 'primary')}</div></section>`
          : '') +
        `<section class="hero"><p class="eyebrow">${dueCards.length ? 'READY FOR REVIEW' : waiting ? 'SPACED PRACTICE' : 'ALL CAUGHT UP'}</p><div class="row between"><h2>${dueCards.length ? 'ถึงเวลาทวนแล้ว' : waiting ? 'เว้นระยะก่อนทวนอีกครั้ง' : 'ทวนที่ถึงกำหนดครบแล้ว'}</h2><span class="number">${dueCards.length}</span></div><p class="muted">${dueCards.length ? `${dueCards.length} คำ · มีงานฝึกประโยค ${context} รายการ` : waiting ? 'คำที่เพิ่งเห็นเฉลยจะกลับมาเมื่อเว้นระยะครบ' : 'พักได้เต็มที่ หรือเลือกเรียนคำใหม่ต่อ'}</p>${button(dueCards.length ? `เริ่มทวน ${Math.min(data.settings.count, dueCards.length)} คำ` : 'เรียนคำใหม่', 'setup', `data-mode="${dueCards.length ? 'due' : 'new'}"`, 'primary wide')}<p class="small muted home-mode-note">${dueCards.length ? 'SRS · ผลทดสอบก่อนเห็นเฉลยมีผลต่อกล่องและวันทวน' : 'เริ่มเข้า SRS · ผลทดสอบก่อนเห็นเฉลยใช้จัดกล่องและวันทวน'}</p></section>
      ${waiting ? `<p class="notice">มีคำถึงกำหนด ${waiting} คำที่เพิ่งเห็นคำตอบ รอเว้นระยะครบ 24 ชั่วโมงก่อนประเมินอีกครั้ง วันทวนเดิมยังคงอยู่</p>` : ''}<div class="grid section-title${dueCards.length ? '' : ' home-shortcuts-single'}">${dueCards.length ? button(`เรียนคำใหม่<small>เหลือ ${fresh.toLocaleString()} คำ</small><small class="home-mode-note">ทวนคำที่ถึงกำหนดให้ครบก่อน</small>`, 'setup', 'data-mode="new" disabled', 'shortcut') : ''}${button('ฝึกเพิ่มเติม<small>เลือกคำ กล่อง หรือฝึกฟัง</small><small class="home-mode-note">ไม่เพิ่ม–ลดกล่อง SRS</small>', 'setup', 'data-mode="practice"', 'shortcut')}</div>
      ${button('ฝึกพูด<small>ฟัง · อัด · ฟังตัวเอง / คิวกล่อง 1–5</small>', 'speaking', '', 'shortcut wide section-title')}<div class="panel stack"><div class="row between"><div><h3>ยังต้องฝึก</h3><p class="muted small">เก็บต่อเนื่อง ไม่ล้างเมื่อเปลี่ยนวัน</p></div>${button(`${needs} คำ`, 'needs')}</div><hr class="divider"><div class="row between"><div><h3>เตรียมไว้สำหรับพรุ่งนี้</h3><p class="muted small">คำที่นัดไว้ ${tomorrowCount} คำ</p></div>${button('ดูตาราง', 'progress', '', 'quiet')}</div></div>
      ${data.migrationNotes.length ? `<p class="notice">พบข้อมูลเดิมบางรายการที่อ่านไม่ได้ ต้นฉบับยังอยู่ในเครื่อง ดูรายละเอียดในตั้งค่า</p>` : ''}`;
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
      main.innerHTML =
        heading('MAKE IT YOURS', 'ตั้งค่า', '5 Stage · MVP 6.1') +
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
      main.innerHTML =
        heading(
          'SESSION COMPLETE',
          'ทุกครั้งที่ทวน คือความก้าวหน้า',
          `${esc(labels[s.level])} · เริ่มรอบ ${Math.max(1, Math.round((Date.now() - s.startedAt) / 60000))} นาทีที่แล้ว`,
        ) +
        `<div class="summary-metrics"><div><p class="number">${completed.size}</p><small>คำที่ได้ฝึก</small></div><div><p class="number">${promoted.length}</p><small>เลื่อนกล่อง</small></div><div><p class="number">${needs.size}</p><small>คำที่ติดขัด</small></div></div><div class="stack">${button(needs.size ? 'ฝึกคำที่ยังติดขัด' : words().length ? 'ทวนชุดถัดไป' : 'กลับหน้าวันนี้', needs.size ? 'retry' : words().length ? 'next-set' : 'today', '', 'primary wide')}${s.cursor >= s.tasks.length ? button('ฝึกพูดชุดนี้ · ' + s.cards.length + ' คำ', 'speaking-lesson', '', 'wide') : ''}${button('ฝึกชุดนี้อีกครั้ง', 'replay', '', 'wide quiet')}${needs.size || words().length ? button('กลับหน้าวันนี้', 'today', '', 'wide quiet') : ''}</div><h2 class="section-title">ผลรายคำ</h2><ul class="list">${s.cards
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
