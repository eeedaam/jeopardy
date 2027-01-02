import { type ChangeEvent, useRef } from 'react';
import { Lock, LogOut, Minus, Play, Plus, RotateCcw, Upload } from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  GAME_CONSTRAINTS,
  type CloudGameSummary,
  type JeopardyGame,
  type LocalHistoryEntry,
} from '../types/game';

interface BuilderViewProps {
  game: JeopardyGame;
  user: User | null;
  cloudGames: CloudGameSummary[];
  localHistory: LocalHistoryEntry[];
  hasActiveGame: boolean;
  activePlayedCount: number;
  onTitleChange: (title: string) => void;
  onCategoryTitleChange: (col: number, title: string) => void;
  onOpenTileEditor: (col: number, row: number) => void;
  onChangeColumns: (delta: number) => void;
  onChangeRows: (delta: number) => void;
  onTogglePointScale: () => void;
  onFinalJeopardyChange: (patch: Partial<JeopardyGame['finalJeopardy']>) => void;
  onResetBlank: () => void;
  onLoadSample: () => void;
  onPreviewPlay: () => void;
  onSaveAndShare: () => void;
  isSaving: boolean;
  onGoHome: () => void;
  onImportJsonFile: (file: File) => void;
  onOpenSavedModal: () => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onOpenUrl: (url: string) => void;
}

export function BuilderView({
  game,
  user,
  cloudGames,
  localHistory,
  hasActiveGame,
  activePlayedCount,
  onTitleChange,
  onCategoryTitleChange,
  onOpenTileEditor,
  onChangeColumns,
  onChangeRows,
  onTogglePointScale,
  onFinalJeopardyChange,
  onResetBlank,
  onLoadSample,
  onPreviewPlay,
  onSaveAndShare,
  isSaving,
  onGoHome,
  onImportJsonFile,
  onOpenSavedModal,
  onSignIn,
  onSignOut,
  onOpenUrl,
}: BuilderViewProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cols = game.categories.length;
  const rows = game.categories[0]?.clues.length ?? 5;
  const totalClues = cols * rows;
  const filledClues = game.categories.reduce(
    (sum, cat) => sum + cat.clues.filter((c) => c.q.trim() || c.a.trim()).length,
    0
  );

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onImportJsonFile(file);
    }
    e.target.value = '';
  };

  const recentItems = user && cloudGames.length > 0
    ? cloudGames.slice(0, 4).map((g) => ({
        key: g.id,
        title: g.title,
        meta: `${g.categoriesCount}x${g.rowsCount} · Cloud`,
        playUrl: g.playUrl,
        editUrl: g.editUrl,
      }))
    : localHistory.slice(0, 4).map((item) => ({
        key: item.playUrl,
        title: item.title,
        meta: `${item.categoriesCount}x${item.rowsCount} · ${item.isCloud ? 'Cloud' : 'Browser Link'}`,
        playUrl: item.playUrl,
        editUrl: item.editUrl,
      }));

  return (
    <main className="no-print max-w-[1360px] mx-auto px-6 py-4">
      {/* Return to Active Live Game Banner */}
      {hasActiveGame && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-4 bg-stage-850 border border-gold-400/70 rounded-xl px-5 py-3">
          <div>
            <p className="text-sm font-bold text-gold-400">
              Live Game in Progress
            </p>
            <p className="text-xs text-slate-300 tabular-nums mt-0.5">
              {activePlayedCount} of {totalClues} tiles played · Team scores, players, and tile awards are preserved while you edit.
            </p>
          </div>
          <button
            type="button"
            onClick={onPreviewPlay}
            className="inline-flex items-center gap-2 px-5 py-2 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="w-4 h-4" />
            Return to Live Game
          </button>
        </div>
      )}

      {/* Compact Brand + Actions Row */}
      <section className="flex flex-wrap items-center justify-between gap-4 mb-3">
        <button
          type="button"
          onClick={onGoHome}
          className="font-display-board text-3xl font-black tracking-wide text-gold-500 hover:text-gold-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer leading-none"
        >
          Jeopardy
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onPreviewPlay}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              hasActiveGame
                ? 'bg-stage-800 border border-gold-400/70 text-gold-400 hover:bg-stage-700'
                : 'bg-stage-800 border border-stage-600 text-white hover:bg-stage-700'
            }`}
          >
            <Play className="w-3.5 h-3.5 text-gold-400" />
            {hasActiveGame ? 'Return to Game' : 'Preview Play'}
          </button>
          <button
            type="button"
            onClick={onLoadSample}
            className="px-3.5 py-2 rounded-lg bg-stage-850 border border-stage-700 text-sm font-medium text-slate-200 hover:border-stage-600 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Load Weather Sample
          </button>
          <button
            type="button"
            onClick={onResetBlank}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-stage-850 border border-stage-700 text-sm font-medium text-slate-300 hover:border-stage-600 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New Blank
          </button>
          <button
            type="button"
            onClick={onSaveAndShare}
            disabled={isSaving}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {!user && <Lock className="w-3.5 h-3.5" />}
            {isSaving ? 'Saving...' : user ? 'Save & Get URL' : 'Sign in to Save & Get URL'}
          </button>
        </div>
      </section>

      {/* Compact Game Title Row */}
      <section className="flex flex-col md:flex-row md:items-center justify-between gap-3 mb-3">
        <div className="flex-1 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-3">
          <label
            htmlFor="game-title-input"
            className="text-xs font-semibold text-slate-400 whitespace-nowrap shrink-0"
          >
            Game Title
          </label>
          <input
            id="game-title-input"
            type="text"
            maxLength={GAME_CONSTRAINTS.MAX_TITLE_LEN}
            value={game.title}
            onChange={(e) => onTitleChange(e.target.value)}
            placeholder="e.g., Weather Trivia, World Capitals, Movie Night"
            className="flex-1 bg-stage-850 border border-stage-700 rounded-lg px-3.5 py-2 text-base font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500 focus-visible:ring-2 focus-visible:ring-gold-500/30 transition-colors"
          />
        </div>
        <p className="text-xs text-slate-400 tabular-nums whitespace-nowrap shrink-0">
          {cols} categories · {rows} rows · {filledClues} of {totalClues} clues written
          {game.id ? ' · Cloud URL' : ' · Unsaved draft'}
        </p>
      </section>

      {/* Grid Controls Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-4 pb-3 border-b border-stage-700/60">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg bg-stage-850 border border-stage-700 overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeColumns(-1)}
              disabled={cols <= GAME_CONSTRAINTS.MIN_COLS}
              title="Remove category"
              className="px-2.5 py-2 text-slate-300 hover:bg-stage-800 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="px-3 text-xs font-semibold text-slate-200 tabular-nums whitespace-nowrap">
              {cols} Categories
            </span>
            <button
              type="button"
              onClick={() => onChangeColumns(1)}
              disabled={cols >= GAME_CONSTRAINTS.MAX_COLS}
              title="Add category"
              className="px-2.5 py-2 text-slate-300 hover:bg-stage-800 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="inline-flex items-center rounded-lg bg-stage-850 border border-stage-700 overflow-hidden">
            <button
              type="button"
              onClick={() => onChangeRows(-1)}
              disabled={rows <= GAME_CONSTRAINTS.MIN_ROWS}
              title="Remove row"
              className="px-2.5 py-2 text-slate-300 hover:bg-stage-800 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="px-3 text-xs font-semibold text-slate-200 tabular-nums whitespace-nowrap">
              {rows} Rows
            </span>
            <button
              type="button"
              onClick={() => onChangeRows(1)}
              disabled={rows >= GAME_CONSTRAINTS.MAX_ROWS}
              title="Add row"
              className="px-2.5 py-2 text-slate-300 hover:bg-stage-800 hover:text-white disabled:opacity-35 transition-colors cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onTogglePointScale}
            className="px-3.5 py-2 rounded-lg bg-stage-850 border border-stage-700 text-xs font-semibold text-slate-200 hover:border-stage-600 transition-colors tabular-nums whitespace-nowrap cursor-pointer"
          >
            Scale: {game.pointStep}–{game.pointStep * rows}
          </button>
        </div>

        <p className="text-xs text-slate-400">
          Select any category header to rename it, or click any tile to edit its clue and response.
        </p>
      </div>

      {/* Interactive Jeopardy Editing Board */}
      <section className="overflow-x-auto pb-2">
        <div
          className="grid gap-2.5 bg-stage-950 p-3 rounded-xl border border-stage-700 min-w-[760px]"
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(115px, 1fr))`,
          }}
        >
          {/* Category Headers */}
          {game.categories.map((cat, colIdx) => (
            <div
              key={`cat-${colIdx}`}
              className="board-cat-surface border border-blue-500/40 rounded-lg px-2 py-3 flex items-center justify-center min-h-[72px]"
            >
              <input
                type="text"
                maxLength={GAME_CONSTRAINTS.MAX_CAT_LEN}
                value={cat.title}
                onChange={(e) => onCategoryTitleChange(colIdx, e.target.value)}
                placeholder={`Category ${colIdx + 1}`}
                aria-label={`Category ${colIdx + 1} title`}
                className="w-full bg-transparent text-center font-display-board text-2xl font-extrabold uppercase tracking-wide text-white placeholder:text-blue-200/60 focus:outline-none focus:bg-white/10 rounded px-1 py-0.5 tile-text-shadow"
              />
            </div>
          ))}

          {/* Clue Tiles (Row by Row) */}
          {Array.from({ length: rows }, (_, rowIdx) =>
            game.categories.map((cat, colIdx) => {
              const clue = cat.clues[rowIdx];
              const hasContent = Boolean(clue.q.trim() || clue.a.trim());
              return (
                <button
                  key={`tile-${colIdx}-${rowIdx}`}
                  type="button"
                  onClick={() => onOpenTileEditor(colIdx, rowIdx)}
                  className={`relative board-tile-surface rounded-lg border p-3 min-h-[104px] flex flex-col items-center justify-center text-center transition-transform duration-150 hover:-translate-y-0.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gold-400 ${
                    hasContent
                      ? 'border-blue-400/60'
                      : 'border-blue-700/60'
                  }`}
                >
                  {clue.dd && (
                    <span className="absolute top-1.5 right-2 text-[11px] font-bold tracking-wide text-gold-400">
                      DD
                    </span>
                  )}
                  <span
                    className={`font-display-board text-4xl font-black tabular-nums tile-text-shadow ${
                      hasContent ? 'text-gold-400' : 'text-gold-400/55'
                    }`}
                  >
                    {clue.pts}
                  </span>
                  {hasContent ? (
                    <span className="mt-1.5 text-[11px] leading-snug text-blue-100/90 line-clamp-2 max-w-full">
                      {clue.q || clue.a}
                    </span>
                  ) : (
                    <span className="mt-1 text-[11px] text-blue-200/45">
                      Add clue
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* Bottom 2-Column Extras */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-8 items-stretch">
        {/* Final Jeopardy Round */}
        <div className="bg-stage-850 border border-stage-700 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-stage-700/70">
            <div>
              <h2 className="text-base font-bold text-white">Final Jeopardy Round</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Optional wagering finale at the end of your live game.
              </p>
            </div>
            <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-200 cursor-pointer shrink-0">
              <input
                type="checkbox"
                checked={game.finalJeopardy.enabled}
                onChange={(e) => onFinalJeopardyChange({ enabled: e.target.checked })}
                className="w-4 h-4 accent-gold-500 rounded cursor-pointer"
              />
              Enable
            </label>
          </div>

          {game.finalJeopardy.enabled ? (
            <div className="mt-4 space-y-3.5 flex-1">
              <div>
                <label
                  htmlFor="fj-cat-input"
                  className="block text-xs font-semibold text-slate-400 mb-1.5"
                >
                  Final Category
                </label>
                <input
                  id="fj-cat-input"
                  type="text"
                  maxLength={GAME_CONSTRAINTS.MAX_TITLE_LEN}
                  value={game.finalJeopardy.category}
                  onChange={(e) => onFinalJeopardyChange({ category: e.target.value })}
                  placeholder="e.g., Weather Instruments"
                  className="w-full bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500"
                />
              </div>
              <div>
                <label
                  htmlFor="fj-q-input"
                  className="block text-xs font-semibold text-slate-400 mb-1.5"
                >
                  Final Clue
                </label>
                <textarea
                  id="fj-q-input"
                  maxLength={GAME_CONSTRAINTS.MAX_TEXT_LEN}
                  rows={2}
                  value={game.finalJeopardy.q}
                  onChange={(e) => onFinalJeopardyChange({ q: e.target.value })}
                  placeholder="Enter the final clue..."
                  className="w-full bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500 resize-none"
                />
              </div>
              <div>
                <label
                  htmlFor="fj-a-input"
                  className="block text-xs font-semibold text-slate-400 mb-1.5"
                >
                  Correct Response
                </label>
                <input
                  id="fj-a-input"
                  type="text"
                  maxLength={GAME_CONSTRAINTS.MAX_TEXT_LEN}
                  value={game.finalJeopardy.a}
                  onChange={(e) => onFinalJeopardyChange({ a: e.target.value })}
                  placeholder="e.g., What is a barometer?"
                  className="w-full bg-stage-900 border border-stage-700 rounded-lg px-3.5 py-2 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500"
                />
              </div>
            </div>
          ) : (
            <div className="flex-1 flex items-center justify-center py-8 text-center">
              <p className="text-sm text-slate-400 max-w-sm">
                Turn on Final Jeopardy to give teams a wagering round with a final clue and automatic score tallying.
              </p>
            </div>
          )}
        </div>

        {/* Saved Games Library Preview */}
        <div className="bg-stage-850 border border-stage-700 rounded-xl p-6 flex flex-col">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-stage-700/70">
            <div>
              <h2 className="text-base font-bold text-white">Your Saved Games</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {user
                  ? `Signed in as ${user.email ?? 'your account'}`
                  : 'Sign in to save your games and get shareable URLs.'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,application/json"
                onChange={handleFileChange}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stage-800 border border-stage-700 text-xs font-semibold text-slate-200 hover:border-stage-600 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Import JSON
              </button>
            </div>
          </div>

          <div className="flex-1 mt-4 flex flex-col gap-2.5">
            {recentItems.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center py-6 text-center gap-3">
                <p className="text-sm text-slate-400 max-w-sm">
                  No saved games yet. Click Save &amp; Get URL to store your board and reopen it later on any live screen.
                </p>
                {!user && (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="px-4 py-2 rounded-lg bg-stage-800 border border-stage-600 text-xs font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
                  >
                    Sign in
                  </button>
                )}
              </div>
            ) : (
              recentItems.map((item) => (
                <div
                  key={item.key}
                  className="flex items-center justify-between gap-3 py-2.5 px-3.5 rounded-lg bg-stage-900 border border-stage-700/70"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">
                      {item.title}
                    </div>
                    <div className="text-xs text-slate-400 tabular-nums mt-0.5">
                      {item.meta}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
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
                      className="px-3 py-1.5 rounded-md bg-stage-800 text-slate-200 text-xs font-semibold hover:bg-stage-700 transition-colors cursor-pointer"
                    >
                      Edit
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="mt-4 pt-3 border-t border-stage-700/60 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={onOpenSavedModal}
              className="text-xs font-semibold text-gold-400 hover:text-gold-300 transition-colors cursor-pointer"
            >
              Manage all saved games
            </button>
            {user ? (
              <button
                type="button"
                onClick={onSignOut}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            ) : (
              recentItems.length > 0 && (
                <button
                  type="button"
                  onClick={onSignIn}
                  className="text-xs font-semibold text-slate-200 hover:text-white transition-colors cursor-pointer"
                >
                  Sign in
                </button>
              )
            )}
          </div>
        </div>
      </section>
    </main>
  );
}
