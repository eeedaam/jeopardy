import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { FinalJeopardy, FinalJeopardyAwardMap, Team } from '../types/game';

interface FinalJeopardyModalProps {
  open: boolean;
  finalJeopardy: FinalJeopardy;
  teams: Team[];
  onClose: () => void;
  onApplyResults: (deltasByTeamId: FinalJeopardyAwardMap) => void;
}

export function FinalJeopardyModal({
  open,
  finalJeopardy,
  teams,
  onClose,
  onApplyResults,
}: FinalJeopardyModalProps) {
  const [step, setStep] = useState<'WAGERS' | 'CLUE' | 'ANSWER'>('WAGERS');
  const [wagers, setWagers] = useState<Record<string, number>>({});
  const [correctFlags, setCorrectFlags] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!open) return;
    setStep('WAGERS');
    const nextWagers: Record<string, number> = {};
    const nextCorrect: Record<string, boolean> = {};
    teams.forEach((t) => {
      nextWagers[t.id] = 0;
      nextCorrect[t.id] = true;
    });
    setWagers(nextWagers);
    setCorrectFlags(nextCorrect);
  }, [open, teams]);

  if (!open) return null;

  const handleApply = () => {
    const deltas: FinalJeopardyAwardMap = {};
    teams.forEach((team) => {
      const w = Math.max(0, Math.round(Number(wagers[team.id]) || 0));
      deltas[team.id] = correctFlags[team.id] ? w : -w;
    });
    onApplyResults(deltas);
    onClose();
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-stage-850 border border-gold-500/80 rounded-xl p-6 sm:p-8 shadow-2xl max-h-[90vh] overflow-y-auto animate-clue-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-stage-700">
          <div>
            <p className="text-xs font-semibold text-slate-400">Final Jeopardy</p>
            <h2 className="font-display-board text-4xl font-black uppercase text-gold-400 leading-none mt-1">
              {finalJeopardy.category || 'Final Round'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Final Jeopardy"
            className="p-2 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-6 space-y-6">
          {step !== 'WAGERS' && (
            <div className="board-clue-surface border border-gold-400/80 rounded-xl p-6 text-center space-y-4">
              <p className="text-2xl sm:text-3xl font-extrabold uppercase text-white leading-snug tile-text-shadow">
                {finalJeopardy.q || '(No Final Clue entered)'}
              </p>
              {step === 'ANSWER' && (
                <div className="pt-4 border-t border-white/20">
                  <p className="text-xl sm:text-2xl font-bold text-gold-400">
                    {finalJeopardy.a || '(No correct response entered)'}
                  </p>
                </div>
              )}
            </div>
          )}

          {teams.length > 0 && (
            <div className="space-y-2.5">
              <p className="text-xs font-semibold text-slate-400">
                {step === 'WAGERS'
                  ? 'Enter each team wager before revealing the Final Clue.'
                  : 'Adjust wagers or mark each team correct/incorrect after revealing the response.'}
              </p>
              {teams.map((team) => (
                <div
                  key={team.id}
                  className="flex flex-wrap items-center justify-between gap-3 bg-stage-900 border border-stage-700 rounded-lg px-4 py-2.5"
                >
                  <div className="text-sm font-semibold text-white flex items-center gap-2">
                    <span aria-hidden="true">{team.emoji}</span>
                    <span>{team.name}</span>
                    <span className="text-xs font-mono text-slate-400 tabular-nums">
                      ({team.score})
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={wagers[team.id] ?? 0}
                      onChange={(e) => {
                        setWagers((prev) => ({
                          ...prev,
                          [team.id]: Math.max(0, Number(e.target.value) || 0),
                        }));
                      }}
                      className="w-28 bg-stage-950 border border-stage-600 rounded-md px-2.5 py-1.5 font-mono text-sm text-gold-400 text-right tabular-nums focus:outline-none focus:border-gold-500"
                    />
                    <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={correctFlags[team.id] ?? true}
                        onChange={(e) => {
                          setCorrectFlags((prev) => ({
                            ...prev,
                            [team.id]: e.target.checked,
                          }));
                        }}
                        className="w-4 h-4 accent-emerald-400 cursor-pointer"
                      />
                      Correct
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="mt-6 pt-4 border-t border-stage-700 flex flex-wrap items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-slate-200 hover:bg-stage-700 transition-colors cursor-pointer"
          >
            Close
          </button>
          {step === 'WAGERS' && (
            <button
              type="button"
              onClick={() => setStep('CLUE')}
              className="px-5 py-2.5 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors cursor-pointer"
            >
              Show Final Clue
            </button>
          )}
          {step === 'CLUE' && (
            <button
              type="button"
              onClick={() => setStep('ANSWER')}
              className="px-5 py-2.5 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors cursor-pointer"
            >
              Reveal Correct Response
            </button>
          )}
          {step === 'ANSWER' && (
            <button
              type="button"
              onClick={handleApply}
              className="px-5 py-2.5 rounded-lg bg-emerald-400 text-stage-950 text-sm font-bold hover:bg-emerald-300 transition-colors cursor-pointer"
            >
              Apply Wagers &amp; See Results
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
