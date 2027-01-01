import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, Plus, UserPlus, Zap } from 'lucide-react';
import {
  BUZZER_CONSTRAINTS,
  type BuzzEntry,
  type BuzzerRoomState,
  type RoomPlayerJoin,
} from '../types/game';
import {
  formatBuzzTime,
  isValidRoomId,
  joinRoomAsNewPlayer,
  submitBuzz,
  subscribeBuzzerRoom,
  subscribeRoomPlayers,
  subscribeTileBuzzes,
  toSafePlayerKey,
} from '../lib/buzzerService';
import { playSound } from '../lib/audio';

interface SelectedGuestIdentity {
  roomId: string;
  teamId: string;
  teamName: string;
  teamEmoji: string;
  playerName: string;
  playerKey: string;
}

const IDENTITY_STORAGE_PREFIX = 'jeopardy_buzzer_identity_';

function loadSavedIdentity(roomId: string): SelectedGuestIdentity | null {
  try {
    const raw = window.localStorage.getItem(`${IDENTITY_STORAGE_PREFIX}${roomId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SelectedGuestIdentity;
    if (parsed && parsed.roomId === roomId && parsed.playerName && parsed.teamId && parsed.playerKey) {
      return parsed;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveIdentity(identity: SelectedGuestIdentity | null, roomId: string): void {
  try {
    const key = `${IDENTITY_STORAGE_PREFIX}${roomId}`;
    if (!identity) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(identity));
    }
  } catch {
    // ignore storage errors
  }
}

interface BuzzerViewProps {
  roomId: string;
}

export function BuzzerView({ roomId }: BuzzerViewProps) {
  const validRoom = isValidRoomId(roomId);
  const [room, setRoom] = useState<BuzzerRoomState | null>(null);
  const [roomJoins, setRoomJoins] = useState<RoomPlayerJoin[]>([]);
  const [loading, setLoading] = useState(validRoom);
  const [loadError, setLoadError] = useState<string | null>(
    validRoom ? null : 'Invalid buzzer link. Please scan the QR code on the host screen.'
  );

  const [identity, setIdentity] = useState<SelectedGuestIdentity | null>(() =>
    validRoom ? loadSavedIdentity(roomId) : null
  );

  // Add new player form state
  const [addingNew, setAddingNew] = useState(false);
  const [newPlayerName, setNewPlayerName] = useState('');
  const [selectedTeamId, setSelectedTeamId] = useState('');
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);

  // Active buzzer press state (keyed to activeTileEpoch)
  const [localPress, setLocalPress] = useState<{ tileEpoch: number; buzzedAtMs: number } | null>(
    null
  );
  const [rippleKey, setRippleKey] = useState(0);
  const [remoteBuzz, setRemoteBuzz] = useState<BuzzEntry | null>(null);

  // Subscribe to room state and guest joins
  useEffect(() => {
    if (!validRoom) return;
    let firstSnap = true;
    const unsubRoom = subscribeBuzzerRoom(
      roomId,
      (nextRoom) => {
        setRoom(nextRoom);
        if (firstSnap) {
          firstSnap = false;
          setLoading(false);
        }
        if (nextRoom === null) {
          setLoadError('Room not found. Ask the host to open the game screen and try the QR again.');
        } else {
          setLoadError(null);
        }
      },
      () => {
        setLoading(false);
        setLoadError('Unable to connect to the game room. Please check your connection and try again.');
      }
    );

    const unsubPlayers = subscribeRoomPlayers(roomId, setRoomJoins);

    return () => {
      unsubRoom();
      unsubPlayers();
    };
  }, [roomId, validRoom]);

  // Reset local press whenever the host advances to a new tile epoch
  const activeTileEpoch = room?.activeTileEpoch ?? 0;
  useEffect(() => {
    setLocalPress((curr) => (curr && curr.tileEpoch === activeTileEpoch ? curr : null));
    setRemoteBuzz(null);
  }, [activeTileEpoch]);

  // Subscribe to buzzes for current tile epoch so refreshing keeps the buzzer pressed
  useEffect(() => {
    if (!validRoom || !room || !identity || !room.activeTileKey) return;
    const unsub = subscribeTileBuzzes(roomId, activeTileEpoch, (buzzes) => {
      const mine = buzzes.find((b) => b.playerKey === identity.playerKey) ?? null;
      setRemoteBuzz(mine);
    });
    return unsub;
  }, [validRoom, roomId, room, identity, activeTileEpoch]);

  // Merge host-synced teams with any just-joined guest players so everyone appears instantly
  const mergedTeams = useMemo(() => {
    const base = (room?.teams ?? []).map((t) => ({
      ...t,
      players: [...t.players],
    }));

    const byId = new Map(base.map((t) => [t.id, t]));
    for (const join of roomJoins) {
      const target = byId.get(join.teamId);
      if (!target) continue;
      const lower = join.playerName.trim().toLowerCase();
      if (!lower) continue;
      if (!target.players.some((p) => p.trim().toLowerCase() === lower)) {
        target.players.push(join.playerName.trim());
      }
    }
    return base;
  }, [room?.teams, roomJoins]);

  // Default selected team ID when opening Add New Player form
  useEffect(() => {
    if (!selectedTeamId && mergedTeams.length > 0) {
      setSelectedTeamId(mergedTeams[0].id);
    }
  }, [mergedTeams, selectedTeamId]);

  // Keep guest's team display name/emoji fresh if host renames or changes mascot
  useEffect(() => {
    if (!identity || mergedTeams.length === 0) return;
    const currentTeam = mergedTeams.find((t) => t.id === identity.teamId);
    if (!currentTeam) return;
    if (currentTeam.name !== identity.teamName || currentTeam.emoji !== identity.teamEmoji) {
      const updated = {
        ...identity,
        teamName: currentTeam.name,
        teamEmoji: currentTeam.emoji,
      };
      setIdentity(updated);
      saveIdentity(updated, roomId);
    }
  }, [mergedTeams, identity, roomId]);

  const handleSelectExisting = (teamId: string, playerName: string) => {
    const team = mergedTeams.find((t) => t.id === teamId);
    if (!team) return;
    const next: SelectedGuestIdentity = {
      roomId,
      teamId: team.id,
      teamName: team.name,
      teamEmoji: team.emoji,
      playerName,
      playerKey: toSafePlayerKey(team.id, playerName),
    };
    setIdentity(next);
    saveIdentity(next, roomId);
    setAddingNew(false);
  };

  const handleCreateAndJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    const trimmed = newPlayerName.trim().slice(0, BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN);
    if (!trimmed) {
      setJoinError('Please enter your name.');
      return;
    }
    const targetTeam = mergedTeams.find((t) => t.id === selectedTeamId);
    if (!targetTeam) {
      setJoinError('Please select a team.');
      return;
    }

    setJoining(true);
    try {
      const alreadyExists = targetTeam.players.some(
        (p) => p.trim().toLowerCase() === trimmed.toLowerCase()
      );
      if (!alreadyExists) {
        await joinRoomAsNewPlayer(roomId, targetTeam.id, trimmed);
      }
      const next: SelectedGuestIdentity = {
        roomId,
        teamId: targetTeam.id,
        teamName: targetTeam.name,
        teamEmoji: targetTeam.emoji,
        playerName: trimmed,
        playerKey: toSafePlayerKey(targetTeam.id, trimmed),
      };
      setIdentity(next);
      saveIdentity(next, roomId);
      setNewPlayerName('');
      setAddingNew(false);
    } catch {
      setJoinError('Could not join right now. Please try again.');
    } finally {
      setJoining(false);
    }
  };

  const handleSwitchPlayer = () => {
    setIdentity(null);
    saveIdentity(null, roomId);
    setLocalPress(null);
    setRemoteBuzz(null);
  };

  const hasActiveClue = Boolean(room && room.activeTileKey && !room.awaitingWager);
  const pressedAtMs =
    localPress && localPress.tileEpoch === activeTileEpoch
      ? localPress.buzzedAtMs
      : remoteBuzz?.buzzedAtMs ?? null;
  const isPressed = pressedAtMs !== null;
  const canBuzz = hasActiveClue && !isPressed && Boolean(identity);

  const handleBuzz = () => {
    if (!canBuzz || !room || !identity) return;
    const nowMs = Date.now();
    setLocalPress({ tileEpoch: room.activeTileEpoch, buzzedAtMs: nowMs });
    setRippleKey((k) => k + 1);
    playSound('buzz', true);
    try {
      navigator.vibrate?.(45);
    } catch {
      // Vibration optional
    }

    submitBuzz(roomId, {
      tileEpoch: room.activeTileEpoch,
      playerKey: identity.playerKey,
      playerName: identity.playerName,
      teamId: identity.teamId,
      teamName: identity.teamName,
      teamEmoji: identity.teamEmoji,
      buzzedAtMs: nowMs,
    }).catch(() => {
      // Silently ignore network edge error; optimistic pressed state remains until next tile
    });
  };

  if (loading) {
    return (
      <main className="h-[100dvh] stage-backdrop flex flex-col items-center justify-center p-6 text-center gap-3">
        <Zap className="w-10 h-10 text-gold-400 animate-pulse" />
        <p className="font-display-board text-3xl font-bold text-gold-400 tracking-wide">
          Connecting to Buzzer...
        </p>
      </main>
    );
  }

  if (loadError || !room) {
    return (
      <main className="h-[100dvh] stage-backdrop flex flex-col items-center justify-center p-6 text-center gap-4">
        <h1 className="font-display-board text-4xl font-black text-gold-400 uppercase tracking-wide">
          Jeopardy Buzzer
        </h1>
        <p className="text-sm text-slate-200 max-w-sm leading-relaxed">
          {loadError || 'Waiting for the host to start the game.'}
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="px-5 py-2.5 rounded-xl bg-gold-500 text-stage-950 font-bold text-sm hover:bg-gold-400 transition-colors cursor-pointer"
        >
          Retry
        </button>
      </main>
    );
  }

  /* ---------------- Screen 1: Pick Existing Player OR Add New Player ---------------- */
  if (!identity) {
    return (
      <main className="min-h-[100dvh] stage-backdrop flex flex-col p-4 sm:p-6">
        <div className="max-w-md w-full mx-auto flex-1 flex flex-col gap-5">
          <header className="text-center pt-2">
            <p className="font-display-board text-lg font-bold text-gold-400 uppercase tracking-widest">
              {room.title || 'Jeopardy'}
            </p>
            <h1 className="font-display-board text-4xl font-black text-white uppercase tracking-wide mt-0.5">
              {addingNew ? 'Add Yourself' : 'Who Are You?'}
            </h1>
          </header>

          {mergedTeams.length === 0 ? (
            <div className="bg-stage-850 border border-stage-700 rounded-2xl p-6 text-center space-y-2">
              <p className="text-sm font-semibold text-white">No teams set up yet</p>
              <p className="text-xs text-slate-400">
                Ask the host to add at least one team on the game screen.
              </p>
            </div>
          ) : addingNew ? (
            <form
              onSubmit={handleCreateAndJoin}
              className="bg-stage-850 border border-stage-600 rounded-2xl p-5 flex flex-col gap-4 shadow-xl"
            >
              <button
                type="button"
                onClick={() => {
                  setAddingNew(false);
                  setJoinError(null);
                }}
                className="self-start inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Back to players
              </button>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="guest-name-input" className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Your Name
                </label>
                <input
                  id="guest-name-input"
                  type="text"
                  maxLength={BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN}
                  value={newPlayerName}
                  onChange={(e) => setNewPlayerName(e.target.value)}
                  placeholder="Enter your name"
                  autoFocus
                  className="w-full bg-stage-950 border border-stage-600 rounded-xl px-4 py-3 text-base font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-400"
                />
              </div>

              <div className="flex flex-col gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Choose Your Team
                </span>
                <div className="grid grid-cols-1 gap-2">
                  {mergedTeams.map((team) => {
                    const active = selectedTeamId === team.id;
                    return (
                      <button
                        key={team.id}
                        type="button"
                        onClick={() => setSelectedTeamId(team.id)}
                        className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-600/35 border-gold-400 text-white'
                            : 'bg-stage-900 border-stage-700 text-slate-200 hover:border-stage-500'
                        }`}
                      >
                        <span className="inline-flex items-center gap-2.5 text-base font-bold truncate">
                          <span className="text-xl" aria-hidden="true">
                            {team.emoji}
                          </span>
                          <span className="truncate">{team.name}</span>
                        </span>
                        {active && <Check className="w-5 h-5 text-gold-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {joinError && (
                <p className="text-xs font-semibold text-rose-400 bg-rose-950/60 border border-rose-500/40 rounded-lg px-3 py-2">
                  {joinError}
                </p>
              )}

              <button
                type="submit"
                disabled={joining}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-gold-500 text-stage-950 text-base font-black hover:bg-gold-400 disabled:opacity-50 transition-colors cursor-pointer"
              >
                <UserPlus className="w-5 h-5" />
                {joining ? 'Joining...' : 'Join Game'}
              </button>
            </form>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setAddingNew(true)}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-gold-500 text-stage-950 text-base font-black hover:bg-gold-400 transition-colors shadow-lg cursor-pointer"
              >
                <Plus className="w-5 h-5" />
                Add New Player
              </button>

              <div className="flex flex-col gap-3 pb-6">
                {mergedTeams.map((team) => (
                  <div
                    key={team.id}
                    className="bg-stage-850 border border-stage-700 rounded-2xl p-4 flex flex-col gap-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <span className="text-2xl leading-none" aria-hidden="true">
                        {team.emoji}
                      </span>
                      <h2 className="font-display-board text-2xl font-bold text-white tracking-wide truncate">
                        {team.name}
                      </h2>
                    </div>

                    {team.players.length === 0 ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedTeamId(team.id);
                          setAddingNew(true);
                        }}
                        className="w-full py-2.5 px-3 rounded-xl bg-stage-900 border border-dashed border-stage-600 text-xs font-semibold text-slate-300 hover:border-gold-400 hover:text-gold-400 transition-colors cursor-pointer"
                      >
                        No players yet — tap to join {team.name}
                      </button>
                    ) : (
                      <div className="grid grid-cols-1 gap-2">
                        {team.players.map((playerName, idx) => (
                          <button
                            key={`${team.id}-p-${idx}-${playerName}`}
                            type="button"
                            onClick={() => handleSelectExisting(team.id, playerName)}
                            className="w-full flex items-center justify-between px-4 py-3 rounded-xl bg-stage-900 border border-stage-700 text-left text-base font-semibold text-white hover:bg-blue-700/40 hover:border-gold-400 transition-colors cursor-pointer"
                          >
                            <span className="truncate">{playerName}</span>
                            <span className="text-xs font-bold text-gold-400 uppercase tracking-wider shrink-0 ml-2">
                              Select
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </main>
    );
  }

  /* ---------------- Screen 2: Fixed-Position Mobile Buzzer ---------------- */
  return (
    <main className="h-[100dvh] stage-backdrop flex flex-col overflow-hidden select-none">
      {/* Zone 1: Fixed-Height Top Identity Bar */}
      <header className="h-14 shrink-0 px-4 bg-stage-900 border-b border-stage-700/80 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xl leading-none shrink-0" aria-hidden="true">
            {identity.teamEmoji}
          </span>
          <div className="min-w-0 leading-tight">
            <p className="text-sm font-extrabold text-white truncate">
              {identity.playerName}
            </p>
            <p className="text-[11px] font-medium text-gold-400 truncate">
              {identity.teamName}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={handleSwitchPlayer}
          className="px-3 py-1.5 rounded-lg bg-stage-850 border border-stage-700 text-xs font-semibold text-slate-200 hover:bg-stage-800 shrink-0 cursor-pointer"
        >
          Switch
        </button>
      </header>

      {/* Zone 2: Flexible Question Area (scrolls internally so the buzzer NEVER moves!) */}
      <section className="flex-1 min-h-0 overflow-y-auto px-5 py-4 flex flex-col items-center justify-center text-center gap-3">
        {room.activeTileKey && !room.awaitingWager ? (
          <>
            <p className="text-xs sm:text-sm font-bold uppercase tracking-widest text-gold-400 tabular-nums shrink-0">
              {room.activeCategory || 'Active Clue'} · {room.isDailyDouble ? `Wager ${room.activePoints}` : room.activePoints}
            </p>
            <p className="text-xl sm:text-3xl font-extrabold uppercase leading-snug text-white max-w-lg tile-text-shadow text-balance">
              {room.activeQuestion || 'Look at the host screen!'}
            </p>
          </>
        ) : room.activeTileKey && room.awaitingWager ? (
          <>
            <p className="font-display-board text-5xl font-black uppercase text-gold-400 tracking-wide">
              Daily Double
            </p>
            <p className="text-sm text-slate-300 max-w-xs">
              Waiting for the wager to be placed...
            </p>
          </>
        ) : (
          <>
            <p className="font-display-board text-3xl sm:text-4xl font-black uppercase text-gold-400/90 tracking-wide">
              {room.title || 'Jeopardy'}
            </p>
            <p className="text-base font-medium text-slate-300 max-w-xs">
              Waiting for the host to select the next tile...
            </p>
          </>
        )}
      </section>

      {/* Zone 3: Strictly Fixed-Height Buzzer Dock (position NEVER shifts!) */}
      <section className="h-[272px] shrink-0 bg-stage-900/90 border-t border-stage-700/80 flex flex-col items-center justify-center gap-3 px-4 pb-2">
        <div className="relative w-52 h-52 flex items-center justify-center">
          {/* Expanding ring ripple on press */}
          {isPressed && rippleKey > 0 && (
            <span
              key={`ripple-${rippleKey}`}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full border-4 border-sky-300 animate-buzzer-ring"
            />
          )}

          {/* Static recessed base ring so the 3D button presses cleanly into it */}
          <div className="w-48 h-48 rounded-full bg-stage-950 border-4 border-stage-700 shadow-inner flex items-center justify-center p-1.5">
            <button
              type="button"
              onClick={handleBuzz}
              disabled={!canBuzz}
              aria-label={isPressed ? 'Buzzer pressed' : 'Buzz in'}
              className={`touch-manipulation w-full h-full rounded-full flex flex-col items-center justify-center font-display-board font-black uppercase tracking-wider transition-all duration-75 ${
                isPressed
                  ? 'translate-y-1.5 bg-gradient-to-b from-blue-800 to-blue-950 border-4 border-sky-300 text-sky-200 shadow-[inset_0_6px_18px_rgba(0,0,0,0.65),0_0_28px_rgba(56,189,248,0.45)] cursor-default'
                  : canBuzz
                  ? 'bg-gradient-to-b from-sky-400 via-blue-600 to-blue-800 border-4 border-sky-200/80 text-white shadow-[0_10px_0_#071e5e,0_16px_28px_rgba(14,165,233,0.4)] active:translate-y-2 active:shadow-[0_2px_0_#071e5e] cursor-pointer'
                  : 'bg-gradient-to-b from-blue-900/80 to-stage-850 border-4 border-stage-600 text-slate-400 shadow-none cursor-not-allowed'
              }`}
            >
              <Zap
                className={`w-10 h-10 mb-0.5 ${
                  isPressed
                    ? 'text-sky-300 fill-sky-300/30'
                    : canBuzz
                    ? 'text-white fill-white/25'
                    : 'text-slate-500'
                }`}
              />
              <span className="text-4xl leading-none">
                {isPressed ? 'BUZZED' : canBuzz ? 'BUZZ' : 'WAIT'}
              </span>
            </button>
          </div>
        </div>

        {/* Fixed-height status & timestamp slot so nothing shifts the button */}
        <div className="h-10 flex items-center justify-center text-center">
          {isPressed && pressedAtMs !== null ? (
            <div className="inline-flex flex-col items-center leading-tight">
              <span className="font-mono text-base font-bold text-sky-300 tabular-nums">
                {formatBuzzTime(pressedAtMs)}
              </span>
              <span className="text-[11px] font-medium text-slate-400">
                Locked in until next tile
              </span>
            </div>
          ) : canBuzz ? (
            <span className="text-xs font-semibold uppercase tracking-wider text-sky-300/90">
              Tap the blue buzzer to lock in!
            </span>
          ) : (
            <span className="text-xs font-medium text-slate-400">
              Ready for the next question
            </span>
          )}
        </div>
      </section>
    </main>
  );
}
