import json
import tkinter as tk
import unittest
from unittest.mock import patch

import test_quick_review_actions as fixture
from quick_review_data import ReviewState, fingerprint
from shared_image_review import COLORS, SharedImageReview, detach, shared_groups
from word_editor import WordEditor, edit_values, save_edit
from vocab_studio import Studio
from vocab_studio_data import FILES, Repository


class SharedReviewTests(unittest.TestCase):
    def setUp(self):
        data = fixture.QuickReviewActions()
        data.setUp()
        self.addCleanup(data.tearDown)
        self.root = data.root
        (self.root / 'VocabularyStudio/data/review_queue.json').write_text(
            json.dumps([dict(item, meaning='คำ') for item in data.queue]), encoding='utf-8')
        self.repo = Repository(self.root)
        self.row = data.row()

    def open_grid(self):
        window = tk.Tk()
        self.addCleanup(window.destroy)
        window.withdraw()
        self.app = Studio(window, self.root)
        self.app.tabs.select(self.app.quick_review)
        window.update()
        return self.app.quick_review

    def open_view(self):
        grid = self.open_grid()
        with patch('tkinter.messagebox.showerror', side_effect=AssertionError):
            self.app.shared_button.invoke()
        grid.update()
        return next(w for w in grid.winfo_children() if isinstance(w, SharedImageReview))

    def grid_editor(self, grid, index):
        button = grid.cards[index]['edit']
        self.assertEqual(button['text'], 'แก้ไขคำศัพท์')
        button.invoke()
        grid.update()
        return next(w for w in grid.winfo_children() if isinstance(w, WordEditor))

    def test_grid_editor_on_second_page(self):
        grid = self.open_grid()
        grid.batch_box.current(len(grid.groups)-1)
        grid.filter.set('ทั้งหมด')
        grid.select_group()
        grid.move(1)
        grid.confirm([26])
        editor = self.grid_editor(grid, 26)
        self.assertEqual(editor.fields['word'].get(), 'w26')
        editor.fields['sentence'].insert('end', ' Updated.')
        editor.fields['translate'].insert('end', ' ใหม่')
        editor.save()
        self.assertIsNone(grid.grab_current())
        self.assertEqual(grid.status(26), 'ยืนยันแล้ว')
        self.assertTrue(grid.rows[26]['sentence'].endswith('Updated.'))
        self.assertTrue(grid.rows[26]['translate'].endswith('ใหม่'))
        editor = self.grid_editor(grid, 26)
        editor.fields['meaning'].insert('end', ' แก้ไข')
        editor.save()
        self.assertEqual(grid.status(26), 'รอตรวจ')
        self.assertEqual(grid.position, 1)
        self.assertEqual(grid.page_indexes, list(range(25, 30)))
        self.assertEqual(grid.rows[26]['imageId'], '0027')
        self.assertEqual(grid.rows[25], self.repo.unique('topik1', 'w25')['data'])

    def test_grid_editor_without_picture(self):
        detach(self.repo, 'topik1', self.row, fingerprint(self.root, self.row))
        grid = self.open_grid()
        grid.batch_box.current(len(grid.groups)-1)
        grid.filter.set('ไม่มีรูป')
        grid.select_group()
        editor = self.grid_editor(grid, 0)
        editor.fields['word'].insert('end', 'new')
        with patch('tkinter.messagebox.askyesno', return_value=True):
            editor.save()
        self.assertEqual(grid.rows[0]['word'], 'w0new')
        self.assertNotIn('imageId', grid.rows[0])
        self.assertEqual(grid.status(0), 'ไม่มีรูป')
        editor = self.grid_editor(grid, 0)
        editor.fields['meaning'].insert('end', ' cancel')
        editor.cancel()
        self.assertIsNone(grid.grab_current())
        self.assertEqual(Repository(self.root).unique('topik1', 'w0new')['data'], grid.rows[0])

    def editor(self, view):
        next(button for button in view.actions if button['text'] == 'แก้ไขคำศัพท์').invoke()
        view.update()
        return next(w for w in view.winfo_children() if isinstance(w, WordEditor))

    def test_editor_sentence_then_meaning_preserves_other_word(self):
        view = self.open_view()
        view.bulk.invoke()
        view.words.selection_set('1')
        editor = self.editor(view)
        editor.fields['sentence'].insert('1.0', 'We shared an apple.')
        editor.fields['translate'].insert('1.0', 'เราแบ่งแอปเปิลกัน')
        with patch('tkinter.messagebox.showerror', side_effect=AssertionError):
            editor.save()
        self.assertEqual(view.selected()[0], 1)
        self.assertEqual(view.selected()[2]['sentence'], 'We shared an apple.')
        self.assertEqual(view.selected()[2]['translate'], 'เราแบ่งแอปเปิลกัน')
        self.assertEqual(view.counts['0001'], 2)
        editor = self.editor(view)
        editor.fields['meaning'].insert('end', 'กัน')
        with patch('tkinter.messagebox.showerror', side_effect=AssertionError):
            editor.save()
        self.assertEqual(view.selected()[2]['meaning'], 'ร่วมกัน')
        self.assertEqual(view.counts['0001'], 1)
        self.assertEqual(view.words.set('0', 'สถานะ'), 'ยืนยันแล้ว')
        self.assertEqual(view.words.set('1', 'สถานะ'), 'รอตรวจ')
        self.assertEqual(view.repo.original[FILES['topik1']], self.repo.original[FILES['topik1']])
        view.close()

    def test_editor_rename_cancel_save_queue_and_undo(self):
        from vocab_studio_data import undo_latest
        view = self.open_view()
        editor = self.editor(view)
        editor.fields['word'].insert('end', 'new')
        with patch('tkinter.messagebox.askyesno', return_value=False):
            editor.save()
        self.assertEqual(Repository(self.root).original, self.repo.original)
        with patch('tkinter.messagebox.askyesno', return_value=True), patch(
                'tkinter.messagebox.showerror', side_effect=AssertionError):
            editor.save()
        updated = Repository(self.root)
        self.assertEqual(updated.unique('topik1', 'w0new')['data'], dict(self.row, word='w0new'))
        self.assertEqual(json.loads(updated.queue_bytes)[0]['key'], 'topik1:w0new')
        self.assertEqual(json.loads(updated.queue_bytes)[1:], json.loads(self.repo.queue_bytes)[1:])
        undo_latest(self.root)
        self.assertEqual(Repository(self.root).original, self.repo.original)
        self.assertEqual(Repository(self.root).queue_bytes, self.repo.queue_bytes)

    def test_edit_validation_and_concurrent_write(self):
        fp = fingerprint(self.root, self.row)
        for changes in [dict(word='W1'), dict(meaning=' '), dict(word=''), dict(sentence='single')]:
            with self.assertRaises(ValueError):
                save_edit(self.repo, 'topik1', self.row, dict(edit_values(self.row), **changes), fp)
        path = self.root / FILES['topik1']
        external = path.read_bytes() + b'\n// external'
        path.write_bytes(external)
        with self.assertRaises(ValueError):
            save_edit(self.repo, 'topik1', self.row, dict(edit_values(self.row), meaning='ใหม่'), fp)
        self.assertEqual(path.read_bytes(), external)

    def test_legacy_sentence_keeps_unknown_fields_and_image(self):
        path = self.root / FILES['topik1']
        row = dict(self.row, sentense='Old example.', unknown='keep', sentenceAnswer='Old')
        del row['sentence']
        path.write_text('var flashVocabData1 = ' + json.dumps([row]) + ';', encoding='utf-8-sig')
        repo = Repository(self.root)
        row = repo.unique('topik1', 'w0')['data']
        save_edit(repo, 'topik1', row, dict(edit_values(row), sentence='New example.'),
                  fingerprint(self.root, row))
        self.assertTrue(path.read_bytes().startswith(b'\xef\xbb\xbf'))
        data = json.loads(path.read_text(encoding='utf-8-sig').split(' = ')[1][:-1])[0]
        self.assertEqual(data['sentense'], 'New example.')
        self.assertNotIn('sentence', data)
        self.assertNotIn('sentenceAnswer', data)
        self.assertEqual(data['unknown'], 'keep')
        self.assertEqual(data['imageId'], '0001')

    def test_studio_entry_confirm_and_detach_through_last_word(self):
        view = self.open_view()
        self.assertEqual(view.ids, ['0001'])
        view.query.set('nothing')
        self.assertEqual(view.ids, [])
        view.query.set('SHARED')
        self.assertEqual(view.ids, ['0001'])
        view.query.set('')
        self.assertIsNotNone(view.photo)
        self.assertEqual([level for level, _ in view.rows], ['topik1', 'english_a1'])
        with patch('tkinter.messagebox.showinfo') as info:
            view.example()
            self.assertIn(self.row['sentence'], info.call_args.args[1])
        view.words.selection_set('1')
        view.confirm()
        self.assertEqual(view.images.itemcget(0, 'background'), COLORS['partial'][0])
        view.reload()
        self.assertEqual(view.words.set('1', 'สถานะ'), 'ยืนยันแล้ว')
        self.assertEqual(view.words.set('0', 'สถานะ'), 'รอตรวจ')
        confirmed = ReviewState(self.root).original
        picture = self.root / 'visual/images/0001.webp'
        original = picture.read_bytes()
        with patch('tkinter.messagebox.askyesno', return_value=True):
            view.unlink()
            self.assertEqual(len(view.rows), 1)
            self.assertIn('1/1', view.images.get(0))
            self.assertEqual(view.images.itemcget(0, 'background'), COLORS['done'][0])
            self.assertEqual(view.progress['value'], 100)
            self.assertEqual(view.words.set('0', 'สถานะ'), 'ยืนยันแล้ว')
            self.assertEqual(view.repo.original[FILES['english_a1']], self.repo.original[FILES['english_a1']])
            view.unlink()
        self.assertEqual(view.ids, [])
        self.assertEqual(view.progress['value'], 0)
        self.assertEqual(str(view.bulk['state']), 'disabled')
        view.close()
        updated = Repository(self.root)
        self.assertEqual(updated.unique('topik1', 'w0')['data'],
                         {k: v for k, v in self.row.items() if k != 'imageId'})
        self.assertNotIn('imageId', updated.unique('english_a1', 'shared')['data'])
        self.assertEqual(picture.read_bytes(), original)
        self.assertEqual(ReviewState(self.root).original, confirmed)
        self.assertEqual(updated.queue_bytes, self.repo.queue_bytes)

    def add_words(self, ids):
        path = self.root / FILES['english_a2']
        rows = [dict(word='extra' + str(i), meaning='เพิ่ม', imageId=key) for i, key in enumerate(ids)]
        path.write_text('var flashVocabDataEnA2 = ' + json.dumps(rows) + ';', encoding='utf-8')

    def test_bulk_skip_completed_wrap_and_filter(self):
        self.add_words(['0002', '0003'])
        view = self.open_view()
        self.assertEqual(view.ids, ['0001', '0002', '0003'])
        self.assertEqual(view.images.itemcget(0, 'background'), COLORS['new'][0])
        view.next.invoke()
        view.bulk.invoke()
        self.assertEqual(view.current, '0003')
        self.assertEqual(view.progress['value'], 33)
        view.previous.invoke()
        view.previous.invoke()
        with patch('tkinter.messagebox.askyesno') as ask:
            view.bulk.invoke()
            ask.assert_not_called()
        self.assertEqual(view.current, '0003')
        self.assertEqual(view.progress['value'], 67)
        view.mode.set('ตรวจครบแล้ว')
        self.assertEqual(view.ids, ['0001', '0002'])
        self.assertTrue(all(view.words.tag_has('done', i) for i in ('0', '1')))
        view.query.set('shared')
        self.assertEqual(view.ids, ['0001'])
        view.query.set('')
        view.mode.set('ยังตรวจไม่ครบ')
        self.assertEqual(view.ids, ['0003'])
        view.bulk.invoke()
        self.assertEqual(view.ids, [])
        self.assertEqual(view.progress['value'], 100)
        self.assertEqual(len(ReviewState(self.root).data['confirmed']), 6)
        view.mode.set('ทั้งหมด')
        view.reload()
        self.assertEqual(view.counts, {'0001': 2, '0002': 2, '0003': 2})

    def test_added_word_and_detach_update_live_counts(self):
        view = self.open_view()
        view.bulk.invoke()
        self.add_words(['0001'])
        view.reload()
        self.assertIn('2/3', view.images.get(0))
        self.assertEqual(view.images.itemcget(0, 'background'), COLORS['partial'][0])
        self.assertEqual(view.words.set('2', 'สถานะ'), 'รอตรวจ')
        view.words.selection_set('2')
        with patch('tkinter.messagebox.askyesno', return_value=True):
            view.unlink()
        self.assertIn('2/2', view.images.get(0))
        self.assertEqual(view.images.itemcget(0, 'background'), COLORS['done'][0])
        self.assertEqual(view.progress['value'], 100)
        view.mode.set('ยังตรวจไม่ครบ')
        self.assertEqual(view.ids, [])
        view.mode.set('ทั้งหมด')
        path = self.root / FILES['english_a1']
        path.write_text('var flashVocabDataEnA1 = ' + json.dumps([
            dict(word='shared', meaning='เปลี่ยน', imageId='0001')]) + ';', encoding='utf-8')
        view.reload()
        self.assertEqual(view.counts['0001'], 1)
        fixture.Image.new('RGB', (20, 20), 'blue').save(self.root / 'visual/images/0001.webp')
        view.reload()
        self.assertEqual(view.counts['0001'], 0)

    def test_wrap_and_detach_under_incomplete_filter(self):
        self.add_words(['0002'])
        view = self.open_view()
        view.next.invoke()
        view.bulk.invoke()
        self.assertEqual(view.current, '0001')
        view.mode.set('ยังตรวจไม่ครบ')
        view.confirm()
        view.words.selection_set('1')
        with patch('tkinter.messagebox.askyesno', return_value=True):
            view.unlink()
        self.assertEqual(view.ids, [])
        view.mode.set('ตรวจครบแล้ว')
        self.assertEqual(view.ids, ['0001', '0002'])
        self.assertIn('1/1', view.images.get(0))

    def test_bulk_rejects_stale_state_without_partial_save(self):
        view = self.open_view()
        view.fps[-1] = 'stale'
        with self.assertRaises(ValueError):
            view.confirm_all()
        self.assertEqual(ReviewState(self.root).data['confirmed'], {})
        view.reload()
        ReviewState(self.root).remember({'page': 3})
        with self.assertRaises(ValueError):
            view.confirm_all()
        self.assertEqual(ReviewState(self.root).data['confirmed'], {})

    def test_groups_include_every_level_and_ignore_unlinked_words(self):
        for level, file in FILES.items():
            rows = [dict(word=level, meaning='คนละความหมาย', imageId='0001'), dict(word='none', meaning='ไม่มี')]
            (self.root / file).write_text('var words = ' + json.dumps(rows), encoding='utf-8')
        groups = shared_groups(Repository(self.root))
        self.assertEqual(list(groups), ['0001'])
        self.assertEqual([level for level, _ in groups['0001']], list(FILES))

    def test_concurrent_edit_during_validation_is_preserved(self):
        path = self.root / FILES['topik1']
        external = path.read_bytes() + b'\n// new batch'
        with patch.object(self.repo, 'validate', side_effect=lambda _: path.write_bytes(external)):
            with self.assertRaises(ValueError):
                detach(self.repo, 'topik1', self.row, fingerprint(self.root, self.row))
        self.assertEqual(path.read_bytes(), external)

    def test_pending_import_blocks_detach(self):
        pending = self.root / 'VocabularyStudio/data/pending_images.json'
        pending.write_text(json.dumps({'images': {'visual/images/0001.webp': {}}}))
        with self.assertRaisesRegex(ValueError, 'นำเข้า'):
            detach(Repository(self.root), 'topik1', self.row, fingerprint(self.root, self.row))
        self.assertEqual(Repository(self.root).original, self.repo.original)
