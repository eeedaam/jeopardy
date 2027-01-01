import type {
  FinalJeopardyAwardMap,
  Team,
  TileAwardMap,
} from '../types/game';

const STORAGE_PREFIX = 'jeopardy_live_session_v1_';
export const LIVE_SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface PersistedLiveSession {
  savedAtMs: number;
  expiresAtMs: number;
  usedTiles: string[];
  tileAwards: TileAwardMap;
  fjAwards: FinalJeopardyAwardMap;
  teams: Team[];
  tileWagers: Record<string, number>;
  buzzerRoomId: string;
}

function getKey(scopeId: string): string {
  return `${STORAGE_PREFIX}${scopeId}`;
}

export function loadLiveSession(scopeId: string): PersistedLiveSession | null {
  if (!scopeId) return null;
  try {
    const raw = window.localStorage.getItem(getKey(scopeId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedLiveSession>;
    if (!parsed || typeof parsed.expiresAtMs !== 'number' || Date.now() > parsed.expiresAtMs) {
      window.localStorage.removeItem(getKey(scopeId));
      return null;
    }
    if (!Array.isArray(parsed.teams)) {
      return null;
    }
    return {
      savedAtMs: typeof parsed.savedAtMs === 'number' ? parsed.savedAtMs : Date.now(),
      expiresAtMs: parsed.expiresAtMs,
      usedTiles: Array.isArray(parsed.usedTiles) ? parsed.usedTiles.filter((k) => typeof k === 'string') : [],
      tileAwards: parsed.tileAwards && typeof parsed.tileAwards === 'object' ? parsed.tileAwards : {},
      fjAwards: parsed.fjAwards && typeof parsed.fjAwards === 'object' ? parsed.fjAwards : {},
      teams: parsed.teams,
      tileWagers: parsed.tileWagers && typeof parsed.tileWagers === 'object' ? parsed.tileWagers : {},
      buzzerRoomId: typeof parsed.buzzerRoomId === 'string' ? parsed.buzzerRoomId : '',
    };
  } catch {
    return null;
  }
}

export function saveLiveSession(
  scopeId: string,
  data: Omit<PersistedLiveSession, 'savedAtMs' | 'expiresAtMs'>
): void {
  if (!scopeId) return;
  const now = Date.now();
  const payload: PersistedLiveSession = {
    ...data,
    savedAtMs: now,
    expiresAtMs: now + LIVE_SESSION_TTL_MS,
  };
  try {
    window.localStorage.setItem(getKey(scopeId), JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

export function clearLiveSession(scopeId: string): void {
  if (!scopeId) return;
  try {
    window.localStorage.removeItem(getKey(scopeId));
  } catch {
    // ignore storage errors
  }
}

/** Sweep and remove any expired (> 24h) saved live sessions from localStorage. */
export function purgeExpiredLiveSessions(): void {
  try {
    const now = Date.now();
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const k = window.localStorage.key(i);
      if (!k || !k.startsWith(STORAGE_PREFIX)) continue;
      try {
        const raw = window.localStorage.getItem(k);
        if (!raw) {
          toRemove.push(k);
          continue;
        }
        const parsed = JSON.parse(raw) as Partial<PersistedLiveSession>;
        if (!parsed || typeof parsed.expiresAtMs !== 'number' || now > parsed.expiresAtMs) {
          toRemove.push(k);
        }
      } catch {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => window.localStorage.removeItem(k));
  } catch {
    // ignore
  }
}
