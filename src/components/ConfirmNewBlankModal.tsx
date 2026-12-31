import { X } from 'lucide-react';

interface ConfirmNewBlankModalProps {
  open: boolean;
  isSignedIn: boolean;
  isSaving: boolean;
  onCancel: () => void;
  onResetWithoutSaving: () => void;
  onSaveAndReset: () => void;
}

export function ConfirmNewBlankModal({
  open,
  isSignedIn,
  isSaving,
  onCancel,
  onResetWithoutSaving,
  onSaveAndReset,
}: ConfirmNewBlankModalProps) {
  if (!open) return null;

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={() => {
        if (!isSaving) onCancel();
      }}
    >
      <div
        className="w-full max-w-md bg-stage-850 border border-stage-600 rounded-xl p-6 shadow-2xl animate-clue-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-3 border-b border-stage-700">
          <h2 className="font-display-board text-3xl font-bold text-gold-400 leading-none">
            Are You Sure?
          </h2>
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            aria-label="Cancel"
            className="p-1.5 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white disabled:opacity-40 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="mt-4 text-sm text-slate-200 leading-relaxed">
          Starting a new blank game will replace your current board. Would you like to save your progress first?
        </p>
        {!isSignedIn && (
          <p className="mt-2 text-xs text-slate-400 leading-relaxed">
            You&apos;re not signed in — clicking Save will let you sign in with Google or email before saving to the cloud and loading the blank board.
          </p>
        )}

        <div className="mt-6 flex flex-col gap-2.5">
          <button
            type="button"
            disabled={isSaving}
            onClick={onSaveAndReset}
            className="w-full px-4 py-2.5 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 disabled:opacity-60 transition-colors cursor-pointer"
          >
            {isSaving
              ? 'Saving...'
              : isSignedIn
              ? 'Save & Start New Blank'
              : 'Sign in, Save & Start New Blank'}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onResetWithoutSaving}
            className="w-full px-4 py-2.5 rounded-lg bg-stage-800 border border-rose-500/40 text-rose-200 text-sm font-semibold hover:bg-rose-500/15 disabled:opacity-50 transition-colors cursor-pointer"
          >
            New Blank without Saving
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={onCancel}
            className="w-full px-4 py-2 rounded-lg text-slate-300 text-sm font-medium hover:bg-stage-800 hover:text-white disabled:opacity-50 transition-colors cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
