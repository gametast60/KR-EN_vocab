import json
import shutil
import sys
import tempfile
import tkinter as tk
import unittest
from pathlib import Path
from unittest.mock import patch
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'VocabularyStudio/app'))
import quick_review_data as backend
from quick_review_data import ReviewState, fingerprint, deletion_plan, apply_delete, undo_delete, recover, history
from quick_image_review import QuickImageReview
from quick_image_review import read_picture as read_quick_picture
from shared_image_review import SharedImageReview
from shared_image_review import read_picture as read_shared_picture
from studio_widgets import StudioButton
from tkinter import ttk
from vocab_studio_data import Repository, FILES


class QuickReviewActions(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(); self.root = Path(self.temp.name)
        names=['flashVocabData1','flashVocabData2','flashVocabDataEnA1','flashVocabDataEnA2','flashVocabDataEnB1','flashVocabDataEnB2']
        self.rows=[dict(word='w'+str(i), meaning='คำ '+str(i), imageId=f'{i+1:04}', sentence='A sentence here.', translate='ประโยคเดิม') for i in range(30)]
        for n,(level,file) in enumerate(FILES.items()):
            rows=self.rows if n==0 else ([dict(word='shared',meaning='ร่วม',imageId='0001')] if n==2 else [])
            (self.root/file).write_text('var '+names[n]+' = '+json.dumps(rows)+';',encoding='utf-8')
        images=self.root/'visual/images';images.mkdir(parents=True)
        for i in range(30): Image.new('RGB',(20,20),'red').save(images/f'{i+1:04}.webp')
        for name in ['src/features/vocabulary/catalog.js','VocabularyStudio/app/validate-vocab-studio.cjs']:
            dest=self.root/name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(ROOT/name,dest)
        self.queue=[dict(key='topik1:w0',imageId='0001',reasons=['review_sentence']),dict(key='english_a1:shared',imageId='0001',reasons=['review_sentence']),dict(key='topik1:w1',imageId='0002',reasons=['review_sentence'])]
        (self.root/'VocabularyStudio/data').mkdir(exist_ok=True)
        (self.root/'VocabularyStudio/data/review_queue.json').write_bytes(backend.encoded(self.queue))

    def tearDown(self): self.temp.cleanup()

    def row(self): return Repository(self.root).unique('topik1','w0')['data']

    def test_confirm_fingerprint_image_meaning_binding_and_reopen(self):
        state=ReviewState(self.root);row=self.row();fp=fingerprint(self.root,row)
        state.confirm('topik1',[row],{'topik1:w0':fp})
        self.assertEqual(ReviewState(self.root).data['confirmed']['topik1:w0'],fp)
        self.assertNotEqual(fingerprint(self.root,dict(row,meaning='ใหม่')),fp)
        self.assertNotEqual(fingerprint(self.root,dict(row,imageId='0002')),fp)
        Image.new('RGB',(20,20),'blue').save(self.root/'visual/images/0001.webp')
        self.assertNotEqual(fingerprint(self.root,row),fp)
        with self.assertRaises(ValueError): state.confirm('topik1',[row],{'topik1:w0':fp})

    def test_state_corruption_and_concurrent_window_do_not_reset(self):
        one=ReviewState(self.root);two=ReviewState(self.root)
        one.remember({'page':1})
        with self.assertRaises(ValueError): two.remember({'page':2})
        path=self.root/backend.STATE;path.write_bytes(b'not json')
        with self.assertRaises(ValueError): ReviewState(self.root)
        self.assertEqual(path.read_bytes(),b'not json')

    def test_shared_unlink_keeps_image_and_other_queue_then_undo(self):
        plan=deletion_plan(self.root,'topik1','w0')
        self.assertFalse(plan['delete_file']);apply_delete(self.root,plan)
        self.assertNotIn('imageId',self.row());self.assertEqual(self.row()['sentence'],'A sentence here.')
        self.assertTrue((self.root/'visual/images/0001.webp').exists())
        self.assertEqual(json.loads(Repository(self.root).queue_bytes),self.queue[1:])
        undo_delete(self.root)
        self.assertEqual(self.row()['imageId'],'0001')
        self.assertEqual(json.loads(Repository(self.root).queue_bytes),self.queue)

    def test_shared_delete_all_removes_links_file_and_restores_exact_bytes(self):
        watched=[self.root/FILES['topik1'],self.root/FILES['english_a1'],self.root/'visual/images/0001.webp',self.root/'VocabularyStudio/data/review_queue.json']
        before={p:p.read_bytes() for p in watched}
        apply_delete(self.root,deletion_plan(self.root,'topik1','w0',True))
        self.assertFalse(watched[2].exists())
        self.assertNotIn('imageId',Repository(self.root).unique('english_a1','shared')['data'])
        self.assertEqual(json.loads(Repository(self.root).queue_bytes),self.queue[2:])
        undo_delete(self.root)
        self.assertTrue(all(p.read_bytes()==b for p,b in before.items()))

    def test_missing_file_can_unlink_and_external_change_blocks_delete_and_undo(self):
        path=self.root/'visual/images/0002.webp';path.unlink()
        apply_delete(self.root,deletion_plan(self.root,'topik1','w1'))
        undo_delete(self.root);self.assertFalse(path.exists())
        plan=deletion_plan(self.root,'topik1','w0',True)
        (self.root/'visual/images/0001.webp').write_bytes(b'changed')
        with self.assertRaises(ValueError): apply_delete(self.root,plan)
        apply_delete(self.root,deletion_plan(self.root,'topik1','w1'))
        (self.root/'flashcard1.js').write_text('// external edit',encoding='utf-8')
        with self.assertRaises(ValueError): undo_delete(self.root)

    def test_failed_write_recovers_all_files(self):
        plan=deletion_plan(self.root,'topik1','w0',True)
        before={p:backend.content(backend.target(self.root,p)) for p in plan['changes']}
        real=backend.write_atomic
        failed=[]
        def fail(path,data):
            if Path(path).name=='flashcard_en_a1.js' and not failed:
                failed.append(True);raise OSError('simulated failure')
            return real(path,data)
        with patch.object(backend,'write_atomic',side_effect=fail):
            with self.assertRaises(OSError): apply_delete(self.root,plan)
        recover(self.root)
        self.assertTrue(all(backend.content(backend.target(self.root,p))==b for p,b in before.items()))

    def test_retention_limits_and_oversize_refusal(self):
        with patch.object(backend,'MAX_HISTORY',2):
            for i in range(1,4):
                plan=deletion_plan(self.root,'topik1','w'+str(i))
                self.assertEqual(len(plan['prune']),1 if i==3 else 0)
                apply_delete(self.root,plan)
            self.assertEqual(len(history(self.root)),2)
        with patch.object(backend,'MAX_BYTES',10):
            with self.assertRaises(ValueError): deletion_plan(self.root,'topik1','w4')
        self.assertTrue((self.root/'visual/images/0005.webp').exists())

    def test_latest_and_range_have_independent_paging_and_status(self):
        rows = [dict(word=f'w{i}', meaning='คำ', imageId=f'{i:04}') for i in range(470, 582)]
        (self.root/FILES['topik1']).write_text('var flashVocabData1 = '+json.dumps(rows)+';', encoding='utf-8')
        images = self.root/'visual/images'
        for row in rows:
            shutil.copyfile(images/'0001.webp', images/(row['imageId']+'.webp'))
        window = tk.Tk()
        window.withdraw()
        try:
            view = QuickImageReview(window, self.root)
            view.reload()
            self.assertEqual(len(view.indexes), 25)
            view.page_size.set('50')
            view.latest_limit.set('100')
            view.change_limit()
            self.assertEqual(view.page_indexes, list(range(12, 62)))
            view.move(1)
            self.assertEqual(view.page_indexes, list(range(62, 112)))
            view.latest_limit.set('25')
            view.change_limit()
            view.range_entry.insert(0, '0552–0581')
            view.search_range()
            self.assertEqual(view.page_indexes, list(range(82, 112)))
            image_path = images/'0552.webp'
            original_picture = image_path.read_bytes()
            view.cards[82]['confirm'].invoke()
            self.assertEqual(view.status(82), 'ยืนยันแล้ว')
            self.assertNotIn(82, view.page_indexes)
            self.assertNotIn(82, view.cards)
            self.assertIn('29/30', view.counter.cget('text'))
            self.assertEqual(image_path.read_bytes(), original_picture)
            view.filter.set('ยืนยันแล้ว')
            view.select_group()
            self.assertEqual(view.page_indexes, [82])
            view.filter.set('ทั้งหมด')
            view.select_group()
            self.assertEqual(len(view.page_indexes), 30)
            view.clear_range()
            self.assertEqual(view.page_indexes, list(range(87, 112)))
        finally:
            window.destroy()

    def test_pending_bulk_confirmation_refills_page_and_clamps_last_page(self):
        window = tk.Tk()
        window.withdraw()
        try:
            view = QuickImageReview(window, self.root); view.reload()
            view.batch_box.current(len(view.groups)-1); view.select_group()
            view.move(1)
            self.assertEqual(view.position, 1)
            view.confirm_page()
            self.assertEqual(view.position, 0)
            self.assertEqual(view.page_indexes, list(range(25)))
            view.confirm_page()
            self.assertEqual(view.page_indexes, [])
            self.assertEqual(len(ReviewState(self.root).data['confirmed']), 30)
            self.assertTrue((self.root/'visual/images/0030.webp').is_file())
        finally:
            window.destroy()

    def _confirm_latest_80_in_two_batches(self, show_filter):
        rows = [dict(word=f'w{i}', meaning='test', imageId=f'{i:04}') for i in range(1, 81)]
        (self.root/FILES['topik1']).write_text('var flashVocabData1 = ' + json.dumps(rows) + ';',
                                                encoding='utf-8')
        images = self.root/'visual/images'
        for row in rows[30:]:
            shutil.copyfile(images/'0001.webp', images/(row['imageId']+'.webp'))
        window = tk.Tk()
        window.geometry('640x560')
        try:
            view = QuickImageReview(window, self.root)
            view.pack(fill='both', expand=True)
            view.reload()
            view.page_size.set('50')
            view.latest_limit.set('100')
            view.filter.set(show_filter)
            view.change_limit()
            window.update()
            self.assertEqual(view.page_indexes, list(range(50)))
            view.canvas.yview_moveto(1)
            self.assertGreater(view.canvas.yview()[0], 0)
            view.confirm_all.invoke()
            self.assertEqual(view.page_indexes, list(range(50, 80)))
            self.assertEqual(view.canvas.yview()[0], 0)
            self.assertEqual(view.latest_limit.get(), '100')
            self.assertEqual(view.filter.get(), show_filter)
            self.assertEqual(len(ReviewState(self.root).data['confirmed']), 50)
            self.assertIn('เหลือ 30 คำ', view.notice.cget('text'))
            view.confirm_all.invoke()
            self.assertEqual(len(ReviewState(self.root).data['confirmed']), 80)
            self.assertIn('ตรวจครบแล้ว', view.notice.cget('text'))
            self.assertTrue(view.confirm_all.instate(['disabled']))
        finally:
            window.destroy()

    def test_bulk_confirmation_advances_pending_latest_80(self):
        self._confirm_latest_80_in_two_batches('รอตรวจ')

    def test_bulk_confirmation_advances_all_latest_80(self):
        self._confirm_latest_80_in_two_batches('ทั้งหมด')

    def test_mouse_wheel_scrolls_grid_gap_canvas_and_card(self):
        window = tk.Tk()
        window.geometry('640x560')
        try:
            view = QuickImageReview(window, self.root)
            view.pack(fill='both', expand=True); view.reload(); window.update()
            # Let the pending resize/reflow finish before dispatching wheel events.
            resized = tk.BooleanVar(master=window)
            window.after(200, resized.set, True)
            window.wait_variable(resized)
            window.update_idletasks()
            self.assertLess(view.canvas.yview()[1], 1)
            for widget in (view.grid_frame, view.canvas, view.cards[view.page_indexes[0]]['image']):
                view.canvas.yview_moveto(0)
                widget.event_generate('<MouseWheel>', delta=-120, x=0, y=0)
                window.update()
                self.assertGreater(view.canvas.yview()[0], 0, str(widget))
        finally:
            window.destroy()

    def test_loading_progress_is_visible_during_grid_and_shared_image_reads(self):
        window = tk.Tk()
        try:
            view = QuickImageReview(window, self.root)
            view.pack(fill='both', expand=True)
            meter = view.loading
            def observe_grid(*args):
                self.assertEqual(meter.panel.winfo_manager(), 'place')
                value = int(float(meter.bar.cget('value')))
                seen.append(value)
                return read_quick_picture(*args)
            seen = []
            with patch('quick_image_review.read_picture', side_effect=observe_grid):
                view.reload()
            self.assertEqual(seen, list(range(25)))
            self.assertEqual(int(float(meter.bar.cget('value'))), 25)
            self.assertEqual(meter.panel.winfo_manager(), '')
            with patch('quick_image_review.read_picture', side_effect=OSError('test read failed')):
                with self.assertRaises(OSError):
                    view.show()
            self.assertEqual(meter.panel.winfo_manager(), '')

            shared = SharedImageReview(view)
            def observe_shared(*args):
                self.assertEqual(shared.loading.panel.winfo_manager(), 'place')
                self.assertEqual(int(float(shared.loading.bar.cget('value'))), 1)
                return read_shared_picture(*args)
            with patch('shared_image_review.read_picture', side_effect=observe_shared) as reader:
                shared.reload()
            self.assertEqual(reader.call_count, 1)
            self.assertEqual(shared.loading.panel.winfo_manager(), '')
            self.assertEqual(shared.bulk.cget('style'), 'Confirm.Studio.TButton')
            shared.destroy()
        finally:
            window.destroy()

    def test_enabled_buttons_have_hover_color_and_hand_disabled_do_not(self):
        window = tk.Tk()
        try:
            for emphasis in (False, True):
                button = StudioButton(window, text='test', emphasis=emphasis)
                button.pack()
                window.update_idletasks()
                style = ttk.Style(window)
                name = button.cget('style')
                self.assertNotEqual(style.lookup(name, 'background'),
                                    style.lookup(name, 'background', ['active']))
                self.assertEqual(style.lookup(name, 'background', ['disabled', 'active']),
                                 style.lookup(name, 'background', ['disabled']))
                button.event_generate('<Enter>')
                self.assertEqual(str(button.cget('cursor')), 'hand2')
                button.configure(state='disabled')
                self.assertEqual(str(button.cget('cursor')), '')
                button.configure(state='normal')
                button.event_generate('<Leave>')
                self.assertEqual(str(button.cget('cursor')), '')
        finally:
            window.destroy()

    def test_grid_confirms_only_current_page_without_reordering_and_resumes(self):
        window=tk.Tk();window.geometry('1200x800')
        try:
            view=QuickImageReview(window,self.root);view.pack(fill='both',expand=True);view.reload();window.update()
            view.batch_box.current(len(view.groups)-1);view.select_group();window.update()
            view.filter.set('ทั้งหมด'); view.select_group(); window.update()
            original=list(view.page_indexes)
            view.confirm([original[0]])
            self.assertEqual(view.page_indexes,original)
            view.confirm_page()
            self.assertEqual(len(ReviewState(self.root).data['confirmed']),25)
            self.assertEqual(view.indexes, list(range(30)))
            self.assertEqual(view.page_indexes, list(range(25, 30)))
            self.assertEqual(view.status(25),'รอตรวจ')
            view.card_size.set('เล็ก');view.layout_change();window.update()
            view.expand(25);window.update()
            reopened=QuickImageReview(window,self.root);reopened.reload()
            self.assertEqual(reopened.card_size.get(),'เล็ก')
            self.assertEqual(len(reopened.page_indexes),5)
            self.assertEqual(reopened.rows[reopened.page_indexes[0]]['word'],'w25')
            (self.root/'visual/images/0026.webp').unlink()
            reopened.filter.set('ทั้งหมด');reopened.reload()
            self.assertEqual(reopened.status(25),'ไม่มีรูป')
        finally: window.destroy()


if __name__=='__main__': unittest.main()
