import {
  collection,
  doc,
  getDoc,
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
): Promise<{ activeTileEpoch: number; hostId: string } | null> {
  try {
    const snap = await getDoc(doc(db, 'rooms', roomId));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      activeTileEpoch: typeof d.activeTileEpoch === 'number' ? d.activeTileEpoch : 0,
      hostId: typeof d.hostId === 'string' ? d.hostId : '',
    };
  } catch {
    return null;
  }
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
        return {
          id: docSnap.id,
          tileEpoch: typeof d.tileEpoch === 'number' ? d.tileEpoch : tileEpoch,
          playerKey: typeof d.playerKey === 'string' ? d.playerKey : docSnap.id,
          playerName: typeof d.playerName === 'string' ? d.playerName : 'Player',
          teamId: typeof d.teamId === 'string' ? d.teamId : '',
          teamName: typeof d.teamName === 'string' ? d.teamName : 'Team',
          teamEmoji: typeof d.teamEmoji === 'string' ? d.teamEmoji : '🎯',
          buzzedAtMs: typeof d.buzzedAtMs === 'number' ? d.buzzedAtMs : Date.now(),
          serverTimeMs: createdAt,
        };
      });
      // Sort primarily by authoritative server timestamp to eliminate phone clock skew;
      // fall back to client press timestamp while a pending local write confirms.
      items.sort((a, b) => {
        const ta = a.serverTimeMs ?? a.buzzedAtMs;
        const tb = b.serverTimeMs ?? b.buzzedAtMs;
        if (ta !== tb) return ta - tb;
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
        map[docSnap.id] = {
          playerKey: docSnap.id,
          active: Boolean(d.active),
          sessionId: typeof d.sessionId === 'string' ? d.sessionId : '',
          playerName: typeof d.playerName === 'string' ? d.playerName : '',
          teamId: typeof d.teamId === 'string' ? d.teamId : '',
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
 * Atomically claims a player slot for this device so two guests cannot select the same player.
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

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(claimRef);
    if (snap.exists()) {
      const data = snap.data();
      if (data.active === true && data.sessionId !== sessionId) {
        throw new Error('TAKEN');
      }
    }
    tx.set(claimRef, {
      active: true,
      sessionId: sessionId.slice(0, 64),
      playerName: safeName,
      teamId: safeTeamId,
      updatedAt: serverTimestamp(),
    });
  });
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
}

export async function submitBuzz(roomId: string, input: SubmitBuzzInput): Promise<void> {
  const epochInt = Math.max(0, Math.min(BUZZER_CONSTRAINTS.MAX_EPOCH, Math.floor(input.tileEpoch)));
  const playerKey = input.playerKey.slice(0, GAME_CONSTRAINTS.MAX_ID_LEN);
  const buzzId = `${epochInt}_${playerKey}`;
  const path = `rooms/${roomId}/buzzes/${buzzId}`;
  const safeName = sanitizePlayerName(input.playerName) || 'Player';

  try {
    await setDoc(doc(db, 'rooms', roomId, 'buzzes', buzzId), {
      tileEpoch: epochInt,
      playerKey,
      playerName: safeName,
      teamId: input.teamId.slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_ID_LEN) || 'team',
      teamName: input.teamName.trim().slice(0, BUZZER_CONSTRAINTS.MAX_TEAM_NAME_LEN) || 'Team',
      teamEmoji: input.teamEmoji.slice(0, BUZZER_CONSTRAINTS.MAX_EMOJI_LEN) || '🎯',
      buzzedAtMs: Math.round(input.buzzedAtMs),
      createdAt: serverTimestamp(),
    });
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
