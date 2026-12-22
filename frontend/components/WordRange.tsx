"use client";

import { RefObject, useLayoutEffect, useState } from 'react';
import { Highlighter, Undo2, X } from 'lucide-react';
import type { WordOp } from '@/app/utils/wordOpLogic';
import type { WordClass } from './WordClassSidebar';
import { apiErrorMessage } from '@/lib/errors';
import ChangePopover from './ChangePopover';

export type Assignment = { index: number; before: number | null; after: number | null };
type Endpoint = { index: number; anchor: HTMLElement };

const notice = 'pdf-exclude fixed bottom-5 left-1/2 -translate-x-1/2 z-40 flex items-center gap-3 rounded-xl border border-violet-200 bg-white shadow-lg px-4 py-3 text-sm font-sans text-slate-800 max-w-[94vw] w-max';

export default function WordRange({ contentRef, words, classes, onApply, onCancel, busy, unsaved }: {
  contentRef: RefObject<HTMLDivElement>;
  words: WordOp[];
  classes: WordClass[];
  onApply: (changes: Assignment[]) => Promise<void>;
  onCancel: () => void;
  busy: boolean;
  unsaved: boolean;
}) {
  const [start, setStart] = useState<number | null>(null);
  const [end, setEnd] = useState<Endpoint | null>(null);
  const options = classes.filter(c => c.kind === 'word' && !c.hidden);
  const [classId, setClassId] = useState<number | null>(() => options.find(c => c.system_key === 'insignificant')?.id ?? null);
  const [error, setError] = useState('');

  // Preview just the moving edge. Hovering over long paragraphs must not
  // re-render the comparison or trigger its line measurement for every word.
  useLayoutEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    const tokens = root.querySelectorAll<HTMLElement>('[data-flow-index]');
    let last = start;
    function paint(index: number) {
      if (start === null || last === null) return;
      for (let i = Math.min(last, index); i <= Math.max(last, index); i++) {
        if (i === start || i === index) tokens[i].dataset.range = 'edge';
        else if (i > Math.min(start, index) && i < Math.max(start, index)) tokens[i].dataset.range = 'inside';
        else delete tokens[i].dataset.range;
      }
      last = index;
    }
    if (start !== null) {
      paint(end?.index ?? start);
    }
    function target(event: Event) {
      if (!(event.target instanceof Element)) return null;
      const item = event.target.closest<HTMLElement>('.comparison-flow > *');
      if (!item) return null;
      return item.matches('[data-flow-index]') ? item : item.querySelector<HTMLElement>('[data-flow-index]');
    }
    function preview(event: Event) {
      if (end || start === null) return;
      const token = target(event);
      if (token) paint(Number(token.dataset.flowIndex));
    }
    function pick(event: MouseEvent) {
      const anchor = target(event);
      if (!anchor) return;
      event.stopPropagation();
      if (busy || end) return;
      const index = Number(anchor.dataset.flowIndex);
      if (start === null) setStart(index);
      else setEnd({ index, anchor });
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy && !end) onCancel();
    };
    root.addEventListener('click', pick, true);
    root.addEventListener('pointerover', preview);
    root.addEventListener('focusin', preview);
    document.addEventListener('keydown', escape);
    return () => {
      root.removeEventListener('click', pick, true);
      root.removeEventListener('pointerover', preview);
      root.removeEventListener('focusin', preview);
      document.removeEventListener('keydown', escape);
      if (start !== null && last !== null) {
        for (let i = Math.min(start, last); i <= Math.max(start, last); i++) delete tokens[i].dataset.range;
      }
    };
  }, [contentRef, start, end, onCancel, busy, words]);

  if (start === null || !end) return <div className={notice}>
    <Highlighter size={17} className="text-violet-700 shrink-0"/>
    <span role="status">{start === null ? 'Выберите первое слово' : 'Выберите второе слово'}</span>
    <button type="button" aria-label="Отменить выделение" title="Отменить выделение (Esc)" onClick={onCancel} className="text-slate-500 hover:text-violet-700"><X size={18}/></button>
  </div>;

  const low = Math.min(start, end.index);
  const high = Math.max(start, end.index);
  const changes: Assignment[] = [];
  let count = 0;
  for (let index = low; index <= high; index++) {
    const word = words[index];
    if (word.op_type === 'equal') continue;
    count++;
    const before = word.class_id ?? null;
    if (before !== classId) changes.push({ index, before, after: classId });
  }
  const apply = async () => {
    if (!changes.length || busy) return;
    setError('');
    try { await onApply(changes); }
    catch (e) { setError(apiErrorMessage(e, 'Не удалось назначить класс. Попробуйте ещё раз.')); }
  };
  return <ChangePopover anchor={end.anchor} preferAbove={end.index < start} title="Словесные изменения" onClose={() => { if (!busy) onCancel(); }}>
    <div className="space-y-4 text-sm">
      {count ? <>
        <p className="text-slate-600">Изменений в выделенном фрагменте — {count}</p>
        <label className="block font-medium">Какой класс присвоить?
          <select disabled={busy} value={classId ?? ''} onChange={e => setClassId(e.target.value ? Number(e.target.value) : null)}
            className="mt-2 w-full rounded-lg border bg-white p-2 font-normal focus:outline-violet-500">
            <option value="">Без класса</option>
            {options.map(cls => <option key={cls.id} value={cls.id}>{cls.display_name}</option>)}
          </select>
        </label>
        {!changes.length && <p className="text-slate-500">У всех изменений уже выбран этот класс.</p>}
        {unsaved && <p className="text-xs text-slate-500">Для сохранения правок нажмите «Сохранить в историю».</p>}
      </> : <p>В этом фрагменте нет словесных изменений.</p>}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <div className="flex flex-wrap gap-2">
        {!!count && <button type="button" className="compare-action" disabled={busy || !changes.length} onClick={apply}>
          {busy ? 'Применение…' : 'Применить'}
        </button>}
        <button type="button" className="compare-action" disabled={busy}
          onClick={() => { setStart(null); setEnd(null); setError(''); }}>Выбрать заново</button>
      </div>
    </div>
  </ChangePopover>;
}

export function RangeUndo({ count, onUndo, onClose, busy }: {
  count: number; onUndo: () => Promise<void>; onClose: () => void; busy: boolean;
}) {
  const [error, setError] = useState('');
  return <div className={notice}>
    <span role="status">{error || 'Разметка обновлена · ' + count}</span>
    <button type="button" disabled={busy} className="flex items-center gap-1 text-violet-700 font-medium hover:underline"
      onClick={async () => {
        try { await onUndo(); }
        catch (e) { setError(apiErrorMessage(e, 'Не удалось вернуть прежние классы.')); }
      }}><Undo2 size={16}/>Отменить</button>
    <button type="button" disabled={busy} onClick={onClose} aria-label="Скрыть уведомление" className="text-slate-500"><X size={16}/></button>
  </div>;
}
