"use client";

import { useMemo, useState } from 'react';
import { ArrowLeft, Check, Copy, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { WordOp } from '@/app/utils/wordOpLogic';
import { changeKey, collect, contextKey, grouped, Kind, label, Occurrence, pair, PresetState, Rule, ruleKey, titles } from '@/lib/presetRules';
import { apiErrorMessage } from '@/lib/errors';
import type { WordClass } from './WordClassSidebar';

interface Props {
  kind: Kind;
  comparison: PresetState & { word_ops: WordOp[] };
  classes: WordClass[];
  onChange: (rules: Rule[]) => Promise<void>;
  onPublish: (name?: string) => Promise<void>;
  onShow: (word: number, char: number) => void;
  onClose: () => void;
  busy: boolean;
}

const input = 'w-full min-w-0 rounded-lg bg-white border border-slate-300 px-3 py-2 focus:outline-violet-500';
const link = 'text-violet-700 font-medium hover:underline disabled:opacity-40';
const contextLabel = (r: Rule) => pair(r.base_word, r.other_word);

export default function PresetSidebar({ kind, comparison, classes, onChange, onPublish, onShow, onClose, busy }: Props) {
  const { preset_rules: rules, preset_name: name, preset_modified: modified, word_ops: words } = comparison;
  const [view, setView] = useState<'list' | 'add' | 'edit' | 'copy' | 'remove'>('list');
  const [query, setQuery] = useState('');
  const [newName, setNewName] = useState('');
  const [selection, setSelection] = useState<Rule[]>([]);
  const [editing, setEditing] = useState<Rule[]>([]);
  const [classId, setClassId] = useState<number | null>(null);
  const [global, setGlobal] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const { contexts, candidates } = useMemo(() => collect(words, kind), [words, kind]);
  const groups = useMemo(() => grouped(rules.filter(r => r.kind === kind)), [rules, kind]);
  const inPreset = useMemo(() => new Map(rules.map(r => [ruleKey(r), r])), [rules]);
  const catalogue = useMemo(() => new Map(classes.map(c => [c.id, c])), [classes]);
  const current = editing[0];
  const char = kind === 'char';
  const search = query.trim().toLocaleLowerCase();
  const matches = (r: Rule) => [label(r), contextLabel(r), catalogue.get(r.class_id || 0)?.display_name]
    .some(text => text?.toLocaleLowerCase().includes(search));
  const visible = groups.filter(group => group.some(matches));
  const options = useMemo(() => {
    const found = new Set(candidates.map(item => ruleKey(item.rule)));
    const removed = comparison.preset_removed.filter(r => r.kind === kind && !found.has(ruleKey(r)));
    return [...candidates, ...removed.map(rule => ({ rule, count: 0, word: -1, char: -1 }))];
  }, [candidates, comparison.preset_removed, kind]).filter(item => matches(item.rule));
  const available = options.filter(item => !inPreset.has(ruleKey(item.rule)));
  const selected = new Map(selection.map(r => [ruleKey(r), r]));
  const keepLegacy = current?.context_mode === 'legacy' && current.base_word &&
    editing.length === selection.length && editing.every(r => selected.has(ruleKey(r)));
  const allMarked = useMemo(() => {
    if (view !== 'copy' || rules.length) return [];
    const unique = new Map<string, Rule>();
    (['char', 'word'] as const).forEach(type => collect(words, type).candidates.forEach(({ rule }) => {
      if (!unique.has(ruleKey(rule))) unique.set(ruleKey(rule), rule);
    }));
    return Array.from(unique.values());
  }, [words, rules, view]);
  const contextOptions = new Map<string, Occurrence>(current ? contexts.get(changeKey(current)) : []);
  editing.forEach(rule => {
    if (rule.base_word && !contextOptions.has(contextKey(rule))) {
      contextOptions.set(contextKey(rule), { rule, word: -1, char: -1, count: 0 });
    }
  });
  const contextItems = Array.from(contextOptions.values()).filter(item => contextLabel(item.rule).toLowerCase().includes(search));
  const others = rules.filter(rule => !editing.includes(rule));
  const occupied = new Set(others.map(ruleKey));
  const availableContexts = contextItems.filter(item => !occupied.has(ruleKey(item.rule)));
  const globalRule: Rule = { ...current, class_id: classId, context_mode: 'all', base_word: null, other_word: null };

  function open(next: typeof view, group: Rule[] = []) {
    setEditing(group);
    setView(next);
    setQuery(''); setMessage(''); setError(''); setNewName('');
    setClassId(group[0]?.class_id ?? null);
    setGlobal(group[0]?.context_mode === 'all');
    setSelection(group.filter(r => !!r.base_word));
  }
  function addSelected(items: Occurrence[], checked: boolean) {
    const next = new Map(selection.map(r => [ruleKey(r), r]));
    items.forEach(({ rule }) => {
      const key = ruleKey(rule);
      if (!checked) next.delete(key);
      else if (items.length === 1 || !next.has(key)) next.set(key, rule);
    });
    setSelection(Array.from(next.values()));
  }
  async function run(action: () => Promise<void>, success: string, next: typeof view = 'list') {
    setError(''); setMessage('');
    try {
      await action();
      open(next);
      setMessage(success);
    } catch (e) { setError(apiErrorMessage(e, 'Не удалось сохранить изменения.')); }
  }
  const apply = (next: Rule[]) => run(() => onChange(next), 'Разметка обновлена');
  function saveEdit() {
    const updated: Rule[] = !char ? [{ ...current, class_id: classId }] : global ? [globalRule]
      : selection.map(r => ({ ...current, base_word: r.base_word, other_word: r.other_word,
          context_mode: keepLegacy ? 'legacy' : 'exact', class_id: classId }));
    return apply([...others, ...updated]);
  }
  function selectAll(items: Occurrence[]) {
    if (!items.length) return null;
    return <label className="flex items-center gap-2 py-1 font-medium cursor-pointer">
      <input type="checkbox" checked={items.every(item => selected.has(ruleKey(item.rule)))}
        onChange={e => addSelected(items, e.target.checked)} />Выбрать все{search && ' найденные'}
    </label>;
  }
  function classLabel(rule: Rule) {
    const cls = catalogue.get(rule.class_id || 0);
    return <span className="flex items-center gap-2 text-sm text-slate-600">
      <span className="rounded-full w-2.5 h-2.5 shrink-0 border border-black/10" style={{ background: cls?.color_hex }} />
      {cls?.display_name || 'Без класса'}</span>;
  }
  const filter = <label className="relative block">
    <Search size={16} className="absolute top-2.5 left-3 text-slate-400" />
    <input type="search" className={input + ' pl-9'} value={query} onChange={e => setQuery(e.target.value)}
      aria-label="Поиск" placeholder={view === 'edit' ? 'Найти пару слов' : 'Изменение, слово или класс'} />
  </label>;
  const addButton = <button className="compare-action" onClick={() => open('add')} aria-label="Добавить правило">
    <Plus size={17} />Добавить правило</button>;
  const back = <button className="compare-action" onClick={() => open('list')}>Отмена</button>;
  const canSave = !!classId && (!char || (global ? !occupied.has(ruleKey(globalRule)) : !!selection.length));

  return <section aria-label={titles[kind]} className="flex flex-col h-full min-h-0 text-sm accent-violet-700 [overflow-wrap:anywhere]">
    <header className="flex items-start justify-between gap-2 p-5 border-b">
      <div>
        <h2 className="font-semibold text-lg">{titles[kind]}</h2>
        <p className="mt-1 text-slate-500">{name || 'Новый пресет'}{modified && <span className="text-violet-700"> · Черновик</span>}</p>
      </div>
      <button aria-label="Закрыть пресет" disabled={busy} className="p-1 text-slate-500 hover:text-violet-700" onClick={onClose}><X size={20}/></button>
    </header>
    <fieldset disabled={busy} className="flex flex-col min-w-0 flex-1 min-h-0">
      <div key={view} className="flex-1 overflow-y-auto p-5 space-y-4">
        {view !== 'list' && <button className={link + ' flex gap-1 items-center'} onClick={() => open('list')}><ArrowLeft size={15} />К правилам</button>}
        {message && <p role="status" className="rounded-lg text-emerald-800 bg-emerald-50 border border-emerald-200 p-3 flex items-center gap-2"><Check size={16}/>{message}</p>}
        {view === 'list' && <>
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-slate-500">Правил · {groups.length}</span>{addButton}
          </div>
          {!groups.length ? <p className="text-slate-500 leading-relaxed">Здесь пока нет правил. Добавьте изменения, которым в сравнении уже назначен класс.</p> : filter}
          {!!groups.length && !visible.length && <p>Ничего не найдено</p>}
          {visible.map((group, i) => {
            const r = group[0];
            return <article className="rounded-xl border p-4 space-y-2 bg-white" key={i}>
              <div className="flex justify-between items-start gap-2">
                <h3 className="text-lg font-semibold comparison-content">{label(r)}{r.op_type === 'transpose' && ' (Tr)'}</h3>
                <div className="flex gap-2">
                  <button className={link + ' p-1'} aria-label={'Изменить правило ' + label(r)} title="Изменить" onClick={() => open('edit', group)}><Pencil size={16}/></button>
                  <button className="p-1 text-slate-500 hover:text-red-700" aria-label={'Удалить правило ' + label(r)} title="Удалить" onClick={() => open('remove', group)}><Trash2 size={16}/></button>
                </div>
              </div>
              {classLabel(r)}
              {char && <div className="text-xs leading-5 text-slate-600 border-t pt-2">
                {r.context_mode === 'all' ? <span className="text-violet-700">Все контексты</span>
                  : !r.base_word ? 'Без контекста · не применяется' : <>
                    <div>{group.slice(0, 3).map(contextLabel).join(' · ')}{group.length > 3 && ' и ещё ' + (group.length - 3)}</div>
                    {r.context_mode === 'legacy' && <div>Достаточно совпадения одного слова</div>}
                  </>}
              </div>}
            </article>;
          })}
        </>}
        {view === 'add' && <>
          <h3 className="font-semibold text-base">Изменения из сравнения</h3>
          {filter}
          {selectAll(available)}
          {new Set(available.map(item => ruleKey(item.rule))).size < available.length &&
            <p className="text-xs text-slate-600">У одной пары есть разные классы. Выберите один из них. «Выбрать все» оставит первый класс для каждой пары.</p>}
          {!options.length && <p className="text-slate-500">{search ? 'Ничего не найдено' : 'Сначала назначьте класс изменению в тексте.'}</p>}
          {options.map((item, i) => {
            const r = item.rule;
            const exists = inPreset.get(ruleKey(r));
            const checked = selected.get(ruleKey(r)) === r;
            return <label key={i} className={'rounded-xl p-3 border flex gap-3 items-start ' + (checked ? 'bg-violet-50 border-violet-300' : 'cursor-pointer')}>
              <input type="checkbox" className="mt-1" checked={!!exists || checked} disabled={!!exists}
                onChange={e => addSelected([item], e.target.checked)} />
              <span className="flex-1 min-w-0 space-y-1">
                <span className="block font-semibold">{label(r)} <span className="text-slate-400 font-normal">{item.count ? '× ' + item.count : 'Из исходного пресета'}</span></span>
                {classLabel(r)}
                {char && <span className="block text-xs text-slate-500">{r.context_mode === 'all' ? 'Все контексты' : contextLabel(r)}</span>}
                {exists && <span className="block text-xs text-violet-700">{exists.class_id === r.class_id ? 'Уже в пресете' : 'В пресете с другим классом'}</span>}
              </span>
            </label>;
          })}
        </>}
        {view === 'edit' && <>
          <h3 className="text-xl font-semibold">{label(current)}</h3>
          <label className="block font-medium">Класс изменения
            <select className={input + ' mt-2 font-normal'} value={classId ?? ''} onChange={e => setClassId(Number(e.target.value))}>
              {!classId && <option value="">Выберите класс</option>}
              {classes.filter(c => c.kind === kind && (!c.hidden || c.id === current.class_id)).map(c =>
                <option key={c.id} value={c.id}>{c.display_name}</option>)}
            </select>
          </label>
          {char && <>
            <label className="flex items-center gap-2 font-medium">
              <input type="checkbox" checked={global} disabled={occupied.has(ruleKey(globalRule))} onChange={e => setGlobal(e.target.checked)} />Все контексты
            </label>
            {global ? <p className="text-slate-500">Включая новые слова в будущих сравнениях. Правило для конкретной пары имеет приоритет.</p> : <>
              <p className="text-slate-500">{keepLegacy ? 'Сейчас достаточно совпадения одного слова. Если поменять выбор, правило будет действовать для точных пар.' : 'Выберите точные пары слов. Правило сработает в обе стороны.'}</p>
              {filter}
              {selectAll(availableContexts)}
              {!contextItems.length && <p className="text-slate-500">Нет подходящих пар слов.</p>}
              {contextItems.map((item, i) => {
                const key = ruleKey(item.rule);
                const used = occupied.has(key);
                return <div key={i} className="flex items-center gap-2">
                  <label className="flex items-center gap-2 flex-1 min-w-0">
                    <input type="checkbox" disabled={used} checked={selected.has(key)} onChange={e => addSelected([item], e.target.checked)} />
                    <span>{contextLabel(item.rule)}{used && <span className="block text-xs text-slate-500">В другом правиле</span>}</span>
                  </label>
                  {item.word >= 0 && <button className={link} onClick={() => onShow(item.word, item.char)}>Показать</button>}
                </div>;
              })}
            </>}
          </>}
        </>}
        {view === 'remove' && <>
          <h3 className="font-semibold text-lg">Удалить правило {label(current)}?</h3>
          {classLabel(current)}
          <p>Разметка этого сравнения сразу обновится. В библиотеке правило останется до обновления пресета.</p>
        </>}
        {view === 'copy' && !rules.length && <>
          <h3 className="font-semibold">В пресете пока нет правил</h3>
          <p className="text-slate-600">Можно выбрать отдельные правила в разделах пресета или добавить всю разметку сразу. Если у одной пары несколько классов, будет выбран первый по порядку в тексте.</p>
          {allMarked.length > 0 && <button className="compare-action" onClick={() => run(() => onChange(allMarked), 'Разметка обновлена', 'copy')}>Добавить все размеченные изменения ({allMarked.length})</button>}
        </>}
        {view === 'copy' && !!rules.length && <form id="preset-copy" onSubmit={e => { e.preventDefault(); if (newName.trim()) run(() => onPublish(newName.trim()), 'Пресет сохранён'); }}>
          <label className="block font-medium">Название пресета
            <input autoFocus required maxLength={200} className={input + ' mt-2'} value={newName} onChange={e => setNewName(e.target.value)} />
          </label>
          <p className="mt-4 text-slate-500">В новый пресет войдут оба раздела. Исходный пресет останется без изменений.</p>
        </form>}
      </div>
      {(error || view !== 'list' || !!rules.length || !!name || !!candidates.length) && <footer className="p-4 border-t space-y-3">
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {view === 'list' && <>
          <p className="text-xs text-slate-500">Правки сразу меняют сравнение. Сохранение в библиотеку включает оба раздела.</p>
          <div className="flex flex-wrap gap-2">
            {name && <button disabled={!modified} className="compare-action" onClick={() => run(() => onPublish(), 'Пресет обновлён')}>Обновить пресет</button>}
            <button className="compare-action" onClick={() => open('copy')}><Copy size={15}/>Сохранить как новый</button>
          </div>
        </>}
        {view !== 'list' && <div className="flex flex-wrap gap-2">
          {view === 'add' && <button disabled={!selection.length} className="compare-action" onClick={() => apply([...rules, ...selection])}>Добавить ({selection.length})</button>}
          {view === 'edit' && <button disabled={!canSave} className="compare-action" onClick={saveEdit}>Сохранить изменения</button>}
          {view === 'remove' && <button className="compare-action" onClick={() => apply(others)}>Удалить</button>}
          {view === 'copy' && !!rules.length && <button form="preset-copy" type="submit" disabled={!newName.trim()} className="compare-action">Сохранить пресет</button>}
          {back}
        </div>}
      </footer>}
    </fieldset>
  </section>;
}
