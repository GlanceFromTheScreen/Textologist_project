"use client";

import type { ReactNode } from 'react';
import type { CharOp } from '@/app/utils/wordOpLogic';
import { TranspositionPreview } from './TranspositionToken';
import { ClassifiedWord, WordClass } from './WordClassSidebar';

export interface PreviewWord extends ClassifiedWord {
  char_ops?: CharOp[];
}

/** The original change presentation, deliberately composed only of noninteractive spans. */
export function ReadOnlyChange({ word, classes, pairNumber }: { word: PreviewWord; classes: WordClass[]; pairNumber?: number }) {
  if (word.op_type === "transpose") return <TranspositionPreview word={word} number={pairNumber} />;
  return <span className="comparison-content inline-flex flex-col items-center align-bottom max-w-full" data-change-preview>
    {word.op_type === 'replace' && <span className="flex flex-wrap justify-center gap-1 mb-1">
      {(word.char_ops || []).map((char, index) => {
        const cls = classes.find(item => item.kind === 'char' && item.id === char.class_id);
        return <span key={index} title={cls?.display_name || 'Без класса'}
          className="char-op-badge rounded border border-black/10 px-1.5 text-xs text-slate-900"
          style={{ backgroundColor: cls?.color_hex || '#e0e7ff' }}>
          {char.from_str || '∅'} → {char.to_str || '∅'}
        </span>;
      })}
    </span>}
    <span className={`whitespace-pre-wrap px-1.5 py-0.5 rounded break-words max-w-full ${word.op_type === 'replace' ? 'bg-amber-50 text-slate-900' : word.op_type === 'insert' ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-600 line-through decoration-rose-300'}`}>
      {word.op_type === 'insert' ? word.other_token : word.base_token}
      {word.op_type === 'replace' && <span className="text-slate-400 ml-2">[{word.other_token}]</span>}
    </span>
  </span>;
}

export default function InsignificantReplacement({ word, index, onSelect, children }: {
  word: PreviewWord; index: number; onSelect: () => void; children?: ReactNode;
}) {
  return <span className="mr-1.5 inline-flex flex-col items-center align-bottom justify-end gap-1">
    {children}
    <button type="button" data-word-index={index} data-flow-index={index} onClick={onSelect}
      aria-label={`Словесное изменение: ${word.base_token} → ${word.other_token}`} title="Несущественные изменения"
      className="comparison-token-text whitespace-pre-wrap leading-normal px-0 py-0.5 border-b-2 border-transparent text-black bg-transparent focus-visible:outline-indigo-600">{word.base_token}</button>
  </span>;
}
