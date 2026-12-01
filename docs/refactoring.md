# Runtime refactoring — 2026-12-01

ขอบเขต: จัด runtime ตามหน้าที่ แยกหน้าจอและ draft ออกจาก entry point
ลดโค้ดซ้ำที่ยืนยันพฤติกรรมตรงกัน และเพิ่มเครื่องมือตรวจรูปแบบ/ตัวแปรที่ไม่ได้ใช้
ไม่มีการเปลี่ยน schema, storage key, SRS policy, ลำดับคิว, รหัสคำศัพท์ หรือเนื้อหาการเรียน

## รายการย้ายไฟล์

| พาธเดิม | พาธใหม่ |
| --- | --- |
| `five-stage/app.js` | `src/app/app.js` |
| `five-stage/app.css` | `src/styles/app.css` |
| `five-stage/scheduler.js` | `src/features/vocabulary/scheduler.js` |
| `five-stage/session.js` | `src/features/vocabulary/session.js` |
| `vocabulary-catalog.js` | `src/features/vocabulary/catalog.js` |
| `sentence-engine.js` | `src/features/vocabulary/sentence-engine.js` |
| `visual/visual-engine.js` | `src/features/vocabulary/card-engine.js` |
| `grammar/catalog.js` | `src/features/grammar/catalog.js` |
| `grammar/scheduler.js` | `src/features/grammar/scheduler.js` |
| `grammar/session.js` | `src/features/grammar/session.js` |
| `grammar/learning.js` | `src/features/grammar/learning.js` |
| `grammar/integration.js` | `src/features/grammar/integration.js` |
| `grammar/ui.js` | `src/features/grammar/ui.js` |
| `five-stage/speaking.js` | `src/features/speaking/session.js` |
| `five-stage/speaking-ui.js` | `src/features/speaking/ui.js` |
| `five-stage/store.js` | `src/storage/store.js` |
| `five-stage/database.js` | `src/storage/database.js` |
| `five-stage/audio.js` | `src/platform/audio.js` |
| `five-stage/recorder.js` | `src/platform/recorder.js` |
| `five-stage/updater.js` | `src/platform/updater.js` |
| `five-stage/README.md` | `README.md` |
| `output/design/grammar-mvp-ux.html` | `docs/design/grammar-mvp-ux.html` |

พาธเก่าของ runtime ถูกนำออกหลังย้าย ไม่เก็บสำเนาซ้ำไว้
`index.html`, tests, build/check tools และจุดอ้าง runtime ใน VocabularyStudio ใช้พาธใหม่แล้ว
ชื่อ browser globals เดิม เช่น `VisualEngine` และ `FiveStageSession` ยังคงเดิม

## โมดูลที่แยกออกและส่วนที่รวม

- `src/app/draft.js`: เก็บ/คืน/flush draft ผ่าน callback ที่อ่าน state ล่าสุด โดยใช้ key เดิม
- `src/features/vocabulary/pages.js`: วันนี้ ความก้าวหน้า ตั้งค่า และสรุปผล
- `src/features/vocabulary/library-ui.js`: ตัวกรอง รายการคำ และการแสดงรายการที่เลือก
- `src/features/vocabulary/study-ui.js`: หน้าคำถาม/feedback พร้อมจุดนับ exposure และตรวจโจทย์เปลี่ยนเดิม
- `src/features/vocabulary/view-helpers.js`: labels, ปุ่ม, heading และคำอธิบายคะแนนที่ใช้ร่วมกัน
- `src/shared/html.js`: รวม HTML escaping จาก UI คำศัพท์ ไวยากรณ์ และฝึกพูด

`src/app/app.js` ยังเป็นผู้ประสาน routing, transactions, exposure observation,
เสียง, การแก้คำ, backup/restore และ event handlers เพื่อรักษาลำดับการทำงานเดิม
ไม่ได้รวม scheduler คำศัพท์กับไวยากรณ์ เพราะนโยบายต่างกัน
ไม่ได้เปลี่ยนวิธี clone ข้อมูลหรือระบบ module loader ในงานนี้

## สิ่งที่ลบและสิ่งที่เก็บ

- ลบตัวแปร `today` ที่คำนวณด้วย `S.date(now)` แล้วไม่ได้ใช้ใน vocabulary `session.create`
- นำสำเนา helper escape HTML ออกจากทั้งสาม UI หลังย้ายไปโมดูลร่วม
- ลบรายการ runtime assets ที่เขียนซ้ำใน service-worker builder; อ่าน script/style จาก entry page แทน
- เปลี่ยนเทสต์เสียงที่ตัดโค้ดด้วย regex เป็น integration test ที่เปิดแอปและตรวจ deferred dialog close จริง
- ไม่พบ debug log หรือ `debugger` ที่ต้องลบใน runtime ที่ตรวจ; เก็บ error reporting และผลลัพธ์ CLI
- ไม่มีการลบไฟล์คำศัพท์ ภาพ ประโยค grammar sources/generated content, backup หรือ recovery journal
- เก็บ compatibility exports และตัวตรวจข้อมูลเก่า แม้บางส่วนถูกเรียกผ่าน tests/เครื่องมือเท่านั้น

ไม่ได้ใช้ผลค้นหาชื่อไฟล์เพียงอย่างเดียวตัดสินว่าภาพไม่ได้ใช้ เพราะพาธสร้างจาก `imageId`
พาธ `flashcard*.js`, `visual/images/` และ `VocabularyStudio/data/` ทั้งหมดคงเดิม
VocabularyStudio เปลี่ยนเพียงพาธ catalog validator และตัวค้นหา project root;
fixture ของ Python tests สร้างโฟลเดอร์ runtime ใหม่ในพื้นที่ทดสอบเท่านั้น

## การตรวจและแนวทางรักษาคุณภาพ

- `npm test`: unit และ DOM/IndexedDB integration tests
- `npm run lint`: ตรวจ unused bindings, undefined names, unreachable code และ debug statements ใน `src/`
- `npm run check:format`: ตรวจ runtime และ build tools; ไม่จัดรูปแบบเนื้อหาคำศัพท์หรือ generated files
- `node tools/build-grammar.cjs --check`, `node tools/lint-grammar.cjs`, `node tools/check-vocabulary.cjs`
- `node tools/build-service-worker.cjs` แล้ว `node tools/build-service-worker.cjs --check` หลังแก้ asset ครั้งสุดท้าย
- Browser tests: คำศัพท์และไวยากรณ์ รวม offline, responsive, IME, draft, migration และ backup/restore
- `tests/runtime-upgrade-browser.cjs`: ติดตั้ง worker จาก Git baseline เดิม แล้วอัปเดตผ่านปุ่มในแอป;
  ตรวจ cache รุ่นใหม่, state/history/recovery bytes เดิม และกลับมาใช้ draft ขณะ offline

ใช้ AST เปรียบเทียบกับ baseline `887dc4fb006ec6d268fc6bf8d5b0fe45c526b827`:
logic ของ 17 โมดูล policy/storage/platform/data/worker ตรงกันหลังตัดตัวแปรที่ไม่ได้ใช้ข้างต้น
และฟังก์ชัน presentation ที่แยก 11 ฟังก์ชันมี body เดิมหลังหักส่วนอ่าน state ผ่าน callback
การเปรียบเทียบนี้เป็นหลักฐานประกอบชุดทดสอบ ไม่ใช่การรับรองทุกพฤติกรรมบนทุกอุปกรณ์

ผลตรวจที่รันแล้ว:

| ชุดตรวจ | ผล |
| --- | --- |
| JavaScript unit/integration | ผ่าน 122/122 |
| VocabularyStudio Python รวม GUI | ผ่าน 36/36 |
| Browser: คำศัพท์ | ผ่าน |
| Browser: ไวยากรณ์ | ผ่าน |
| Browser: อัปเดต PWA จากโครงสร้างเดิม | ผ่าน พร้อมประวัติ/recovery bytes/draft เดิม |
| คลังคำศัพท์ | 0 errors; 4 warnings ของข้อมูลเดิม ไม่แก้เนื้อหาในงานนี้ |

Browser tests เก่ามี selector ที่ตรงกับหลายปุ่มหลังฟีเจอร์ก่อนหน้านี้เพิ่ม UI;
ปรับให้เลือกส่วนภาพ/ประโยค ปุ่ม resume และปุ่ม practice ให้ชัดเจน โดยไม่ได้ปรับแอปเพื่อหลบเทสต์
Python runtime ที่ใช้ตรวจโหลด Tcl จากพาธ bundled ไม่สำเร็จ จึงตั้ง `TCL_LIBRARY`/`TK_LIBRARY`
ให้ใช้สำเนา Tcl ใน `node_modules/.cache/vocab-tcl` สำหรับการทดสอบเท่านั้น แล้วรันครบ 36 ข้อผ่าน

ยังไม่มีการ deploy และไม่มีการตรวจบนมือถือจริง; browser tests ใช้ Edge แบบ headless
กับโปรไฟล์ชั่วคราวและขนาดหน้าจอจำลอง ข้อมูลผู้ใช้จริงไม่ถูกนำมาใช้ทดสอบ

## การเผยแพร่และย้อนกลับ

ก่อนเผยแพร่ให้นำ `index.html`, `src/`, generated `sw.js` และ assets ของรุ่นเดียวกันไปพร้อมกัน
คง origin และตำแหน่ง `sw.js` ที่ root เพื่อรักษา storage และ service-worker scope เดิม
หากต้องย้อนกลับ ให้ย้อน code/entry page/build tools เป็นชุดเดียวกันแล้วสร้าง worker ใหม่
ไม่ต้องย้อน schema หรือลบฐานข้อมูล และห้ามล้างประวัติผู้ใช้เพื่อแก้ปัญหาอัปเดต
