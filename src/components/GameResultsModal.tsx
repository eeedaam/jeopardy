import { Crown, Edit3, Minus, Plus, RotateCcw, X } from 'lucide-react';
import type {
  FinalJeopardyAwardMap,
  JeopardyGame,
  Team,
  TileAwardMap,
} from '../types/game';
import { ConfettiBurst } from './ConfettiBurst';

interface GameResultsModalProps {
  open: boolean;
  game: JeopardyGame;
  teams: Team[];
  tileAwards: TileAwardMap;
  fjAwards: FinalJeopardyAwardMap;
  pointStep: number;
  onClose: () => void;
  onAdjustScore: (teamId: string, delta: number) => void;
  onSetScore: (teamId: string, score: number) => void;
  onEditGame: () => void;
  onPlayAgain: () => void;
}

export function GameResultsModal({
  open,
  game,
  teams,
  tileAwards,
  fjAwards,
  pointStep,
  onClose,
  onAdjustScore,
  onSetScore,
  onEditGame,
  onPlayAgain,
}: GameResultsModalProps) {
  if (!open) return null;

  const rankedTeams = [...teams].sort((a, b) => b.score - a.score);
  const topScore = rankedTeams.length > 0 ? rankedTeams[0].score : 0;
  const winners =
    rankedTeams.length > 0
      ? rankedTeams.filter((t) => t.score === topScore)
      : [];
  const teamById = new Map(teams.map((t) => [t.id, t]));

  const cols = game.categories.length;
  const rows = game.categories[0]?.clues.length ?? 5;

  return (
    <>
      <ConfettiBurst active={open} />
      <div
        className="no-print fixed inset-0 z-[60] bg-stage-950/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
        onClick={onClose}
      >
        <div
          className="w-full max-w-5xl bg-stage-850 border border-gold-400/70 rounded-2xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden animate-clue-pop"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="px-6 py-4 bg-stage-900 border-b border-stage-700 flex items-center justify-between gap-4 shrink-0">
            <div>
              <p className="text-xs font-medium text-slate-400">{game.title}</p>
              <h2 className="font-display-board text-4xl font-black uppercase text-gold-400 leading-none">
                Final Results
              </h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close final results"
              className="p-2 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 overflow-y-auto p-6 space-y-8">
            {/* Winner Spotlight */}
            {winners.length > 0 && (
              <section className="board-clue-surface border border-gold-400/80 rounded-xl p-6 text-center">
                <div className="inline-flex items-center gap-2 text-gold-400 font-bold text-xs uppercase tracking-widest mb-3">
                  <Crown className="w-5 h-5 fill-gold-400" />
                  <span>{winners.length > 1 ? 'Co-Winners' : 'Winner'}</span>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-6">
                  {winners.map((winner) => (
                    <div key={winner.id} className="flex flex-col items-center">
                      <div className="flex items-center gap-3">
                        <span className="text-5xl" aria-hidden="true">
                          {winner.emoji}
                        </span>
                        <span className="font-display-board text-5xl sm:text-6xl font-black uppercase text-white tile-text-shadow">
                          {winner.name}
                        </span>
                      </div>
                      <p className="font-mono text-3xl font-bold tabular-nums text-gold-400 mt-1">
                        {winner.score} pts
                      </p>
                      {winner.players.length > 0 && (
                        <p className="text-sm text-blue-100 mt-2">
                          {winner.players.join(' · ')}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* Editable Standings */}
            {teams.length > 0 && (
              <section>
                <div className="flex items-baseline justify-between gap-4 mb-3">
                  <h3 className="text-sm font-bold text-white">Team Standings</h3>
                  <p className="text-xs text-slate-400">
                    Adjust any team score to update the winner live.
                  </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                  {rankedTeams.map((team) => {
                    const isWinner = team.score === topScore;
                    return (
                      <div
                        key={team.id}
                        className={`flex items-center justify-between gap-3 px-4 py-3 rounded-lg border ${
                          isWinner
                            ? 'bg-stage-800 border-gold-400/70'
                            : 'bg-stage-900 border-stage-700'
                        }`}
                      >
                        <div className="min-w-0 flex items-center gap-2.5">
                          <span className="text-2xl shrink-0" aria-hidden="true">
                            {team.emoji}
                          </span>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {isWinner && (
                                <Crown className="w-3.5 h-3.5 text-gold-400 fill-gold-400 shrink-0" />
                              )}
                              <span className="text-sm font-bold text-white truncate">
                                {team.name}
                              </span>
                            </div>
                            {team.players.length > 0 && (
                              <p className="text-xs text-slate-400 truncate mt-0.5">
                                {team.players.join(' · ')}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => onAdjustScore(team.id, -pointStep)}
                            title={`Subtract ${pointStep}`}
                            className="w-7 h-7 rounded bg-stage-850 border border-stage-600 text-white hover:bg-rose-600 hover:border-rose-500 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>
                          <input
                            type="number"
                            value={team.score}
                            onChange={(e) => {
                              const next = Number(e.target.value);
                              if (Number.isFinite(next)) onSetScore(team.id, Math.round(next));
                            }}
                            aria-label={`${team.name} score`}
                            className="w-20 bg-stage-950 border border-stage-600 rounded px-2 py-1 text-center font-mono text-sm font-bold tabular-nums text-gold-400 focus:outline-none focus:border-gold-400"
                          />
                          <button
                            type="button"
                            onClick={() => onAdjustScore(team.id, pointStep)}
                            title={`Add ${pointStep}`}
                            className="w-7 h-7 rounded bg-stage-850 border border-stage-600 text-white hover:bg-emerald-600 hover:border-emerald-500 flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Complete Answers & Scoring Teams Review */}
            <section>
              <h3 className="text-sm font-bold text-white mb-3">
                All Answers &amp; Points Awarded
              </h3>

              <div className="space-y-5">
                {Array.from({ length: cols }, (_, cIdx) => {
                  const cat = game.categories[cIdx];
                  return (
                    <div
                      key={`res-cat-${cIdx}`}
                      className="bg-stage-900 border border-stage-700 rounded-xl overflow-hidden"
                    >
                      <div className="px-4 py-2.5 bg-stage-800 border-b border-stage-700">
                        <h4 className="font-display-board text-2xl font-bold uppercase text-white tracking-wide">
                          {cat.title || `Category ${cIdx + 1}`}
                        </h4>
                      </div>
                      <div className="divide-y divide-stage-700/70">
                        {Array.from({ length: rows }, (__, rIdx) => {
                          const clue = cat.clues[rIdx];
                          const key = `${cIdx}-${rIdx}`;
                          const awardEntries = Object.entries(tileAwards[key] ?? {}).filter(
                            ([, val]) => val !== 0
                          );
                          return (
                            <div
                              key={key}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 text-xs text-slate-400 tabular-nums">
                                  <span className="font-bold text-gold-400">
                                    {clue.pts}
                                  </span>
                                  {clue.dd && (
                                    <span className="text-gold-400">· Daily Double</span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-300 mt-1 leading-relaxed">
                                  {clue.q || '(No clue entered)'}
                                </p>
                                <p className="text-sm font-semibold text-white mt-1">
                                  {clue.a || '(No response entered)'}
                                </p>
                              </div>
                              <div className="sm:text-right shrink-0 space-y-1">
                                {awardEntries.length === 0 ? (
                                  <span className="text-xs text-slate-500">
                                    No points awarded
                                  </span>
                                ) : (
                                  awardEntries.map(([teamId, delta]) => {
                                    const t = teamById.get(teamId);
                                    if (!t) return null;
                                    return (
                                      <div
                                        key={teamId}
                                        className={`text-xs font-semibold tabular-nums ${
                                          delta > 0 ? 'text-emerald-300' : 'text-rose-300'
                                        }`}
                                      >
                                        {t.emoji} {t.name} {delta > 0 ? `+${delta}` : delta}
                                      </div>
                                    );
                                  })
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}

                {game.finalJeopardy.enabled && (
                  <div className="bg-stage-900 border border-gold-500/50 rounded-xl overflow-hidden">
                    <div className="px-4 py-2.5 bg-stage-800 border-b border-stage-700">
                      <h4 className="font-display-board text-2xl font-bold uppercase text-gold-400 tracking-wide">
                        Final Jeopardy · {game.finalJeopardy.category || 'Final Round'}
                      </h4>
                    </div>
                    <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="flex-1">
                        <p className="text-xs text-slate-300 leading-relaxed">
                          {game.finalJeopardy.q || '(No Final Clue entered)'}
                        </p>
                        <p className="text-sm font-semibold text-white mt-1">
                          {game.finalJeopardy.a || '(No response entered)'}
                        </p>
                      </div>
                      <div className="sm:text-right shrink-0 space-y-1">
                        {Object.entries(fjAwards).filter(([, v]) => v !== 0).length === 0 ? (
                          <span className="text-xs text-slate-500">
                            No wagers recorded
                          </span>
                        ) : (
                          Object.entries(fjAwards)
                            .filter(([, v]) => v !== 0)
                            .map(([teamId, delta]) => {
                              const t = teamById.get(teamId);
                              if (!t) return null;
                              return (
                                <div
                                  key={teamId}
                                  className={`text-xs font-semibold tabular-nums ${
                                    delta > 0 ? 'text-emerald-300' : 'text-rose-300'
                                  }`}
                                >
                                  {t.emoji} {t.name} {delta > 0 ? `+${delta}` : delta}
                                </div>
                              );
                            })
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Footer Actions */}
          <div className="px-6 py-4 bg-stage-900 border-t border-stage-700 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <button
              type="button"
              onClick={onEditGame}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-stage-800 border border-stage-700 text-sm font-semibold text-slate-200 hover:bg-stage-700 transition-colors cursor-pointer"
            >
              <Edit3 className="w-4 h-4" />
              Edit Game
            </button>
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-stage-800 border border-stage-600 text-sm font-semibold text-white hover:bg-stage-700 transition-colors cursor-pointer"
              >
                Back to Board
              </button>
              <button
                type="button"
                onClick={onPlayAgain}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                Play Again
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
