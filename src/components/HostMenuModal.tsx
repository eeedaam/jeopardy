import { useEffect, useState } from 'react';
import { Copy, Edit3, Plus, QrCode, RotateCcw, Trophy, Users, Volume2, VolumeX, X } from 'lucide-react';

interface HostMenuModalProps {
  open: boolean;
  canEditDirect: boolean;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onClose: () => void;
  onEditGame: () => void;
  onDuplicateGame: () => void;
  onOpenTeamManager: () => void;
  onOpenResults: () => void;
  onResetProgress: () => void;
  onCopyPlayUrl: () => void;
  onCopyBuzzerUrl: () => void;
  onCreateNew: () => void;
}

export function HostMenuModal({
  open,
  canEditDirect,
  soundEnabled,
  onToggleSound,
  onClose,
  onEditGame,
  onDuplicateGame,
  onOpenTeamManager,
  onOpenResults,
  onResetProgress,
  onCopyPlayUrl,
  onCopyBuzzerUrl,
  onCreateNew,
}: HostMenuModalProps) {
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmingReset(false);
    }
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm bg-stage-850 border border-stage-600 rounded-xl p-6 shadow-2xl animate-clue-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between pb-4 border-b border-stage-700">
          <h2 className="font-display-board text-3xl font-bold text-gold-400 leading-none">
            Host Menu
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close host menu"
            className="p-1.5 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-2">
          <button
            type="button"
            onClick={onOpenTeamManager}
            className="w-full inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
          >
            <Users className="w-4 h-4 text-gold-400" />
            Manage Teams &amp; Players
          </button>
          <button
            type="button"
            onClick={canEditDirect ? onEditGame : onDuplicateGame}
            className="w-full inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
          >
            <Edit3 className="w-4 h-4 text-gold-400" />
            {canEditDirect ? 'Edit Game (Keep Progress)' : 'Duplicate & Edit Copy'}
          </button>
          <button
            type="button"
            onClick={onOpenResults}
            className="w-full inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
          >
            <Trophy className="w-4 h-4 text-gold-400" />
            Show Final Results
          </button>

          {confirmingReset ? (
            <div className="rounded-lg bg-rose-950/60 border border-rose-500/60 p-3 flex flex-col gap-2.5">
              <p className="text-xs font-semibold text-rose-100 leading-snug">
                Are you sure? This will restore all tiles and reset every team&apos;s score to 0.
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setConfirmingReset(false);
                    onResetProgress();
                  }}
                  className="flex-1 px-3 py-2 rounded-lg bg-rose-600 text-white text-xs font-bold hover:bg-rose-500 transition-colors cursor-pointer"
                >
                  Yes, Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingReset(false)}
                  className="flex-1 px-3 py-2 rounded-lg bg-stage-800 border border-stage-600 text-slate-200 text-xs font-semibold hover:bg-stage-700 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmingReset(true)}
              className="w-full inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
            >
              <RotateCcw className="w-4 h-4 text-slate-300" />
              Reset Played Tiles &amp; Scores
            </button>
          )}

          <button
            type="button"
            onClick={onCopyPlayUrl}
            className="w-full inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
          >
            <Copy className="w-4 h-4 text-slate-300" />
            Copy Unique Play URL
          </button>
          <button
            type="button"
            onClick={onCopyBuzzerUrl}
            className="w-full inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
          >
            <QrCode className="w-4 h-4 text-sky-400" />
            Copy Buzzer URL
          </button>
          <button
            type="button"
            onClick={onToggleSound}
            className="w-full inline-flex items-center justify-between gap-2.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5">
              {soundEnabled ? (
                <Volume2 className="w-4 h-4 text-gold-400" />
              ) : (
                <VolumeX className="w-4 h-4 text-slate-500" />
              )}
              <span>Sound Effects</span>
            </span>
            <span className={`text-xs font-bold uppercase tracking-wider ${soundEnabled ? 'text-gold-400' : 'text-slate-400'}`}>
              {soundEnabled ? 'On' : 'Muted'}
            </span>
          </button>
          <div className="pt-2 mt-1 border-t border-stage-700/70">
            <button
              type="button"
              onClick={onCreateNew}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create a New Game
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
