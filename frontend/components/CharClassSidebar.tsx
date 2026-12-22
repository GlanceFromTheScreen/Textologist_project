"use client";

import { useEffect, useMemo, useRef, useState } from 'react';
import { CharOp } from '@/app/utils/wordOpLogic';
import { apiErrorMessage } from '@/lib/errors';
import { operationLabel } from '@/lib/labels';
import { WordClass } from './WordClassSidebar';

interface Word {
  base_token: string | null;
  other_token: string | null;
  char_ops: CharOp[];
}

export default function CharClassSidebar({ words, selected, classes, onShow, onSave, onClose, unsaved }: {
  words: Word[];
  selected: CharOp;
  classes: WordClass[];
  onShow: (wordIndex: number, charIndex: number) => void;
  onSave: (changes: Set<CharOp>, classId: number | null) => Promise<void>;
  onClose: () => void;
  unsaved: boolean;
}) {
  // Local edits may have duplicate temporary IDs, including several zeroes.
  const group = useMemo(() => words.flatMap((word, wordIndex) =>
    word.char_ops.flatMap((op, charIndex) =>
      op.op_type === selected.op_type && op.from_str === selected.from_str && op.to_str === selected.to_str
        ? [{ word, wordIndex, op, charIndex }] : [])), [words, selected]);
  const [checked, setChecked] = useState(() => new Set([selected]));
  const [classId, setClassId] = useState(selected.class_id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const all = useRef<HTMLInputElement>(null);
  const current = useRef<HTMLLabelElement>(null);
  useEffect(() => {
    if (all.current) all.current.indeterminate = checked.size > 0 && checked.size < group.length;
  }, [checked, group.length]);
  useEffect(() => {
    const item = current.current;
    if (item?.parentElement) item.parentElement.scrollTop = item.offsetTop - item.parentElement.clientHeight / 2;
  }, [selected]);

  const save = async () => {
    setBusy(true);
    setError('');
    try { await onSave(checked, classId); }
    catch (e) { setError(apiErrorMessage(e, 'Не удалось сохранить класс. Попробуйте ещё раз.')); }
    finally { setBusy(false); }
  };

  return <section aria-label="Класс посимвольного изменения" className="flex flex-col h-full min-h-0">
    <div className="px-5 py-4 border-b flex justify-between items-center gap-2">
      <h2 className="text-lg font-bold">Класс посимвольного изменения</h2>
      <button type="button" onClick={onClose} aria-label="Закрыть класс посимвольного изменения" className="text-slate-500 text-xl px-1">×</button>
    </div>
    <div className="flex-1 overflow-y-auto p-5 space-y-5">
      <div className="p-3 bg-slate-50 rounded-lg border text-center">
        <div className="text-2xl comparison-content whitespace-pre-wrap break-all">{selected.from_str || '∅'} → {selected.to_str || '∅'}</div>
        <div className="text-xs text-slate-500 mt-1">{operationLabel(selected.op_type)}</div>
      </div>
      <div>
        <label className="block text-sm font-medium mb-2" htmlFor="char-class">Назначить класс</label>
        <select id="char-class" disabled={busy} className="block w-full rounded-lg border p-2.5 bg-white"
          value={classId ?? ''} onChange={event => setClassId(event.target.value ? Number(event.target.value) : null)}>
          <option value="">Без класса</option>
          {classes.filter(cls => cls.kind === 'char' && (!cls.hidden || cls.id === selected.class_id))
            .map(cls => <option key={cls.id} value={cls.id}>{cls.display_name}</option>)}
        </select>
        {classes.some(cls => cls.id === classId && cls.system_key === 'insignificant_char') &&
          <p className="mt-2 text-sm text-slate-600">Изменения будут скрыты под значком i над словом. Чтобы вернуть их, нажмите на i и смените класс.</p>}
      </div>
      <fieldset disabled={busy} className="min-w-0">
        <legend className="font-semibold text-sm">Похожие изменения</legend>
        <div className="flex justify-between items-center gap-2 flex-wrap my-3 text-sm">
          <label className="flex gap-2 items-center cursor-pointer">
            <input ref={all} type="checkbox" className="w-4 h-4 accent-indigo-600" checked={checked.size === group.length}
              onChange={e => setChecked(new Set(e.target.checked ? group.map(item => item.op) : []))} />
            Выбрать все
          </label>
          <span role="status" className="text-slate-500">Выбрано {checked.size} из {group.length}</span>
        </div>
        <div className="relative max-h-72 overflow-y-auto rounded-lg border divide-y">
          {group.map(({ word, op, wordIndex, charIndex }, i) =>
            <div key={i} className={`flex items-center gap-2 px-3 py-2 text-sm ${checked.has(op) ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
              <label ref={op === selected ? current : null} className="flex flex-1 min-w-0 gap-2 items-center cursor-pointer">
                <input type="checkbox" className="w-4 h-4 shrink-0 accent-indigo-600" checked={checked.has(op)}
                  onChange={() => setChecked(previous => {
                    const next = new Set(previous);
                    if (next.has(op)) next.delete(op); else next.add(op);
                    return next;
                  })} />
                <span className="min-w-0">
                  <span className="comparison-content break-all">{word.base_token} → {word.other_token}</span>
                  <span className="block text-xs text-slate-500">№ {i + 1}{op === selected && ' · Текущее'}</span>
                </span>
              </label>
              <button type="button" className="text-indigo-700 hover:underline text-xs font-medium"
                onClick={() => onShow(wordIndex, charIndex)}>Показать</button>
            </div>)}
        </div>
      </fieldset>
      {unsaved && <p className="text-sm text-slate-600">После применения сохраните сравнение в историю, чтобы записать правки.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
    <div className="p-5 border-t">
      <button type="button" disabled={busy || !checked.size} onClick={save}
        className="compare-action w-full">
        {busy ? 'Сохранение…' : `Сохранить изменения (${checked.size})`}
      </button>
    </div>
  </section>;
}
