"""Per-comparison rule snapshots, independent of subsequent library edits."""
import json
from collections import Counter
from copy import deepcopy

from fastapi import HTTPException

from . import models, schemas
from .significance import Significance
from .preset_matching import PresetMatcher, operation_key, context_key, value


def active_rules(preset):
    if not preset:
        return []
    return [schemas.PresetRuleBase.model_validate(r, from_attributes=True).model_dump()
            for r in sorted(preset.rules, key=lambda r: r.id) if not r.is_deleted]


def identity(rule):
    key = operation_key(rule['op_type'], rule['from_str'], rule['to_str'])
    context = context_key(rule['base_word'] or '', rule['other_word'] or '')
    return rule['kind'], key, context, rule['context_mode'] == 'all'


def signature(rule):
    return identity(rule), rule['context_mode'], rule['class_id']


def same_rules(left, right):
    return Counter(map(signature, left)) == Counter(map(signature, right))


def validate_rules(items, previous, classes):
    existing = set(map(signature, previous))
    seen = set()
    result = []
    for item in items:
        rule = item.model_dump()
        key = identity(rule)
        if item.is_deleted or key in seen:
            raise HTTPException(422, 'Для одного изменения и контекста можно выбрать только один класс.')
        seen.add(key)
        cls = classes.get(item.class_id)
        if not cls or cls.kind != item.kind:
            if signature(rule) not in existing:
                raise HTTPException(422, 'Выберите доступный класс нужного типа.')
        if item.op_type == 'change' and item.kind != 'char' or item.op_type in ('replace', 'transpose') and item.kind != 'word':
            raise HTTPException(422, 'Недопустимый тип изменения.')
        if item.kind == 'word' or item.context_mode == 'all':
            if item.base_word or item.other_word or item.kind == 'word' and item.context_mode != 'legacy':
                raise HTTPException(422, 'Для этого правила нельзя задать пару контекста.')
        elif not (item.base_word and item.other_word) and signature(rule) not in existing:
            raise HTTPException(422, 'Выберите контекст или отметьте «Все контексты».')
        result.append(rule)
    return result


def apply_changes(comp, previous, rules, classes):
    """Only change affected matches. Restore manual labels when a rule stops matching.

    IDs change on structural saves. Use token positions and occurrence number
    instead, including for imported comparisons that have no token indices.
    """
    before = PresetMatcher(previous, classes)
    after = PresetMatcher(rules, classes)
    saved = (comp.preset_draft or {}).get('manual', {})
    manual = {}
    occurrences = Counter()

    def assign(record, key, old, new, kind):
        current = value(record, 'class_id')
        if old is None and new is None:
            return
        occurrences[key] += 1
        slot = json.dumps([key, occurrences[key]], ensure_ascii=False)
        if old == new:
            if slot in saved:
                manual[slot] = saved[slot]
            return
        original = current if old is None or current != old else saved.get(slot)
        if original is not None and (original not in classes or classes[original].kind != kind):
            original = None
        if new is not None and original is not None:
            manual[slot] = original
        assigned = new if new is not None else original
        if isinstance(record, dict):
            record['class_id'] = assigned
        else:
            record.class_id = assigned
            if kind == 'char':
                record.source = (models.CharOpSource.preset if new is not None else
                                 models.CharOpSource.manual if assigned else models.CharOpSource.classifier)

    def characters(word):
        pair = value(word, 'base_token'), value(word, 'other_token')
        chars = value(word, 'char_ops') or []
        if not isinstance(word, dict):
            chars = sorted(chars, key=lambda c: c.id)
        for i, char in enumerate(chars):
            args = value(char, 'op_type'), value(char, 'from_str'), value(char, 'to_str'), *pair
            key = ('char', value(word, 'base_index'), value(word, 'other_index'), i, *args)
            assign(char, key, before.character(*args), after.character(*args), 'char')

    builtins = {c.system_key: c.id for c in classes.values() if c.system_key}
    significance = Significance(builtins['insignificant'], builtins['insignificant_char'])
    for word in sorted(comp.word_ops, key=lambda w: w.order_index):
        backup = word.significance_backup
        significance.unpack(word)
        previous_class = word.class_id
        if previous_class == significance.word:
            previous_class = backup.get('class_id') if backup else None
        args = word.op_type.value, word.base_token, word.other_token
        key = ('word', word.base_index, word.other_index, *args)
        assign(word, key, before.word(*args), after.word(*args), 'word')
        characters(word)
        significance.sync(word, previous_class)
        if word.transpose_parts:
            parts = deepcopy(word.transpose_parts)
            for part in parts:
                characters(part)
            word.transpose_parts = parts
    return manual


def write_library_rules(preset, rules):
    """Keep unchanged IDs, retain removed rules for the library's restore action."""
    pending = {signature(r): r for r in rules}
    for row in sorted(preset.rules, key=lambda r: (r.is_deleted, r.id)):
        key = signature(schemas.PresetRuleBase.model_validate(row, from_attributes=True).model_dump())
        row.is_deleted = pending.pop(key, None) is None
    for rule in pending.values():
        preset.rules.append(models.PresetRule(**rule))
