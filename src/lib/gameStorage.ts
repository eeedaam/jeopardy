import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  GAME_CONSTRAINTS,
  type Category,
  type CloudGameSummary,
  type Clue,
  type JeopardyGame,
  type LocalHistoryEntry,
} from '../types/game';
import { db, handleFirestoreError, OperationType } from './firebase';

const LOCAL_HISTORY_KEY = 'jeopardyhost_saved_games_v2';
const GAMES_COLLECTION = 'games';

function clampString(value: unknown, maxLen: number, fallback = ''): string {
  const str = typeof value === 'string' ? value : fallback;
  return str.slice(0, maxLen);
}

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function isValidGameId(id: string): boolean {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= GAME_CONSTRAINTS.MAX_ID_LEN &&
    GAME_CONSTRAINTS.VALID_ID_REGEX.test(id)
  );
}

export function generateShortId(length = 10): string {
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function createBlankGame(cols = 5, rows = 5, step = 100): JeopardyGame {
  const safeCols = clampNumber(cols, GAME_CONSTRAINTS.MIN_COLS, GAME_CONSTRAINTS.MAX_COLS, 5);
  const safeRows = clampNumber(rows, GAME_CONSTRAINTS.MIN_ROWS, GAME_CONSTRAINTS.MAX_ROWS, 5);
  const safeStep = clampNumber(step, GAME_CONSTRAINTS.MIN_STEP, GAME_CONSTRAINTS.MAX_STEP, 100);

  const categories: Category[] = Array.from({ length: safeCols }, (_, c) => ({
    title: `Category ${c + 1}`,
    clues: Array.from({ length: safeRows }, (__, r) => ({
      q: '',
      a: '',
      pts: (r + 1) * safeStep,
      dd: false,
    })),
  }));

  return {
    id: null,
    ownerId: null,
    title: 'Untitled Jeopardy Game',
    pointStep: safeStep,
    categories,
    finalJeopardy: {
      enabled: false,
      category: '',
      q: '',
      a: '',
    },
  };
}

export function createWeatherSample(): JeopardyGame {
  const sampleData: Array<{ title: string; clues: Array<[string, string]> }> = [
    {
      title: 'Water Cycle',
      clues: [
        ["Nature's way of recycling water.", 'What is the water cycle?'],
        ['The process of water changing into an invisible gas called water vapor.', 'What is evaporation?'],
        ['Amount of water vapor in the air.', 'What is humidity?'],
        ['The process of water vapor turning into water droplets.', 'What is condensation?'],
        ['Water that is found underground.', 'What is groundwater?'],
      ],
    },
    {
      title: 'Clouds',
      clues: [
        ['Gray clouds that cover the lower part of the sky; rain or snow falls from them.', 'What are stratus clouds?'],
        ['White, puffy clouds that look like piles of cotton; known as fair-weather clouds.', 'What are cumulus clouds?'],
        ['Thin, feathery clouds high in the sky; a sign that rain or snow is on the way.', 'What are cirrus clouds?'],
        ["Cloud that forms at the earth's surface.", 'What is fog?'],
        ['Tall, dark clouds that mean thunderstorms with heavy rain and strong winds.', 'What are cumulonimbus clouds?'],
      ],
    },
    {
      title: 'Weather',
      clues: [
        ['The state of the air at a certain time and place.', 'What is weather?'],
        ['Scientists who study weather.', 'Who are meteorologists?'],
        ['Instrument that shows wind direction.', 'What is a wind vane?'],
        ['Instrument that measures wind speed.', 'What is an anemometer?'],
        ['The weather of a place over a long time.', 'What is climate?'],
      ],
    },
    {
      title: 'Stormy Weather',
      clues: [
        ['Most common type of storm.', 'What is a thunderstorm?'],
        ['Spinning cloud with a funnel shape.', 'What is a tornado?'],
        ['Large, powerful storm that occurs over large bodies of water.', 'What is a hurricane?'],
        ['Water overflow caused by a large amount of rainfall.', 'What is a flood?'],
        ['Another name for a hurricane in the Northwest Pacific.', 'What is a typhoon?'],
      ],
    },
    {
      title: 'Tornado Safety',
      clues: [
        ['Where you should go during a tornado if you are in a house.', 'What is the basement?'],
        ['Where you should go during a tornado if you are in a school or public building.', 'What is the lowest level of the building?'],
        ['The peak spring months when the most tornadoes occur.', 'What are April through June?'],
        ["What you should do if you're in a car during a tornado.", 'What is pull over and get out of the vehicle?'],
        ['Scale historically used to rate the damage and speed of tornadoes.', 'What is the Fujita scale (F-scale)?'],
      ],
    },
  ];

  return {
    id: null,
    ownerId: null,
    title: 'Weather & Atmosphere',
    pointStep: 100,
    categories: sampleData.map((cat, cIdx) => ({
      title: cat.title,
      clues: cat.clues.map(([q, a], rIdx) => ({
        q,
        a,
        pts: (rIdx + 1) * 100,
        dd: cIdx === 2 && rIdx === 3,
      })),
    })),
    finalJeopardy: {
      enabled: true,
      category: 'Weather Instruments',
      q: 'This instrument measures atmospheric pressure to help forecast approaching storms.',
      a: 'What is a barometer?',
    },
  };
}

export function normalizeGame(raw: unknown): JeopardyGame {
  if (!raw || typeof raw !== 'object') return createBlankGame();
  const obj = raw as Record<string, unknown>;
  const step = clampNumber(obj.pointStep, GAME_CONSTRAINTS.MIN_STEP, GAME_CONSTRAINTS.MAX_STEP, 100);
  const rawCats = Array.isArray(obj.categories) ? obj.categories : [];

  if (rawCats.length === 0) return createBlankGame();

  const clippedCats = rawCats.slice(0, GAME_CONSTRAINTS.MAX_COLS);
  const firstClues =
    clippedCats[0] && typeof clippedCats[0] === 'object' && Array.isArray((clippedCats[0] as Record<string, unknown>).clues)
      ? ((clippedCats[0] as Record<string, unknown>).clues as unknown[])
      : [];
  const targetRows = clampNumber(
    firstClues.length || 5,
    GAME_CONSTRAINTS.MIN_ROWS,
    GAME_CONSTRAINTS.MAX_ROWS,
    5
  );

  const categories: Category[] = clippedCats.map((rawCat, cIdx) => {
    const cat = (rawCat && typeof rawCat === 'object' ? rawCat : {}) as Record<string, unknown>;
    const rawClues = Array.isArray(cat.clues) ? cat.clues : [];
    const clues: Clue[] = Array.from({ length: targetRows }, (_, rIdx) => {
      const cl = (rawClues[rIdx] && typeof rawClues[rIdx] === 'object' ? rawClues[rIdx] : {}) as Record<string, unknown>;
      return {
        q: clampString(cl.q, GAME_CONSTRAINTS.MAX_TEXT_LEN, ''),
        a: clampString(cl.a, GAME_CONSTRAINTS.MAX_TEXT_LEN, ''),
        pts: clampNumber(cl.pts, 0, GAME_CONSTRAINTS.MAX_PTS, (rIdx + 1) * step),
        dd: Boolean(cl.dd),
      };
    });
    return {
      title: clampString(cat.title, GAME_CONSTRAINTS.MAX_CAT_LEN, `Category ${cIdx + 1}`),
      clues,
    };
  });

  while (categories.length < GAME_CONSTRAINTS.MIN_COLS) {
    categories.push({
      title: `Category ${categories.length + 1}`,
      clues: Array.from({ length: targetRows }, (_, rIdx) => ({
        q: '',
        a: '',
        pts: (rIdx + 1) * step,
        dd: false,
      })),
    });
  }

  const rawFj = (obj.finalJeopardy && typeof obj.finalJeopardy === 'object' ? obj.finalJeopardy : {}) as Record<
    string,
    unknown
  >;

  return {
    id: typeof obj.id === 'string' && isValidGameId(obj.id) ? obj.id : null,
    ownerId: typeof obj.ownerId === 'string' && isValidGameId(obj.ownerId) ? obj.ownerId : null,
    title: clampString(obj.title, GAME_CONSTRAINTS.MAX_TITLE_LEN, 'Untitled Jeopardy Game').trim() || 'Untitled Jeopardy Game',
    pointStep: step,
    categories,
    finalJeopardy: {
      enabled: Boolean(rawFj.enabled),
      category: clampString(rawFj.category, GAME_CONSTRAINTS.MAX_TITLE_LEN, ''),
      q: clampString(rawFj.q, GAME_CONSTRAINTS.MAX_TEXT_LEN, ''),
      a: clampString(rawFj.a, GAME_CONSTRAINTS.MAX_TEXT_LEN, ''),
    },
    ...(typeof obj.passcodeHash === 'string' && obj.passcodeHash.length <= 128
      ? { passcodeHash: obj.passcodeHash }
      : {}),
  };
}

/**
 * Strips extra fields and enforces every blueprint bound before writing to Firestore.
 */
function toFirestorePayload(game: JeopardyGame) {
  const normalized = normalizeGame(game);
  return {
    title: normalized.title.slice(0, GAME_CONSTRAINTS.MAX_TITLE_LEN) || 'Untitled Jeopardy Game',
    pointStep: normalized.pointStep,
    categories: normalized.categories.slice(0, GAME_CONSTRAINTS.MAX_COLS).map((cat) => ({
      title: cat.title.slice(0, GAME_CONSTRAINTS.MAX_CAT_LEN),
      clues: cat.clues.slice(0, GAME_CONSTRAINTS.MAX_ROWS).map((clue) => ({
        q: clue.q.slice(0, GAME_CONSTRAINTS.MAX_TEXT_LEN),
        a: clue.a.slice(0, GAME_CONSTRAINTS.MAX_TEXT_LEN),
        pts: clue.pts,
        dd: clue.dd,
      })),
    })),
    finalJeopardy: {
      enabled: normalized.finalJeopardy.enabled,
      category: normalized.finalJeopardy.category.slice(0, GAME_CONSTRAINTS.MAX_TITLE_LEN),
      q: normalized.finalJeopardy.q.slice(0, GAME_CONSTRAINTS.MAX_TEXT_LEN),
      a: normalized.finalJeopardy.a.slice(0, GAME_CONSTRAINTS.MAX_TEXT_LEN),
    },
  };
}

/* ============================================================
   CLOUD STORAGE (FIREBASE FIRESTORE)
   ============================================================ */
export function buildCloudUrls(id: string): { playUrl: string; editUrl: string } {
  const origin = window.location.origin;
  return {
    playUrl: `${origin}/play/${id}`,
    editUrl: `${origin}/edit/${id}`,
  };
}

export async function saveGameToCloud(
  game: JeopardyGame,
  uid: string
): Promise<{ id: string; playUrl: string; editUrl: string }> {
  const payload = toFirestorePayload(game);
  const canUpdateExisting = Boolean(game.id && game.ownerId === uid && isValidGameId(game.id));

  if (canUpdateExisting && game.id) {
    const docPath = `${GAMES_COLLECTION}/${game.id}`;
    try {
      await updateDoc(doc(db, GAMES_COLLECTION, game.id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
      return { id: game.id, ...buildCloudUrls(game.id) };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, docPath);
    }
  }

  const newId = generateShortId(10);
  const docPath = `${GAMES_COLLECTION}/${newId}`;
  try {
    await setDoc(doc(db, GAMES_COLLECTION, newId), {
      ownerId: uid,
      ...payload,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { id: newId, ...buildCloudUrls(newId) };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, docPath);
  }
}

export async function loadGameFromCloud(id: string): Promise<JeopardyGame | null> {
  if (!isValidGameId(id)) return null;
  const docPath = `${GAMES_COLLECTION}/${id}`;
  try {
    const snap = await getDoc(doc(db, GAMES_COLLECTION, id));
    if (!snap.exists()) return null;
    const data = snap.data();
    return normalizeGame({ ...data, id: snap.id });
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, docPath);
  }
}

export async function listMyCloudGames(uid: string): Promise<CloudGameSummary[]> {
  try {
    const q = query(
      collection(db, GAMES_COLLECTION),
      where('ownerId', '==', uid),
      limit(50)
    );
    const snap = await getDocs(q);
    const items: CloudGameSummary[] = snap.docs.map((d) => {
      const data = d.data();
      const cats = Array.isArray(data.categories) ? data.categories : [];
      const firstClues = cats[0] && Array.isArray(cats[0].clues) ? cats[0].clues : [];
      const updated = data.updatedAt instanceof Timestamp ? data.updatedAt.toMillis() : Date.now();
      return {
        id: d.id,
        title: typeof data.title === 'string' ? data.title : 'Untitled Jeopardy Game',
        categoriesCount: cats.length,
        rowsCount: firstClues.length,
        updatedAt: updated,
        ...buildCloudUrls(d.id),
      };
    });
    return items.sort((a, b) => b.updatedAt - a.updatedAt);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, GAMES_COLLECTION);
  }
}

export async function deleteCloudGame(id: string): Promise<void> {
  if (!isValidGameId(id)) return;
  const docPath = `${GAMES_COLLECTION}/${id}`;
  try {
    await deleteDoc(doc(db, GAMES_COLLECTION, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, docPath);
  }
}

/* ============================================================
   STANDALONE COMPRESSED URL ENCODING (#play=z... / #edit=z...)
   ============================================================ */
function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToBytes(str: string): Uint8Array<ArrayBuffer> {
  const padded = str.replace(/-/g, '+').replace(/_/g, '/') + '===='.slice(str.length % 4 || 4);
  const binary = atob(padded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function encodeGameToToken(game: JeopardyGame): Promise<string> {
  const compact = {
    ...toFirestorePayload(game),
    ...(game.passcodeHash ? { passcodeHash: game.passcodeHash } : {}),
  };
  const rawBytes = new TextEncoder().encode(JSON.stringify(compact));

  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate-raw');
      const writer = cs.writable.getWriter();
      writer.write(rawBytes);
      writer.close();
      const compressed = new Uint8Array(await new Response(cs.readable).arrayBuffer());
      return 'z.' + bytesToBase64Url(compressed);
    } catch {
      // Fallback to raw base64url
    }
  }
  return 'r.' + bytesToBase64Url(rawBytes);
}

export async function decodeGameFromToken(token: string): Promise<JeopardyGame> {
  const mode = token.slice(0, 2);
  const payload = token.slice(2);
  const bytes = base64UrlToBytes(payload);

  if (mode === 'z.') {
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    writer.write(bytes);
    writer.close();
    const json = await new Response(ds.readable).text();
    return normalizeGame(JSON.parse(json));
  }
  if (mode === 'r.') {
    return normalizeGame(JSON.parse(new TextDecoder().decode(bytes)));
  }
  throw new Error('Unknown encoding prefix');
}

export async function buildHashUrls(game: JeopardyGame): Promise<{ playUrl: string; editUrl: string; token: string }> {
  const token = await encodeGameToToken(game);
  const base = `${window.location.origin}/`;
  return {
    token,
    playUrl: `${base}#play=${token}`,
    editUrl: `${base}#edit=${token}`,
  };
}

export async function hashPasscode(passcode: string): Promise<string> {
  const trimmed = passcode.trim();
  if (!trimmed) return '';
  const data = new TextEncoder().encode(trimmed);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/* ============================================================
   BROWSER LOCAL HISTORY
   ============================================================ */
export function loadLocalHistory(): LocalHistoryEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveLocalHistoryEntry(entry: Omit<LocalHistoryEntry, 'updatedAt'>): LocalHistoryEntry[] {
  const list = loadLocalHistory();
  const next: LocalHistoryEntry = {
    ...entry,
    updatedAt: new Date().toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }),
  };
  const updated = [next, ...list.filter((item) => item.playUrl !== entry.playUrl)].slice(0, 25);
  try {
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function removeLocalHistoryEntry(playUrl: string): LocalHistoryEntry[] {
  const updated = loadLocalHistory().filter((item) => item.playUrl !== playUrl);
  try {
    localStorage.setItem(LOCAL_HISTORY_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}
