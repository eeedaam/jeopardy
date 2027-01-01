import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BUZZER_CONSTRAINTS,
  GAME_CONSTRAINTS,
  type BuzzEntry,
  type BuzzerRoomState,
  type BuzzerRoomTeam,
  type PlayerClaim,
  type ReactionType,
  type RoomPlayerJoin,
  type RoomReaction,
  type Team,
} from '../types/game';
import { db, handleFirestoreError, OperationType } from './firebase';

const ROOM_SESSION_PREFIX = 'jeopardy_buzzer_room_';
const GUEST_DEVICE_KEY = 'jeopardy_buzzer_device_id';
const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function getOrCreateGuestSessionId(): string {
  try {
    const existing = window.localStorage.getItem(GUEST_DEVICE_KEY);
    if (existing && existing.length >= 8 && existing.length <= 64) {
      return existing;
    }
    const created = `dev_${generateRoomId(16)}`;
    window.localStorage.setItem(GUEST_DEVICE_KEY, created);
    return created;
  } catch {
    return `dev_${generateRoomId(16)}`;
  }
}

export function validatePlayerName(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return 'Please enter a player name.';
  if (trimmed.length > BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN) {
    return `Player name must be ${BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN} characters or fewer.`;
  }
  if (!BUZZER_CONSTRAINTS.PLAYER_NAME_REGEX.test(trimmed)) {
    return "Use only letters, numbers, spaces, hyphens (-), apostrophes ('), or periods (.).";
  }
  return null;
}

export function sanitizePlayerName(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9 '\-.]/g, '')
    .trim()
    .slice(0, BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN);
}

export function generateRoomId(length = 10): string {
  const bytes = new Uint8Array(length);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ALPHABET[bytes[i] % ALPHABET.length];
  }
  return out;
}

export function getOrCreateSessionRoomId(scopeKey: string): string {
  const storageKey = `${ROOM_SESSION_PREFIX}${scopeKey}`;
  try {
    const existing = window.sessionStorage.getItem(storageKey);
    if (
      existing &&
      existing.length >= BUZZER_CONSTRAINTS.MIN_ROOM_ID_LEN &&
      existing.length <= BUZZER_CONSTRAINTS.MAX_ROOM_ID_LEN &&
      GAME_CONSTRAINTS.VALID_ID_REGEX.test(existing)
    ) {
      return existing;
    }
    const created = generateRoomId(10);
    window.sessionStorage.setItem(storageKey, created);
    return created;
  } catch {
    return generateRoomId(10);
  }
}

export function clearSessionRoomId(scopeKey: string): void {
  try {
    window.sessionStorage.removeItem(`${ROOM_SESSION_PREFIX}${scopeKey}`);
  } catch {
    // ignore storage errors
  }
}

export function buildBuzzerUrl(roomId: string): string {
  return `${window.location.origin}/buzzer/${roomId}`;
}

export function isValidRoomId(roomId: string | null | undefined): roomId is string {
  return Boolean(
    roomId &&
      roomId.length >= BUZZER_CONSTRAINTS.MIN_ROOM_ID_LEN &&
      roomId.length <= BUZZER_CONSTRAINTS.MAX_ROOM_ID_LEN &&
      GAME_CONSTRAINTS.VALID_ID_REGEX.test(roomId)
  );
}

export async function fetchExistingRoomState(
  roomId: string
): Promise<{ activeTileEpoch: number; hostId: string; expiresAtMs: number } | null> {
  try {
    const snap = await getDoc(doc(db, 'rooms', roomId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      activeTileEpoch: typeof d.activeTileEpoch === 'number' ? d.activeTileEpoch : 0,
      hostId: typeof d.hostId === 'string' ? d.hostId : '',
      expiresAtMs: typeof d.expiresAtMs === 'number' ? d.expiresAtMs : 0,
    };
  } catch {
    return null;
  }
}

export function isClaimActivelyHeldByOther(
  claim: PlayerClaim | undefined,
  mySessionId: string,
  nowMs: number = Date.now()
): boolean {
  if (!claim || !claim.active || claim.sessionId === mySessionId) return false;
  const lastMs = claim.updatedAtMs ?? claim.lastSeenMs ?? 0;
  return lastMs > 0 && nowMs - lastMs < BUZZER_CONSTRAINTS.CLAIM_STALE_MS;
}

export function isClaimCurrentlyActive(
  claim: PlayerClaim | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!claim || !claim.active) return false;
  const lastMs = claim.updatedAtMs ?? claim.lastSeenMs ?? 0;
  return lastMs > 0 && nowMs - lastMs < BUZZER_CONSTRAINTS.CLAIM_STALE_MS;
}

export interface ClockSyncSample {
  offsetMs: number;
  rttMs: number;
  takenAtMs: number;
}

/**
 * Selects the best NTP-style clock offset from recent samples (lowest RTT = tightest error bound).
 * Resets the window if the newest reading shifts noticeably, ensuring we re-adjust to real clock drift.
 */
export function selectBestClockSample(
  previous: ClockSyncSample[],
  next: ClockSyncSample
): { samples: ClockSyncSample[]; best: ClockSyncSample } {
  const cutoff = next.takenAtMs - BUZZER_CONSTRAINTS.SERVER_PING_SAMPLE_MAX_AGE_MS;
  const fresh = previous.filter((s) => s.takenAtMs >= cutoff);
  const prevBest =
    fresh.length > 0
      ? fresh.reduce((a, b) => (a.rttMs <= b.rttMs ? a : b))
      : null;

  if (
    prevBest &&
    Math.abs(next.offsetMs - prevBest.offsetMs) >
      Math.max(next.rttMs, prevBest.rttMs, BUZZER_CONSTRAINTS.SERVER_PING_DRIFT_RESET_MS)
  ) {
    return { samples: [next], best: next };
  }

  const combined = [...fresh, next].slice(-BUZZER_CONSTRAINTS.SERVER_PING_MAX_SAMPLES);
  const best = combined.reduce((a, b) => (a.rttMs <= b.rttMs ? a : b));
  return { samples: combined, best };
}

/**
 * Computes the fair timestamp used to order and display a buzz.
 * When clock-synced, trusts the client's server-adjusted tap time clamped safely against
 * Firestore's authoritative receipt time so slow Wi-Fi/LTE isn't penalized and clocks can't be spoofed.
 */
export function computeEffectiveBuzzTime(
  buzzedAtMs: number,
  serverTimeMs: number | null,
  clockSynced: boolean
): number {
  if (serverTimeMs === null) return buzzedAtMs;
  if (!clockSynced) return serverTimeMs;
  const minAllowed = serverTimeMs - BUZZER_CONSTRAINTS.MAX_BUZZ_LAG_ADJUST_MS;
  const maxAllowed = serverTimeMs + BUZZER_CONSTRAINTS.MAX_BUZZ_FUTURE_SKEW_MS;
  return Math.min(Math.max(buzzedAtMs, minAllowed), maxAllowed);
}

/** Formats exact hour:minute:second.millisecond in the local timezone. */
export function formatBuzzTime(epochMs: number): string {
  const d = new Date(epochMs);
  let hours = d.getHours();
  const suffix = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  const mins = String(d.getMinutes()).padStart(2, '0');
  const secs = String(d.getSeconds()).padStart(2, '0');
  const ms = String(d.getMilliseconds()).padStart(3, '0');
  return `${hours}:${mins}:${secs}.${ms} ${suffix}`;
}

/** Formats runner-up lag from the fastest buzzer in negative seconds (e.g. "-0.342s"). */
export function formatBuzzLag(deltaMs: number): string {
  const safeMs = Math.max(0, Math.round(deltaMs));
  if (safeMs < 1000) {
    return `-${(safeMs / 1000).toFixed(3)}s`;
  }
  if (safeMs < 60000) {
    return `-${(safeMs / 1000).toFixed(3)}s`;
  }
  const mins = Math.floor(safeMs / 60000);
  const rem = ((safeMs % 60000) / 1000).toFixed(2);
  return `-${mins}m ${rem}s`;
}

/** Produces a safe Firestore document-key fragment representing a unique player. */
export function toSafePlayerKey(teamId: string, playerName: string): string {
  const raw = `${teamId}_${playerName.trim().toLowerCase()}`;
  const sanitized = raw.replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/_+/g, '_').slice(0, 80);
  const trimmed = sanitized.replace(/^_+|_+$/g, '');
  if (trimmed.length >= 2) return trimmed;
  // Fallback hash for non-ASCII player names
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 31 + raw.charCodeAt(i)) | 0;
  }
  return `p_${Math.abs(hash).toString(36)}`;
}

function sanitizeRoomTeams(teams: Team[]): BuzzerRoomTeam[] {
  let remainingPlayers: number = BUZZER_CONSTRAINTS.MAX_PLAYERS;
  return teams.slice(0, BUZZER_CONSTRAINTS.MAX_TEAMS).map((team) => {
    const allowedPlayers: string[] = [];
    for (const raw of team.players) {
      if (remainingPlayers <= 0) break;
      const clean = sanitizePlayerName(raw);
      if (clean) {
        allowedPlayers.push(clean);
        remainingPlayers--;
      }
    }
    return {
      id: (team.id || 'team').slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_ID_LEN),
      name: (team.name.trim() || 'Team').slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_NAME_LEN),
      emoji: (team.emoji || '🎯').slice(0, BUZZER_CONSTRAINTS.MAX_EMOJI_LEN),
      players: allowedPlayers,
    };
  });
}

export interface HostRoomSyncPayload {
  hostId: string;
  title: string;
  activeTileKey: string;
  activeTileEpoch: number;
  activeCategory: string;
  activeQuestion: string;
  activePoints: number;
  isDailyDouble: boolean;
  awaitingWager: boolean;
  answerRevealed: boolean;
  qrOpen: boolean;
  teams: Team[];
}

export async function syncHostBuzzerRoom(
  roomId: string,
  payload: HostRoomSyncPayload
): Promise<void> {
  const path = `rooms/${roomId}`;
  const safePayload = {
    hostId: (payload.hostId || '').slice(0, GAME_CONSTRAINTS.MAX_ID_LEN),
    title: (payload.title || 'Jeopardy').slice(0, GAME_CONSTRAINTS.MAX_TITLE_LEN),
    activeTileKey: (payload.activeTileKey || '').slice(0, BUZZER_CONSTRAINTS.MAX_TILE_KEY_LEN),
    activeTileEpoch: Math.max(
      0,
      Math.min(BUZZER_CONSTRAINTS.MAX_EPOCH, Math.floor(payload.activeTileEpoch))
    ),
    activeCategory: (payload.activeCategory || '').slice(0, GAME_CONSTRAINTS.MAX_CAT_LEN),
    activeQuestion: (payload.activeQuestion || '').slice(0, GAME_CONSTRAINTS.MAX_TEXT_LEN),
    activePoints: Math.max(0, Math.min(GAME_CONSTRAINTS.MAX_PTS, Math.round(payload.activePoints))),
    isDailyDouble: Boolean(payload.isDailyDouble),
    awaitingWager: Boolean(payload.awaitingWager),
    answerRevealed: Boolean(payload.answerRevealed),
    qrOpen: Boolean(payload.qrOpen),
    expiresAtMs: Date.now() + BUZZER_CONSTRAINTS.ROOM_TTL_MS,
    teams: sanitizeRoomTeams(payload.teams),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'rooms', roomId), safePayload);
  } catch (error) {
    console.warn('Could not sync buzzer room:', error);
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeBuzzerRoom(
  roomId: string,
  onData: (room: BuzzerRoomState | null) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `rooms/${roomId}`;
  return onSnapshot(
    doc(db, 'rooms', roomId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const d = snap.data();
      onData({
        hostId: typeof d.hostId === 'string' ? d.hostId : '',
        title: typeof d.title === 'string' ? d.title : 'Jeopardy',
        activeTileKey: typeof d.activeTileKey === 'string' ? d.activeTileKey : '',
        activeTileEpoch: typeof d.activeTileEpoch === 'number' ? d.activeTileEpoch : 0,
        activeCategory: typeof d.activeCategory === 'string' ? d.activeCategory : '',
        activeQuestion: typeof d.activeQuestion === 'string' ? d.activeQuestion : '',
        activePoints: typeof d.activePoints === 'number' ? d.activePoints : 0,
        isDailyDouble: Boolean(d.isDailyDouble),
        awaitingWager: Boolean(d.awaitingWager),
        answerRevealed: Boolean(d.answerRevealed),
        qrOpen: Boolean(d.qrOpen),
        expiresAtMs: typeof d.expiresAtMs === 'number' ? d.expiresAtMs : 0,
        teams: Array.isArray(d.teams) ? (d.teams as BuzzerRoomTeam[]) : [],
      });
    },
    (error) => {
      console.warn('Room listener error:', path, error);
      onError?.(error);
    }
  );
}

export function subscribeRoomPlayers(
  roomId: string,
  onPlayers: (players: RoomPlayerJoin[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `rooms/${roomId}/players`;
  const q = query(collection(db, 'rooms', roomId, 'players'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const list: RoomPlayerJoin[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        return {
          id: docSnap.id,
          teamId: typeof d.teamId === 'string' ? d.teamId : '',
          playerName: typeof d.playerName === 'string' ? d.playerName : '',
        };
      });
      onPlayers(list);
    },
    (error) => {
      console.warn('Room players listener error:', path, error);
      onError?.(error);
    }
  );
}

export function subscribeTileBuzzes(
  roomId: string,
  tileEpoch: number,
  onBuzzes: (buzzes: BuzzEntry[]) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `rooms/${roomId}/buzzes`;
  const q = query(
    collection(db, 'rooms', roomId, 'buzzes'),
    where('tileEpoch', '==', tileEpoch),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: BuzzEntry[] = snap.docs.map((docSnap) => {
        const d = docSnap.data();
        const createdAt = d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : null;
        const buzzedAtMs = typeof d.buzzedAtMs === 'number' ? d.buzzedAtMs : Date.now();
        const clockSynced = d.clockSynced === true;
        const pingRttMs =
          typeof d.pingRttMs === 'number' && Number.isFinite(d.pingRttMs)
            ? Math.max(0, Math.min(BUZZER_CONSTRAINTS.MAX_PING_RTT_MS, Math.round(d.pingRttMs)))
            : null;
        return {
          id: docSnap.id,
          tileEpoch: typeof d.tileEpoch === 'number' ? d.tileEpoch : tileEpoch,
          playerKey: typeof d.playerKey === 'string' ? d.playerKey : docSnap.id,
          playerName: typeof d.playerName === 'string' ? d.playerName : 'Player',
          teamId: typeof d.teamId === 'string' ? d.teamId : '',
          teamName: typeof d.teamName === 'string' ? d.teamName : 'Team',
          teamEmoji: typeof d.teamEmoji === 'string' ? d.teamEmoji : '🎯',
          buzzedAtMs,
          serverTimeMs: createdAt,
          effectiveTimeMs: computeEffectiveBuzzTime(buzzedAtMs, createdAt, clockSynced),
          clockSynced,
          pingRttMs,
        };
      });
      // Sort primarily by fair server-adjusted effective timestamp (eliminates both phone clock skew
      // and unequal Wi-Fi/cellular latency while bounding clock spoofing against server receipt time).
      items.sort((a, b) => {
        if (a.effectiveTimeMs !== b.effectiveTimeMs) {
          return a.effectiveTimeMs - b.effectiveTimeMs;
        }
        const sa = a.serverTimeMs ?? a.buzzedAtMs;
        const sb = b.serverTimeMs ?? b.buzzedAtMs;
        if (sa !== sb) return sa - sb;
        return a.buzzedAtMs - b.buzzedAtMs;
      });
      onBuzzes(items);
    },
    (error) => {
      console.warn('Buzzes listener error:', path, error);
      onError?.(error);
    }
  );
}

export function subscribeRoomClaims(
  roomId: string,
  onClaims: (claims: Record<string, PlayerClaim>) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `rooms/${roomId}/claims`;
  const q = query(collection(db, 'rooms', roomId, 'claims'), limit(100));
  return onSnapshot(
    q,
    (snap) => {
      const map: Record<string, PlayerClaim> = {};
      for (const docSnap of snap.docs) {
        const d = docSnap.data();
        const updatedAtMs = d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : null;
        map[docSnap.id] = {
          playerKey: docSnap.id,
          active: Boolean(d.active),
          sessionId: typeof d.sessionId === 'string' ? d.sessionId : '',
          playerName: typeof d.playerName === 'string' ? d.playerName : '',
          teamId: typeof d.teamId === 'string' ? d.teamId : '',
          lastSeenMs: typeof d.lastSeenMs === 'number' ? d.lastSeenMs : updatedAtMs ?? 0,
          updatedAtMs,
        };
      }
      onClaims(map);
    },
    (error) => {
      console.warn('Room claims listener error:', path, error);
      onError?.(error);
    }
  );
}

/**
 * Atomically claims a player slot for this device so two guests cannot actively hold the same player.
 * Automatically allows taking over a slot if the previous device disconnected (stale > 45s).
 * Throws Error('TAKEN') if another active device currently holds this player.
 */
export async function claimPlayerSlot(
  roomId: string,
  playerKey: string,
  teamId: string,
  playerName: string,
  sessionId: string
): Promise<void> {
  const safeName = sanitizePlayerName(playerName);
  const safeTeamId = teamId.slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_ID_LEN);
  const safeKey = playerKey.slice(0, GAME_CONSTRAINTS.MAX_ID_LEN);
  const claimRef = doc(db, 'rooms', roomId, 'claims', safeKey);
  const nowMs = Date.now();

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(claimRef);
    if (snap.exists()) {
      const data = snap.data();
      const updatedMs = data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : 0;
      const isStale = updatedMs > 0 && nowMs - updatedMs > BUZZER_CONSTRAINTS.CLAIM_STALE_MS;
      if (data.active === true && data.sessionId !== sessionId && !isStale) {
        throw new Error('TAKEN');
      }
    }
    tx.set(claimRef, {
      active: true,
      sessionId: sessionId.slice(0, 64),
      playerName: safeName,
      teamId: safeTeamId,
      lastSeenMs: nowMs,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function heartbeatPlayerClaim(
  roomId: string,
  playerKey: string,
  teamId: string,
  playerName: string,
  sessionId: string
): Promise<void> {
  const safeName = sanitizePlayerName(playerName);
  const safeTeamId = teamId.slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_ID_LEN);
  const safeKey = playerKey.slice(0, GAME_CONSTRAINTS.MAX_ID_LEN);
  const claimRef = doc(db, 'rooms', roomId, 'claims', safeKey);
  try {
    await updateDoc(claimRef, {
      active: true,
      sessionId: sessionId.slice(0, 64),
      playerName: safeName || 'Player',
      teamId: safeTeamId,
      lastSeenMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore transient errors or released claims
  }
}

/**
 * Piggybacks an NTP-style clock-offset ping onto the player's claim heartbeat write:
 * writes serverTimestamp(), measures monotonic write RTT, then reads the committed server
 * timestamp from the server (bypassing cache) to calculate offset = serverMs - (t0 + rtt/2).
 */
export async function measureServerClockOffset(
  roomId: string,
  playerKey: string,
  teamId: string,
  playerName: string,
  sessionId: string
): Promise<ClockSyncSample | null> {
  const safeName = sanitizePlayerName(playerName);
  const safeTeamId = teamId.slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_ID_LEN);
  const safeKey = playerKey.slice(0, GAME_CONSTRAINTS.MAX_ID_LEN);
  const claimRef = doc(db, 'rooms', roomId, 'claims', safeKey);

  try {
    const t0Wall = Date.now();
    const t0Perf = typeof performance !== 'undefined' ? performance.now() : t0Wall;

    await updateDoc(claimRef, {
      active: true,
      sessionId: sessionId.slice(0, 64),
      playerName: safeName || 'Player',
      teamId: safeTeamId,
      lastSeenMs: t0Wall,
      updatedAt: serverTimestamp(),
    });

    const t1Perf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const rttMs = Math.max(0, Math.round(t1Perf - t0Perf));
    if (rttMs > BUZZER_CONSTRAINTS.MAX_PING_RTT_MS) return null;

    const snap = await getDocFromServer(claimRef);
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!(data.updatedAt instanceof Timestamp)) return null;

    const serverMs = data.updatedAt.toMillis();
    const midpointWallMs = t0Wall + rttMs / 2;
    const offsetMs = Math.round(serverMs - midpointWallMs);

    return {
      offsetMs,
      rttMs,
      takenAtMs: Date.now(),
    };
  } catch {
    return null;
  }
}

export async function releasePlayerSlot(
  roomId: string,
  playerKey: string,
  teamId: string,
  playerName: string,
  sessionId: string
): Promise<void> {
  const safeName = sanitizePlayerName(playerName);
  const safeTeamId = teamId.slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_ID_LEN);
  const safeKey = playerKey.slice(0, GAME_CONSTRAINTS.MAX_ID_LEN);
  const claimRef = doc(db, 'rooms', roomId, 'claims', safeKey);
  try {
    await updateDoc(claimRef, {
      active: false,
      sessionId: sessionId.slice(0, 64),
      playerName: safeName || 'Player',
      teamId: safeTeamId,
      lastSeenMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if already released or missing
  }
}

export async function hostReleasePlayerClaim(
  roomId: string,
  claim: PlayerClaim
): Promise<void> {
  const safeKey = claim.playerKey.slice(0, GAME_CONSTRAINTS.MAX_ID_LEN);
  const claimRef = doc(db, 'rooms', roomId, 'claims', safeKey);
  try {
    await updateDoc(claimRef, {
      active: false,
      sessionId: claim.sessionId.slice(0, 64) || 'host_release',
      playerName: sanitizePlayerName(claim.playerName) || 'Player',
      teamId: (claim.teamId || 'team').slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_ID_LEN),
      lastSeenMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if already released or missing
  }
}

export async function joinRoomAsNewPlayer(
  roomId: string,
  teamId: string,
  playerName: string
): Promise<string> {
  const validationErr = validatePlayerName(playerName);
  if (validationErr) {
    throw new Error(validationErr);
  }
  const safeName = playerName.trim();
  const safeTeamId = teamId.slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_ID_LEN);
  if (!safeTeamId) {
    throw new Error('Please choose a team.');
  }
  const playerId = `${Date.now().toString(36)}_${generateRoomId(6)}`;
  const path = `rooms/${roomId}/players/${playerId}`;
  try {
    await setDoc(doc(db, 'rooms', roomId, 'players', playerId), {
      teamId: safeTeamId,
      playerName: safeName,
      createdAt: serverTimestamp(),
    });
    return playerId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface SubmitBuzzInput {
  tileEpoch: number;
  playerKey: string;
  playerName: string;
  teamId: string;
  teamName: string;
  teamEmoji: string;
  buzzedAtMs: number;
  clockSynced: boolean;
  pingRttMs: number | null;
}

export async function submitBuzz(roomId: string, input: SubmitBuzzInput): Promise<void> {
  const epochInt = Math.max(0, Math.min(BUZZER_CONSTRAINTS.MAX_EPOCH, Math.floor(input.tileEpoch)));
  const playerKey = input.playerKey.slice(0, GAME_CONSTRAINTS.MAX_ID_LEN);
  const buzzId = `${epochInt}_${playerKey}`;
  const path = `rooms/${roomId}/buzzes/${buzzId}`;
  const safeName = sanitizePlayerName(input.playerName) || 'Player';
  const payload: Record<string, unknown> = {
    tileEpoch: epochInt,
    playerKey,
    playerName: safeName,
    teamId: input.teamId.slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_ID_LEN) || 'team',
    teamName: input.teamName.trim().slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_NAME_LEN) || 'Team',
    teamEmoji: input.teamEmoji.slice(0, BUZZER_CONSTRAINTS.MAX_EMOJI_LEN) || '🎯',
    buzzedAtMs: Math.round(input.buzzedAtMs),
    clockSynced: Boolean(input.clockSynced),
    createdAt: serverTimestamp(),
  };
  if (input.pingRttMs !== null && Number.isFinite(input.pingRttMs)) {
    payload.pingRttMs = Math.max(
      0,
      Math.min(BUZZER_CONSTRAINTS.MAX_PING_RTT_MS, Math.round(input.pingRttMs))
    );
  }

  try {
    await setDoc(doc(db, 'rooms', roomId, 'buzzes', buzzId), payload);
  } catch (error) {
    // Duplicate buzz on same tile is rejected cleanly by security rules — ignore gracefully.
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('already exists') || msg.toLowerCase().includes('permission')) {
      return;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export interface SendReactionInput {
  type: ReactionType;
  emoji: string;
  playerKey: string;
  playerName: string;
}

export async function sendReaction(roomId: string, input: SendReactionInput): Promise<void> {
  const reactionId = `${Date.now().toString(36)}_${generateRoomId(6)}`;
  const path = `rooms/${roomId}/reactions/${reactionId}`;
  const safeName = sanitizePlayerName(input.playerName) || 'Player';
  try {
    await setDoc(doc(db, 'rooms', roomId, 'reactions', reactionId), {
      type: input.type,
      emoji: input.emoji,
      playerKey: input.playerKey.slice(0, GAME_CONSTRAINTS.MAX_ID_LEN),
      playerName: safeName,
      clientMs: Date.now(),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    console.warn('Could not send reaction:', path, error);
  }
}

export function subscribeRoomReactions(
  roomId: string,
  onReaction: (reaction: RoomReaction) => void,
  onError?: (err: unknown) => void
): () => void {
  const path = `rooms/${roomId}/reactions`;
  const q = query(
    collection(db, 'rooms', roomId, 'reactions'),
    orderBy('createdAt', 'desc'),
    limit(25)
  );
  let initialized = false;
  const seenIds = new Set<string>();

  return onSnapshot(
    q,
    (snap) => {
      if (!initialized) {
        snap.docs.forEach((d) => seenIds.add(d.id));
        initialized = true;
        return;
      }

      for (const change of snap.docChanges()) {
        if (change.type !== 'added') continue;
        if (seenIds.has(change.doc.id)) continue;
        seenIds.add(change.doc.id);
        const d = change.doc.data();
        const type = d.type as ReactionType;
        if (!['thumbs_up', 'heart', 'laugh', 'cry'].includes(type)) continue;
        onReaction({
          id: change.doc.id,
          type,
          emoji: typeof d.emoji === 'string' ? d.emoji : '👍',
          playerKey: typeof d.playerKey === 'string' ? d.playerKey : '',
          playerName: typeof d.playerName === 'string' ? d.playerName : 'Player',
          clientMs: typeof d.clientMs === 'number' ? d.clientMs : Date.now(),
          leftPercent: 10 + Math.random() * 80,
          driftPx: Math.round((Math.random() - 0.5) * 90),
        });
      }
    },
    (error) => {
      console.warn('Room reactions listener error:', path, error);
      onError?.(error);
    }
  );
}

async function deleteSubcollectionDocs(roomId: string, subName: string): Promise<void> {
  try {
    let hasMore = true;
    while (hasMore) {
      const snap = await getDocs(query(collection(db, 'rooms', roomId, subName), limit(250)));
      if (snap.empty) {
        hasMore = false;
        break;
      }
      const batch = writeBatch(db);
      snap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
      await batch.commit();
      hasMore = snap.size >= 250;
    }
  } catch {
    // Non-fatal cleanup error
  }
}

/** Deletes temporary buzzes and reactions (e.g. when resetting a board or starting a fresh round). */
export async function cleanupRoomTransientData(roomId: string): Promise<void> {
  await Promise.all([
    deleteSubcollectionDocs(roomId, 'buzzes'),
    deleteSubcollectionDocs(roomId, 'reactions'),
  ]);
}

/** Deletes all temporary room subcollections and optionally the room doc itself (for >24h cleanup). */
export async function cleanupFullRoomData(roomId: string, deleteRoomDoc = false): Promise<void> {
  await Promise.all([
    deleteSubcollectionDocs(roomId, 'players'),
    deleteSubcollectionDocs(roomId, 'claims'),
    deleteSubcollectionDocs(roomId, 'buzzes'),
    deleteSubcollectionDocs(roomId, 'reactions'),
  ]);
  if (deleteRoomDoc) {
    try {
      await deleteDoc(doc(db, 'rooms', roomId));
    } catch {
      // Non-fatal
    }
  }
}
