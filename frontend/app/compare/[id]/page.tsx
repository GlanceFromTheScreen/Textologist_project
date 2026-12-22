"use client";

import { CaseSensitive, Check, Download, Pencil, Save, BarChart3, TextCursorInput, Highlighter, Undo2, Redo2, Loader2 } from 'lucide-react';
import PresetSidebar from '@/components/PresetSidebar';
import { grouped, Kind, PresetState, Rule, titles } from '@/lib/presetRules';
import CharClassSidebar from '@/components/CharClassSidebar';
import { operationLabel } from '@/lib/labels';
import { separatorLabel } from '@/components/SeparatorPicker';
import { useEffect, useState, useRef, useCallback, CSSProperties } from 'react';
import SidebarResizeHandle from '@/components/SidebarResizeHandle';
import ComparisonStatistics, { ComparisonStats, StatsFilter } from '@/components/ComparisonStatistics';
import api from '@/lib/api';
import WordClassSidebar, { WordClass, resolveWordClass, wordChangeLabel, isInsignificant } from '@/components/WordClassSidebar';
import WordClassAnnotations from '@/components/WordClassAnnotations';
import HiddenCharacters from '@/components/HiddenCharacters';
import InsignificantReplacement from '@/components/InsignificantChange';
import RowClassAction from '@/components/RowClassAction';
import TranspositionToken from '@/components/TranspositionToken';
import { apiErrorMessage } from '@/lib/errors';
import WordRange, { Assignment, RangeUndo } from '@/components/WordRange';
import { 
  getAvailableActions, 
  applyAction, 
  getActionLabel, 
  CharOp, WordOp as UtilsWordOp
} from '@/app/utils/wordOpLogic';

interface ClassItem extends WordClass {
  id: number;
  display_name: string;
  color_hex: string;
  is_global: boolean;
}

interface FontItem {
  id: number;
  name: string;
}

type WordOp = UtilsWordOp;

// Mirror persisted class transitions while a structural edit still has temporary IDs.
function withWordClass(word: WordOp, cls: WordClass | undefined, hiddenId: number | undefined): WordOp {
  const next: WordOp = { ...word, class_id: cls?.id ?? null, word_class: cls ? {
    code: cls.code, display_name: cls.display_name, color_hex: cls.color_hex,
    system_key: cls.system_key === 'insignificant' ? 'insignificant' : null,
  } : null };
  if (word.op_type !== 'replace' || !word.char_ops.length || hiddenId == null) return next;
  if (cls?.system_key === 'insignificant') {
    next.significance_backup = word.significance_backup ?? {
      class_id: word.class_id ?? null, word_class: word.word_class,
      chars: word.char_ops.map(c => c.class_id),
    };
    next.char_ops = word.char_ops.map(c => ({ ...c, class_id: hiddenId }));
  } else if (word.significance_backup) {
    const backup = word.significance_backup;
    next.char_ops = word.char_ops.map((c, i) => ({ ...c, class_id: backup.chars[i] ?? null }));
    next.significance_backup = null;
  }
  return next;
}

interface Comparison extends PresetState {
  separators?: string[];
  id: number;
  title?: string | null;
  saved: boolean;
  dirty_for_preset: boolean;
  selected_font_id: number | null;
  base_text_title?: string;
  other_text_title?: string;
  word_ops: WordOp[];
}

export default function ComparisonResultPage({ params }: { params: { id: string } }) {
  const [comp, setComp] = useState<Comparison | null>(null);
  const [classes, setClasses] = useState<ClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [fonts, setFonts] = useState<FontItem[]>([]);
  const [fontFamily, setFontFamily] = useState<string | null>(null);
  const [fontLoading, setFontLoading] = useState(false);
  const [fontSaving, setFontSaving] = useState(false);
  const [fontError, setFontError] = useState('');
  
  const [selectedWordIndex, setSelectedWordIndex] = useState<number | null>(null);
  const [editPast, setEditPast] = useState<WordOp[][]>([]);
  const [editFuture, setEditFuture] = useState<WordOp[][]>([]);
  const [editingBusy, setEditingBusy] = useState(false);
  const [operationsDirty, setOperationsDirty] = useState(false);
  const [pickingRange, setPickingRange] = useState(false);
  const [rangeUndo, setRangeUndo] = useState<Assignment[] | null>(null);
  const cancelRange = useCallback(() => setPickingRange(false), []);
  const [presetKind, setPresetKind] = useState<Kind | null>(null);
  const [success, setSuccess] = useState('');
  useEffect(() => {
    if (!success) return;
    const timer = window.setTimeout(() => setSuccess(''), 2400);
    return () => window.clearTimeout(timer);
  }, [success]);
  const contentRef = useRef<HTMLDivElement>(null);
  const [selectedOp, setSelectedOp] = useState<CharOp | null>(null);
  const [selectionKey, setSelectionKey] = useState(0);
  const highlight = useRef<Animation | null>(null);
  // Stats state
  const [showStats, setShowStats] = useState(false);
  const [stats, setStats] = useState<ComparisonStats | null>(null);
  const [loadingStats, setLoadingStats] = useState(false);
  const [statsFilter, setStatsFilter] = useState<StatsFilter>('all');
  const [statsPage, setStatsPage] = useState(1);
  const [statsError, setStatsError] = useState('');
  
  const [isEditMode, setIsEditMode] = useState(false);
  const [selectedWordIndices, setSelectedWordIndices] = useState<number[]>([]);

  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [pdfExporting, setPdfExporting] = useState(false);
  const pdfExportRef = useRef<HTMLDivElement>(null);
  const exportMenuRef = useRef<HTMLDivElement>(null);

  const [sidebarWidth, setSidebarWidth] = useState(384);
  const [resizingSidebar, setResizingSidebar] = useState(false);
  const sidebarOpen = !!presetKind || selectedWordIndex !== null || !!selectedOp || showStats || (isEditMode && selectedWordIndices.length > 0);


  const loadData = () => {
      Promise.all([
          api.get(`/comparisons/${params.id}`),
          api.get('/classes/'),
          api.get('/fonts/', { params: { limit: 1000 } })
      ]).then(([compRes, classesRes, fontsRes]) => {
          setComp(compRes.data);
          cancelRange(); setRangeUndo(null);
          setEditPast([]); setEditFuture([]); setOperationsDirty(false);
          setSelectedWordIndex(null); setSelectedOp(null); setSelectedWordIndices([]);
          setClasses(classesRes.data);
          setFonts(fontsRes.data);
          setLoading(false);
      }).catch(err => {
          console.error(err);
          alert('Не удалось загрузить данные');
          setLoading(false);
      });
  };

  const handleFontChange = async (value: string) => {
    if (!comp || fontSaving) return;
    setFontSaving(true);
    setFontError('');
    try {
      const response = await api.patch(`/comparisons/${params.id}/font`, {
        selected_font_id: value ? Number(value) : null,
      });
      // Keep unsaved word edits and all other local comparison state intact.
      setComp(current => current ? { ...current, selected_font_id: response.data.selected_font_id } : current);
    } catch (error) {
      setFontError(apiErrorMessage(error, 'Не удалось сохранить выбранный шрифт. Попробуйте ещё раз.'));
    } finally {
      setFontSaving(false);
    }
  };

  useEffect(() => {
    setStatsFilter('all');
    setStatsPage(1);
    setStats(null);
    loadData();
  }, [params.id]);

  useEffect(() => {
    const fontId = comp?.selected_font_id;
    setFontFamily(null);
    setFontError('');
    if (!fontId) {
      setFontLoading(false);
      return;
    }
    let cancelled = false;
    let objectUrl: string | undefined;
    let face: FontFace | undefined;
    const controller = new AbortController();
    setFontLoading(true);
    const load = async () => {
      try {
        const response = await api.get(`/fonts/${fontId}/file`, {
          responseType: 'blob', signal: controller.signal,
        });
        if (cancelled) return;
        objectUrl = URL.createObjectURL(response.data);
        face = new FontFace(`ComparisonFont-${comp?.id}-${fontId}`, `url("${objectUrl}")`);
        await face.load();
        if (cancelled) return;
        document.fonts.add(face);
        setFontFamily(face.family);
      } catch (error) {
        if (!cancelled) setFontError(apiErrorMessage(error, 'Не удалось загрузить шрифт. Используется системный шрифт.'));
      } finally {
        if (!cancelled) setFontLoading(false);
      }
    };
    load();
    return () => {
      cancelled = true;
      controller.abort();
      if (face) document.fonts.delete(face);
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [comp?.id, comp?.selected_font_id]);

  useEffect(() => {
    if (!showStats) return;
    let cancelled = false;
    const controller = new AbortController();
    setStatsError('');
    setLoadingStats(true);
    api.get(`/comparisons/${params.id}/stats`, {
      params: { significance: statsFilter, page: statsPage }, signal: controller.signal,
    }).then(response => {
      if (!cancelled) setStats(response.data);
    }).catch(error => {
      if (!cancelled) setStatsError(apiErrorMessage(error, 'Не удалось загрузить статистику.'));
    }).finally(() => {
      if (!cancelled) setLoadingStats(false);
    });
    return () => { cancelled = true; controller.abort(); };
  }, [showStats, statsFilter, statsPage, params.id, comp?.word_ops]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [exportMenuOpen]);

  const handleBadgeClick = (op: CharOp) => {
      setSelectedWordIndex(null);
      setPresetKind(null);
      setSelectedOp(op);
      setShowStats(false);
      setSelectionKey(key => key + 1);
      setIsEditMode(false);
      setSelectedWordIndices([]);
  };

  const showOccurrence = (wordIndex: number, charIndex: number) => {
    const root = contentRef.current;
    const word = root?.querySelector<HTMLElement>(`[data-word-index="${wordIndex}"]`);
    if (!word) return;
    highlight.current?.cancel();
    word.scrollIntoView({ behavior: 'smooth', block: 'center', inline: 'nearest' });
    const target = root?.querySelector<HTMLElement>(`[data-char-index="${wordIndex}-${charIndex}"]`) || word;
    highlight.current = target.animate([
      { boxShadow: '0 0 0 3px #4f46e5', offset: 0 },
      { boxShadow: '0 0 0 3px #4f46e5', offset: 0.8 },
      { boxShadow: '0 0 0 3px transparent' },
    ], { duration: 2400 });
  };

  const handleAssignWordClassAt = async (index: number, classId: number | null, createdClass?: WordClass) => {
      if (!comp) return;
      const word = comp.word_ops[index];
      const cls = createdClass || classes.find(c => c.id === classId && c.kind === 'word');
      let updated = withWordClass(word, cls, hiddenCharId);
      if (!operationsDirty) {
        const response = await api.patch(`/comparisons/word-ops/${word.id}`, { class_id: classId });
        updated = response.data;
      }
      setRangeUndo(null);
      setComp(current => current ? { ...current, word_ops: current.word_ops.map((op, i) => i === index ? updated : op) } : current);
  };

  const toggleRange = () => {
    setSelectedWordIndices([]); setSelectedWordIndex(null); setSelectedOp(null);
    setIsEditMode(false); setShowStats(false); setPresetKind(null);
    setPickingRange(active => !active);
  };

  const applyAssignments = async (changes: Assignment[], undo = false) => {
    if (!comp || editingBusy || !changes.length) return;
    setEditingBusy(true);
    try {
      // Temporary operation IDs are not unique. Address local edits by position.
      const updated = new Map<number, WordOp>();
      if (operationsDirty) {
        const catalogue = new Map(classes.map(c => [c.id, c]));
        changes.forEach(({ index, after }) => {
          const cls = after === null ? null : catalogue.get(after);
          updated.set(index, withWordClass(comp.word_ops[index], cls ?? undefined, hiddenCharId));
        });
      } else {
        const assignments = changes.map(({ index, before, after }) => ({
          word_op_id: comp.word_ops[index].id, previous_class_id: before, class_id: after,
        }));
        const response = await api.patch<WordOp[]>(`/comparisons/${params.id}/word-classes`, { assignments });
        const byId = new Map(response.data.map(w => [w.id, w]));
        changes.forEach(({ index }) => updated.set(index, byId.get(comp.word_ops[index].id)!));
      }
      setComp(prev => prev && { ...prev, word_ops: prev.word_ops.map((w, i) => updated.get(i) || w) });
      setRangeUndo(undo ? null : changes.map(({ index, before, after }) => ({ index, before: after, after: before })));
      cancelRange();
      setSelectedOp(null); setSelectedWordIndex(null); setSelectedWordIndices([]); setIsEditMode(false);
      setSuccess('range');
    } finally { setEditingBusy(false); }
  };

  const handleMakeRowInsignificant = async (indices: number[]) => {
    if (!comp) return;
    const cls = classes.find(item => item.system_key === 'insignificant' && item.kind === 'word');
    if (!cls) throw new Error('Предустановленный класс недоступен. Обновите страницу.');
    const targets = indices.filter(index => comp.word_ops[index].op_type !== 'equal' && !isInsignificant(comp.word_ops[index], classes));
    await applyAssignments(targets.map(index => ({ index, before: comp.word_ops[index].class_id ?? null, after: cls.id })));
  };

  const handleSaveClass = async (changes: Set<CharOp>, classId: number | null) => {
    if (!selectedOp || !comp || !changes.size) return;
    if (!operationsDirty) {
      await api.patch(`/comparisons/${params.id}/char-op-group`, {
        op_type: selectedOp.op_type, from_str: selectedOp.from_str, to_str: selectedOp.to_str,
        class_id: classId, char_op_ids: Array.from(changes, c => c.id),
      });
    }
    setComp(current => current ? { ...current, dirty_for_preset: true,
      word_ops: current.word_ops.map(word => {
        if (!word.char_ops.some(c => changes.has(c))) return word;
        const char_ops = word.char_ops.map(c => changes.has(c) ? { ...c, class_id: classId } : c);
        const backup = word.significance_backup;
        if (backup && char_ops.some(c => c.class_id !== hiddenCharId)) {
          return { ...word, char_ops, class_id: backup.class_id, word_class: backup.word_class, significance_backup: null };
        }
        return { ...word, char_ops };
      }),
    } : current);
    setRangeUndo(null);
    setSelectedOp(current => current === selectedOp ? null : current);
  };

  const handleSaveComparison = async () => {
      setEditingBusy(true);
      try {
          await api.post(`/comparisons/${params.id}/save`, {
              word_ops: operationsDirty ? comp?.word_ops : undefined
          });
          const response = await api.get(`/comparisons/${params.id}`);
          setComp(response.data);
          setOperationsDirty(false);
          setSelectedOp(null);
          setSelectedWordIndex(null);
          setSelectedWordIndices([]);

      } catch (e) {
          console.error(e);
          alert('Не удалось сохранить сравнение');
      } finally { setEditingBusy(false); }
  };

  const togglePreset = (kind: Kind) => {
    cancelRange();
    setPresetKind(prev => prev === kind ? null : kind);
    setSelectedWordIndex(null); setSelectedOp(null); setShowStats(false);
    setIsEditMode(false); setSelectedWordIndices([]);
  };

  const changeRules = async (rules: Rule[]) => {
    if (!comp) return;
    setEditingBusy(true);
    try {
      const response = await api.put<Comparison>(`/comparisons/${params.id}/preset-rules`, {
        revision: comp.preset_revision, rules, word_ops: operationsDirty ? comp.word_ops : undefined,
      });
      setComp(response.data);
      setOperationsDirty(false);
      setStats(null); setRangeUndo(null);
      setSuccess(presetKind || '');
    } finally { setEditingBusy(false); }
  };

  const publishRules = async (name?: string) => {
    if (!comp) return;
    setEditingBusy(true);
    try {
      const response = await api.post<Comparison>(`/comparisons/${params.id}/publish-preset`, {
        revision: comp.preset_revision, name,
      });
      setComp(prev => prev && { ...response.data, word_ops: prev.word_ops });
      setSuccess(presetKind || '');
    } finally { setEditingBusy(false); }
  };

  const handleExportJson = () => {
      if (!comp) return;
      const exportWord = (word: WordOp): object => {
          const cls = resolveWordClass(word, classes);
          return { ...word, class_id: word.class_id ?? null, effective_class_id: undefined,
              char_ops: word.char_ops.map(c => ({ ...c, system_key: c.class_id === hiddenCharId ? 'insignificant_char' : null })),
              word_class: cls ? { code: cls.code, display_name: cls.display_name, color_hex: cls.color_hex, system_key: cls.system_key ?? null } : null,
              transpose_parts: word.transpose_parts?.map(part => exportWord(part)) ?? null };
      };
      const wordOps = comp.word_ops.map(exportWord);
      const separators = comp.separators || [' '];
      const payload = separators.length === 1 && separators[0] === ' ' ? wordOps : {
          format: 'textologist-comparison-v2', separators, word_ops: wordOps,
      };
      const dataStr = JSON.stringify(payload, null, 2);
      const blob = new Blob([dataStr], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${comp.id}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setSuccess('export');
  };

  const handleExportPdf = async () => {
    if (!comp || !pdfExportRef.current) return;
    setPdfExporting(true);
    try {
      if (typeof document !== 'undefined' && document.fonts?.ready) {
        await document.fonts.ready;
      }
      const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
        import('html2canvas'),
        import('jspdf'),
      ]);
      const el = pdfExportRef.current;
      const canvas = await html2canvas(el, {
        scale: Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 2 : 2),
        useCORS: true,
        allowTaint: true,
        backgroundColor: '#ffffff',
        ignoreElements: (node) =>
          node instanceof HTMLElement && node.classList.contains('pdf-exclude'),
        logging: false,
      });

      const pdf = new jsPDF({ orientation: 'p', unit: 'mm', format: 'a4' });
      const margin = 12;
      const pageW = pdf.internal.pageSize.getWidth() - 2 * margin;
      const pageH = pdf.internal.pageSize.getHeight() - 2 * margin;
      const imgW = pageW;
      const imgH = (canvas.height * imgW) / canvas.width;
      let offsetY = 0;
      while (offsetY < imgH - 0.02) {
        if (offsetY > 0) pdf.addPage();
        const sliceH = Math.min(pageH, imgH - offsetY);
        const srcY = (offsetY / imgH) * canvas.height;
        const srcH = (sliceH / imgH) * canvas.height;
        const tile = document.createElement('canvas');
        tile.width = canvas.width;
        tile.height = Math.max(1, Math.ceil(srcH));
        const ctx = tile.getContext('2d');
        if (!ctx) throw new Error('Canvas 2D context unavailable');
        ctx.drawImage(canvas, 0, srcY, canvas.width, srcH, 0, 0, canvas.width, srcH);
        pdf.addImage(tile.toDataURL('image/png'), 'PNG', margin, margin, imgW, sliceH);
        offsetY += sliceH;
      }
      pdf.save(`comparison-${comp.id}.pdf`);
      setSuccess('export');
    } catch (e) {
      console.error(e);
      alert('Не удалось создать PDF. Попробуйте ещё раз или используйте экспорт JSON.');
    } finally {
      setPdfExporting(false);
    }
  };

  const handleWordClick = (index: number, op: UtilsWordOp) => {
    if (!isEditMode) {
        if (op.op_type === 'equal') return;
        setPresetKind(null);
        setSelectedWordIndex(index);
        setSelectedOp(null);
        setShowStats(false);
        return;
    }
    if (op.op_type === 'equal') return;

    if (selectedWordIndices.includes(index)) {
        setSelectedWordIndices(selectedWordIndices.filter(i => i !== index));
        return;
    }

    if (selectedWordIndices.length === 0) {
        setSelectedWordIndices([index]);
    } else if (selectedWordIndices.length === 1) {
        const firstIdx = selectedWordIndices[0];
        // Check adjacency (physically adjacent in array)
        if (Math.abs(index - firstIdx) === 1) {
            setSelectedWordIndices([...selectedWordIndices, index]);
        } else {
            setSelectedWordIndices([index]);
        }
    } else {
        setSelectedWordIndices([index]);
    }
  };

  const handleApplyEditAction = async (action: any) => {
    if (!comp || editingBusy) return;
    setEditingBusy(true);
    try {
    const newOps = applyAction(comp.word_ops as UtilsWordOp[], selectedWordIndices, action);
    
    // Calculate char ops for new replace operations
    const resolvedOps = await Promise.all(newOps.map(async (op) => {
        if (op.op_type === 'replace' && (!op.char_ops || op.char_ops.length === 0) && op.base_token && op.other_token) {
            try {
                const res = await api.post('/comparisons/calc-char-diff', {
                    base_token: op.base_token,
                    other_token: op.other_token
                });
                return { ...op, char_ops: res.data };
            } catch (e) {
                throw e;
            }
        }
        return op;
    }));

    setRangeUndo(null);
    setEditPast(history => [...history, comp.word_ops]);
    setEditFuture([]);
    // Splitting a transposition can propagate its class to the two replacements.
    const normalized = resolvedOps.map(word => {
      if (word.op_type !== 'replace') return word;
      const cls = classes.find(c => c.kind === 'word' && c.id === word.class_id);
      return word.significance_backup || cls?.system_key === 'insignificant'
        ? withWordClass(word, cls, hiddenCharId) : word;
    });
    setComp({ ...comp, word_ops: normalized });
    setOperationsDirty(true);
    setStats(null);
    setSelectedWordIndices([]);
    } catch (error) {
      alert(apiErrorMessage(error, 'Не удалось изменить операции. Исходная разметка сохранена.'));
    } finally { setEditingBusy(false); }
  };

  const restoreEdit = (redo: boolean) => {
    if (!comp || editingBusy) return;
    const history = redo ? editFuture : editPast;
    if (!history.length) return;
    cancelRange(); setRangeUndo(null);
    const words = history[history.length - 1];
    if (redo) { setEditPast([...editPast, comp.word_ops]); setEditFuture(history.slice(0, -1)); }
    else { setEditFuture([...editFuture, comp.word_ops]); setEditPast(history.slice(0, -1)); }
    setComp({ ...comp, word_ops: words }); setOperationsDirty(true); setStats(null);
    setSelectedOp(null); setSelectedWordIndex(null); setSelectedWordIndices([]);
  };

  const hiddenCharId = classes.find(cls => cls.system_key === 'insignificant_char')?.id;

  const getClassColor = (classId: number | null) => {
      if (!classId) return '#e0e7ff';
      const cls = classes.find(c => c.id === classId);
      return cls ? cls.color_hex : '#e0e7ff';
  };

  if (loading) return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
          <div className="flex flex-col items-center gap-3 text-slate-500">
            <svg className="animate-spin h-8 w-8 text-indigo-600" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
            </svg>
            <p>Загрузка сравнения…</p>
          </div>
      </div>
  );
  if (!comp) return null;
  const saved = comp.saved && !operationsDirty;
  const saveLabel = saved ? 'Сохранено' : 'Сохранить в историю';
  const editLabel = isEditMode ? 'Редактирование включено' : 'Редактировать';

  return (
    <div className="comparison-layout min-h-screen bg-slate-50 flex relative overflow-clip font-sans text-slate-900"
      data-resizing={resizingSidebar} style={{ '--comparison-sidebar-width': `${sidebarWidth}px` } as CSSProperties}>
       {fontFamily && (
           <style jsx global>{`
               .comparison-content {
                   font-family: '${fontFamily}', serif;
               }
               .char-op-badge {
                   font-family: '${fontFamily}', monospace;
               }
           `}</style>
       )}

       <div data-sidebar-open={sidebarOpen} className="comparison-workspace min-w-0 flex-1 p-4 sm:p-8 transition-[margin] duration-300">
          <div ref={pdfExportRef} className="w-full min-w-0 max-w-6xl mx-auto bg-white p-4 sm:p-8 rounded-xl shadow-sm min-h-[85vh] border border-slate-100 flex flex-col">
              <div className="mb-2 min-w-0 [overflow-wrap:anywhere]">
                <h1 className="text-2xl font-bold text-slate-900 break-words">{comp.title || `Сравнение №${comp.id}`}</h1>
                {(comp.base_text_title || comp.other_text_title) && (
                    <p className="text-sm text-slate-500 mt-1">
                        {comp.base_text_title || 'Неизвестный текст'} <span className="mx-1 text-slate-300">и</span> {comp.other_text_title || 'Неизвестный текст'}
                    </p>
                )}
              </div>
              <div role="group" aria-label="Действия со сравнением"
                className="comparison-tools pdf-exclude sticky top-16 z-20 flex flex-wrap items-center gap-2 bg-white py-3 mb-6 border-b border-slate-100">
                    <button type="button" title={saveLabel} aria-label={saveLabel} className="compare-action"
                      disabled={editingBusy || saved} data-success={saved} onClick={() => { cancelRange(); handleSaveComparison(); }}>
                      {saved ? <Check size={19}/> : <Save size={18}/>}
                    </button>
                    <div className="relative" ref={exportMenuRef}>
                       <button type="button" title={success === 'export' ? 'Экспортировано' : 'Экспорт'} aria-label="Экспорт"
                         disabled={pdfExporting || editingBusy} aria-expanded={exportMenuOpen} aria-pressed={exportMenuOpen}
                         onClick={() => { cancelRange(); setExportMenuOpen(o => !o); }} className="compare-action" data-success={success === 'export'}>
                         {success === 'export' ? <Check size={19}/> : pdfExporting ? <Loader2 size={18} className="animate-spin"/> : <Download size={18}/>}
                       </button>
                       {exportMenuOpen && (
                         <div className="absolute left-0 top-full z-40 mt-1 min-w-[11rem] rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                           <button
                             type="button"
                             className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50"
                             onClick={() => {
                               handleExportJson();
                               setExportMenuOpen(false);
                             }}
                           >
                             JSON (данные сравнения)
                           </button>
                           <button
                             type="button"
                             disabled={pdfExporting}
                             className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                             onClick={async () => {
                               setExportMenuOpen(false);
                               await handleExportPdf();
                             }}
                           >
                             {pdfExporting ? 'PDF…' : 'PDF (как на экране)'}
                           </button>
                         </div>
                       )}
                     </div>
                     <button type="button" title={editLabel} aria-label={editLabel} disabled={editingBusy}
                       aria-pressed={isEditMode} className="compare-action" onClick={() => {
                         cancelRange(); setPresetKind(null); setIsEditMode(!isEditMode); setSelectedWordIndex(null);
                         setSelectedOp(null); setShowStats(false); setSelectedWordIndices([]);
                       }}><Pencil size={18}/></button>
                     <button type="button" title="Выделить словесные изменения" aria-label="Выделить словесные изменения"
                       disabled={editingBusy} aria-pressed={pickingRange} className="compare-action" onClick={toggleRange}
                       data-success={success === 'range' && !pickingRange}>
                       {success === 'range' && !pickingRange ? <Check size={19}/> : <Highlighter size={19}/>}
                     </button>
                     <button type="button" title="Статистика" aria-label="Статистика" disabled={editingBusy}
                       aria-pressed={showStats} className="compare-action" onClick={() => {
                         cancelRange(); setPresetKind(null); setShowStats(!showStats); setSelectedWordIndex(null); setSelectedOp(null); setIsEditMode(false);
                       }}><BarChart3 size={19}/></button>
                     <div role="group" aria-label="Пресеты" className="preset-pair flex items-center border border-violet-400 rounded-lg">
                       {(['char', 'word'] as const).map(kind => {
                         const count = grouped(comp.preset_rules.filter(rule => rule.kind === kind)).length;
                         const Icon = success === kind ? Check : kind === 'char' ? CaseSensitive : TextCursorInput;
                         return <button type="button" key={kind} title={titles[kind] + ' · ' + count} aria-label={titles[kind]}
                           disabled={editingBusy} aria-pressed={presetKind === kind} aria-controls="comparison-sidebar"
                           data-success={success === kind} className="compare-action" onClick={() => togglePreset(kind)}>
                           <Icon size={20}/>
                         </button>;
                       })}
                     </div>
                     {(editPast.length > 0 || editFuture.length > 0) && <>
                       <button type="button" title="Отменить правку" aria-label="Отменить правку" disabled={!editPast.length || editingBusy}
                         onClick={() => restoreEdit(false)} className="compare-action"><Undo2 size={18}/></button>
                       <button type="button" title="Повторить правку" aria-label="Повторить правку" disabled={!editFuture.length || editingBusy}
                         onClick={() => restoreEdit(true)} className="compare-action"><Redo2 size={18}/></button>
                     </>}
              </div>

              <p className="pdf-exclude mb-3 text-sm text-slate-500">Разделители: {(comp.separators || [' ']).map(separatorLabel).join(', ')}</p>
              <div className="pdf-exclude mb-6 flex flex-wrap items-center gap-3">
                <label htmlFor="comparison-font" className="text-sm font-medium text-slate-700">Шрифт текста</label>
                <select
                  id="comparison-font"
                  value={comp.selected_font_id ?? ''}
                  onChange={event => handleFontChange(event.target.value)}
                  disabled={fontSaving || fontLoading}
                  className="max-w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white disabled:opacity-60"
                >
                  <option value="">Системный шрифт</option>
                  {comp.selected_font_id && !fonts.some(font => font.id === comp.selected_font_id) && (
                    <option value={comp.selected_font_id}>Недоступный шрифт №{comp.selected_font_id}</option>
                  )}
                  {fonts.map(font => <option key={font.id} value={font.id}>{font.name}</option>)}
                </select>
                <a href="/fonts" className="text-sm text-indigo-600 hover:underline">Управление шрифтами</a>
                {(fontSaving || fontLoading) && <span role="status" className="text-sm text-slate-500">{fontSaving ? 'Сохранение шрифта…' : 'Загрузка шрифта…'}</span>}
                {!fonts.length && <span className="text-sm text-slate-500">Загруженных шрифтов пока нет.</span>}
                {fontError && <p role="alert" className="w-full text-sm text-red-600">{fontError}</p>}
              </div>

              {(() => {
                type ParagraphItem = { idx: number; op: WordOp };
                const paragraphs: ParagraphItem[][] = [];
                let current: ParagraphItem[] = [];
                let lastPara: number | null = null;

                for (let i = 0; i < comp.word_ops.length; i++) {
                  const op = comp.word_ops[i];
                  const para: number | null =
                    op.base_paragraph_index !== null ? op.base_paragraph_index : lastPara;
                  const isNewPara =
                    lastPara !== null && para !== null && para !== lastPara;

                  if (isNewPara && current.length > 0) {
                    paragraphs.push(current);
                    current = [];
                  }
                  current.push({ idx: i, op });
                  if (para !== null) lastPara = para;
                }
                if (current.length > 0) paragraphs.push(current);

                const pairNumbers = new Map<number, number>();
                comp.word_ops.forEach((word, index) => { if (word.op_type === 'transpose') pairNumbers.set(index, pairNumbers.size + 1); });
                const renderToken = (op: WordOp, idx: number) => {
                  if (pickingRange && op.op_type === 'equal') return <button key={idx} type="button" data-flow-index={idx}
                    className="comparison-token-text whitespace-pre-wrap align-bottom leading-normal py-0.5 border-b-2 border-transparent">{op.base_token}</button>;
                  if (op.op_type === 'equal') return <span key={idx} data-flow-index={idx} className="comparison-token-text whitespace-pre-wrap mr-1.5 inline-block align-bottom leading-normal py-0.5 border-b-2 border-transparent">{op.base_token}</span>;
                  const cls = resolveWordClass(op, classes);
                  const hidden = op.op_type === 'replace' && hiddenCharId != null ? op.char_ops.filter(c => c.class_id === hiddenCharId) : [];
                  const charInfo = hidden.length > 0 && <HiddenCharacters changes={hidden} index={idx}
                    word={wordChangeLabel(op)} onSelect={handleBadgeClick} />;
                  if (isInsignificant(op, classes)) {
                    if (op.op_type === 'replace' || op.op_type === 'transpose') return <InsignificantReplacement
                      key={idx} word={op} index={idx} onSelect={() => handleWordClick(idx, op as UtilsWordOp)}>
                      {charInfo}
                    </InsignificantReplacement>;
                    if (pickingRange) return <button key={idx} type="button" data-flow-index={idx} title="Скрытое словесное изменение"
                      className="comparison-token-text whitespace-pre-wrap leading-normal text-slate-500 border-b-2 border-dotted border-slate-400 py-0.5">
                      {op.base_token || op.other_token}
                    </button>;
                    return <span key={idx} data-hidden-index={idx} aria-hidden="true" className="inline-block align-bottom w-0 h-0 overflow-hidden" />;
                  }
                  const selected = isEditMode ? selectedWordIndices.includes(idx) : selectedWordIndex === idx;
                  if (op.op_type === 'transpose') return <TranspositionToken key={idx} word={op} index={idx} number={pairNumbers.get(idx)!}
                    color={cls?.color_hex} selected={selected} onSelect={() => handleWordClick(idx, op as UtilsWordOp)} />;
                  const background = op.op_type === 'replace' ? '#fffbeb' : op.op_type === 'delete' ? '#fff1f2' : '#ecfdf5';
                  const token = <button type="button" data-word-index={idx} data-flow-index={idx}
                    aria-label={`Словесное изменение: ${wordChangeLabel(op)}`}
                    title={cls?.display_name || 'Без класса'} aria-pressed={selected}
                    onClick={() => handleWordClick(idx, op as UtilsWordOp)}
                    style={{ backgroundColor: background, borderBottomColor: cls?.color_hex || background }}
                    className={`comparison-token-text whitespace-pre-wrap inline-block align-bottom leading-normal border-b-2 px-1.5 py-0.5 rounded-t cursor-pointer hover:brightness-95 focus-visible:outline-indigo-600 ${selected ? 'ring-2 ring-indigo-500 ring-offset-2' : ''} ${op.op_type === 'delete' ? 'text-rose-600 line-through decoration-rose-300 decoration-2' : op.op_type === 'insert' ? 'text-emerald-700' : 'text-slate-900'}`}>
                    {op.op_type === 'insert' ? op.other_token : op.base_token}
                    {op.op_type === 'replace' && <span className="text-slate-400 mx-1.5 text-sm comparison-content">[{op.other_token}]</span>}
                  </button>;
                  if (op.op_type !== 'replace') return <span key={idx} className="mr-1.5 inline-flex align-bottom">{token}</span>;
                  return <span key={idx} className="mr-1.5 inline-flex flex-col items-center align-bottom relative min-h-[3.5rem] justify-end">
                    <span className="comparison-char-ops flex flex-wrap justify-center gap-[2px] mb-1 min-h-[18px] max-w-full">
                      {op.char_ops.map((c, charIndex) => c.class_id === hiddenCharId ? null :
                      <button key={charIndex} data-char-index={`${idx}-${charIndex}`} type="button"
                        aria-label={`Посимвольное изменение: ${c.from_str || '∅'} → ${c.to_str || '∅'}`}
                        onClick={() => isEditMode ? handleWordClick(idx, op as UtilsWordOp) : handleBadgeClick(c)}
                        style={{ backgroundColor: getClassColor(c.class_id) }}
                        className="char-op-badge min-w-[18px] min-h-[18px] max-w-full px-1.5 flex items-center justify-center rounded text-[10px] leading-4 border border-black/10 text-slate-900 font-bold whitespace-pre-wrap [overflow-wrap:anywhere] hover:shadow-sm">
                        {c.op_type === 'change' ? `${c.from_str} → ${c.to_str}` : c.op_type === 'insert' ? `→ ${c.to_str}` : `${c.from_str} →`}
                      </button>)}
                      {charInfo}
                    </span>
                    {token}
                  </span>;
                };

                return (
                  <div
                    ref={contentRef} data-picking-range={pickingRange}
                    className={`relative min-w-0 w-full comparison-content text-[1.05rem] text-slate-800 flex-1 ${!fontFamily ? 'font-serif' : ''}`}
                  >
                    {pickingRange ? <WordRange contentRef={contentRef} words={comp.word_ops} classes={classes}
                      onApply={applyAssignments} onCancel={cancelRange} busy={editingBusy} unsaved={operationsDirty}/>
                      : <WordClassAnnotations contentRef={contentRef} words={comp.word_ops} classes={classes}
                      onAssign={handleAssignWordClassAt} pairNumbers={pairNumbers}
                      layoutKey={`${presetKind}-${fontFamily}-${selectedWordIndex !== null}-${!!selectedOp}-${showStats}-${isEditMode}`}
                      onSelect={index => { setPresetKind(null); setIsEditMode(false); setSelectedWordIndices([]); setSelectedWordIndex(index); setSelectedOp(null); setShowStats(false); }} />}
                    {paragraphs.map((items, pIdx) => (
                      <div
                        key={pIdx}
                        className={`min-w-0 flex gap-4 items-start ${pIdx === 0 ? '' : 'mt-6'}`}
                      >
                        <div className="w-20 shrink-0 text-right text-xs text-slate-400 select-none tabular-nums pt-2">
                          {pickingRange ? pIdx + 1 : <RowClassAction number={pIdx + 1}
                            remaining={items.filter(({ op }) => op.op_type !== 'equal' && !isInsignificant(op, classes)).length}
                            hasChanges={items.some(({ op }) => op.op_type !== 'equal')}
                            unsaved={operationsDirty}
                            onApply={() => handleMakeRowInsignificant(items.map(item => item.idx))} />}
                        </div>
                        <div className="comparison-flow flex-1 min-w-0 leading-[2.5rem]">
                          {items.map(({ idx, op }) => renderToken(op, idx))}
                        </div>
                      </div>
                    ))}
                  </div>
                );
              })()}
           </div>
       </div>

       {rangeUndo && !pickingRange && !sidebarOpen && <RangeUndo count={rangeUndo.length} busy={editingBusy}
         onUndo={() => applyAssignments(rangeUndo, true)} onClose={() => setRangeUndo(null)} />}

       <div id="comparison-sidebar" aria-hidden={!sidebarOpen} style={{ width: sidebarWidth }}
         className={`fixed top-16 bottom-0 right-0 max-w-full bg-white shadow-2xl border-l border-slate-100 transform transition-transform duration-300 ease-in-out z-30 flex flex-col ${sidebarOpen ? 'translate-x-0' : 'translate-x-full'}`}>
           <SidebarResizeHandle width={sidebarWidth} enabled={sidebarOpen} onWidthChange={setSidebarWidth} onResizing={setResizingSidebar} />
           {presetKind && <PresetSidebar key={presetKind} kind={presetKind} comparison={comp} classes={classes}
             onChange={changeRules} onPublish={publishRules} busy={editingBusy}
             onShow={showOccurrence} onClose={() => setPresetKind(null)} />}
           {selectedWordIndex !== null && comp.word_ops[selectedWordIndex] && <WordClassSidebar
             key={selectedWordIndex} word={comp.word_ops[selectedWordIndex]} classes={classes} unsaved={operationsDirty}
             onAssign={(classId, createdClass) => handleAssignWordClassAt(selectedWordIndex, classId, createdClass)} onCreate={cls => setClasses(current => [...current, { ...cls, is_global: false }])}
             onClose={() => setSelectedWordIndex(null)} />}
           {selectedOp && <CharClassSidebar key={selectionKey} selected={selectedOp} words={comp.word_ops}
             classes={classes} onShow={showOccurrence} onSave={handleSaveClass}
             unsaved={operationsDirty} onClose={() => setSelectedOp(null)} />}

           {isEditMode && selectedWordIndices.length > 0 && !selectedOp && (
               <>
                   <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                       <h2 className="text-lg font-bold text-slate-900">Редактирование операций</h2>
                       <button onClick={() => setSelectedWordIndices([])} className="text-slate-400 hover:text-slate-600 transition-colors">
                           <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                       </button>
                   </div>
                   <div className="flex-1 overflow-y-auto p-6 space-y-6">
                       <div className="bg-slate-50 p-4 rounded-lg border border-slate-200">
                           <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">Выбранные элементы ({selectedWordIndices.length})</h3>
                           <div className="flex flex-wrap gap-2">
                               {[...selectedWordIndices].sort((a,b) => a-b).map(idx => {
                                   const op = comp.word_ops[idx];
                                   return (
                                       <span key={idx} className="bg-white px-2 py-1 rounded border border-slate-200 text-sm shadow-sm truncate max-w-[150px]">
                                           <span className={`text-xs font-bold mr-1 uppercase ${op.op_type === 'insert' ? 'text-emerald-600' : op.op_type === 'delete' ? 'text-rose-600' : 'text-amber-600'}`}>{operationLabel(op.op_type)}</span>
                                           <span className="font-mono font-bold text-slate-700">{op.base_token || op.other_token}</span>
                                       </span>
                                   );
                               })}
                           </div>
                       </div>
                       
                       <div>
                           <label className="block text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Доступные действия</label>
                           <div className="space-y-3">
                               {(() => {
                                   const selectedOps = [...selectedWordIndices].sort((a,b) => a-b).map(idx => comp.word_ops[idx] as unknown as UtilsWordOp);
                                   const actions = getAvailableActions(selectedOps);
                                   
                                   if (actions.length === 0) {
                                       return <div className="text-sm text-slate-400 italic text-center py-4 bg-slate-50 rounded border border-dashed border-slate-200">Для выбранных элементов нет доступных действий.</div>
                                   }
                                   
                                   return actions.map(action => (
                                       <button 
                                           key={action}
                                           disabled={editingBusy}
                                           onClick={() => handleApplyEditAction(action)}
                                           className="compare-action w-full text-left justify-between group"
                                       >
                                           <span className="font-medium group-hover:text-indigo-700 text-sm">{getActionLabel(action)}</span>
                                           <svg className="w-4 h-4 text-slate-400 group-hover:text-indigo-500" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
                                       </button>
                                   ));
                               })()}
                           </div>
                       </div>
                   </div>
               </>
           )}

           {showStats && !selectedOp && !isEditMode && (
               <>
                   <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50/50">
                       <h2 className="text-lg font-bold text-slate-900">Статистика</h2>
                       <button aria-label="Закрыть статистику" onClick={() => setShowStats(false)} className="text-slate-400 hover:text-slate-600 transition-colors">
                           <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
                       </button>
                   </div>
                   <ComparisonStatistics stats={stats} loading={loadingStats} error={statsError} filter={statsFilter}
                     onFilterChange={value => { setStatsFilter(value); setStatsPage(1); }} onPageChange={setStatsPage} unsaved={operationsDirty} />
               </>
           )}
       </div>
    </div>
  );
}
