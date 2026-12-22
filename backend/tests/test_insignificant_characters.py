from fastapi import HTTPException
from pydantic import ValidationError

from backend import models, schemas
from backend.routers.classes import create_class, update_class_override
from backend.routers.comparisons import (
    read_comparison, save_comparison, update_char_op, update_char_op_group, update_word_op,
)
from backend.routers.stats import get_comparison_stats
from backend.tests.test_comparison_import import ComparisonDatabaseTestCase

CHANGE = dict(op_type='change', from_str='ѣ', to_str='е')


class CharacterSignificanceTests(ComparisonDatabaseTestCase):
    def setUp(self):
        super().setUp()
        self.hidden = self.db.query(models.ClassCatalog).filter_by(system_key='insignificant_char').one().id
        self.word_hidden = self.db.query(models.ClassCatalog).filter_by(system_key='insignificant').one().id
        self.comp = self.upload([
            dict(op_type='replace', base_token='вѣрѣ', other_token='вере', char_ops=[CHANGE, CHANGE]),
            dict(op_type='replace', base_token='вѣка', other_token='века', char_ops=[CHANGE]),
            dict(op_type='replace', base_token='а', other_token='аб',
                 char_ops=[dict(op_type='insert', from_str='', to_str='б')]),
            dict(op_type='replace', base_token='А', other_token='а', char_ops=[]),
        ])
        self.ids = [c.id for w in self.comp.word_ops for c in w.char_ops]

    def read(self):
        return read_comparison(self.comp.id, self.user, self.db).word_ops

    def group(self, ids):
        return update_char_op_group(self.comp.id, schemas.CharOpGroupUpdate(
            **CHANGE, class_id=self.hidden, char_op_ids=ids), self.user, self.db)

    def stats(self, mode):
        return get_comparison_stats(self.comp.id, self.user, self.db, significance=mode)

    def test_individual_occurrences_in_same_word_and_independent_stats(self):
        self.group([self.ids[1], self.ids[2]])
        words = self.read()
        self.assertEqual([c.class_id for c in words[0].char_ops], [None, self.hidden])
        self.assertEqual([w.effective_class_id for w in words], [None, self.word_hidden, None, None])
        hidden = self.stats('insignificant')
        self.assertEqual(hidden.totals.replace, 1)
        self.assertEqual(hidden.word_class_distribution[0].class_id, self.word_hidden)
        self.assertEqual(hidden.top_char_ops[0].count, 2)
        self.assertEqual(hidden.class_distribution[0].count, 2)
        self.assertEqual(self.stats('significant').totals.replace, 3)
        self.assertEqual(sum(c.count for c in self.stats('significant').top_char_ops), 2)

    def test_automatic_class_is_reversible_even_after_save_and_json_round_trip(self):
        prior = create_class(schemas.ClassCreate(kind='word', display_name='Стиль', color_hex='#123456'),
                             self.user, self.db)
        update_word_op(self.comp.word_ops[0].id, schemas.WordClassUpdate(class_id=prior.id), self.user, self.db)
        self.group(None)  # legacy whole-group request
        payload = [w.model_dump(mode='json') for w in self.read()]
        save_comparison(self.comp.id, schemas.ComparisonSaveRequest(word_ops=payload), self.user, self.db)
        self.assertEqual(self.read()[0].effective_class_id, self.word_hidden)
        imported = self.upload(payload)
        for comp in (self.comp, imported):
            word = read_comparison(comp.id, self.user, self.db).word_ops[0]
            self.assertEqual(word.word_class.display_name, 'Стиль')
            self.assertEqual(word.effective_class_id, self.word_hidden)
            update_char_op(word.char_ops[0].id, schemas.CharOpUpdate(class_id=None), self.user, self.db)
            shown = read_comparison(comp.id, self.user, self.db).word_ops[0]
            self.assertEqual(shown.effective_class_id, word.class_id)
            self.assertEqual(shown.char_ops[1].class_id, self.hidden)

    def test_restoring_one_character_restores_word_and_only_that_character(self):
        update_word_op(self.comp.word_ops[0].id, schemas.WordClassUpdate(class_id=self.word_hidden), self.user, self.db)
        self.assertEqual(self.stats('insignificant').top_char_ops[0].count, 2)
        self.assertEqual(self.stats('insignificant').class_distribution[0].class_id, self.hidden)
        self.assertEqual([self.db.get(models.ComparisonCharOp, i).class_id for i in self.ids[:2]],
                         [self.hidden, self.hidden])
        update_char_op(self.ids[0], schemas.CharOpUpdate(class_id=None), self.user, self.db)
        word = self.read()[0]
        self.assertIsNone(word.effective_class_id)
        self.assertEqual([c.class_id for c in word.char_ops], [None, self.hidden])

    def test_stored_word_class_tracks_all_changes_and_restores_prior_class(self):
        cls = create_class(schemas.ClassCreate(kind='word', display_name='Стиль', color_hex='#112233'),
                           self.user, self.db)
        word_id = self.comp.word_ops[0].id
        update_word_op(word_id, schemas.WordClassUpdate(class_id=cls.id), self.user, self.db)
        self.group([self.ids[0]])
        self.assertEqual(self.db.get(models.ComparisonWordOp, word_id).class_id, cls.id)
        self.group([self.ids[1]])
        self.assertEqual(self.db.get(models.ComparisonWordOp, word_id).class_id, self.word_hidden)
        self.assertIsNone(self.db.get(models.ComparisonWordOp, self.comp.word_ops[-1].id).class_id)
        update_char_op(self.ids[1], schemas.CharOpUpdate(class_id=None), self.user, self.db)
        self.assertEqual(self.db.get(models.ComparisonWordOp, word_id).class_id, cls.id)

    def test_forced_characters_restore_distinct_classes_after_save_and_export(self):
        cls = create_class(schemas.ClassCreate(kind='char', display_name='Орфография', color_hex='#112233'),
                           self.user, self.db)
        update_char_op(self.ids[0], schemas.CharOpUpdate(class_id=cls.id), self.user, self.db)
        self.group([self.ids[1]])
        word_id = self.comp.word_ops[0].id
        prior = create_class(schemas.ClassCreate(kind='word', display_name='Образец', color_hex='#112233'),
                             self.user, self.db)
        update_word_op(word_id, schemas.WordClassUpdate(class_id=prior.id), self.user, self.db)
        for _ in range(2):
            update_word_op(word_id, schemas.WordClassUpdate(class_id=self.word_hidden), self.user, self.db)
        payload = [w.model_dump(mode='json') for w in self.read()]
        self.assertEqual([c['class_id'] for c in payload[0]['char_ops']], [self.hidden] * 2)
        save_comparison(self.comp.id, schemas.ComparisonSaveRequest(word_ops=payload), self.user, self.db)
        for comp in (self.comp, self.upload(payload)):
            word = read_comparison(comp.id, self.user, self.db).word_ops[0]
            self.assertEqual([c.class_id for c in word.char_ops], [self.hidden] * 2)
            self.assertEqual(word.significance_backup.word_class.display_name, 'Образец')
            restored = update_word_op(word.id, schemas.WordClassUpdate(class_id=None), self.user, self.db)
            self.assertEqual(restored.char_ops[1].class_id, self.hidden)
            self.assertIsNone(restored.effective_class_id)
            if comp.id == self.comp.id:
                self.assertEqual(restored.char_ops[0].class_id, cls.id)
            else:
                self.assertEqual(self.db.get(models.ClassCatalog, restored.char_ops[0].class_id).kind, 'char')

    def test_empty_stale_foreign_and_mismatched_selections_are_atomic(self):
        with self.assertRaises(ValidationError):
            self.group([])
        other = self.upload([dict(op_type='replace', base_token='вѣка', other_token='века', char_ops=[CHANGE])])
        for wrong in (self.ids[-1], other.word_ops[0].char_ops[0].id, 2147483647):
            with self.assertRaises(HTTPException) as exc:
                self.group([self.ids[0], wrong])
            self.assertEqual(exc.exception.status_code, 409)
            self.assertIsNone(self.read()[0].char_ops[0].class_id)

    def test_protected_and_not_usable_as_word_class(self):
        with self.assertRaises(HTTPException):
            update_class_override(self.hidden, schemas.ClassOverrideUpdate(hidden=True), self.user, self.db)
        with self.assertRaises(HTTPException):
            update_word_op(self.comp.word_ops[0].id, schemas.WordClassUpdate(class_id=self.hidden), self.user, self.db)
