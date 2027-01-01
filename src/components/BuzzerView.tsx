import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, Lock, Plus, UserPlus, Zap } from 'lucide-react';
import {
  BUZZER_CONSTRAINTS,
  REACTION_OPTIONS,
  type BuzzEntry,
  type BuzzerRoomState,
  type PlayerClaim,
  type ReactionType,
  type RoomPlayerJoin,
} from '../types/game';
import {
  claimPlayerSlot,
  formatBuzzTime,
  getOrCreateGuestSessionId,
  heartbeatPlayerClaim,
  isClaimActivelyHeldByOther,
  isValidRoomId,
  joinRoomAsNewPlayer,
  measureServerClockOffset,
  releasePlayerSlot,
  selectBestClockSample,
  sendReaction,
  submitBuzz,
  subscribeBuzzerRoom,
  subscribeRoomClaims,
  subscribeRoomPlayers,
  subscribeTileBuzzes,
  toSafePlayerKey,
  validatePlayerName,
  type ClockSyncSample,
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
const PING_STORAGE_PREFIX = 'jeopardy_ping_v1_';

interface PersistedPingState {
  count: number;
  cooldownUntil: number;
  lastPingAt: number;
  samples: ClockSyncSample[];
  offsetMs: number;
  rttMs: number | null;
  synced: boolean;
}

function loadPersistedPingState(roomId: string): PersistedPingState {
  const empty: PersistedPingState = {
    count: 0,
    cooldownUntil: 0,
    lastPingAt: 0,
    samples: [],
    offsetMs: 0,
    rttMs: null,
    synced: false,
  };
  try {
    const raw = window.localStorage.getItem(`${PING_STORAGE_PREFIX}${roomId}`);
    if (!raw) return empty;
    const parsed = JSON.parse(raw) as Partial<PersistedPingState>;
    const now = Date.now();
    let count = typeof parsed.count === 'number' && parsed.count >= 0 ? Math.floor(parsed.count) : 0;
    let cooldownUntil = typeof parsed.cooldownUntil === 'number' ? parsed.cooldownUntil : 0;
    if (cooldownUntil > 0 && now >= cooldownUntil) {
      count = 0;
      cooldownUntil = 0;
    }
    return {
      count,
      cooldownUntil,
      lastPingAt: typeof parsed.lastPingAt === 'number' ? parsed.lastPingAt : 0,
      samples: Array.isArray(parsed.samples)
        ? parsed.samples.filter(
            (s): s is ClockSyncSample =>
              Boolean(s) &&
              typeof s.offsetMs === 'number' &&
              typeof s.rttMs === 'number' &&
              typeof s.takenAtMs === 'number'
          )
        : [],
      offsetMs: typeof parsed.offsetMs === 'number' ? parsed.offsetMs : 0,
      rttMs: typeof parsed.rttMs === 'number' ? parsed.rttMs : null,
      synced: Boolean(parsed.synced),
    };
  } catch {
    return empty;
  }
}

function savePersistedPingState(roomId: string, state: PersistedPingState): void {
  try {
    window.localStorage.setItem(`${PING_STORAGE_PREFIX}${roomId}`, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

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
  const deviceSessionId = useMemo(() => getOrCreateGuestSessionId(), []);

  const [room, setRoom] = useState<BuzzerRoomState | null>(null);
  const [roomJoins, setRoomJoins] = useState<RoomPlayerJoin[]>([]);
  const [claims, setClaims] = useState<Record<string, PlayerClaim>>({});
  const [loading, setLoading] = useState(validRoom);
  const [loadError, setLoadError] = useState<string | null>(
    validRoom ? null : 'Invalid buzzer link. Please scan the QR code on the host screen.'
  );

  const [identity, setIdentity] = useState<SelectedGuestIdentity | null>(() =>
    validRoom ? loadSavedIdentity(roomId) : null
  );

  // Selection / Join errors & loading
  const [selectError, setSelectError] = useState<string | null>(null);
  const [claimingKey, setClaimingKey] = useState<string | null>(null);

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

  // Live server clock-offset sync (NTP-style ping every 10 minutes, max 10 pings then 6h cooldown)
  const clockSamplesRef = useRef<ClockSyncSample[]>([]);
  const clockOffsetRef = useRef<number>(0);
  const clockRttRef = useRef<number | null>(null);
  const clockSyncedRef = useRef<boolean>(false);
  const lastPingAtRef = useRef<number>(0);
  const lastHeartbeatWriteRef = useRef<number>(0);

  // Emoji reaction rate-limiting state (persisted per room + player):
  // - 1 emoji per 1 second
  // - 10 emojis within 20 seconds -> 5-second cooldown
  // - Disabled permanently after 100 emojis for this player
  const reactionStorageKey = identity
    ? `jeopardy_rx_v2_${roomId}_${identity.playerKey}`
    : `jeopardy_rx_v2_${roomId}_anon`;
  const [rxTimestamps, setRxTimestamps] = useState<number[]>([]);
  const [rxTotal, setRxTotal] = useState<number>(0);
  const [rxCooldownUntil, setRxCooldownUntil] = useState<number>(0);
  const [rxLastTapMs, setRxLastTapMs] = useState<number>(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [reactionPop, setReactionPop] = useState<Record<string, number>>({});

  // Load persisted reaction counts when player identity changes
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(reactionStorageKey);
      if (!raw) {
        setRxTimestamps([]);
        setRxTotal(0);
        setRxCooldownUntil(0);
        setRxLastTapMs(0);
        return;
      }
      const parsed = JSON.parse(raw) as {
        timestamps?: number[];
        total?: number;
        cooldownUntil?: number;
        lastTapMs?: number;
      };
      const now = Date.now();
      const validTs = Array.isArray(parsed.timestamps)
        ? parsed.timestamps.filter((t) => typeof t === 'number' && now - t < BUZZER_CONSTRAINTS.REACTION_WINDOW_MS)
        : [];
      setRxTimestamps(validTs);
      setRxTotal(typeof parsed.total === 'number' ? parsed.total : 0);
      setRxCooldownUntil(
        typeof parsed.cooldownUntil === 'number' && parsed.cooldownUntil > now
          ? parsed.cooldownUntil
          : 0
      );
      setRxLastTapMs(typeof parsed.lastTapMs === 'number' ? parsed.lastTapMs : 0);
    } catch {
      // ignore
    }
  }, [reactionStorageKey]);

  // Fast UI ticker for reaction cooldowns & 1s pacing; slower tick when picking a player so expired claims unlock live
  useEffect(() => {
    const intervalMs = !identity
      ? 5000
      : rxCooldownUntil > Date.now() || Date.now() - rxLastTapMs < BUZZER_CONSTRAINTS.REACTION_MIN_INTERVAL_MS
      ? 200
      : 1000;
    const id = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (rxCooldownUntil > 0 && now >= rxCooldownUntil) {
        setRxCooldownUntil(0);
        setRxTimestamps((prev) => prev.filter((t) => now - t < BUZZER_CONSTRAINTS.REACTION_WINDOW_MS));
      }
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [identity, rxCooldownUntil, rxLastTapMs]);

  const rxLimitReached = rxTotal >= BUZZER_CONSTRAINTS.REACTION_TOTAL_LIMIT;
  const rxCooldownRemainingMs = Math.max(0, rxCooldownUntil - nowTick);
  const rxOnCooldown = rxCooldownRemainingMs > 0;
  const rxOnOneSecPace = nowTick - rxLastTapMs < BUZZER_CONSTRAINTS.REACTION_MIN_INTERVAL_MS;
  const rxDisabled = rxLimitReached || rxOnCooldown || rxOnOneSecPace;
  const cooldownSecondsLeft = Math.ceil(rxCooldownRemainingMs / 1000);

  // Subscribe to room state first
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

    return () => {
      unsubRoom();
    };
  }, [roomId, validRoom]);

  // Only attach player/claim listeners AFTER room exists to avoid premature permission-denied termination
  const roomExists = room !== null;
  useEffect(() => {
    if (!validRoom || !roomExists) return;
    const unsubPlayers = subscribeRoomPlayers(roomId, setRoomJoins);
    const unsubClaims = subscribeRoomClaims(roomId, setClaims);

    return () => {
      unsubPlayers();
      unsubClaims();
    };
  }, [roomId, validRoom, roomExists]);

  // If this device has a saved identity on reload, ensure claim is still ours or re-claim if unlocked
  useEffect(() => {
    if (!validRoom || !room || !identity) return;
    const currentClaim = claims[identity.playerKey];
    if (currentClaim && currentClaim.active && currentClaim.sessionId !== deviceSessionId) {
      if (isClaimActivelyHeldByOther(currentClaim, deviceSessionId)) {
        setIdentity(null);
        saveIdentity(null, roomId);
        setSelectError(`${identity.playerName} is currently active on another device.`);
      }
    }
  }, [validRoom, room, identity, claims, deviceSessionId, roomId]);

  // Send periodic heartbeat while connected so active claims stay locked;
  // piggyback a live NTP-style server clock-offset ping on join (if due) and every 10 minutes
  // up to 10 pings before a 6-hour cooldown.
  useEffect(() => {
    if (!validRoom || !roomExists || !identity) return;

    let cancelled = false;
    let fastRetryTimer: number | null = null;

    const hydrated = loadPersistedPingState(roomId);
    clockSamplesRef.current = hydrated.samples;
    clockOffsetRef.current = hydrated.offsetMs;
    clockRttRef.current = hydrated.rttMs;
    clockSyncedRef.current = hydrated.synced;
    lastPingAtRef.current = hydrated.lastPingAt;

    const runClockPing = async (allowFastRetry: boolean) => {
      if (cancelled) return;
      const now = Date.now();
      const current = loadPersistedPingState(roomId);

      // Enforce 6-hour cooldown after 10 pings
      if (current.cooldownUntil > now || current.count >= BUZZER_CONSTRAINTS.SERVER_PING_MAX_COUNT) {
        return;
      }

      const nextCount = current.count + 1;
      const nextCooldownUntil =
        nextCount >= BUZZER_CONSTRAINTS.SERVER_PING_MAX_COUNT
          ? now + BUZZER_CONSTRAINTS.SERVER_PING_COOLDOWN_MS
          : 0;

      lastPingAtRef.current = now;
      lastHeartbeatWriteRef.current = now;

      // Record ping attempt immediately so rate/count limits hold even across quick reloads
      savePersistedPingState(roomId, {
        count: nextCount,
        cooldownUntil: nextCooldownUntil,
        lastPingAt: now,
        samples: clockSamplesRef.current,
        offsetMs: clockOffsetRef.current,
        rttMs: clockRttRef.current,
        synced: clockSyncedRef.current,
      });

      const sample = await measureServerClockOffset(
        roomId,
        identity.playerKey,
        identity.teamId,
        identity.playerName,
        deviceSessionId
      );
      if (cancelled || !sample) return;

      const { samples, best } = selectBestClockSample(clockSamplesRef.current, sample);
      clockSamplesRef.current = samples;
      clockOffsetRef.current = best.offsetMs;
      clockRttRef.current = best.rttMs;
      clockSyncedRef.current = true;

      savePersistedPingState(roomId, {
        count: nextCount,
        cooldownUntil: nextCooldownUntil,
        lastPingAt: now,
        samples,
        offsetMs: best.offsetMs,
        rttMs: best.rttMs,
        synced: true,
      });

      // If the very first ping hit a cold/slow connection and budget remains, do one quick warm follow-up.
      if (
        allowFastRetry &&
        sample.rttMs > BUZZER_CONSTRAINTS.SERVER_PING_GOOD_RTT_MS &&
        nextCount < BUZZER_CONSTRAINTS.SERVER_PING_MAX_COUNT
      ) {
        fastRetryTimer = window.setTimeout(() => {
          void runClockPing(false);
        }, BUZZER_CONSTRAINTS.SERVER_PING_FAST_RETRY_MS);
      }
    };

    const initNow = Date.now();
    const isInitialDue =
      !hydrated.synced || initNow - hydrated.lastPingAt >= BUZZER_CONSTRAINTS.SERVER_PING_INTERVAL_MS;
    const isInCooldown =
      hydrated.cooldownUntil > initNow || hydrated.count >= BUZZER_CONSTRAINTS.SERVER_PING_MAX_COUNT;

    if (isInitialDue && !isInCooldown) {
      void runClockPing(true);
    } else {
      // Still confirm active claim heartbeat immediately without consuming a ping slot
      lastHeartbeatWriteRef.current = initNow;
      void heartbeatPlayerClaim(
        roomId,
        identity.playerKey,
        identity.teamId,
        identity.playerName,
        deviceSessionId
      );
    }

    const heartbeatId = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      // Skip heartbeat if a ping already refreshed the claim within the last 10 seconds.
      if (Date.now() - lastHeartbeatWriteRef.current < BUZZER_CONSTRAINTS.CLAIM_HEARTBEAT_MS / 2) {
        return;
      }
      lastHeartbeatWriteRef.current = Date.now();
      void heartbeatPlayerClaim(
        roomId,
        identity.playerKey,
        identity.teamId,
        identity.playerName,
        deviceSessionId
      );
    }, BUZZER_CONSTRAINTS.CLAIM_HEARTBEAT_MS);

    const pingId = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      void runClockPing(false);
    }, BUZZER_CONSTRAINTS.SERVER_PING_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastPingAtRef.current >= BUZZER_CONSTRAINTS.SERVER_PING_INTERVAL_MS) {
        void runClockPing(false);
      }
    };

    const onDisconnect = () => {
      void releasePlayerSlot(roomId, identity.playerKey, identity.teamId, identity.playerName, deviceSessionId);
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onDisconnect);
    window.addEventListener('beforeunload', onDisconnect);

    return () => {
      cancelled = true;
      if (fastRetryTimer !== null) window.clearTimeout(fastRetryTimer);
      window.clearInterval(heartbeatId);
      window.clearInterval(pingId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onDisconnect);
      window.removeEventListener('beforeunload', onDisconnect);
    };
  }, [validRoom, roomExists, roomId, identity, deviceSessionId]);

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

  // Merge host-synced teams with any just-joined guest players (unique globally, capped at 50)
  const mergedTeams = useMemo(() => {
    const base = (room?.teams ?? []).slice(0, BUZZER_CONSTRAINTS.MAX_TEAMS).map((t) => ({
      ...t,
      players: [...t.players],
    }));

    const seenNames = new Set<string>();
    let totalCount = 0;
    for (const t of base) {
      t.players = t.players.filter((p) => {
        const lower = p.trim().toLowerCase();
        if (!lower || seenNames.has(lower) || totalCount >= BUZZER_CONSTRAINTS.MAX_PLAYERS) {
          return false;
        }
        seenNames.add(lower);
        totalCount++;
        return true;
      });
    }

    const byId = new Map(base.map((t) => [t.id, t]));
    for (const join of roomJoins) {
      if (totalCount >= BUZZER_CONSTRAINTS.MAX_PLAYERS) break;
      const target = byId.get(join.teamId);
      if (!target) continue;
      const cleanName = join.playerName.trim();
      const lower = cleanName.toLowerCase();
      if (!lower || seenNames.has(lower)) continue;
      seenNames.add(lower);
      target.players.push(cleanName);
      totalCount++;
    }
    return base;
  }, [room?.teams, roomJoins]);

  const totalPlayers = useMemo(
    () => mergedTeams.reduce((sum, t) => sum + t.players.length, 0),
    [mergedTeams]
  );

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

  const handleSelectExisting = async (teamId: string, playerName: string) => {
    const team = mergedTeams.find((t) => t.id === teamId);
    if (!team) return;
    const playerKey = toSafePlayerKey(team.id, playerName);
    setSelectError(null);
    setClaimingKey(playerKey);

    try {
      await claimPlayerSlot(roomId, playerKey, team.id, playerName, deviceSessionId);
      const next: SelectedGuestIdentity = {
        roomId,
        teamId: team.id,
        teamName: team.name,
        teamEmoji: team.emoji,
        playerName,
        playerKey,
      };
      setIdentity(next);
      saveIdentity(next, roomId);
      setAddingNew(false);
    } catch (err) {
      if (err instanceof Error && err.message === 'TAKEN') {
        setSelectError(`${playerName} is already selected on another device.`);
      } else {
        setSelectError('Could not select this player right now. Please try again.');
      }
    } finally {
      setClaimingKey(null);
    }
  };

  const handleCreateAndJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);

    if (totalPlayers >= BUZZER_CONSTRAINTS.MAX_PLAYERS) {
      setJoinError(`This game already has the maximum of ${BUZZER_CONSTRAINTS.MAX_PLAYERS} players.`);
      return;
    }

    const nameErr = validatePlayerName(newPlayerName);
    if (nameErr) {
      setJoinError(nameErr);
      return;
    }

    const trimmed = newPlayerName.trim();
    const targetTeam = mergedTeams.find((t) => t.id === selectedTeamId);
    if (!targetTeam) {
      setJoinError('Please select a team.');
      return;
    }

    // Check if this name already exists on the roster.
    // If it exists AND is actively held by another connected device -> block.
    // If it exists AND is unclaimed/disconnected -> allow reconnecting right into that player!
    const existingMatch = (() => {
      const lower = trimmed.toLowerCase();
      for (const t of mergedTeams) {
        for (const p of t.players) {
          if (p.trim().toLowerCase() === lower) {
            return { team: t, name: p };
          }
        }
      }
      return null;
    })();

    if (existingMatch) {
      const existingKey = toSafePlayerKey(existingMatch.team.id, existingMatch.name);
      if (isClaimActivelyHeldByOther(claims[existingKey], deviceSessionId)) {
        setJoinError(`${existingMatch.name} is currently active on another device.`);
        return;
      }

      setJoining(true);
      try {
        await claimPlayerSlot(roomId, existingKey, existingMatch.team.id, existingMatch.name, deviceSessionId);
        const next: SelectedGuestIdentity = {
          roomId,
          teamId: existingMatch.team.id,
          teamName: existingMatch.team.name,
          teamEmoji: existingMatch.team.emoji,
          playerName: existingMatch.name,
          playerKey: existingKey,
        };
        setIdentity(next);
        saveIdentity(next, roomId);
        setNewPlayerName('');
        setAddingNew(false);
      } catch (err) {
        if (err instanceof Error && err.message === 'TAKEN') {
          setJoinError(`${existingMatch.name} is currently active on another device.`);
        } else {
          setJoinError('Could not reclaim this name right now. Please try again.');
        }
      } finally {
        setJoining(false);
      }
      return;
    }

    if (totalPlayers >= BUZZER_CONSTRAINTS.MAX_PLAYERS) {
      setJoinError(`This game already has the maximum of ${BUZZER_CONSTRAINTS.MAX_PLAYERS} players.`);
      return;
    }

    setJoining(true);
    try {
      const playerKey = toSafePlayerKey(targetTeam.id, trimmed);
      await claimPlayerSlot(roomId, playerKey, targetTeam.id, trimmed, deviceSessionId);
      await joinRoomAsNewPlayer(roomId, targetTeam.id, trimmed);

      const next: SelectedGuestIdentity = {
        roomId,
        teamId: targetTeam.id,
        teamName: targetTeam.name,
        teamEmoji: targetTeam.emoji,
        playerName: trimmed,
        playerKey,
      };
      setIdentity(next);
      saveIdentity(next, roomId);
      setNewPlayerName('');
      setAddingNew(false);
    } catch (err) {
      if (err instanceof Error && err.message === 'TAKEN') {
        setJoinError('That player name is currently active on another device.');
      } else if (err instanceof Error && err.message) {
        setJoinError(err.message);
      } else {
        setJoinError('Could not join right now. Please try again.');
      }
    } finally {
      setJoining(false);
    }
  };

  const handleSwitchPlayer = async () => {
    const prev = identity;
    setIdentity(null);
    saveIdentity(null, roomId);
    setLocalPress(null);
    setRemoteBuzz(null);
    setSelectError(null);

    if (prev) {
      await releasePlayerSlot(
        roomId,
        prev.playerKey,
        prev.teamId,
        prev.playerName,
        deviceSessionId
      );
    }
  };

  const hasActiveClue = Boolean(room && room.activeTileKey && !room.awaitingWager);
  const pressedAtMs =
    localPress && localPress.tileEpoch === activeTileEpoch
      ? localPress.buzzedAtMs
      : remoteBuzz?.effectiveTimeMs ?? remoteBuzz?.buzzedAtMs ?? null;
  const isPressed = pressedAtMs !== null;
  const canBuzz = hasActiveClue && !isPressed && Boolean(identity);

  const handleBuzz = () => {
    if (!canBuzz || !room || !identity) return;
    const rawNowMs = Date.now();
    const clockSynced = clockSyncedRef.current;
    const adjustedMs = clockSynced ? Math.round(rawNowMs + clockOffsetRef.current) : rawNowMs;
    setLocalPress({ tileEpoch: room.activeTileEpoch, buzzedAtMs: adjustedMs });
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
      buzzedAtMs: adjustedMs,
      clockSynced,
      pingRttMs: clockRttRef.current,
    }).catch(() => {
      // Silently ignore network edge error; optimistic pressed state remains until next tile
    });
  };

  const handleSendReaction = (type: ReactionType, emoji: string) => {
    if (!identity || !roomExists || !room?.qrOpen || rxDisabled) return;

    const now = Date.now();
    const recent = rxTimestamps.filter((t) => now - t < BUZZER_CONSTRAINTS.REACTION_WINDOW_MS);
    const nextTimestamps = [...recent, now];
    const nextTotal = rxTotal + 1;
    let nextCooldownUntil = 0;

    if (nextTimestamps.length >= BUZZER_CONSTRAINTS.REACTION_BURST_LIMIT) {
      nextCooldownUntil = now + BUZZER_CONSTRAINTS.REACTION_COOLDOWN_MS;
    }

    setReactionPop((prev) => ({ ...prev, [type]: (prev[type] ?? 0) + 1 }));
    setRxTimestamps(nextTimestamps);
    setRxTotal(nextTotal);
    setRxLastTapMs(now);
    setRxCooldownUntil(nextCooldownUntil);
    setNowTick(now);

    try {
      window.localStorage.setItem(
        reactionStorageKey,
        JSON.stringify({
          timestamps: nextTimestamps,
          total: nextTotal,
          cooldownUntil: nextCooldownUntil,
          lastTapMs: now,
        })
      );
    } catch {
      // ignore
    }

    try {
      navigator.vibrate?.(15);
    } catch {
      // Vibration optional
    }

    sendReaction(roomId, {
      type,
      emoji,
      playerKey: identity.playerKey,
      playerName: identity.playerName,
    }).catch(() => {
      // Non-fatal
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

  const atPlayerLimit = totalPlayers >= BUZZER_CONSTRAINTS.MAX_PLAYERS;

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
            <p className="text-xs text-slate-400 mt-1 tabular-nums">
              {totalPlayers}/{BUZZER_CONSTRAINTS.MAX_PLAYERS} players
            </p>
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
                <div className="flex items-center justify-between">
                  <label htmlFor="guest-name-input" className="text-xs font-bold uppercase tracking-wider text-slate-300">
                    Your Name
                  </label>
                  <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                    {newPlayerName.length}/{BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN}
                  </span>
                </div>
                <input
                  id="guest-name-input"
                  type="text"
                  maxLength={BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN}
                  value={newPlayerName}
                  onChange={(e) => {
                    setNewPlayerName(e.target.value);
                    if (joinError) setJoinError(null);
                  }}
                  placeholder="Enter your name"
                  autoFocus
                  className="w-full bg-stage-950 border border-stage-600 rounded-xl px-4 py-3 text-base font-semibold text-white placeholder:text-slate-500 focus:outline-none focus:border-gold-400"
                />
                <p className="text-[11px] text-slate-400">
                  Letters, numbers, spaces, hyphens (-), apostrophes (&apos;), or periods (.).
                </p>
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
                disabled={joining || atPlayerLimit}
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
                disabled={atPlayerLimit}
                onClick={() => {
                  setSelectError(null);
                  setAddingNew(true);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl bg-gold-500 text-stage-950 text-base font-black hover:bg-gold-400 disabled:opacity-45 disabled:cursor-not-allowed transition-colors shadow-lg cursor-pointer"
              >
                <Plus className="w-5 h-5" />
                {atPlayerLimit ? 'Player Limit Reached (50 Max)' : 'Add New Player'}
              </button>

              {selectError && (
                <p className="text-xs font-semibold text-rose-300 bg-rose-950/60 border border-rose-500/40 rounded-xl px-4 py-2.5 text-center">
                  {selectError}
                </p>
              )}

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
                        disabled={atPlayerLimit}
                        onClick={() => {
                          setSelectedTeamId(team.id);
                          setSelectError(null);
                          setAddingNew(true);
                        }}
                        className="w-full py-2.5 px-3 rounded-xl bg-stage-900 border border-dashed border-stage-600 text-xs font-semibold text-slate-300 hover:border-gold-400 hover:text-gold-400 disabled:opacity-40 transition-colors cursor-pointer"
                      >
                        {atPlayerLimit
                          ? 'No players on this team'
                          : `No players yet — tap to join ${team.name}`}
                      </button>
                    ) : (
                      <div className="grid grid-cols-1 gap-2">
                        {team.players.map((playerName, idx) => {
                          const pKey = toSafePlayerKey(team.id, playerName);
                          const claim = claims[pKey];
                          const isTakenByOther = isClaimActivelyHeldByOther(claim, deviceSessionId, nowTick);
                          const isBusy = claimingKey === pKey;

                          return (
                            <button
                              key={`${team.id}-p-${idx}-${playerName}`}
                              type="button"
                              disabled={isTakenByOther || Boolean(claimingKey)}
                              onClick={() => handleSelectExisting(team.id, playerName)}
                              className={`w-full flex items-center justify-between px-4 py-3 rounded-xl border text-left text-base font-semibold transition-colors ${
                                isTakenByOther
                                  ? 'bg-stage-900/50 border-stage-800 text-slate-500 cursor-not-allowed'
                                  : 'bg-stage-900 border-stage-700 text-white hover:bg-blue-700/40 hover:border-gold-400 cursor-pointer'
                              }`}
                            >
                              <span className="truncate">{playerName}</span>
                              {isTakenByOther ? (
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 uppercase tracking-wider shrink-0 ml-2">
                                  <Lock className="w-3.5 h-3.5" />
                                  In Use
                                </span>
                              ) : (
                                <span className="text-xs font-bold text-gold-400 uppercase tracking-wider shrink-0 ml-2">
                                  {isBusy ? '...' : 'Select'}
                                </span>
                              )}
                            </button>
                          );
                        })}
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

      {/* Fixed-Height Slot: shows emoji reactions ONLY while Host has enlarged QR popup open */}
      <section className="h-14 shrink-0 px-3 flex items-center justify-between gap-2 bg-stage-900/75 border-t border-stage-700/60">
        {room.qrOpen ? (
          <>
            <div className="flex items-center justify-center gap-2 flex-1">
              {REACTION_OPTIONS.map((opt) => (
                <button
                  key={opt.type}
                  type="button"
                  disabled={rxDisabled}
                  onClick={() => handleSendReaction(opt.type, opt.emoji)}
                  aria-label={`Send ${opt.label} reaction`}
                  className={`touch-manipulation h-10 w-12 rounded-xl border flex items-center justify-center text-2xl transition-colors ${
                    rxDisabled
                      ? 'bg-stage-900/50 border-stage-800 opacity-40 cursor-not-allowed'
                      : 'bg-stage-850 border-stage-600 hover:border-gold-400 active:bg-stage-700 cursor-pointer'
                  }`}
                >
                  <span
                    key={`${opt.type}-${reactionPop[opt.type] ?? 0}`}
                    className={reactionPop[opt.type] ? 'inline-block animate-reaction-pop' : 'inline-block'}
                    aria-hidden="true"
                  >
                    {opt.emoji}
                  </span>
                </button>
              ))}
            </div>
            <div className="w-20 shrink-0 text-right font-mono text-[11px] font-bold tabular-nums">
              {rxLimitReached ? (
                <span className="text-slate-500">Limit 100</span>
              ) : rxOnCooldown ? (
                <span className="text-amber-300">Wait {cooldownSecondsLeft}s</span>
              ) : (
                <span className="text-slate-400">
                  {BUZZER_CONSTRAINTS.REACTION_TOTAL_LIMIT - rxTotal} left
                </span>
              )}
            </div>
          </>
        ) : (
          <div className="flex-1 text-center text-[11px] font-medium text-slate-500 select-none">
            &nbsp;
          </div>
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
