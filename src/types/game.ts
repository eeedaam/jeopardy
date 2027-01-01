export const GAME_CONSTRAINTS = {
  MIN_COLS: 3,
  MAX_COLS: 7,
  MIN_ROWS: 3,
  MAX_ROWS: 6,
  MIN_STEP: 50,
  MAX_STEP: 1000,
  MAX_PTS: 100000,
  MAX_TITLE_LEN: 120,
  MAX_CAT_LEN: 80,
  MAX_TEXT_LEN: 500,
  MAX_ID_LEN: 128,
  VALID_ID_REGEX: /^[a-zA-Z0-9_-]+$/,
} as const;

export const ANIMAL_EMOJIS = [
  '🦁', '🐯', '🐻', '🐺', '🦊', '🦅',
  '🦉', '🐬', '🦈', '🐙', '🐼', '🐨',
  '🐸', '🐢', '🐧', '🦩', '🦄', '🐉',
  '🐵', '🐘', '🦒', '🐝', '🦋', '🐳',
] as const;

export interface Clue {
  q: string;
  a: string;
  pts: number;
  dd: boolean;
}

export interface Category {
  title: string;
  clues: Clue[];
}

export interface FinalJeopardy {
  enabled: boolean;
  category: string;
  q: string;
  a: string;
}

export interface JeopardyGame {
  id: string | null;
  ownerId: string | null;
  title: string;
  pointStep: number;
  categories: Category[];
  finalJeopardy: FinalJeopardy;
  /** Optional SHA-256 hex lock used strictly for standalone #edit= URLs (never stored in Firestore). */
  passcodeHash?: string;
}

export interface CloudGameSummary {
  id: string;
  title: string;
  categoriesCount: number;
  rowsCount: number;
  updatedAt: number;
  playUrl: string;
  editUrl: string;
}

export interface LocalHistoryEntry {
  id: string;
  title: string;
  playUrl: string;
  editUrl: string;
  categoriesCount: number;
  rowsCount: number;
  isCloud: boolean;
  updatedAt: string;
}

export interface Team {
  id: string;
  name: string;
  score: number;
  emoji: string;
  players: string[];
}

/**
 * Maps tile key ("col-row") -> { [teamId]: signedPointsAwarded }.
 * Kept strictly in client memory for the current live session (never written to Firestore).
 */
export type TileAwardMap = Record<string, Record<string, number>>;

/**
 * Maps teamId -> signed wager delta applied during Final Jeopardy.
 */
export type FinalJeopardyAwardMap = Record<string, number>;

export const BUZZER_CONSTRAINTS = {
  MIN_ROOM_ID_LEN: 6,
  MAX_ROOM_ID_LEN: 128,
  MAX_TEAMS: 10,
  MAX_PLAYERS: 50,
  MAX_PLAYERS_PER_TEAM: 50,
  MAX_PLAYER_NAME_LEN: 20,
  PLAYER_NAME_REGEX: /^[a-zA-Z0-9 '\-.]+$/,
  MAX_TEAM_NAME_LEN: 60,
  MAX_TEAM_ID_LEN: 80,
  MAX_EMOJI_LEN: 16,
  MAX_TILE_KEY_LEN: 32,
  MAX_EPOCH: 1000000,
  REACTION_MIN_INTERVAL_MS: 1000,
  REACTION_WINDOW_MS: 20000,
  REACTION_BURST_LIMIT: 10,
  REACTION_COOLDOWN_MS: 5000,
  REACTION_TOTAL_LIMIT: 100,
  CLAIM_HEARTBEAT_MS: 20000,
  CLAIM_STALE_MS: 45000,
  SERVER_PING_INTERVAL_MS: 10 * 60 * 1000,
  SERVER_PING_FAST_RETRY_MS: 1500,
  SERVER_PING_GOOD_RTT_MS: 350,
  SERVER_PING_MAX_SAMPLES: 4,
  SERVER_PING_SAMPLE_MAX_AGE_MS: 10 * 60 * 1000,
  SERVER_PING_DRIFT_RESET_MS: 500,
  SERVER_PING_MAX_COUNT: 10,
  SERVER_PING_COOLDOWN_MS: 6 * 60 * 60 * 1000,
  MAX_BUZZ_LAG_ADJUST_MS: 1500,
  MAX_BUZZ_FUTURE_SKEW_MS: 150,
  MAX_PING_RTT_MS: 60000,
  ROOM_TTL_MS: 24 * 60 * 60 * 1000,
} as const;

export type ReactionType = 'thumbs_up' | 'heart' | 'laugh' | 'cry';

export const REACTION_OPTIONS: ReadonlyArray<{ type: ReactionType; emoji: string; label: string }> = [
  { type: 'thumbs_up', emoji: '👍', label: 'Thumbs up' },
  { type: 'heart', emoji: '❤️', label: 'Heart' },
  { type: 'laugh', emoji: '😂', label: 'Laugh' },
  { type: 'cry', emoji: '😢', label: 'Cry' },
];

export interface RoomReaction {
  id: string;
  type: ReactionType;
  emoji: string;
  playerKey: string;
  playerName: string;
  clientMs: number;
  leftPercent: number;
  driftPx: number;
}

export interface BuzzerRoomTeam {
  id: string;
  name: string;
  emoji: string;
  players: string[];
}

export interface BuzzerRoomState {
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
  expiresAtMs: number;
  teams: BuzzerRoomTeam[];
}

export interface RoomPlayerJoin {
  id: string;
  teamId: string;
  playerName: string;
}

export interface PlayerClaim {
  playerKey: string;
  active: boolean;
  sessionId: string;
  playerName: string;
  teamId: string;
  lastSeenMs: number;
  updatedAtMs: number | null;
}

export interface BuzzEntry {
  id: string;
  tileEpoch: number;
  playerKey: string;
  playerName: string;
  teamId: string;
  teamName: string;
  teamEmoji: string;
  buzzedAtMs: number;
  serverTimeMs: number | null;
  effectiveTimeMs: number;
  clockSynced: boolean;
  pingRttMs: number | null;
}

export type AppViewMode = 'BUILDER' | 'PLAY' | 'BUZZER';
