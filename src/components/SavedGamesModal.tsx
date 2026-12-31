import { useRef, type ChangeEvent } from 'react';
import { Copy, LogOut, Trash2, Upload, X } from 'lucide-react';
import type { User } from 'firebase/auth';
import type { CloudGameSummary, LocalHistoryEntry } from '../types/game';

interface SavedGamesModalProps {
  open: boolean;
  user: User | null;
  cloudGames: CloudGameSummary[];
  localHistory: LocalHistoryEntry[];
  loadingCloud: boolean;
  onClose: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenUrl: (url: string) => void;
  onCopyUrl: (url: string) => void;
  onDeleteCloudGame: (id: string) => void;
  onRemoveLocalEntry: (playUrl: string) => void;
  onImportJsonFile: (file: File) => void;
}

export function SavedGamesModal({
  open,
  user,
  cloudGames,
  localHistory,
  loadingCloud,
  onClose,
  onSignIn,
  onSignOut,
  onOpenUrl,
  onCopyUrl,
  onDeleteCloudGame,
  onRemoveLocalEntry,
  onImportJsonFile,
}: SavedGamesModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) onImportJsonFile(file);
    e.target.value = '';
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-stage-850 border border-stage-600 rounded-xl p-6 shadow-2xl max-h-[88vh] flex flex-col animate-clue-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-stage-700 shrink-0">
          <div>
            <h2 className="font-display-board text-3xl font-bold text-gold-400 leading-none">
              Saved Games
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {user ? `Signed in as ${user.email ?? 'Google account'}` : 'Not signed in · Browser links stored locally'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stage-800 border border-stage-700 text-xs font-semibold text-slate-200 hover:border-stage-600 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Import JSON
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close saved games"
              className="p-2 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="mt-5 overflow-y-auto flex-1 space-y-6 pr-1">
          {/* Cloud Saved Games */}
          <section>
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-bold text-white">Cloud Games (Short URLs)</h3>
              {user ? (
                <button
                  type="button"
                  onClick={onSignOut}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white transition-colors cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="px-3 py-1.5 rounded-lg bg-gold-500 text-stage-950 text-xs font-bold hover:bg-gold-400 transition-colors cursor-pointer"
                >
                  Sign in with Google
                </button>
              )}
            </div>

            {!user ? (
              <p className="text-xs text-slate-400 bg-stage-900 border border-stage-700/70 rounded-lg p-4 leading-relaxed">
                Sign in with Google to save games to permanent short links like <span className="font-mono text-slate-200">/play/abc123</span> that you can access from any laptop or projector.
              </p>
            ) : loadingCloud ? (
              <p className="text-xs text-slate-400 py-4">Loading your cloud games...</p>
            ) : cloudGames.length === 0 ? (
              <p className="text-xs text-slate-400 bg-stage-900 border border-stage-700/70 rounded-lg p-4">
                No cloud games yet. Click Save &amp; Get URL in the builder to create your first short link.
              </p>
            ) : (
              <div className="space-y-2">
                {cloudGames.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3 rounded-lg bg-stage-900 border border-stage-700/80"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{item.title}</div>
                      <div className="text-xs text-slate-400 tabular-nums mt-0.5">
                        {item.categoriesCount}x{item.rowsCount} · {new Date(item.updatedAt).toLocaleDateString()} · /play/{item.id}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenUrl(item.playUrl)}
                        className="px-3 py-1.5 rounded-md bg-gold-500 text-stage-950 text-xs font-bold hover:bg-gold-400 transition-colors cursor-pointer"
                      >
                        Play
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenUrl(item.editUrl)}
                        className="px-3 py-1.5 rounded-md bg-stage-800 text-slate-100 text-xs font-semibold hover:bg-stage-700 transition-colors cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        title="Copy Play URL"
                        onClick={() => onCopyUrl(item.playUrl)}
                        className="p-1.5 rounded-md bg-stage-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Delete cloud game"
                        onClick={() => onDeleteCloudGame(item.id)}
                        className="p-1.5 rounded-md text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Local Browser History */}
          <section>
            <h3 className="text-sm font-bold text-white mb-3">Recent Links (This Browser)</h3>
            {localHistory.length === 0 ? (
              <p className="text-xs text-slate-400 bg-stage-900 border border-stage-700/70 rounded-lg p-4">
                Games you save in this browser will appear here for quick access.
              </p>
            ) : (
              <div className="space-y-2">
                {localHistory.map((item) => (
                  <div
                    key={item.playUrl}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between gap-3 p-3 rounded-lg bg-stage-900 border border-stage-700/80"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{item.title}</div>
                      <div className="text-xs text-slate-400 tabular-nums mt-0.5">
                        {item.categoriesCount}x{item.rowsCount} · {item.isCloud ? 'Cloud URL' : 'Browser Link'} · {item.updatedAt}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => onOpenUrl(item.playUrl)}
                        className="px-3 py-1.5 rounded-md bg-gold-500 text-stage-950 text-xs font-bold hover:bg-gold-400 transition-colors cursor-pointer"
                      >
                        Play
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenUrl(item.editUrl)}
                        className="px-3 py-1.5 rounded-md bg-stage-800 text-slate-100 text-xs font-semibold hover:bg-stage-700 transition-colors cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        title="Copy Play URL"
                        onClick={() => onCopyUrl(item.playUrl)}
                        className="p-1.5 rounded-md bg-stage-800 text-slate-300 hover:text-white transition-colors cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        title="Remove from browser history"
                        onClick={() => onRemoveLocalEntry(item.playUrl)}
                        className="p-1.5 rounded-md text-rose-300 hover:bg-rose-500/20 transition-colors cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
