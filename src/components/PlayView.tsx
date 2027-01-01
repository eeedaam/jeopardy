import { useEffect, useState, type CSSProperties } from 'react';
import {
  Check,
  Maximize2,
  Menu,
  Minimize2,
  Minus,
  Plus,
  RotateCcw,
  Split,
  Timer,
  Trophy,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import {
  ANIMAL_EMOJIS,
  type BuzzEntry,
  type JeopardyGame,
  type RoomReaction,
  type Team,
  type TileAwardMap,
} from '../types/game';
import { playSound } from '../lib/audio';
import { formatBuzzLag, formatBuzzTime } from '../lib/buzzerService';

interface ActiveClueState {
  col: number;
  row: number;
  pts: number;
  dd: boolean;
  wager: number;
  awaitingWager: boolean;
  revealed: boolean;
  reopened: boolean;
}

export interface ActiveClueSyncInfo {
  tileKey: string;
  category: string;
  question: string;
  points: number;
  isDailyDouble: boolean;
  awaitingWager: boolean;
  answerRevealed: boolean;
  isNewTile: boolean;
}

interface PlayViewProps {
  game: JeopardyGame;
  teams: Team[];
  usedTiles: Set<string>;
  tileAwards: TileAwardMap;
  soundEnabled: boolean;
  buzzerUrl: string;
  activeBuzzes: BuzzEntry[];
  reactions: RoomReaction[];
  isModalOpen: boolean;
  onOpenHostMenu: () => void;
  onOpenTeamManager: () => void;
  onOpenFinalJeopardy: () => void;
  onOpenResults: () => void;
  onOpenBuzzerQr: () => void;
  onClearBuzzes: () => void;
  onActiveClueSync: (info: ActiveClueSyncInfo | null) => void;
  onMarkTileUsed: (key: string) => void;
  onToggleTileRestore: (key: string) => void;
  onSetTeamCount: (count: number) => void;
  onRenameTeam: (teamId: string, name: string) => void;
  onSetTeamEmoji: (teamId: string, emoji: string) => void;
  onAdjustScore: (teamId: string, delta: number) => void;
  onSetScore: (teamId: string, score: number) => void;
  onAwardTilePoints: (tileKey: string, awards: Record<string, number>) => void;
  onUndoTileTeamAward: (tileKey: string, teamId: string) => void;
  onUndoAllTileAwards: (tileKey: string) => void;
  onActiveOverlayChange: (isOpen: boolean) => void;
  revealSignal: number;
  closeSignal: number;
}

export function PlayView({
  game,
  teams,
  usedTiles,
  tileAwards,
  soundEnabled,
  buzzerUrl,
  activeBuzzes,
  reactions,
  isModalOpen,
  onOpenHostMenu,
  onOpenTeamManager,
  onOpenFinalJeopardy,
  onOpenResults,
  onOpenBuzzerQr,
  onClearBuzzes,
  onActiveClueSync,
  onMarkTileUsed,
  onToggleTileRestore,
  onSetTeamCount,
  onRenameTeam,
  onSetTeamEmoji,
  onAdjustScore,
  onSetScore,
  onAwardTilePoints,
  onUndoTileTeamAward,
  onUndoAllTileAwards,
  onActiveOverlayChange,
  revealSignal,
  closeSignal,
}: PlayViewProps) {
  const [activeClue, setActiveClue] = useState<ActiveClueState | null>(null);
  const [wagerDraft, setWagerDraft] = useState<string>('0');
  const [secondsLeft, setSecondsLeft] = useState(30);
  const [timerRunning, setTimerRunning] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [editingTeamScoreId, setEditingTeamScoreId] = useState<string | null>(null);
  const [manualScoreDraft, setManualScoreDraft] = useState('');
  const [quickEmojiTeamId, setQuickEmojiTeamId] = useState<string | null>(null);
  const [focusedTile, setFocusedTile] = useState<{ col: number; row: number } | null>(null);
  const [tileWagers, setTileWagers] = useState<Record<string, number>>({});

  // Split points state for active tile
  const [splitMode, setSplitMode] = useState(false);
  const [splitSelectedIds, setSplitSelectedIds] = useState<string[]>([]);

  const cols = game.categories.length;
  const rows = game.categories[0]?.clues.length ?? 5;
  const activeTileKey = activeClue ? `${activeClue.col}-${activeClue.row}` : null;
  const activeTileAwards = activeTileKey ? tileAwards[activeTileKey] ?? {} : {};

  useEffect(() => {
    onActiveOverlayChange(Boolean(activeClue));
  }, [activeClue, onActiveOverlayChange]);

  // Sync active clue state to live buzzer room whenever it changes
  const activeCatTitleForSync = activeClue
    ? game.categories[activeClue.col]?.title || `Category ${activeClue.col + 1}`
    : '';
  const activeClueObjForSync = activeClue
    ? game.categories[activeClue.col]?.clues[activeClue.row] ?? null
    : null;

  useEffect(() => {
    if (!activeClue || !activeClueObjForSync) {
      onActiveClueSync(null);
      return;
    }
    onActiveClueSync({
      tileKey: `${activeClue.col}-${activeClue.row}`,
      category: activeCatTitleForSync,
      question: activeClueObjForSync.q || '',
      points: activeClue.wager,
      isDailyDouble: activeClue.dd,
      awaitingWager: activeClue.awaitingWager,
      answerRevealed: activeClue.revealed,
      isNewTile: false,
    });
  }, [
    activeClue?.col,
    activeClue?.row,
    activeClue?.wager,
    activeClue?.dd,
    activeClue?.awaitingWager,
    activeClue?.revealed,
    activeCatTitleForSync,
    activeClueObjForSync?.q,
    onActiveClueSync,
  ]);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Countdown timer effect
  useEffect(() => {
    if (!timerRunning || !activeClue) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          playSound('timeout', soundEnabled);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [timerRunning, activeClue, soundEnabled]);

  // External keyboard signal: Spacebar reveals answer
  useEffect(() => {
    if (revealSignal === 0) return;
    setActiveClue((curr) => {
      if (!curr || curr.awaitingWager || curr.revealed) return curr;
      setTimerRunning(false);
      return { ...curr, revealed: true };
    });
  }, [revealSignal]);

  // External keyboard signal: ESC closes clue overlay & clears tile
  useEffect(() => {
    if (closeSignal === 0) return;
    setActiveClue((curr) => {
      if (!curr) return null;
      setTimerRunning(false);
      setSplitMode(false);
      setSplitSelectedIds([]);
      onMarkTileUsed(`${curr.col}-${curr.row}`);
      return null;
    });
  }, [closeSignal, onMarkTileUsed]);

  const openClue = (col: number, row: number) => {
    const clue = game.categories[col]?.clues[row];
    if (!clue) return;
    const key = `${col}-${row}`;
    const alreadyPlayed = usedTiles.has(key);
    const savedWager = tileWagers[key];
    const effectiveWager = alreadyPlayed && savedWager !== undefined ? savedWager : clue.pts;
    const shouldAwaitWager = clue.dd && !alreadyPlayed;

    setSecondsLeft(30);
    setTimerRunning(false);
    setSplitMode(false);
    setSplitSelectedIds([]);
    setWagerDraft(String(effectiveWager));
    setActiveClue({
      col,
      row,
      pts: clue.pts,
      dd: clue.dd,
      wager: effectiveWager,
      awaitingWager: shouldAwaitWager,
      revealed: false,
      reopened: alreadyPlayed,
    });
    onActiveClueSync({
      tileKey: key,
      category: game.categories[col]?.title || `Category ${col + 1}`,
      question: clue.q || '',
      points: effectiveWager,
      isDailyDouble: clue.dd,
      awaitingWager: shouldAwaitWager,
      answerRevealed: false,
      isNewTile: true,
    });
    playSound(shouldAwaitWager ? 'dd' : 'select', soundEnabled);
  };

  // Clear saved Daily Double wagers when board resets completely
  useEffect(() => {
    if (usedTiles.size === 0 && Object.keys(tileWagers).length > 0) {
      setTileWagers({});
    }
  }, [usedTiles.size, tileWagers]);

  // Arrow key + Enter navigation for Host keyboard control on the game board
  useEffect(() => {
    if (activeClue || isModalOpen || quickEmojiTeamId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? '';
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        setFocusedTile((prev) => {
          if (!prev) return { col: 0, row: 0 };
          let { col, row } = prev;
          if (e.key === 'ArrowUp') row = Math.max(0, row - 1);
          if (e.key === 'ArrowDown') row = Math.min(rows - 1, row + 1);
          if (e.key === 'ArrowLeft') col = Math.max(0, col - 1);
          if (e.key === 'ArrowRight') col = Math.min(cols - 1, col + 1);
          return { col, row };
        });
      } else if (e.key === 'Enter' && focusedTile) {
        e.preventDefault();
        openClue(focusedTile.col, focusedTile.row);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  });

  const confirmWager = () => {
    const parsed = Math.max(0, Math.round(Number(wagerDraft) || 0));
    setActiveClue((curr) => {
      if (!curr) return null;
      setTileWagers((prev) => ({ ...prev, [`${curr.col}-${curr.row}`]: parsed }));
      return { ...curr, wager: parsed, awaitingWager: false };
    });
  };

  const handleCloseClue = () => {
    if (!activeClue) return;
    setTimerRunning(false);
    setSplitMode(false);
    setSplitSelectedIds([]);
    onMarkTileUsed(`${activeClue.col}-${activeClue.row}`);
    setActiveClue(null);
  };

  const handleRevealAnswer = () => {
    if (!activeClue) return;
    setTimerRunning(false);
    setActiveClue((curr) => (curr ? { ...curr, revealed: true } : null));
  };

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else {
      document.exitFullscreen().catch(() => {});
    }
  };

  const toggleTimer = () => {
    if (secondsLeft === 0) {
      setSecondsLeft(30);
      setTimerRunning(true);
      return;
    }
    setTimerRunning((prev) => !prev);
  };

  const handleToggleSplitTeam = (teamId: string) => {
    setSplitSelectedIds((prev) =>
      prev.includes(teamId) ? prev.filter((id) => id !== teamId) : [...prev, teamId]
    );
  };

  const handleAwardSplitPoints = () => {
    if (!activeClue || !activeTileKey) return;
    const eligible = splitSelectedIds.filter((id) => (activeTileAwards[id] ?? 0) <= 0);
    if (eligible.length === 0) return;

    const share = Math.round(activeClue.wager / eligible.length);
    const awards: Record<string, number> = {};
    eligible.forEach((teamId) => {
      awards[teamId] = share;
    });
    onAwardTilePoints(activeTileKey, awards);
    setSplitMode(false);
    setSplitSelectedIds([]);
  };

  const currentClueData = activeClue
    ? game.categories[activeClue.col]?.clues[activeClue.row]
    : null;
  const currentCatTitle = activeClue
    ? game.categories[activeClue.col]?.title || `Category ${activeClue.col + 1}`
    : '';

  const totalTiles = cols * rows;
  const allTilesUsed = usedTiles.size >= totalTiles;
  const awardedEntries = Object.entries(activeTileAwards).filter(([, v]) => v !== 0);
  const splitEligibleCount = splitSelectedIds.filter((id) => (activeTileAwards[id] ?? 0) <= 0).length;
  const splitPreviewShare =
    activeClue && splitEligibleCount > 0 ? Math.round(activeClue.wager / splitEligibleCount) : 0;

  return (
    <section className="no-print h-screen flex flex-col overflow-hidden bg-stage-950">
      {/* Compact Live Host Bar */}
      <header className="h-14 px-4 bg-stage-900 border-b border-stage-700/80 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenHostMenu}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stage-850 border border-stage-700 text-xs font-semibold text-white hover:bg-stage-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Menu className="w-4 h-4" />
            <span className="hidden sm:inline">Menu</span>
          </button>
          {buzzerUrl && (
            <button
              type="button"
              onClick={onOpenBuzzerQr}
              aria-label="Enlarge buzzer QR code"
              title="Click to enlarge buzzer QR code"
              className="shrink-0 bg-white rounded-md p-1 flex items-center justify-center border border-gold-400/90 shadow-md hover:scale-105 transition-transform cursor-pointer"
            >
              <QRCodeSVG value={buzzerUrl} size={32} level="L" includeMargin={false} />
            </button>
          )}
        </div>

        <h1 className="font-display-board text-3xl sm:text-4xl font-black uppercase tracking-wide text-gold-400 truncate text-center flex-1">
          {game.title || 'Jeopardy'}
        </h1>

        <div className="flex items-center gap-2 shrink-0">
          {game.finalJeopardy.enabled && (
            <button
              type="button"
              onClick={onOpenFinalJeopardy}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer ${
                allTilesUsed
                  ? 'bg-gold-500 text-stage-950 hover:bg-gold-400'
                  : 'bg-stage-850 border border-gold-500/60 text-gold-400 hover:bg-gold-500/15'
              }`}
            >
              Final Jeopardy
            </button>
          )}
          <button
            type="button"
            onClick={onOpenResults}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
              allTilesUsed && !game.finalJeopardy.enabled
                ? 'bg-gold-500 text-stage-950 hover:bg-gold-400 font-bold'
                : 'bg-stage-850 border border-stage-700 text-slate-200 hover:bg-stage-800'
            }`}
          >
            <Trophy className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Results</span>
          </button>
          <button
            type="button"
            onClick={toggleFullscreen}
            title="Toggle fullscreen"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stage-850 border border-stage-700 text-xs font-semibold text-slate-200 hover:bg-stage-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            <span className="hidden lg:inline">{isFullscreen ? 'Exit' : 'Fullscreen'}</span>
          </button>
        </div>
      </header>

      {/* Main Projector Board Area */}
      <div className="relative flex-1 min-h-0 p-3 sm:p-4 flex">
        <div
          className="flex-1 grid gap-2 sm:gap-2.5 h-full"
          style={{
            gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
            gridTemplateRows: `minmax(62px, auto) repeat(${rows}, minmax(0, 1fr))`,
          }}
        >
          {game.categories.map((cat, colIdx) => (
            <div
              key={`play-cat-${colIdx}`}
              className="board-cat-surface border border-blue-500/45 rounded-lg px-2 py-2 flex items-center justify-center text-center"
            >
              <span className="font-display-board text-lg sm:text-2xl lg:text-3xl font-black uppercase tracking-wide text-white leading-[1.08] tile-text-shadow line-clamp-2">
                {cat.title || `Category ${colIdx + 1}`}
              </span>
            </div>
          ))}

          {Array.from({ length: rows }, (_, rowIdx) =>
            game.categories.map((cat, colIdx) => {
              const clue = cat.clues[rowIdx];
              const key = `${colIdx}-${rowIdx}`;
              const isUsed = usedTiles.has(key);
              const isFocused = focusedTile?.col === colIdx && focusedTile?.row === rowIdx;
              const scoredTeamsForTile = Object.entries(tileAwards[key] ?? {})
                .filter(([, val]) => val !== 0)
                .map(([teamId, val]) => {
                  const t = teams.find((item) => item.id === teamId);
                  return t ? { team: t, val } : null;
                })
                .filter((x): x is { team: Team; val: number } => Boolean(x));

              return (
                <button
                  key={`play-tile-${key}`}
                  type="button"
                  onClick={(e) => {
                    if (e.shiftKey) {
                      if (isUsed) onToggleTileRestore(key);
                      return;
                    }
                    setFocusedTile({ col: colIdx, row: rowIdx });
                    openClue(colIdx, rowIdx);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    onToggleTileRestore(key);
                  }}
                  title={
                    isUsed
                      ? 'Click to view again & edit scores · Right-click or Shift+Click to restore'
                      : `${cat.title} for ${clue.pts}`
                  }
                  className={`relative rounded-lg flex flex-col items-center justify-center gap-0.5 transition-all duration-150 select-none cursor-pointer focus-visible:outline-none ${
                    isUsed
                      ? 'bg-stage-900/75 border border-stage-700/70 hover:border-slate-500/80 hover:bg-stage-850/90'
                      : 'board-tile-surface border border-blue-500/50 hover:border-gold-400 hover:scale-[1.012]'
                  } ${
                    isFocused
                      ? 'ring-4 ring-gold-400 ring-offset-2 ring-offset-stage-950 scale-[1.02] z-10'
                      : ''
                  }`}
                >
                  <span
                    className={`font-display-board text-3xl sm:text-5xl lg:text-6xl font-black tabular-nums leading-none ${
                      isUsed
                        ? 'text-slate-500/65'
                        : 'text-gold-400 tile-text-shadow'
                    }`}
                  >
                    {clue.pts}
                  </span>
                  {isUsed && scoredTeamsForTile.length > 0 && (
                    <span className="text-sm sm:text-base opacity-65 leading-none mt-0.5" aria-hidden="true">
                      {scoredTeamsForTile.map((s) => s.team.emoji).join(' ')}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>

        {/* Full-Board Active Clue Overlay */}
        {activeClue && currentClueData && activeTileKey && (
          <div className="absolute inset-3 sm:inset-4 z-20 board-clue-surface border-2 border-gold-400 rounded-xl shadow-2xl flex flex-col justify-between p-5 sm:p-7 animate-clue-pop">
            {/* Clue Header */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2.5 text-sm sm:text-base font-bold text-gold-400 uppercase tracking-wider tabular-nums">
                <span>
                  {currentCatTitle} · {activeClue.dd ? `Daily Double (Wager ${activeClue.wager})` : activeClue.pts}
                </span>
                {activeClue.reopened && (
                  <span className="text-[11px] font-semibold normal-case tracking-normal text-slate-200 bg-black/40 border border-white/20 px-2.5 py-0.5 rounded-md">
                    Previously Played
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2.5">
                <div className="inline-flex items-center gap-2 text-sm font-mono font-bold tabular-nums text-white bg-black/35 px-3 py-1.5 rounded-lg border border-white/15">
                  <Timer className={`w-4 h-4 ${secondsLeft === 0 ? 'text-rose-400' : 'text-gold-400'}`} />
                  <span>{secondsLeft === 0 ? "Time's Up" : `${secondsLeft}s`}</span>
                </div>
                <button
                  type="button"
                  onClick={toggleTimer}
                  className="px-3 py-1.5 rounded-lg bg-black/35 border border-white/20 text-xs font-semibold text-white hover:bg-black/55 transition-colors cursor-pointer"
                >
                  {timerRunning ? 'Pause' : secondsLeft === 0 ? 'Restart' : secondsLeft < 30 ? 'Resume' : 'Start Timer'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTimerRunning(false);
                    setSecondsLeft(30);
                  }}
                  aria-label="Reset timer"
                  className="p-1.5 rounded-lg bg-black/35 border border-white/20 text-slate-200 hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Clue Center */}
            <div className="flex-1 flex flex-col items-center justify-center text-center px-4 py-3 overflow-y-auto gap-4">
              {activeClue.awaitingWager ? (
                <div className="max-w-lg w-full flex flex-col items-center gap-5">
                  <h2 className="font-display-board text-6xl sm:text-8xl font-black uppercase text-gold-400 tracking-wider tile-text-shadow">
                    Daily Double
                  </h2>
                  <p className="text-base text-blue-100">
                    Enter the team&apos;s wager before revealing the clue.
                  </p>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min={0}
                      step={50}
                      value={wagerDraft}
                      onChange={(e) => setWagerDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') confirmWager();
                      }}
                      className="w-40 bg-stage-950/90 border border-gold-400 rounded-lg px-4 py-2.5 text-center font-mono text-2xl font-bold tabular-nums text-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-300"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={confirmWager}
                      className="px-6 py-3 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors cursor-pointer"
                    >
                      Reveal Clue
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <p className="text-2xl sm:text-4xl lg:text-5xl font-extrabold uppercase leading-tight text-white max-w-5xl tile-text-shadow text-balance">
                    {currentClueData.q || '(No clue text entered for this tile)'}
                  </p>
                  {activeClue.revealed && (
                    <div className="bg-black/45 border border-gold-400/90 rounded-xl px-7 py-3.5 max-w-4xl animate-clue-pop">
                      <p className="text-xl sm:text-3xl lg:text-4xl font-bold text-gold-400 leading-snug">
                        {currentClueData.a || '(No correct response entered)'}
                      </p>
                    </div>
                  )}

                  {/* Live Buzzer Results: Fastest Player + up to 3 Runner-Ups */}
                  {activeBuzzes.length > 0 && (() => {
                    const winner = activeBuzzes[0];
                    const winnerMs = winner.serverTimeMs ?? winner.buzzedAtMs;
                    const runners = activeBuzzes.slice(1, 4);
                    return (
                      <div className="w-full max-w-3xl mt-1 flex flex-col items-center gap-2 animate-clue-pop">
                        <div className="w-full max-w-xl bg-stage-950/90 border-2 border-gold-400 rounded-xl px-5 py-3 shadow-xl flex items-center justify-between gap-4">
                          <div className="flex items-center gap-3 min-w-0 text-left">
                            <span className="w-9 h-9 rounded-full bg-gold-500 text-stage-950 flex items-center justify-center shrink-0">
                              <Zap className="w-5 h-5 fill-stage-950" />
                            </span>
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gold-400">
                                <span aria-hidden="true">{winner.teamEmoji}</span>
                                <span className="truncate">{winner.teamName}</span>
                              </div>
                              <p className="text-xl sm:text-2xl font-black text-white truncate leading-tight">
                                {winner.playerName}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-col items-end shrink-0">
                            <span className="font-mono text-sm sm:text-base font-bold text-sky-300 tabular-nums">
                              {formatBuzzTime(winnerMs)}
                            </span>
                            <button
                              type="button"
                              onClick={onClearBuzzes}
                              className="text-[11px] font-semibold text-slate-400 hover:text-white underline cursor-pointer"
                            >
                              Reset buzzers
                            </button>
                          </div>
                        </div>

                        {runners.length > 0 && (
                          <div className="flex flex-wrap items-center justify-center gap-2 w-full">
                            {runners.map((entry, idx) => {
                              const entryMs = entry.serverTimeMs ?? entry.buzzedAtMs;
                              const diffMs = Math.max(0, entryMs - winnerMs);
                              return (
                                <div
                                  key={entry.id}
                                  className="bg-black/45 border border-white/15 rounded-lg px-3 py-1.5 flex items-center gap-2.5 text-xs"
                                >
                                  <span className="font-mono font-bold text-slate-400 tabular-nums">
                                    #{idx + 2}
                                  </span>
                                  <span className="text-sm leading-none" aria-hidden="true">
                                    {entry.teamEmoji}
                                  </span>
                                  <span className="font-semibold text-slate-100 truncate max-w-[110px]">
                                    {entry.playerName}
                                  </span>
                                  <span className="text-slate-400 truncate max-w-[85px] hidden sm:inline">
                                    ({entry.teamName})
                                  </span>
                                  <span className="font-mono text-[11px] text-slate-300 tabular-nums hidden md:inline">
                                    {formatBuzzTime(entryMs)}
                                  </span>
                                  <span className="font-mono font-bold text-rose-400 tabular-nums">
                                    {formatBuzzLag(diffMs)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })()}
                </>
              )}
            </div>

            {/* Clue Bottom Controls + Award Strip + Split Points */}
            <div className="flex flex-col items-center gap-3">
              {!activeClue.awaitingWager && teams.length > 0 && (
                <div className="w-full max-w-5xl flex flex-col items-center gap-2.5">
                  {/* Awarded summary / score history line for this tile */}
                  {awardedEntries.length > 0 ? (
                    <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-xs font-semibold text-blue-100 bg-black/45 px-4 py-1.5 rounded-lg border border-gold-400/35">
                      <span className="text-gold-300">
                        {activeClue.reopened ? 'Score history:' : 'Awarded on this tile:'}
                      </span>
                      {awardedEntries.map(([teamId, delta]) => {
                        const t = teams.find((item) => item.id === teamId);
                        if (!t) return null;
                        return (
                          <span
                            key={teamId}
                            className={`inline-flex items-center gap-1 tabular-nums ${
                              delta > 0 ? 'text-emerald-300' : 'text-rose-300'
                            }`}
                          >
                            {t.emoji} {t.name} {delta > 0 ? `+${delta}` : delta}
                            <button
                              type="button"
                              onClick={() => onUndoTileTeamAward(activeTileKey, teamId)}
                              title={`Undo ${t.name}'s points on this tile`}
                              className="text-slate-300 hover:text-white cursor-pointer"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </span>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => onUndoAllTileAwards(activeTileKey)}
                        className="underline text-slate-300 hover:text-white ml-1 cursor-pointer"
                      >
                        Undo all
                      </button>
                    </div>
                  ) : activeClue.reopened ? (
                    <div className="text-xs font-medium text-slate-300/90 bg-black/30 px-3.5 py-1 rounded-lg border border-white/10">
                      No points awarded on this tile yet
                    </div>
                  ) : null}

                  {splitMode ? (
                    <div className="w-full max-w-2xl bg-stage-950/90 border border-gold-400/70 rounded-xl p-3.5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-gold-400">
                          Select teams to split {activeClue.wager} points
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSplitMode(false);
                            setSplitSelectedIds([]);
                          }}
                          className="text-xs text-slate-400 hover:text-white cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>

                      <div className="flex flex-wrap justify-center gap-2">
                        {teams.map((team) => {
                          const alreadyAwarded = (activeTileAwards[team.id] ?? 0) > 0;
                          const selected = splitSelectedIds.includes(team.id);
                          return (
                            <button
                              key={`split-${team.id}`}
                              type="button"
                              disabled={alreadyAwarded}
                              onClick={() => handleToggleSplitTeam(team.id)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                                alreadyAwarded
                                  ? 'bg-stage-900 border-stage-700 text-slate-500 opacity-55 cursor-not-allowed'
                                  : selected
                                  ? 'bg-gold-500 border-gold-400 text-stage-950 cursor-pointer'
                                  : 'bg-stage-850 border-stage-600 text-white hover:border-gold-400 cursor-pointer'
                              }`}
                            >
                              <span aria-hidden="true">{team.emoji}</span>
                              <span>{team.name}</span>
                              {alreadyAwarded && <Check className="w-3 h-3" />}
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-stage-700">
                        <span className="text-xs text-slate-300 tabular-nums">
                          {splitEligibleCount === 0
                            ? 'Pick 1 or more teams'
                            : `${activeClue.wager} ÷ ${splitEligibleCount} = ${splitPreviewShare} pts each`}
                        </span>
                        <button
                          type="button"
                          disabled={splitEligibleCount === 0}
                          onClick={handleAwardSplitPoints}
                          className="px-4 py-1.5 rounded-lg bg-emerald-400 text-stage-950 text-xs font-bold hover:bg-emerald-300 disabled:opacity-40 transition-colors cursor-pointer"
                        >
                          Award Split Points
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {teams.map((team) => {
                        const existingDelta = activeTileAwards[team.id] ?? 0;
                        const plusLocked = existingDelta > 0;
                        const minusLocked = existingDelta < 0;
                        return (
                          <div
                            key={`award-${team.id}`}
                            className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 border ${
                              plusLocked
                                ? 'bg-emerald-950/75 border-emerald-400/60'
                                : minusLocked
                                ? 'bg-rose-950/75 border-rose-400/60'
                                : 'bg-stage-950/80 border-white/20'
                            }`}
                          >
                            <span className="text-sm" aria-hidden="true">
                              {team.emoji}
                            </span>
                            <span className="text-xs font-semibold text-white max-w-[100px] truncate">
                              {team.name}
                            </span>
                            <button
                              type="button"
                              disabled={plusLocked}
                              onClick={() =>
                                onAwardTilePoints(activeTileKey, {
                                  [team.id]: activeClue.wager,
                                })
                              }
                              title={
                                plusLocked
                                  ? `${team.name} already received points for this tile`
                                  : `Add ${activeClue.wager} to ${team.name}`
                              }
                              className={`w-7 h-7 rounded flex items-center justify-center transition-colors ${
                                plusLocked
                                  ? 'bg-emerald-500/30 text-emerald-200 cursor-not-allowed'
                                  : 'bg-emerald-600/85 hover:bg-emerald-500 text-white cursor-pointer'
                              }`}
                            >
                              {plusLocked ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                            </button>
                            <button
                              type="button"
                              disabled={minusLocked}
                              onClick={() =>
                                onAwardTilePoints(activeTileKey, {
                                  [team.id]: -activeClue.wager,
                                })
                              }
                              title={
                                minusLocked
                                  ? `${team.name} was already deducted points for this tile`
                                  : `Subtract ${activeClue.wager} from ${team.name}`
                              }
                              className={`w-7 h-7 rounded flex items-center justify-center transition-colors ${
                                minusLocked
                                  ? 'bg-rose-500/30 text-rose-200 cursor-not-allowed'
                                  : 'bg-rose-600/85 hover:bg-rose-500 text-white cursor-pointer'
                              }`}
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}

                      {teams.length >= 2 && (
                        <button
                          type="button"
                          onClick={() => {
                            setSplitMode(true);
                            setSplitSelectedIds([]);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-stage-950/85 border border-gold-400/70 text-xs font-bold text-gold-400 hover:bg-gold-500/15 transition-colors cursor-pointer"
                        >
                          <Split className="w-3.5 h-3.5" />
                          Split Points
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-center gap-3">
                {!activeClue.awaitingWager && !activeClue.revealed && (
                  <button
                    type="button"
                    onClick={handleRevealAnswer}
                    className="px-6 py-2.5 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors cursor-pointer"
                  >
                    Reveal Correct Response (Spacebar)
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleCloseClue}
                  className="px-6 py-2.5 rounded-lg bg-stage-950/80 border border-white/25 text-white text-sm font-semibold hover:bg-stage-900 transition-colors cursor-pointer"
                >
                  Continue (ESC)
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Live Team Scoreboard */}
      <footer className="relative bg-stage-900 border-t border-stage-700/80 px-4 py-2.5 flex items-center gap-4 shrink-0 overflow-x-auto">
        <div className="shrink-0 flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5">
            <select
              id="team-count-select"
              aria-label="Number of teams"
              value={teams.length}
              onChange={(e) => onSetTeamCount(Number(e.target.value))}
              className="bg-stage-850 border border-stage-700 rounded-md px-2 py-1 text-xs font-semibold text-white focus:outline-none focus:border-gold-500 cursor-pointer"
            >
              <option value={0}>No teams</option>
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'team' : 'teams'}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            onClick={onOpenTeamManager}
            className="inline-flex items-center justify-center gap-1 px-2.5 py-1 rounded-md bg-stage-850 border border-stage-600 text-[11px] font-semibold text-gold-400 hover:bg-stage-800 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Users className="w-3 h-3" />
            Teams &amp; Players
          </button>
        </div>

        <div className="flex-1 flex items-center justify-center gap-3 min-w-0">
          {teams.length === 0 ? (
            <p className="text-xs text-slate-400">
              Select a team count or open Teams &amp; Players to track live scores.
            </p>
          ) : (
            teams.map((team) => {
              const step = activeClue ? activeClue.wager : game.pointStep;
              const activeDelta = activeTileKey ? activeTileAwards[team.id] ?? 0 : 0;
              const lockPlus = Boolean(activeTileKey && activeDelta > 0);
              const lockMinus = Boolean(activeTileKey && activeDelta < 0);

              return (
                <div
                  key={team.id}
                  className="relative bg-stage-850 border border-stage-700 rounded-lg px-3 py-1.5 min-w-[156px] flex flex-col items-center gap-1 shrink-0"
                >
                  <div className="flex items-center gap-1.5 w-full justify-center">
                    <button
                      type="button"
                      onClick={() =>
                        setQuickEmojiTeamId(
                          quickEmojiTeamId === team.id ? null : team.id
                        )
                      }
                      title="Change animal emoji"
                      className="text-base leading-none hover:scale-110 transition-transform cursor-pointer shrink-0"
                    >
                      {team.emoji}
                    </button>
                    <input
                      type="text"
                      value={team.name}
                      onChange={(e) => onRenameTeam(team.id, e.target.value)}
                      aria-label={`Team name ${team.name}`}
                      className="w-24 bg-transparent text-center text-xs font-semibold text-slate-200 border-b border-transparent focus:border-gold-500 focus:outline-none truncate"
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={lockMinus}
                      onClick={() => {
                        if (activeTileKey) {
                          onAwardTilePoints(activeTileKey, { [team.id]: -step });
                        } else {
                          onAdjustScore(team.id, -step);
                        }
                      }}
                      aria-label={`Subtract ${step} from ${team.name}`}
                      className={`w-7 h-7 rounded-md border flex items-center justify-center transition-colors ${
                        lockMinus
                          ? 'bg-stage-900 border-stage-700 text-slate-600 cursor-not-allowed'
                          : 'bg-stage-800 border-stage-600 text-white hover:bg-rose-600 hover:border-rose-500 cursor-pointer'
                      }`}
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>

                    {editingTeamScoreId === team.id ? (
                      <input
                        type="number"
                        value={manualScoreDraft}
                        autoFocus
                        onChange={(e) => setManualScoreDraft(e.target.value)}
                        onBlur={() => {
                          const parsed = Number(manualScoreDraft);
                          if (Number.isFinite(parsed)) onSetScore(team.id, Math.round(parsed));
                          setEditingTeamScoreId(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const parsed = Number(manualScoreDraft);
                            if (Number.isFinite(parsed)) onSetScore(team.id, Math.round(parsed));
                            setEditingTeamScoreId(null);
                          } else if (e.key === 'Escape') {
                            setEditingTeamScoreId(null);
                          }
                        }}
                        className="w-16 bg-stage-950 border border-gold-500 rounded px-1 text-center font-mono text-base font-bold tabular-nums text-gold-400 focus:outline-none"
                      />
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTeamScoreId(team.id);
                          setManualScoreDraft(String(team.score));
                        }}
                        title="Click to edit score"
                        className={`min-w-[60px] text-center font-mono text-lg font-bold tabular-nums cursor-pointer ${
                          team.score < 0 ? 'text-rose-400' : 'text-gold-400'
                        }`}
                      >
                        {team.score}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={lockPlus}
                      onClick={() => {
                        if (activeTileKey) {
                          onAwardTilePoints(activeTileKey, { [team.id]: step });
                        } else {
                          onAdjustScore(team.id, step);
                        }
                      }}
                      aria-label={`Add ${step} to ${team.name}`}
                      className={`w-7 h-7 rounded-md border flex items-center justify-center transition-colors ${
                        lockPlus
                          ? 'bg-emerald-950 border-emerald-500/50 text-emerald-300 cursor-not-allowed'
                          : 'bg-stage-800 border-stage-600 text-white hover:bg-emerald-600 hover:border-emerald-500 cursor-pointer'
                      }`}
                    >
                      {lockPlus ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {team.players.length > 0 && (
                    <span className="text-[10px] text-slate-400 truncate max-w-[140px]">
                      {team.players.join(', ')}
                    </span>
                  )}
                </div>
              );
            })
          )}
        </div>
      </footer>

      {/* Quick Animal Emoji Picker Dialog (unclipped above footer) */}
      {quickEmojiTeamId && (() => {
        const target = teams.find((t) => t.id === quickEmojiTeamId);
        if (!target) return null;
        return (
          <div
            className="fixed inset-0 z-50 bg-black/45 flex items-end justify-center pb-24 p-4"
            onClick={() => setQuickEmojiTeamId(null)}
          >
            <div
              className="bg-stage-850 border border-stage-600 rounded-xl p-4 shadow-2xl w-full max-w-sm animate-clue-pop"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-3">
                <span className="text-sm font-bold text-white">
                  Mascot for {target.name}
                </span>
                <button
                  type="button"
                  onClick={() => setQuickEmojiTeamId(null)}
                  aria-label="Close emoji picker"
                  className="p-1 rounded text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="grid grid-cols-6 gap-1.5">
                {ANIMAL_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      onSetTeamEmoji(target.id, emoji);
                      setQuickEmojiTeamId(null);
                    }}
                    className={`h-10 rounded-lg text-2xl flex items-center justify-center transition-colors cursor-pointer ${
                      target.emoji === emoji
                        ? 'bg-gold-500/30 ring-1 ring-gold-400'
                        : 'hover:bg-stage-700'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })()}
      {/* Live Floating Emoji Reactions Overlay */}
      {reactions.length > 0 && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-40 overflow-hidden"
        >
          {reactions.map((rx) => (
            <div
              key={rx.id}
              className="absolute bottom-20 -translate-x-1/2 flex flex-col items-center animate-reaction-float will-change-transform"
              style={
                {
                  left: `${rx.leftPercent}%`,
                  '--rx-drift': `${rx.driftPx}px`,
                } as CSSProperties
              }
            >
              <span className="text-5xl sm:text-6xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.65)] select-none">
                {rx.emoji}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
