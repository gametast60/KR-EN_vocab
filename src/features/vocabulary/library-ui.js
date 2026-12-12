/* Vocabulary presentation. State mutations stay in the application workflows. */
(function (root) {
  'use strict';
  const { button, heading, labels } = root.VocabularyViewHelpers;
  const esc = root.AppHtml.escape;
  const $ = (id) => document.getElementById(id);

  function create({ read, cards, main, library, selected, item, due, observeExposures }) {
    function row(card, selectable = false) {
      const i = item(card.id);
      return `<li class="word-row">${selectable ? `<input type="checkbox" data-select="${esc(card.id)}" aria-label="เลือก ${esc(card.displayWord)}" ${selected.has(card.id) ? 'checked' : ''}>` : ''}<button class="word-link" data-action="detail" data-id="${esc(card.id)}"><span class="word-name" lang="${card.language}">${esc(card.displayWord)}</span><small>${esc(card.meaning)}</small><span class="word-meta"><span class="badge">${i.box ? 'กล่อง ' + i.box : 'คำใหม่'}</span>${i.needsWord || i.needsContext ? '<span class="badge accent">ยังต้องฝึก</span>' : ''}<span class="badge">${esc(labels[card.levelId])}</span></span><small>${esc(root.VocabularyViewHelpers.readiness(i))}</small>${card.exercise.status === 'ready' ? `<small>ประโยค: ${i.needsContext ? 'ยังต้องฝึก' : 'ฝึกตามคำศัพท์'} · ไม่มีนัดแยก</small>` : ''}</button></li>`;
    }
    function filteredLibrary() {
      const data = read(),
        catalog = cards();
      const query = library.query.trim().normalize('NFC').toLowerCase();
      return catalog.filter((c) => {
        const i = item(c.id);
        return (
          (library.language === 'all' ||
            (library.language === 'current' && c.levelId === data.settings.level) ||
            (library.language === 'ko' && c.language === 'ko') ||
            (library.language === 'en' && c.language === 'en')) &&
          (!query ||
            `${c.word} ${c.displayWord} ${c.meaning}`
              .normalize('NFC')
              .toLowerCase()
              .includes(query)) &&
          (library.box === 'all' || i.box === Number(library.box)) &&
          (library.status === 'all' ||
            (library.status === 'due' && due(c)) ||
            (library.status === 'needs' && (i.needsWord || i.needsContext)) ||
            (library.status === 'noimage' && !c.file) ||
            (library.status === 'sentence' && c.exercise.status === 'ready') ||
            (library.status === 'nosentence' && c.exercise.status !== 'ready'))
        );
      });
    }
    function renderLibrary() {
      const data = read();
      main.innerHTML = `<div class="row between">${heading('YOUR WORDS', 'คลังคำศัพท์')}${button('＋ เพิ่มคำ', 'add', '', 'primary')}</div><div class="filterbar"><input id="search" type="search" aria-label="ค้นหาคำศัพท์หรือความหมาย" placeholder="ค้นหาไทย อังกฤษ หรือเกาหลี" value="${esc(library.query)}"><div class="row"><select id="filter-language" aria-label="ภาษา"><option value="current">${esc(labels[data.settings.level])}</option><option value="all">ทุกภาษา / ระดับ</option><option value="ko">เกาหลีทั้งหมด</option><option value="en">อังกฤษทั้งหมด</option></select><select id="filter-box" aria-label="กล่อง"><option value="all">ทุกกล่อง</option>${[0, 1, 2, 3, 4, 5].map((n) => `<option value="${n}">${n ? 'กล่อง ' + n : 'คำใหม่'}</option>`).join('')}</select></div><select id="filter-status" aria-label="สถานะ"><option value="all">ทุกสถานะ</option><option value="due">ถึงกำหนดทวน</option><option value="needs">ยังต้องฝึก</option><option value="noimage">ยังไม่มีภาพ</option><option value="sentence">มีโจทย์ประโยค</option><option value="nosentence">ยังไม่มีโจทย์ประโยค</option></select></div><div id="library-results"></div>`;
      $('filter-language').value = library.language;
      $('filter-box').value = library.box;
      $('filter-status').value = library.status;
      renderLibraryResults();
    }
    function renderLibraryResults() {
      const found = filteredLibrary();
      $('library-results').innerHTML =
        `<div class="row between"><p class="muted small">พบ ${found.length.toLocaleString()} คำ</p>${button('เลือกรายการที่แสดง', 'select-visible', '', 'quiet small')}</div><ul class="list">${found
          .slice(0, library.limit)
          .map((c) => row(c, true))
          .join(
            '',
          )}</ul>${!found.length ? `<div class="empty"><p>ไม่พบคำที่ตรงกับตัวกรอง</p>${button('เพิ่มคำนี้', 'add')}</div>` : ''}${found.length > library.limit ? button('แสดงเพิ่ม', 'more', '', 'wide quiet') : ''}${selected.size ? `<div class="selected-bar"><span>เลือก ${selected.size} คำ</span><div class="row">${button('ล้าง', 'clear-selection', '', 'quiet')}${button('ฝึกคำที่เลือก', 'selected-practice', '', 'primary')}</div></div>` : ''}`;
      observeExposures();
    }

    return { filteredLibrary, renderLibrary, renderLibraryResults };
  }
  root.VocabularyLibraryUI = Object.freeze({ create });
})(window);
