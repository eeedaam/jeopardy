import { Copy, Download, Edit3, Plus, Printer, RotateCcw, Trophy, Users, X } from 'lucide-react';

interface HostMenuModalProps {
  open: boolean;
  canEditDirect: boolean;
  onClose: () => void;
  onEditGame: () => void;
  onDuplicateGame: () => void;
  onOpenTeamManager: () => void;
  onOpenResults: () => void;
  onResetProgress: () => void;
  onCopyPlayUrl: () => void;
  onPrintAnswerKey: () => void;
  onDownloadJson: () => void;
  onCreateNew: () => void;
}

export function HostMenuModal({
  open,
  canEditDirect,
  onClose,
  onEditGame,
  onDuplicateGame,
  onOpenTeamManager,
  onOpenResults,
  onResetProgress,
  onCopyPlayUrl,
  onPrintAnswerKey,
  onDownloadJson,
  onCreateNew,
}: HostMenuModalProps) {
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
          <button
            type="button"
            onClick={onResetProgress}
            className="w-full inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4 text-slate-300" />
            Reset Played Tiles &amp; Scores
          </button>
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
            onClick={onPrintAnswerKey}
            className="w-full inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
          >
            <Printer className="w-4 h-4 text-slate-300" />
            Print Host Answer Key
          </button>
          <button
            type="button"
            onClick={onDownloadJson}
            className="w-full inline-flex items-center gap-2.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4 text-slate-300" />
            Download Game (.json)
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
