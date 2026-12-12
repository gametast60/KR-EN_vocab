import json
import sys
import tempfile
import tkinter as tk
import unittest
from pathlib import Path
from types import SimpleNamespace
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'VocabularyStudio/app'))
from quick_image_review import catalog_rows, review_groups, read_picture, parse_range, range_indexes
from vocab_studio_data import FILES


class QuickImageReviewTests(unittest.TestCase):
    def test_source_order_not_image_order_and_no_word_skipped(self):
        repo = SimpleNamespace(records={
            ('topik1', 'first'): [dict(start=10, data=dict(word='first', meaning='แรก', imageId='0301'))],
            ('topik1', 'third'): [dict(start=30, data=dict(word='third', meaning='สาม', imageId='0200'))],
            ('topik1', 'missing'): [dict(start=20, data=dict(word='missing', meaning='ไม่มีรูป'))],
            ('topik1', 'after'): [dict(start=40, data=dict(word='after', meaning='ถัดไป'))],
        })
        rows = catalog_rows(repo, 'topik1')
        self.assertEqual([r['word'] for r in rows], ['first', 'missing', 'third', 'after'])
        groups = review_groups(rows, [dict(ids=['0200', '0301'], label='ชุดล่าสุด')])
        self.assertEqual(groups[0][1], [0, 1, 2, 3])

    def test_direct_additions_override_older_studio_history(self):
        rows = [dict(word='old', imageId='0100'), dict(word='gap', imageId='0103'),
                dict(word='new', imageId='0101'), dict(word='missing'), dict(word='newer', imageId='0102'),
                dict(word='next'), dict(word='later')]
        groups = review_groups(rows, [dict(ids=['0100'], label='เก่า')])
        self.assertIn('ล่าสุดจากคลัง', groups[0][0])
        # Fill the requested window across the boundary of the previous batch.
        self.assertEqual(groups[0][1], [0, 1, 2, 3, 4, 5])
        self.assertEqual(review_groups(rows, [], 3)[0][1], [1, 2, 3, 4])
        self.assertEqual(groups[-1][1], list(range(7)))

    def test_latest_counts_distinct_ids_and_excludes_older_backfills(self):
        rows = [dict(imageId=f'{i:04}') for i in [581, 480, 581, *range(481, 581)]]
        for limit in (25, 30, 50, 80, 100):
            indexes = review_groups(rows, [], limit)[0][1]
            self.assertEqual(indexes, [0, 2, *range(len(rows)-limit+1, len(rows))])
            self.assertEqual(len({rows[i]['imageId'] for i in indexes}), limit)

    def test_range_is_inclusive_in_source_order(self):
        rows = [dict(imageId=f'{i:04}') for i in [581, 551, 552, 552, 582, 560]] + [{}]
        for text in ('0552-0581', ' 0552 – 0581 '):
            self.assertEqual(range_indexes(rows, parse_range(text)), [0, 2, 3, 5])
        self.assertEqual(range_indexes(rows, parse_range('0552')), [2, 3])
        for text in ('0581-0552', '0552-', 'abc', '1-2-3'):
            with self.assertRaises(ValueError):
                parse_range(text)

    def test_saved_batch_priority_and_fallback_without_history(self):
        rows = [dict(word='one', imageId='0001'), dict(word='two', imageId='0002')]
        groups = review_groups(rows, [dict(ids=['0001'], label='ล่าสุด'), dict(ids=['0002'], label='เก่า')])
        self.assertEqual(groups[0][1], [0])
        self.assertEqual(review_groups(rows, [])[0][1], [0, 1])
        self.assertEqual(review_groups([dict(word='no image')], [])[0][1], [0])
        self.assertEqual(review_groups([], [])[0][1], [])

    def test_missing_corrupt_and_real_extension(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory); images = root / 'visual/images'; images.mkdir(parents=True)
            Image.new('RGB', (30, 40), 'red').save(images / '0001.png')
            (images / '0002.webp').write_bytes(b'not an image')
            self.assertEqual(read_picture(root, dict(imageId='0001', imageExtension='png')).size, (30, 40))
            for row in ({}, dict(imageId='0001'), dict(imageId='0002'), dict(imageId='9999'),
                        dict(imageId='../0001'), dict(imageId='0001', imageExtension='../png')):
                self.assertIsNone(read_picture(root, row))

    def test_current_checkout_recent_span(self):
        from vocab_studio_data import Repository
        from studio_review import saved_batches
        repo = Repository(ROOT)
        rows = catalog_rows(repo, 'topik1')
        # Regression fixture only: these IDs are not hardcoded in the feature.
        ids = {r.get('imageId') for r in rows}
        if not {'0496', '0506'} <= ids or max(int(i) for i in ids if i and i.isdigit()) != 506:
            self.skipTest('Current checkout has no direct-import regression sample')
        indexes = review_groups(rows, saved_batches(repo))[0][1]
        selected = [rows[i] for i in indexes]
        for word in ('마지막', '만지다', '많다'):
            self.assertIn(word, [r['word'] for r in selected])
        self.assertEqual(indexes, sorted(indexes))


if __name__ == '__main__':
    unittest.main()
