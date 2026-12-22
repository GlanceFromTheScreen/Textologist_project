"use client";

import { useState } from 'react';
import type { CharOp } from '@/app/utils/wordOpLogic';
import ChangePopover from './ChangePopover';

export default function HiddenCharacters({ changes, word, index, onSelect }: {
  changes: CharOp[];
  word: string;
  index: number;
  onSelect: (op: CharOp) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const title = 'Несущественные посимвольные изменения';
  return <>
    <button type="button" data-hidden-chars={index} aria-label={title + ' (' + word + ')'}
      title={title} aria-haspopup="dialog" aria-expanded={!!anchor}
      className="pdf-exclude w-[18px] h-[18px] shrink-0 rounded-full border border-slate-400 bg-slate-50 text-slate-600 text-xs font-sans font-semibold leading-none hover:bg-slate-100 focus-visible:outline-indigo-600"
      onClick={e => setAnchor(anchor ? null : e.currentTarget)}>i</button>
    {anchor && <ChangePopover anchor={anchor} title={title} onClose={() => setAnchor(null)}>
      <p className="comparison-content mb-3 break-words">{word}</p>
      <div className="flex flex-wrap gap-2">
        {changes.map((change, i) => <button key={i} type="button"
          className="comparison-content rounded-md border border-slate-300 px-2 py-1 bg-white hover:border-indigo-500 focus-visible:outline-indigo-600"
          onClick={() => { setAnchor(null); onSelect(change); }}>
          {change.from_str || '∅'} → {change.to_str || '∅'}
        </button>)}
      </div>
      <p className="mt-3 text-xs text-slate-500">Нажмите на изменение, чтобы сменить его класс.</p>
    </ChangePopover>}
  </>;
}
