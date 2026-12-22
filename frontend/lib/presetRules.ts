import type { WordOp } from '@/app/utils/wordOpLogic';

export type Kind = 'char' | 'word';
export interface Rule {
  kind: Kind;
  op_type: string;
  from_str: string;
  to_str: string;
  class_id: number | null;
  context_mode: 'legacy' | 'exact' | 'all';
  base_word: string | null;
  other_word: string | null;
}
export interface PresetState {
  preset_name: string | null;
  preset_rules: Rule[];
  preset_removed: Rule[];
  preset_modified: boolean;
  preset_revision: number;
}

export const titles = { char: 'Посимвольный пресет', word: 'Словесный пресет' };
export const pair = (a: string | null, b: string | null) => (a || '∅') + ' ↔ ' + (b || '∅');
export const changeKey = (r: Rule) => JSON.stringify([r.kind, r.op_type === 'insert' ? 'delete' : r.op_type,
  ...[r.from_str, r.to_str].sort()]);
export const contextKey = (r: Rule) => JSON.stringify([r.base_word, r.other_word].sort());
export const ruleKey = (r: Rule) => changeKey(r) + contextKey(r) + (r.context_mode === 'all');
export const groupKey = (r: Rule) => JSON.stringify([changeKey(r), r.class_id, r.context_mode, !!r.base_word]);
export const label = (r: Rule) => pair(r.from_str, r.to_str);

export function grouped(rules: Rule[]) {
  const result = new Map<string, Rule[]>();
  rules.forEach(r => {
    const key = groupKey(r);
    if (!result.has(key)) result.set(key, []);
    result.get(key)!.push(r);
  });
  return Array.from(result.values());
}

export interface Occurrence {
  rule: Rule;
  word: number;
  char: number;
  count: number;
}

export function collect(words: WordOp[], kind: Kind) {
  const candidates = new Map<string, Occurrence>();
  const contexts = new Map<string, Map<string, Occurrence>>();
  function record(rule: Rule, word: number, char: number) {
    const op = changeKey(rule);
    if (!contexts.has(op)) contexts.set(op, new Map());
    function add(map: Map<string, Occurrence>, key: string) {
      const found = map.get(key);
      if (found) found.count++;
      else map.set(key, { rule, word, char, count: 1 });
    }
    add(contexts.get(op)!, contextKey(rule));
    if (rule.class_id) add(candidates, ruleKey(rule) + '/' + rule.class_id);
  }
  words.forEach((w, index) => {
    if (kind === 'word') {
      if (w.op_type !== 'equal') record({ kind, op_type: w.op_type, from_str: w.base_token || '', to_str: w.other_token || '',
        base_word: null, other_word: null, context_mode: 'legacy', class_id: w.class_id ?? null }, index, -1);
      return;
    }
    [w, ...(w.transpose_parts || [])].forEach(part => {
      if (!part.base_token || !part.other_token) return;
      part.char_ops.forEach((c, char) => record({ kind, op_type: c.op_type, from_str: c.from_str, to_str: c.to_str,
        base_word: part.base_token, other_word: part.other_token, context_mode: 'exact', class_id: c.class_id }, index, char));
    });
  });
  return { candidates: Array.from(candidates.values()), contexts };
}
