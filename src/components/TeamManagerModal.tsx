import { useState } from 'react';
import { Plus, Trash2, Unlock, UserPlus, X } from 'lucide-react';
import { ANIMAL_EMOJIS, BUZZER_CONSTRAINTS, type PlayerClaim, type Team } from '../types/game';
import { isClaimCurrentlyActive, toSafePlayerKey, validatePlayerName } from '../lib/buzzerService';

interface TeamManagerModalProps {
  open: boolean;
  teams: Team[];
  claims: Record<string, PlayerClaim>;
  onClose: () => void;
  onAddTeam: () => void;
  onRemoveTeam: (teamId: string) => void;
  onRenameTeam: (teamId: string, name: string) => void;
  onSetTeamEmoji: (teamId: string, emoji: string) => void;
  onAddPlayer: (teamId: string, playerName: string) => void;
  onRenamePlayer: (teamId: string, playerIdx: number, name: string) => void;
  onMovePlayer: (fromTeamId: string, playerIdx: number, toTeamId: string) => void;
  onRemovePlayer: (teamId: string, playerIdx: number) => void;
  onUnlockPlayerClaim: (claim: PlayerClaim) => void;
}

export function TeamManagerModal({
  open,
  teams,
  claims,
  onClose,
  onAddTeam,
  onRemoveTeam,
  onRenameTeam,
  onSetTeamEmoji,
  onAddPlayer,
  onRenamePlayer,
  onMovePlayer,
  onRemovePlayer,
  onUnlockPlayerClaim,
}: TeamManagerModalProps) {
  const [emojiPickerTeamId, setEmojiPickerTeamId] = useState<string | null>(null);
  const [playerDrafts, setPlayerDrafts] = useState<Record<string, string>>({});
  const [playerErrors, setPlayerErrors] = useState<Record<string, string>>({});

  if (!open) return null;

  const totalPlayers = teams.reduce((sum, t) => sum + t.players.length, 0);
  const atPlayerLimit = totalPlayers >= BUZZER_CONSTRAINTS.MAX_PLAYERS;
  const atTeamLimit = teams.length >= BUZZER_CONSTRAINTS.MAX_TEAMS;

  const submitPlayer = (teamId: string) => {
    if (atPlayerLimit) {
      setPlayerErrors((prev) => ({
        ...prev,
        [teamId]: `Maximum of ${BUZZER_CONSTRAINTS.MAX_PLAYERS} players reached.`,
      }));
      return;
    }

    const raw = playerDrafts[teamId] ?? '';
    const err = validatePlayerName(raw);
    if (err) {
      setPlayerErrors((prev) => ({ ...prev, [teamId]: err }));
      return;
    }

    const trimmed = raw.trim();
    const existsAnywhere = teams.some((t) =>
      t.players.some((p) => p.trim().toLowerCase() === trimmed.toLowerCase())
    );
    if (existsAnywhere) {
      setPlayerErrors((prev) => ({
        ...prev,
        [teamId]: 'That player name is already taken.',
      }));
      return;
    }

    setPlayerErrors((prev) => {
      const next = { ...prev };
      delete next[teamId];
      return next;
    });
    onAddPlayer(teamId, trimmed);
    setPlayerDrafts((prev) => ({ ...prev, [teamId]: '' }));
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-stage-850 border border-stage-600 rounded-xl p-6 shadow-2xl max-h-[88vh] flex flex-col animate-clue-pop"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-stage-700 shrink-0">
          <div>
            <h2 className="font-display-board text-3xl font-bold text-gold-400 leading-none">
              Teams &amp; Players
            </h2>
            <p className="text-xs text-slate-400 mt-1 tabular-nums">
              {teams.length}/{BUZZER_CONSTRAINTS.MAX_TEAMS} teams · {totalPlayers}/{BUZZER_CONSTRAINTS.MAX_PLAYERS} players · Unique names up to {BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN} chars
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onAddTeam}
              disabled={atTeamLimit}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-gold-500 text-stage-950 text-xs font-bold hover:bg-gold-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Team
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close teams manager"
              className="p-2 rounded-lg text-slate-300 hover:bg-stage-800 hover:text-white transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="mt-5 overflow-y-auto flex-1 space-y-4 pr-1">
          {teams.length === 0 ? (
            <div className="text-center py-10 bg-stage-900 border border-stage-700/70 rounded-xl">
              <p className="text-sm text-slate-300 mb-3">No teams added yet.</p>
              <button
                type="button"
                onClick={onAddTeam}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add First Team
              </button>
            </div>
          ) : (
            teams.map((team, idx) => {
              const pickerOpen = emojiPickerTeamId === team.id;
              const teamError = playerErrors[team.id];
              return (
                <div
                  key={team.id}
                  className="bg-stage-900 border border-stage-700 rounded-xl p-4 space-y-3"
                >
                  {/* Team Header: Emoji + Name + Score + Remove */}
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setEmojiPickerTeamId(pickerOpen ? null : team.id)
                      }
                      title="Change team animal emoji"
                      className="w-11 h-11 rounded-lg bg-stage-850 border border-stage-600 hover:border-gold-400 text-2xl flex items-center justify-center transition-colors shrink-0 cursor-pointer"
                    >
                      {team.emoji}
                    </button>

                    <div className="flex-1 min-w-[180px]">
                      <label className="sr-only" htmlFor={`team-name-${team.id}`}>
                        Team {idx + 1} Name
                      </label>
                      <input
                        id={`team-name-${team.id}`}
                        type="text"
                        maxLength={40}
                        value={team.name}
                        onChange={(e) => onRenameTeam(team.id, e.target.value)}
                        placeholder={`Team ${idx + 1}`}
                        className="w-full bg-stage-850 border border-stage-700 rounded-lg px-3 py-2 text-sm font-bold text-white focus:outline-none focus:border-gold-500"
                      />
                    </div>

                    <div className="text-right shrink-0 px-2">
                      <span className="font-mono text-base font-bold tabular-nums text-gold-400">
                        {team.score}
                      </span>
                      <span className="block text-[11px] text-slate-400">
                        {team.players.length} {team.players.length === 1 ? 'player' : 'players'}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onRemoveTeam(team.id)}
                      title="Remove team"
                      className="p-2 rounded-lg text-rose-300 hover:bg-rose-500/15 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Animal Emoji Picker Grid */}
                  {pickerOpen && (
                    <div className="p-2.5 bg-stage-850 border border-stage-600 rounded-lg grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                      {ANIMAL_EMOJIS.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            onSetTeamEmoji(team.id, emoji);
                            setEmojiPickerTeamId(null);
                          }}
                          className={`h-9 rounded-md text-xl flex items-center justify-center transition-colors cursor-pointer ${
                            team.emoji === emoji
                              ? 'bg-gold-500/30 ring-1 ring-gold-400'
                              : 'hover:bg-stage-700'
                          }`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Players Roster */}
                  <div className="pt-2 border-t border-stage-700/60 space-y-2">
                    {team.players.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {team.players.map((player, pIdx) => {
                          const pKey = toSafePlayerKey(team.id, player);
                          const claim = claims[pKey];
                          const isLocked = isClaimCurrentlyActive(claim);
                          return (
                            <div
                              key={`${team.id}-p-${pIdx}`}
                              className="flex items-center gap-1.5 bg-stage-850 border border-stage-700/80 rounded-lg px-2.5 py-1.5"
                            >
                              <input
                                type="text"
                                maxLength={BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN}
                                value={player}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  if (val.length <= BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN) {
                                    onRenamePlayer(team.id, pIdx, val);
                                  }
                                }}
                                aria-label={`Player ${pIdx + 1} on ${team.name}`}
                                className="flex-1 min-w-0 bg-transparent text-xs font-medium text-slate-100 focus:outline-none"
                              />
                              {teams.length > 1 && (
                                <select
                                  value={team.id}
                                  onChange={(e) => {
                                    if (e.target.value !== team.id) {
                                      onMovePlayer(team.id, pIdx, e.target.value);
                                    }
                                  }}
                                  title={`Move ${player} to another team`}
                                  aria-label={`Move ${player} to team`}
                                  className="max-w-[96px] bg-stage-900 border border-stage-700 rounded px-1.5 py-0.5 text-[11px] text-slate-300 focus:outline-none focus:border-gold-500 cursor-pointer shrink-0"
                                >
                                  {teams.map((targetTeam) => (
                                    <option key={targetTeam.id} value={targetTeam.id}>
                                      {targetTeam.emoji} {targetTeam.name}
                                    </option>
                                  ))}
                                </select>
                              )}
                              {isLocked && claim && (
                                <button
                                  type="button"
                                  onClick={() => onUnlockPlayerClaim(claim)}
                                  title={`${player} is connected — click to free this name`}
                                  aria-label={`Unlock ${player}`}
                                  className="p-1 text-emerald-400 hover:text-amber-300 transition-colors cursor-pointer shrink-0"
                                >
                                  <Unlock className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onRemovePlayer(team.id, pIdx)}
                                aria-label={`Remove ${player}`}
                                className="p-1 text-slate-400 hover:text-rose-300 transition-colors cursor-pointer shrink-0"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        maxLength={BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN}
                        disabled={atPlayerLimit}
                        value={playerDrafts[team.id] ?? ''}
                        onChange={(e) => {
                          setPlayerDrafts((prev) => ({
                            ...prev,
                            [team.id]: e.target.value,
                          }));
                          if (playerErrors[team.id]) {
                            setPlayerErrors((prev) => {
                              const next = { ...prev };
                              delete next[team.id];
                              return next;
                            });
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            submitPlayer(team.id);
                          }
                        }}
                        placeholder={
                          atPlayerLimit
                            ? 'Player limit reached (50 max)'
                            : `Add player name (max ${BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN} chars)...`
                        }
                        className="flex-1 bg-stage-850 border border-stage-700 rounded-lg px-3 py-1.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-500 disabled:opacity-50"
                      />
                      <button
                        type="button"
                        disabled={atPlayerLimit}
                        onClick={() => submitPlayer(team.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-stage-800 border border-stage-600 text-xs font-semibold text-white hover:bg-stage-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Add
                      </button>
                    </div>
                    {teamError && (
                      <p className="text-[11px] font-semibold text-rose-400">
                        {teamError}
                      </p>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="mt-5 pt-4 border-t border-stage-700 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-lg bg-gold-500 text-stage-950 text-sm font-bold hover:bg-gold-400 transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
