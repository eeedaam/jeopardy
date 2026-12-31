import { useEffect, useRef, useState } from 'react';
import { ArrowDown, Trash2, X } from 'lucide-react';
import { GAME_CONSTRAINTS, type Clue } from '../types/game';

interface ClueEditorModalProps {
  open: boolean;
  categoryTitle: string;
  clue: Clue;
  onClose: () => void;
  onSave: (updated: Clue, goNext: boolean) => void;
  onClear: () => void;
}

export function ClueEditorModal({
  open,
  categoryTitle,
  clue,
  onClose,
  onSave,
  onClear,
}: ClueEditorModalProps) {
  const [pts, setPts] = useState(clue.pts);
  const [q, setQ] = useState(clue.q);
  const [a, setA] = useState(clue.a);
  const [dd, setDd] = useState(clue.dd);
  const questionRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!open) return;
    setPts(clue.pts);
    setQ(clue.q);
    setA(clue.a);
    setDd(clue.dd);
    requestAnimationFrame(() => questionRef.current?.focus());
  }, [open, clue]);

  if (!open) return null;

  const buildUpdated = (): Clue => ({
    pts: Math.max(0, Math.min(GAME_CONSTRAINTS.MAX_PTS, Number(pts) || 0)),
    q: q.trim().slice(0, GAME_CONSTRAINTS.MAX_TEXT_LEN),
    a: a.trim().slice(0, GAME_CONSTRAINTS.MAX_TEXT_LEN),
    dd,
  });

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-stage-850 border border-stage-600 rounded-xl p-6 shadow-2xl animate-clue-pop"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            onSave(buildUpdated(), true);
          }
        }}
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-stage-700">
          <div className="min-w-0">
            <p className="text-xs font-medium text-slate-400 truncate">
              {categoryTitle || 'Category'}
            </p>
            <h2 className="font-display-board text-3xl font-bold text-gold-400 tabular-nums leading-none mt-0.5">
              Edit Clue · {pts}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="p-2 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label
                htmlFor="clue-pts-input"
                className="block text-xs font-semibold text-slate-400 mb-1.5"
              >
                Point Value
              </label>
              <input
                id="clue-pts-input"
                type="number"
                min={0}
                max={GAME_CONSTRAINTS.MAX_PTS}
                step={50}
                value={pts}
                onChange={(e) => setPts(Number(e.target.value))}
                className="w-full bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2.5 text-sm font-semibold tabular-nums text-white focus:outline-none focus:border-gold-500"
              />
            </div>

            <label className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-lg bg-stage-900 border border-stage-700 text-sm font-semibold text-slate-100 cursor-pointer">
              <input
                type="checkbox"
                checked={dd}
                onChange={(e) => setDd(e.target.checked)}
                className="w-4 h-4 accent-gold-500 cursor-pointer"
              />
              Mark as Daily Double
            </label>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="clue-q-input" className="text-xs font-semibold text-slate-400">
                Clue (Prompt shown on screen)
              </label>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {q.length}/{GAME_CONSTRAINTS.MAX_TEXT_LEN}
              </span>
            </div>
            <textarea
              ref={questionRef}
              id="clue-q-input"
              maxLength={GAME_CONSTRAINTS.MAX_TEXT_LEN}
              rows={3}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="e.g., Nature's way of recycling water."
              className="w-full bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500 resize-none"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="clue-a-input" className="text-xs font-semibold text-slate-400">
                Correct Response (Revealed on Spacebar)
              </label>
              <span className="text-[11px] text-slate-500 tabular-nums">
                {a.length}/{GAME_CONSTRAINTS.MAX_TEXT_LEN}
              </span>
            </div>
            <textarea
              id="clue-a-input"
              maxLength={GAME_CONSTRAINTS.MAX_TEXT_LEN}
              rows={2}
              value={a}
              onChange={(e) => setA(e.target.value)}
              placeholder="e.g., What is the water cycle?"
              className="w-full bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500 resize-none"
            />
          </div>
        </div>

        <div className="mt-6 pt-4 border-t border-stage-700 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-rose-300 hover:bg-rose-500/15 transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear Tile
          </button>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onSave(buildUpdated(), false)}
              className="px-4 py-2 rounded-lg bg-stage-800 border border-stage-600 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => onSave(buildUpdated(), true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors cursor-pointer"
            >
              Save &amp; Next
              <ArrowDown className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
