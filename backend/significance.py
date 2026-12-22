"""Synchronize persisted replacement classes while keeping reversible assignments."""
from dataclasses import dataclass

from . import models


@dataclass(frozen=True)
class Significance:
    word: int
    char: int

    @classmethod
    def load(cls, db):
        ids = dict(db.query(models.ClassCatalog.system_key, models.ClassCatalog.id)
                   .filter(models.ClassCatalog.system_key.isnot(None)).all())
        return cls(ids['insignificant'], ids['insignificant_char'])

    @staticmethod
    def manual(word):
        backup = word.significance_backup
        if backup and backup.get('chars') is None:
            return backup['class_id']
        return word.class_id

    @staticmethod
    def characters(word):
        return sorted(word.char_ops, key=lambda c: c.id)

    def unpack(self, word):
        """Expose independent assignments before matching new preset rules."""
        backup = word.significance_backup
        if not backup:
            return
        if backup.get('chars') is None:
            word.class_id = backup['class_id']
        else:
            for char, original in zip(self.characters(word), backup['chars'], strict=True):
                char.class_id = original
        word.significance_backup = None

    def sync(self, word, previous=None):
        if word.op_type != models.WordOpType.replace or not word.char_ops:
            word.significance_backup = None
            return
        chars = self.characters(word)
        if word.class_id == self.word:
            if word.significance_backup and word.significance_backup.get('chars') is not None:
                return
            word.significance_backup = dict(class_id=previous, chars=[c.class_id for c in chars])
            for char in chars:
                char.class_id = self.char
        elif all(c.class_id == self.char for c in chars):
            word.significance_backup = dict(class_id=word.class_id)
            word.class_id = self.word
        else:
            word.significance_backup = None

    def set_word(self, word, class_id):
        previous = self.manual(word)
        if previous == class_id:
            return
        self.unpack(word)
        word.class_id = class_id
        self.sync(word, previous)

    def changed_chars(self, word):
        # A restored character breaks the all-hidden condition. Keep other
        # occurrences exactly as they are, including other hidden characters.
        if word.significance_backup:
            if all(c.class_id == self.char for c in word.char_ops):
                return
            word.class_id = word.significance_backup['class_id']
            word.significance_backup = None
        self.sync(word)
