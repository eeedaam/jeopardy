import { useState } from 'react';
import { Check, Copy, ExternalLink, X } from 'lucide-react';

interface ShareUrlModalProps {
  open: boolean;
  gameTitle: string;
  playUrl: string;
  editUrl: string;
  isCloud: boolean;
  isSignedIn: boolean;
  isSavingToCloud: boolean;
  onClose: () => void;
  onOpenPlayNow: () => void;
  onSignInAndSaveCloud: () => void;
}

export function ShareUrlModal({
  open,
  gameTitle,
  playUrl,
  editUrl,
  isCloud,
  isSignedIn,
  isSavingToCloud,
  onClose,
  onOpenPlayNow,
  onSignInAndSaveCloud,
}: ShareUrlModalProps) {
  const [copiedField, setCopiedField] = useState<'play' | 'edit' | null>(null);

  if (!open) return null;

  const copyText = async (value: string, field: 'play' | 'edit') => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-stage-850 border border-stage-600 rounded-xl p-6 shadow-2xl animate-clue-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-stage-700">
          <div>
            <h2 className="font-display-board text-3xl font-bold text-gold-400 leading-none">
              Game Saved
            </h2>
            <p className="text-xs text-slate-400 mt-1.5">
              {gameTitle} · {isCloud ? 'Short cloud URL ready' : 'Instant compressed browser URL'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close save modal"
            className="p-2 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <p className="text-sm text-slate-200 leading-relaxed">
            Bookmark or copy your unique Play URL below. Whenever you open it later, your board launches directly into live presentation mode.
          </p>

          <div>
            <label
              htmlFor="play-url-output"
              className="block text-xs font-semibold text-slate-400 mb-1.5"
            >
              Unique Play URL (Open later to host the game)
            </label>
            <div className="flex gap-2">
              <input
                id="play-url-output"
                type="text"
                readOnly
                value={playUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2.5 text-xs font-mono text-slate-100 focus:outline-none focus:border-gold-500"
              />
              <button
                type="button"
                onClick={() => copyText(playUrl, 'play')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-gold-500 text-stage-950 text-xs font-bold hover:bg-gold-400 transition-colors shrink-0 cursor-pointer"
              >
                {copiedField === 'play' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedField === 'play' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-url-output"
              className="block text-xs font-semibold text-slate-400 mb-1.5"
            >
              Unique Edit URL (Open later to change questions)
            </label>
            <div className="flex gap-2">
              <input
                id="edit-url-output"
                type="text"
                readOnly
                value={editUrl}
                onFocus={(e) => e.currentTarget.select()}
                className="flex-1 bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2.5 text-xs font-mono text-slate-200 focus:outline-none focus:border-gold-500"
              />
              <button
                type="button"
                onClick={() => copyText(editUrl, 'edit')}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-stage-800 border border-stage-600 text-white text-xs font-semibold hover:bg-stage-700 transition-colors shrink-0 cursor-pointer"
              >
                {copiedField === 'edit' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedField === 'edit' ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>

          {!isCloud && !isSignedIn && (
            <div className="pt-3 border-t border-stage-700/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <p className="text-xs text-slate-400 leading-relaxed">
                Want a short permanent link like <span className="font-mono text-slate-200">/play/abc123</span> instead of a long URL?
              </p>
              <button
                type="button"
                disabled={isSavingToCloud}
                onClick={onSignInAndSaveCloud}
                className="px-3.5 py-2 rounded-lg bg-stage-800 border border-stage-600 text-xs font-semibold text-white hover:bg-stage-700 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {isSavingToCloud ? 'Saving...' : 'Sign in for Short Link'}
              </button>
            </div>
          )}
        </div>

        <div className="mt-6 pt-4 border-t border-stage-700 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-slate-200 hover:bg-stage-700 transition-colors cursor-pointer"
          >
            Keep Editing
          </button>
          <button
            type="button"
            onClick={onOpenPlayNow}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-400 text-stage-950 text-sm font-bold hover:bg-emerald-300 transition-colors cursor-pointer"
          >
            <ExternalLink className="w-4 h-4" />
            Open Play Screen
          </button>
        </div>
      </div>
    </div>
  );
}
