import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { Lock } from 'lucide-react';
import {
  ANIMAL_EMOJIS,
  BUZZER_CONSTRAINTS,
  GAME_CONSTRAINTS,
  type AppViewMode,
  type BuzzEntry,
  type CloudGameSummary,
  type Clue,
  type FinalJeopardyAwardMap,
  type JeopardyGame,
  type LocalHistoryEntry,
  type PlayerClaim,
  type RoomReaction,
  type Team,
  type TileAwardMap,
} from './types/game';
import {
  auth,
  completeEmailLinkSignIn,
  getAuthErrorMessage,
  getSavedEmailForSignIn,
  isEmailSignInLinkUrl,
  signOutUser,
  testConnection,
} from './lib/firebase';
import {
  buildCloudUrls,
  buildHashUrls,
  createBlankGame,
  createWeatherSample,
  decodeGameFromToken,
  deleteCloudGame,
  listMyCloudGames,
  loadGameFromCloud,
  loadLocalHistory,
  normalizeGame,
  removeLocalHistoryEntry,
  saveGameToCloud,
  saveLocalHistoryEntry,
} from './lib/gameStorage';
import {
  buildBuzzerUrl,
  cleanupFullRoomData,
  cleanupRoomTransientData,
  clearSessionRoomId,
  fetchExistingRoomState,
  generateRoomId,
  getOrCreateSessionRoomId,
  hostReleasePlayerClaim,
  subscribeRoomClaims,
  subscribeRoomPlayers,
  subscribeRoomReactions,
  subscribeTileBuzzes,
  syncHostBuzzerRoom,
  toSafePlayerKey,
} from './lib/buzzerService';
import {
  clearLiveSession,
  loadLiveSession,
  purgeExpiredLiveSessions,
  saveLiveSession,
} from './lib/liveSessionStorage';
import { playSound } from './lib/audio';
import { ErrorBoundary } from './components/ErrorBoundary';
import { BuilderView } from './components/BuilderView';
import { ClueEditorModal } from './components/ClueEditorModal';
import { ShareUrlModal } from './components/ShareUrlModal';
import { SavedGamesModal } from './components/SavedGamesModal';
import { PlayView, type ActiveClueSyncInfo } from './components/PlayView';
import { BuzzerView } from './components/BuzzerView';
import { BuzzerQrModal } from './components/BuzzerQrModal';
import { FinalJeopardyModal } from './components/FinalJeopardyModal';
import { HostMenuModal } from './components/HostMenuModal';
import { TeamManagerModal } from './components/TeamManagerModal';
import { GameResultsModal } from './components/GameResultsModal';
import { ConfirmNewBlankModal } from './components/ConfirmNewBlankModal';
import { AuthModal, type AuthViewStep } from './components/AuthModal';
import { PrintAnswerKey } from './components/PrintAnswerKey';

let teamIdCounter = 1;
function createTeam(index: number, usedEmojis: Set<string> = new Set()): Team {
  const available = ANIMAL_EMOJIS.find((e) => !usedEmojis.has(e)) ?? ANIMAL_EMOJIS[index % ANIMAL_EMOJIS.length];
  return {
    id: `team-${Date.now()}-${teamIdCounter++}`,
    name: `Team ${index + 1}`,
    score: 0,
    emoji: available,
    players: [],
  };
}

function createInitialTeams(): Team[] {
  const picked = new Set<string>();
  return [0, 1, 2].map((i) => {
    const t = createTeam(i, picked);
    picked.add(t.emoji);
    return t;
  });
}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [viewMode, setViewMode] = useState<AppViewMode>('BUILDER');
  const [game, setGame] = useState<JeopardyGame>(() => createBlankGame());
  const [bootLoading, setBootLoading] = useState(true);

  const [cloudGames, setCloudGames] = useState<CloudGameSummary[]>([]);
  const [loadingCloud, setLoadingCloud] = useState(false);
  const [localHistory, setLocalHistory] = useState<LocalHistoryEntry[]>(() => loadLocalHistory());

  // Modals & Editor state
  const [editingTile, setEditingTile] = useState<{ col: number; row: number } | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareUrls, setShareUrls] = useState<{ playUrl: string; editUrl: string; isCloud: boolean }>({
    playUrl: '',
    editUrl: '',
    isCloud: false,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [savedModalOpen, setSavedModalOpen] = useState(false);
  const [hostMenuOpen, setHostMenuOpen] = useState(false);
  const [teamManagerOpen, setTeamManagerOpen] = useState(false);
  const [fjOpen, setFjOpen] = useState(false);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [confirmNewBlankOpen, setConfirmNewBlankOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authInitialStep, setAuthInitialStep] = useState<AuthViewStep>('CHOOSE');
  const [pendingAfterAuth, setPendingAfterAuth] = useState<'NONE' | 'SAVE_CLOUD' | 'SAVE_AND_RESET' | 'EDIT_ROUTE'>('NONE');
  const emailLinkHandledRef = useRef(false);
  const [editGateState, setEditGateState] = useState<
    | null
    | { type: 'SIGN_IN_REQUIRED'; title?: string }
    | { type: 'UNAUTHORIZED'; title?: string }
  >(null);

  // Live Play State (persisted locally for 24 hours so accidental refreshes don't wipe the game)
  const [hasLiveSession, setHasLiveSession] = useState(false);
  const [usedTiles, setUsedTiles] = useState<Set<string>>(() => new Set());
  const [tileAwards, setTileAwards] = useState<TileAwardMap>({});
  const [tileWagers, setTileWagers] = useState<Record<string, number>>({});
  const [fjAwards, setFjAwards] = useState<FinalJeopardyAwardMap>({});
  const [teams, setTeams] = useState<Team[]>(() => createInitialTeams());
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [clueOverlayOpen, setClueOverlayOpen] = useState(false);
  const [revealSignal, setRevealSignal] = useState(0);
  const [closeSignal, setCloseSignal] = useState(0);

  // Live Buzzer State
  const [buzzerRoomId, setBuzzerRoomId] = useState<string>('');
  const [buzzerRoomReady, setBuzzerRoomReady] = useState(false);
  const [buzzerRoomSynced, setBuzzerRoomSynced] = useState(false);
  const [buzzerQrOpen, setBuzzerQrOpen] = useState(false);
  const [activeClueInfo, setActiveClueInfo] = useState<Omit<ActiveClueSyncInfo, 'isNewTile'> | null>(null);
  const [activeTileEpoch, setActiveTileEpoch] = useState(0);
  const [activeBuzzes, setActiveBuzzes] = useState<BuzzEntry[]>([]);
  const [roomClaims, setRoomClaims] = useState<Record<string, PlayerClaim>>({});
  const [floatingReactions, setFloatingReactions] = useState<RoomReaction[]>([]);
  const processedJoinIdsRef = useRef<Set<string>>(new Set());
  const lastRoomSyncSignatureRef = useRef<string>('');
  const lastEpochTileKeyRef = useRef<string>('');
  const firstBuzzChimeEpochRef = useRef<number>(-1);
  const roomHostIdRef = useRef<string | null>(null);
  const roomForGameKeyRef = useRef<string | null>(null);
  const localRoomScopeRef = useRef<string>('local_default');
  const reactionTimeoutsRef = useRef<number[]>([]);
  const liveSessionScopeKey = game.id ? `cloud_${game.id}` : 'draft';

  const clearBuzzerRoomState = useCallback((clearLocalScope = false) => {
    if (clearLocalScope) {
      clearSessionRoomId(localRoomScopeRef.current);
    }
    setBuzzerRoomId('');
    setBuzzerRoomReady(false);
    setBuzzerRoomSynced(false);
    setBuzzerQrOpen(false);
    setActiveClueInfo(null);
    setActiveTileEpoch(0);
    setActiveBuzzes([]);
    setRoomClaims({});
    setFloatingReactions([]);
    reactionTimeoutsRef.current.forEach((id) => window.clearTimeout(id));
    reactionTimeoutsRef.current = [];
    processedJoinIdsRef.current.clear();
    lastRoomSyncSignatureRef.current = '';
    lastEpochTileKeyRef.current = '';
    firstBuzzChimeEpochRef.current = -1;
    roomHostIdRef.current = null;
    roomForGameKeyRef.current = null;
  }, []);

  // Toast feedback
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMsg(message);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 2600);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  // Helper to reset live progress while preserving team roster (or resetting scores too)
  const resetLiveBoardProgress = useCallback((resetScores: boolean, scopeOverride?: string) => {
    setUsedTiles(new Set());
    setTileAwards({});
    setTileWagers({});
    setFjAwards({});
    if (resetScores) {
      setTeams((prev) => prev.map((t) => ({ ...t, score: 0 })));
    }
    clearLiveSession(scopeOverride ?? liveSessionScopeKey);
  }, [liveSessionScopeKey]);

  // Startup Firestore connection check + purge expired 24h local sessions + auth subscription
  useEffect(() => {
    purgeExpiredLiveSessions();
    testConnection();
    const unsub = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Auto-persist live game state (scores, tiles, wagers, teams, players) for 24 hours so F5 never wipes a game
  useEffect(() => {
    if (!hasLiveSession || viewMode !== 'PLAY') return;
    saveLiveSession(liveSessionScopeKey, {
      usedTiles: Array.from(usedTiles),
      tileAwards,
      fjAwards,
      teams,
      tileWagers,
      buzzerRoomId,
    });
  }, [hasLiveSession, viewMode, liveSessionScopeKey, usedTiles, tileAwards, fjAwards, teams, tileWagers, buzzerRoomId]);

  // Complete passwordless Email Link sign-in if the user arrived via an email link
  useEffect(() => {
    if (emailLinkHandledRef.current) return;
    if (!isEmailSignInLinkUrl(window.location.href)) return;
    emailLinkHandledRef.current = true;

    const savedEmail = getSavedEmailForSignIn();
    if (!savedEmail) {
      // Opened on a different browser/device: prompt once for their email address
      setAuthInitialStep('EMAIL_LINK_CONFIRM');
      setAuthModalOpen(true);
      return;
    }

    (async () => {
      try {
        const signedUser = await completeEmailLinkSignIn(savedEmail, window.location.href);
        window.history.replaceState(null, '', window.location.pathname);
        showToast(`Signed in as ${signedUser.email ?? savedEmail}.`);
      } catch (error) {
        window.history.replaceState(null, '', window.location.pathname);
        showToast(getAuthErrorMessage(error));
      }
    })();
  }, [showToast]);

  // Load user's saved cloud games when signed in
  const refreshCloudGames = useCallback(async (uid: string) => {
    setLoadingCloud(true);
    try {
      const items = await listMyCloudGames(uid);
      setCloudGames(items);
    } catch {
      showToast('Could not load cloud games.');
    } finally {
      setLoadingCloud(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (!authReady) return;
    if (user) {
      refreshCloudGames(user.uid);
    } else {
      setCloudGames([]);
    }
  }, [authReady, user, refreshCloudGames]);

  // Route loader (/buzzer/:roomId, /play/:id, /edit/:id, #play=..., #edit=...)
  const resolveRoute = useCallback(async (currentUser: User | null) => {
    const buzzerMatch = window.location.pathname.match(/^\/buzzer\/([a-zA-Z0-9_-]+)\/?$/);
    if (buzzerMatch) {
      setBuzzerRoomId(buzzerMatch[1]);
      setViewMode('BUZZER');
      return;
    }

    const search = new URLSearchParams(window.location.search);
    const queryRoom = search.get('room');
    if (window.location.pathname.match(/^\/buzzer\/?$/) && queryRoom) {
      setBuzzerRoomId(queryRoom);
      setViewMode('BUZZER');
      return;
    }

    const pathMatch = window.location.pathname.match(/^\/(play|edit)\/([a-zA-Z0-9_-]+)\/?$/);
    const queryMode = search.get('mode');
    const queryId = search.get('id');

    const cloudMode = pathMatch?.[1] ?? (queryMode === 'play' || queryMode === 'edit' ? queryMode : null);
    const cloudId = pathMatch?.[2] ?? queryId;

    if (window.location.pathname.match(/^\/edit\/?$/)) {
      if (!currentUser) {
        setEditGateState({ type: 'SIGN_IN_REQUIRED' });
        setViewMode('BUILDER');
        return;
      }
      setEditGateState(null);
      setViewMode('BUILDER');
      setSavedModalOpen(true);
      return;
    }

    if (cloudMode && cloudId) {
      try {
        const loaded = await loadGameFromCloud(cloudId);
        if (loaded) {
          if (cloudMode === 'edit') {
            if (!currentUser) {
              setEditGateState({ type: 'SIGN_IN_REQUIRED', title: loaded.title });
              setViewMode('BUILDER');
              return;
            }
            if (loaded.ownerId && loaded.ownerId !== currentUser.uid) {
              setEditGateState({ type: 'UNAUTHORIZED', title: loaded.title });
              setViewMode('BUILDER');
              return;
            }
          }
          setEditGateState(null);
          setGame(loaded);
          setResultsOpen(false);
          const scopeKey = `cloud_${loaded.id}`;
          const savedSession = cloudMode === 'play' ? loadLiveSession(scopeKey) : null;
          clearBuzzerRoomState();
          if (cloudMode === 'play' && savedSession) {
            setUsedTiles(new Set(savedSession.usedTiles));
            setTileAwards(savedSession.tileAwards);
            setTileWagers(savedSession.tileWagers);
            setFjAwards(savedSession.fjAwards);
            setTeams(savedSession.teams);
            setHasLiveSession(true);
            setViewMode('PLAY');
          } else {
            resetLiveBoardProgress(true, scopeKey);
            if (cloudMode === 'play') {
              setHasLiveSession(true);
              setViewMode('PLAY');
            } else {
              setHasLiveSession(false);
              setViewMode('BUILDER');
            }
          }
          return;
        }
        showToast('Saved game not found. Starting a blank board.');
      } catch {
        showToast('Could not load game URL.');
      }
      setEditGateState(null);
      setViewMode('BUILDER');
      return;
    }

    setEditGateState(null);

    const hash = window.location.hash || '';
    if (hash.startsWith('#play=') || hash.startsWith('#edit=')) {
      const isPlay = hash.startsWith('#play=');
      const token = hash.slice(6);
      try {
        const decoded = await decodeGameFromToken(token);
        setGame(decoded);
        resetLiveBoardProgress(true);
        clearBuzzerRoomState(true);
        setResultsOpen(false);
        setHasLiveSession(isPlay);
        setViewMode(isPlay ? 'PLAY' : 'BUILDER');
        return;
      } catch {
        showToast('Could not decode game URL.');
      }
    }

    setViewMode('BUILDER');
  }, [showToast, resetLiveBoardProgress, clearBuzzerRoomState]);

  // Initial route boot: launch /buzzer/:roomId instantly without waiting for auth
  useEffect(() => {
    const isBuzzerPath = /^\/buzzer(\/|$)/.test(window.location.pathname);
    if (isBuzzerPath) {
      resolveRoute(null).finally(() => setBootLoading(false));
      return;
    }
    if (!authReady) return;
    let cancelled = false;
    (async () => {
      await resolveRoute(user);
      if (!cancelled) setBootLoading(false);
    })();
    return () => {
      cancelled = true;
    };
    // Only run initial boot once when authReady becomes true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady]);

  // Listen for browser back/forward or hash changes
  useEffect(() => {
    const onNav = () => {
      resolveRoute(auth.currentUser);
    };
    window.addEventListener('popstate', onNav);
    window.addEventListener('hashchange', onNav);
    return () => {
      window.removeEventListener('popstate', onNav);
      window.removeEventListener('hashchange', onNav);
    };
  }, [resolveRoute]);

  // Global keyboard shortcuts for Play & Builder modals
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName ?? '';
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if (viewMode === 'PLAY') {
        if (e.code === 'Space' && !isTyping && clueOverlayOpen) {
          e.preventDefault();
          setRevealSignal((s) => s + 1);
        } else if (e.key === 'Escape') {
          if (clueOverlayOpen) {
            setCloseSignal((s) => s + 1);
          } else {
            setHostMenuOpen(false);
            setTeamManagerOpen(false);
            setFjOpen(false);
            setResultsOpen(false);
            setBuzzerQrOpen(false);
          }
        }
      } else if (e.key === 'Escape') {
        setEditingTile(null);
        setShareOpen(false);
        setSavedModalOpen(false);
        setAuthModalOpen(false);
        if (!isSaving) setConfirmNewBlankOpen(false);
      }
    };

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [viewMode, clueOverlayOpen, isSaving]);

  /* ---------------- Live Buzzer Room Lifecycle (Signed-in Host Only) ---------------- */
  useEffect(() => {
    if (!authReady || viewMode !== 'PLAY') return;

    // Anonymous rooms are disabled for security — only signed-in hosts create/update live buzzer rooms.
    if (!user) {
      if (buzzerRoomId || buzzerRoomReady) {
        clearBuzzerRoomState();
      }
      return;
    }

    const currentGameKey = game.id ? `cloud:${game.id}` : `local:${user.uid}`;
    if (buzzerRoomId && buzzerRoomReady && roomForGameKeyRef.current === currentGameKey) {
      return;
    }
    if (game.id && buzzerRoomId === game.id && buzzerRoomReady) {
      roomForGameKeyRef.current = currentGameKey;
      return;
    }

    let cancelled = false;
    (async () => {
      const hashScope =
        window.location.hash && window.location.hash.length > 6
          ? `hash_${window.location.hash.slice(-16).replace(/[^a-zA-Z0-9_-]/g, '')}`
          : 'local_draft';
      localRoomScopeRef.current = hashScope;

      const candidateId = game.id || getOrCreateSessionRoomId(hashScope);
      let finalRoomId = candidateId;
      let startEpoch = 0;
      const hostId = user.uid;

      const existing = await fetchExistingRoomState(candidateId);
      if (cancelled) return;
      if (existing) {
        if (existing.hostId !== user.uid) {
          // Different host replaying this shared game URL: use a unique session code.
          finalRoomId = `${candidateId}-${generateRoomId(6)}`;
          startEpoch = 0;
        } else if (existing.expiresAtMs > 0 && Date.now() > existing.expiresAtMs) {
          // Room data is older than 24 hours: purge temporary subcollections and start fresh.
          await cleanupFullRoomData(candidateId, false);
          if (cancelled) return;
          startEpoch = 0;
        } else {
          startEpoch = existing.activeTileEpoch + 1;
        }
      }

      if (cancelled) return;
      roomHostIdRef.current = hostId;
      roomForGameKeyRef.current = currentGameKey;
      lastRoomSyncSignatureRef.current = '';
      firstBuzzChimeEpochRef.current = startEpoch - 1;
      setBuzzerRoomSynced(false);
      setActiveTileEpoch(startEpoch);
      setBuzzerRoomId(finalRoomId);
      setBuzzerRoomReady(true);
    })();

    return () => {
      cancelled = true;
    };
  }, [authReady, viewMode, game.id, buzzerRoomId, buzzerRoomReady, user, clearBuzzerRoomState]);

  // Sync host game state (title, active clue, qrOpen, teams/players) to Firestore room
  useEffect(() => {
    if (!authReady || viewMode !== 'PLAY' || !user || !buzzerRoomId || !buzzerRoomReady) return;
    const hostId = user.uid;
    const payload = {
      hostId,
      title: game.title || 'Jeopardy',
      activeTileKey: activeClueInfo?.tileKey ?? '',
      activeTileEpoch,
      activeCategory: activeClueInfo?.category ?? '',
      activeQuestion: activeClueInfo?.question ?? '',
      activePoints: activeClueInfo?.points ?? 0,
      isDailyDouble: activeClueInfo?.isDailyDouble ?? false,
      awaitingWager: activeClueInfo?.awaitingWager ?? false,
      answerRevealed: activeClueInfo?.answerRevealed ?? false,
      qrOpen: buzzerQrOpen,
      teams,
    };

    // Deduplicate identical writes to preserve Firestore write quota
    const sig = JSON.stringify({
      ...payload,
      teams: teams.map((t) => ({ id: t.id, name: t.name, emoji: t.emoji, players: t.players })),
    });
    if (sig === lastRoomSyncSignatureRef.current) return;
    lastRoomSyncSignatureRef.current = sig;

    let retryTimer: number | null = null;
    syncHostBuzzerRoom(buzzerRoomId, payload)
      .then(() => {
        setBuzzerRoomSynced(true);
      })
      .catch(() => {
        lastRoomSyncSignatureRef.current = '';
        retryTimer = window.setTimeout(() => {
          syncHostBuzzerRoom(buzzerRoomId, payload)
            .then(() => setBuzzerRoomSynced(true))
            .catch(() => {
              showToast('Could not connect live buzzer room. Please refresh or sign in again.');
            });
        }, 1500);
      });

    return () => {
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [authReady, viewMode, user, buzzerRoomId, buzzerRoomReady, game.title, activeClueInfo, activeTileEpoch, buzzerQrOpen, teams, showToast]);

  // Listen for new players joining via mobile /buzzer/:roomId and merge them into live Teams
  useEffect(() => {
    if (viewMode !== 'PLAY' || !buzzerRoomId || !buzzerRoomSynced) return;
    const unsub = subscribeRoomPlayers(buzzerRoomId, (joins) => {
      const fresh = joins.filter((j) => !processedJoinIdsRef.current.has(j.id));
      if (fresh.length === 0) return;
      fresh.forEach((j) => processedJoinIdsRef.current.add(j.id));

      setTeams((prev) => {
        const existingGlobalLower = new Set<string>();
        let totalPlayers = 0;
        for (const t of prev) {
          for (const p of t.players) {
            existingGlobalLower.add(p.trim().toLowerCase());
            totalPlayers++;
          }
        }
        if (totalPlayers >= BUZZER_CONSTRAINTS.MAX_PLAYERS) return prev;

        let changed = false;
        const next = prev.map((team) => {
          const toAdd = fresh
            .filter((j) => j.teamId === team.id && j.playerName.trim())
            .map((j) => j.playerName.trim().slice(0, BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN));
          if (toAdd.length === 0) return team;

          const uniqueNew: string[] = [];
          for (const name of toAdd) {
            if (totalPlayers >= BUZZER_CONSTRAINTS.MAX_PLAYERS) break;
            const lower = name.toLowerCase();
            if (!existingGlobalLower.has(lower) && BUZZER_CONSTRAINTS.PLAYER_NAME_REGEX.test(name)) {
              existingGlobalLower.add(lower);
              uniqueNew.push(name);
              totalPlayers++;
            }
          }
          if (uniqueNew.length === 0) return team;
          changed = true;
          return { ...team, players: [...team.players, ...uniqueNew] };
        });
        return changed ? next : prev;
      });
    });
    return unsub;
  }, [viewMode, buzzerRoomId, buzzerRoomSynced]);

  // Listen for active player claims so Host can see connected locks and unlock stuck names
  useEffect(() => {
    if (viewMode !== 'PLAY' || !buzzerRoomId || !buzzerRoomSynced) return;
    return subscribeRoomClaims(buzzerRoomId, setRoomClaims);
  }, [viewMode, buzzerRoomId, buzzerRoomSynced]);

  // Listen for live emoji reactions ONLY while enlarged QR popup is open
  useEffect(() => {
    if (viewMode !== 'PLAY' || !buzzerRoomId || !buzzerRoomSynced || !buzzerQrOpen) {
      setFloatingReactions([]);
      reactionTimeoutsRef.current.forEach((id) => window.clearTimeout(id));
      reactionTimeoutsRef.current = [];
      return;
    }
    const unsub = subscribeRoomReactions(buzzerRoomId, (reaction) => {
      setFloatingReactions((prev) => [...prev.slice(-29), reaction]);
      const tId = window.setTimeout(() => {
        setFloatingReactions((prev) => prev.filter((item) => item.id !== reaction.id));
      }, 3100);
      reactionTimeoutsRef.current.push(tId);
    });
    return unsub;
  }, [viewMode, buzzerRoomId, buzzerRoomSynced, buzzerQrOpen]);

  // Listen for buzzes on the active clue epoch
  useEffect(() => {
    if (
      viewMode !== 'PLAY' ||
      !buzzerRoomId ||
      !buzzerRoomSynced ||
      !activeClueInfo?.tileKey ||
      activeClueInfo.awaitingWager
    ) {
      setActiveBuzzes([]);
      return;
    }
    const unsub = subscribeTileBuzzes(buzzerRoomId, activeTileEpoch, (buzzes) => {
      setActiveBuzzes(buzzes);
      if (buzzes.length > 0 && firstBuzzChimeEpochRef.current !== activeTileEpoch) {
        firstBuzzChimeEpochRef.current = activeTileEpoch;
        playSound('buzzHost', soundEnabled);
      }
    });
    return unsub;
  }, [viewMode, buzzerRoomId, buzzerRoomSynced, activeClueInfo?.tileKey, activeClueInfo?.awaitingWager, activeTileEpoch, soundEnabled]);

  const handleActiveClueSync = useCallback((info: ActiveClueSyncInfo | null) => {
    if (!info) {
      lastEpochTileKeyRef.current = '';
      setActiveClueInfo(null);
      setActiveBuzzes([]);
      return;
    }
    const { isNewTile, ...rest } = info;
    if (isNewTile || lastEpochTileKeyRef.current !== info.tileKey) {
      lastEpochTileKeyRef.current = info.tileKey;
      setActiveBuzzes([]);
      setActiveTileEpoch((prev) => prev + 1);
    }
    setActiveClueInfo(rest);
  }, []);

  const handleClearBuzzes = useCallback(() => {
    setActiveBuzzes([]);
    setActiveTileEpoch((prev) => prev + 1);
    showToast('Buzzers reset for this clue.');
  }, [showToast]);

  const buzzerUrl = buzzerRoomId ? buildBuzzerUrl(buzzerRoomId) : '';

  /* ---------------- Builder Mutations ---------------- */
  const handleTitleChange = (title: string) => {
    setGame((prev) => ({ ...prev, title }));
  };

  const handleCategoryTitleChange = (col: number, title: string) => {
    setGame((prev) => ({
      ...prev,
      categories: prev.categories.map((cat, idx) =>
        idx === col ? { ...cat, title } : cat
      ),
    }));
  };

  const handleSaveClue = (updated: Clue, goNext: boolean) => {
    if (!editingTile) return;
    const { col, row } = editingTile;
    setGame((prev) => ({
      ...prev,
      categories: prev.categories.map((cat, cIdx) =>
        cIdx !== col
          ? cat
          : {
              ...cat,
              clues: cat.clues.map((cl, rIdx) => (rIdx === row ? updated : cl)),
            }
      ),
    }));

    if (goNext) {
      const rows = game.categories[0]?.clues.length ?? 5;
      const cols = game.categories.length;
      let nextRow = row + 1;
      let nextCol = col;
      if (nextRow >= rows) {
        nextRow = 0;
        nextCol = (col + 1) % cols;
      }
      setEditingTile({ col: nextCol, row: nextRow });
    } else {
      setEditingTile(null);
    }
  };

  const handleClearClue = () => {
    if (!editingTile) return;
    const { col, row } = editingTile;
    setGame((prev) => ({
      ...prev,
      categories: prev.categories.map((cat, cIdx) =>
        cIdx !== col
          ? cat
          : {
              ...cat,
              clues: cat.clues.map((cl, rIdx) =>
                rIdx === row ? { ...cl, q: '', a: '', dd: false } : cl
              ),
            }
      ),
    }));
    setEditingTile(null);
  };

  const handleChangeColumns = (delta: number) => {
    setGame((prev) => {
      const cols = prev.categories.length;
      const rows = prev.categories[0]?.clues.length ?? 5;
      if (delta > 0 && cols < GAME_CONSTRAINTS.MAX_COLS) {
        return {
          ...prev,
          categories: [
            ...prev.categories,
            {
              title: `Category ${cols + 1}`,
              clues: Array.from({ length: rows }, (_, r) => ({
                q: '',
                a: '',
                pts: (r + 1) * prev.pointStep,
                dd: false,
              })),
            },
          ],
        };
      }
      if (delta < 0 && cols > GAME_CONSTRAINTS.MIN_COLS) {
        return { ...prev, categories: prev.categories.slice(0, -1) };
      }
      return prev;
    });
  };

  const handleChangeRows = (delta: number) => {
    setGame((prev) => {
      const rows = prev.categories[0]?.clues.length ?? 5;
      if (delta > 0 && rows < GAME_CONSTRAINTS.MAX_ROWS) {
        return {
          ...prev,
          categories: prev.categories.map((cat) => ({
            ...cat,
            clues: [
              ...cat.clues,
              { q: '', a: '', pts: (rows + 1) * prev.pointStep, dd: false },
            ],
          })),
        };
      }
      if (delta < 0 && rows > GAME_CONSTRAINTS.MIN_ROWS) {
        return {
          ...prev,
          categories: prev.categories.map((cat) => ({
            ...cat,
            clues: cat.clues.slice(0, -1),
          })),
        };
      }
      return prev;
    });
  };

  const handleTogglePointScale = () => {
    setGame((prev) => {
      const nextStep = prev.pointStep === 100 ? 200 : 100;
      return {
        ...prev,
        pointStep: nextStep,
        categories: prev.categories.map((cat) => ({
          ...cat,
          clues: cat.clues.map((cl, r) => ({ ...cl, pts: (r + 1) * nextStep })),
        })),
      };
    });
  };

  const handleFinalJeopardyChange = (patch: Partial<JeopardyGame['finalJeopardy']>) => {
    setGame((prev) => ({
      ...prev,
      finalJeopardy: { ...prev.finalJeopardy, ...patch },
    }));
  };

  const performResetBlank = (toastText = 'Started a fresh blank game.') => {
    setGame(createBlankGame());
    resetLiveBoardProgress(true);
    setHasLiveSession(false);
    setResultsOpen(false);
    setConfirmNewBlankOpen(false);
    clearBuzzerRoomState(true);
    setViewMode('BUILDER');
    window.history.replaceState(null, '', '/');
    showToast(toastText);
  };

  const handleRequestNewBlank = () => {
    setConfirmNewBlankOpen(true);
  };

  const saveAndResetWithUser = async (activeUser: User) => {
    if (!activeUser.emailVerified) {
      showToast('Please verify your email address before saving to the cloud.');
      setPendingAfterAuth('SAVE_AND_RESET');
      setAuthModalOpen(true);
      return;
    }

    setIsSaving(true);
    try {
      const rows = game.categories[0]?.clues.length ?? 5;
      const safeTitle = game.title.trim() || 'Untitled Jeopardy Game';
      const res = await saveGameToCloud({ ...game, title: safeTitle }, activeUser.uid);

      const updatedHistory = saveLocalHistoryEntry({
        id: res.id,
        title: safeTitle,
        playUrl: res.playUrl,
        editUrl: res.editUrl,
        categoriesCount: game.categories.length,
        rowsCount: rows,
        isCloud: true,
      });
      setLocalHistory(updatedHistory);
      refreshCloudGames(activeUser.uid);
      performResetBlank('Saved game! Started a new blank board.');
    } catch {
      showToast('Could not save game. Your current board was kept.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAndResetBlank = async () => {
    if (!user) {
      setPendingAfterAuth('SAVE_AND_RESET');
      setAuthModalOpen(true);
      return;
    }
    await saveAndResetWithUser(user);
  };

  const handleLoadSample = () => {
    setGame(createWeatherSample());
    resetLiveBoardProgress(true);
    clearBuzzerRoomState(true);
    setHasLiveSession(false);
    setResultsOpen(false);
    window.history.replaceState(null, '', '/');
    setViewMode('BUILDER');
    showToast('Loaded the Weather sample board.');
  };

  const handleImportJsonFile = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const normalized = normalizeGame(parsed);
        setGame({ ...normalized, id: null, ownerId: null });
        resetLiveBoardProgress(true);
        clearBuzzerRoomState(true);
        setHasLiveSession(false);
        setSavedModalOpen(false);
        setViewMode('BUILDER');
        window.history.replaceState(null, '', '/');
        showToast('Imported game from JSON.');
      } catch {
        showToast('Invalid JSON file.');
      }
    };
    reader.readAsText(file);
  };

  /* ---------------- Save & Share URLs ---------------- */
  const saveGameInternal = async (activeUser: User | null) => {
    setIsSaving(true);
    try {
      const rows = game.categories[0]?.clues.length ?? 5;
      const safeTitle = game.title.trim() || 'Untitled Jeopardy Game';

      if (activeUser && activeUser.emailVerified) {
        const res = await saveGameToCloud({ ...game, title: safeTitle }, activeUser.uid);
        setGame((prev) => ({ ...prev, id: res.id, ownerId: activeUser.uid, title: safeTitle }));
        window.history.replaceState(null, '', `/edit/${res.id}`);

        const updatedHistory = saveLocalHistoryEntry({
          id: res.id,
          title: safeTitle,
          playUrl: res.playUrl,
          editUrl: res.editUrl,
          categoriesCount: game.categories.length,
          rowsCount: rows,
          isCloud: true,
        });
        setLocalHistory(updatedHistory);
        setShareUrls({ playUrl: res.playUrl, editUrl: res.editUrl, isCloud: true });
        setShareOpen(true);
        refreshCloudGames(activeUser.uid);
        return;
      }

      // Signed out fallback: instant self-contained compressed URL
      const hashed = await buildHashUrls({ ...game, title: safeTitle });
      window.history.replaceState(null, '', `#edit=${hashed.token}`);
      const updatedHistory = saveLocalHistoryEntry({
        id: hashed.playUrl,
        title: safeTitle,
        playUrl: hashed.playUrl,
        editUrl: hashed.editUrl,
        categoriesCount: game.categories.length,
        rowsCount: rows,
        isCloud: false,
      });
      setLocalHistory(updatedHistory);
      setShareUrls({ playUrl: hashed.playUrl, editUrl: hashed.editUrl, isCloud: false });
      setShareOpen(true);
    } catch {
      showToast('Could not save game. Please try again.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAndShare = () => {
    saveGameInternal(user);
  };

  const handleOpenSignIn = () => {
    setAuthInitialStep('CHOOSE');
    setPendingAfterAuth('NONE');
    setAuthModalOpen(true);
  };

  const handleAuthenticated = async (signedUser: User) => {
    setAuthModalOpen(false);
    setAuthInitialStep('CHOOSE');
    const nextAction = pendingAfterAuth;
    setPendingAfterAuth('NONE');
    showToast(`Signed in as ${signedUser.email ?? 'your account'}.`);

    if (nextAction === 'SAVE_CLOUD') {
      await saveGameInternal(signedUser);
    } else if (nextAction === 'SAVE_AND_RESET') {
      await saveAndResetWithUser(signedUser);
    } else if (nextAction === 'EDIT_ROUTE') {
      await resolveRoute(signedUser);
    }
  };

  const handleSignInAndSaveCloud = () => {
    setPendingAfterAuth('SAVE_CLOUD');
    setAuthModalOpen(true);
  };

  const handleSignOut = async () => {
    await signOutUser();
    // Reset cached buzzer hostId so subsequent guest/signed-out games never inherit a stale UID
    clearBuzzerRoomState(true);
    showToast('Signed out.');
  };

  const handleOpenUrl = async (url: string) => {
    setSavedModalOpen(false);
    try {
      const parsed = new URL(url, window.location.origin);
      const nextRelative = `${parsed.pathname}${parsed.search}${parsed.hash}`;
      window.history.pushState(null, '', nextRelative);
      await resolveRoute(auth.currentUser);
    } catch {
      showToast('Could not open that game URL.');
    }
  };

  const handleCopyUrl = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      showToast('Copied URL to clipboard.');
    } catch {
      showToast('Could not copy URL.');
    }
  };

  const handleDeleteCloud = async (id: string) => {
    try {
      await deleteCloudGame(id);
      setCloudGames((prev) => prev.filter((item) => item.id !== id));
      if (game.id === id) {
        setGame((prev) => ({ ...prev, id: null, ownerId: null }));
        window.history.replaceState(null, '', '/');
      }
      showToast('Deleted cloud game.');
    } catch {
      showToast('Could not delete cloud game.');
    }
  };

  const handleRemoveLocal = (playUrl: string) => {
    setLocalHistory(removeLocalHistoryEntry(playUrl));
  };

  /* ---------------- Live Host Actions (Preserves Progress Across Edit!) ---------------- */
  const handleEnterOrResumePlay = () => {
    // Do NOT wipe progress when returning to an in-progress game!
    setHasLiveSession(true);
    setViewMode('PLAY');
  };

  const handleMarkTileUsed = useCallback((key: string) => {
    setUsedTiles((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);

      const totalTiles = game.categories.length * (game.categories[0]?.clues.length ?? 5);
      if (next.size >= totalTiles && totalTiles > 0) {
        if (game.finalJeopardy.enabled) {
          showToast('All tiles cleared! Ready for Final Jeopardy.');
        } else {
          // Slight delay so the overlay finishes closing cleanly before celebrating
          window.setTimeout(() => {
            playSound('final', soundEnabled);
            setResultsOpen(true);
          }, 220);
        }
      }
      return next;
    });
  }, [game.categories, game.finalJeopardy.enabled, soundEnabled, showToast]);

  const handleToggleTileRestore = useCallback((key: string) => {
    setUsedTiles((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const handleSetTileWager = useCallback((key: string, wager: number) => {
    setTileWagers((prev) => ({ ...prev, [key]: wager }));
  }, []);

  /* ---------------- Teams, Emojis & Players ---------------- */
  const handleSetTeamCount = (count: number) => {
    setTeams((prev) => {
      if (count <= prev.length) return prev.slice(0, count);
      const next = [...prev];
      const usedEmojis = new Set(next.map((t) => t.emoji));
      while (next.length < count) {
        const added = createTeam(next.length, usedEmojis);
        usedEmojis.add(added.emoji);
        next.push(added);
      }
      return next;
    });
  };

  const handleAddTeam = () => {
    setTeams((prev) => {
      if (prev.length >= 10) return prev;
      const usedEmojis = new Set(prev.map((t) => t.emoji));
      return [...prev, createTeam(prev.length, usedEmojis)];
    });
  };

  const handleRemoveTeam = (teamId: string) => {
    setTeams((prev) => prev.filter((t) => t.id !== teamId));
  };

  const handleRenameTeam = (teamId: string, name: string) => {
    setTeams((prev) =>
      prev.map((team) => (team.id === teamId ? { ...team, name } : team))
    );
  };

  const handleSetTeamEmoji = (teamId: string, emoji: string) => {
    setTeams((prev) =>
      prev.map((team) => (team.id === teamId ? { ...team, emoji } : team))
    );
  };

  const handleAddPlayer = (teamId: string, playerName: string) => {
    const trimmed = playerName.trim();
    if (
      !trimmed ||
      trimmed.length > BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN ||
      !BUZZER_CONSTRAINTS.PLAYER_NAME_REGEX.test(trimmed)
    ) {
      return;
    }
    setTeams((prev) => {
      const totalPlayers = prev.reduce((sum, t) => sum + t.players.length, 0);
      if (totalPlayers >= BUZZER_CONSTRAINTS.MAX_PLAYERS) return prev;
      const lower = trimmed.toLowerCase();
      const existsAnywhere = prev.some((t) =>
        t.players.some((p) => p.trim().toLowerCase() === lower)
      );
      if (existsAnywhere) return prev;
      return prev.map((team) =>
        team.id === teamId
          ? { ...team, players: [...team.players, trimmed] }
          : team
      );
    });
  };

  const handleRenamePlayer = (teamId: string, playerIdx: number, name: string) => {
    if (name.length > BUZZER_CONSTRAINTS.MAX_PLAYER_NAME_LEN) return;
    setTeams((prev) => {
      const trimmedLower = name.trim().toLowerCase();
      if (trimmedLower) {
        const duplicate = prev.some((t) =>
          t.players.some(
            (p, i) => !(t.id === teamId && i === playerIdx) && p.trim().toLowerCase() === trimmedLower
          )
        );
        if (duplicate) return prev;
      }
      return prev.map((team) =>
        team.id === teamId
          ? {
              ...team,
              players: team.players.map((p, i) => (i === playerIdx ? name : p)),
            }
          : team
      );
    });
  };

  const handleMovePlayer = (fromTeamId: string, playerIdx: number, toTeamId: string) => {
    if (fromTeamId === toTeamId) return;
    setTeams((prev) => {
      const fromTeam = prev.find((t) => t.id === fromTeamId);
      const playerName = fromTeam?.players[playerIdx];
      if (!fromTeam || !playerName) return prev;

      if (buzzerRoomId && buzzerRoomSynced) {
        const oldClaim = roomClaims[toSafePlayerKey(fromTeamId, playerName)];
        if (oldClaim) {
          hostReleasePlayerClaim(buzzerRoomId, oldClaim);
        }
      }

      return prev.map((team) => {
        if (team.id === fromTeamId) {
          return { ...team, players: team.players.filter((_, i) => i !== playerIdx) };
        }
        if (team.id === toTeamId) {
          return { ...team, players: [...team.players, playerName] };
        }
        return team;
      });
    });
  };

  const handleRemovePlayer = (teamId: string, playerIdx: number) => {
    const targetTeam = teams.find((t) => t.id === teamId);
    const removedName = targetTeam?.players[playerIdx];
    if (removedName && buzzerRoomId && buzzerRoomSynced) {
      const claim = roomClaims[toSafePlayerKey(teamId, removedName)];
      if (claim) {
        hostReleasePlayerClaim(buzzerRoomId, claim);
      }
    }
    setTeams((prev) =>
      prev.map((team) =>
        team.id === teamId
          ? { ...team, players: team.players.filter((_, i) => i !== playerIdx) }
          : team
      )
    );
  };

  const handleUnlockPlayerClaim = async (claim: PlayerClaim) => {
    if (!buzzerRoomId) return;
    await hostReleasePlayerClaim(buzzerRoomId, claim);
    showToast(`${claim.playerName} is now available again.`);
  };

  /* ---------------- Scoring & Duplicate-Award Protection ---------------- */
  const handleAdjustScore = (teamId: string, delta: number) => {
    setTeams((prev) =>
      prev.map((team) =>
        team.id === teamId ? { ...team, score: team.score + delta } : team
      )
    );
    playSound(delta >= 0 ? 'right' : 'wrong', soundEnabled);
  };

  const handleSetScore = (teamId: string, score: number) => {
    setTeams((prev) =>
      prev.map((team) => (team.id === teamId ? { ...team, score } : team))
    );
  };

  const handleAwardTilePoints = (tileKey: string, proposedAwards: Record<string, number>) => {
    const existingForTile = tileAwards[tileKey] ?? {};
    const accepted: Record<string, number> = {};
    let netPositive = false;

    for (const [teamId, delta] of Object.entries(proposedAwards)) {
      if (delta === 0) continue;
      const prevDelta = existingForTile[teamId] ?? 0;
      // Block accidental duplicate positive awards OR duplicate negative deductions on the same tile
      if (delta > 0 && prevDelta > 0) continue;
      if (delta < 0 && prevDelta < 0) continue;
      accepted[teamId] = delta;
      if (delta > 0) netPositive = true;
    }

    const acceptedEntries = Object.entries(accepted);
    if (acceptedEntries.length === 0) {
      showToast('Already awarded on this tile.');
      return;
    }

    setTeams((prev) =>
      prev.map((team) =>
        accepted[team.id] !== undefined
          ? { ...team, score: team.score + accepted[team.id] }
          : team
      )
    );

    setTileAwards((prev) => {
      const current = { ...(prev[tileKey] ?? {}) };
      for (const [teamId, delta] of acceptedEntries) {
        current[teamId] = (current[teamId] ?? 0) + delta;
      }
      return { ...prev, [tileKey]: current };
    });

    playSound(netPositive ? 'right' : 'wrong', soundEnabled);
  };

  const handleUndoTileTeamAward = (tileKey: string, teamId: string) => {
    const prevDelta = tileAwards[tileKey]?.[teamId] ?? 0;
    if (prevDelta === 0) return;

    setTeams((prev) =>
      prev.map((team) =>
        team.id === teamId ? { ...team, score: team.score - prevDelta } : team
      )
    );

    setTileAwards((prev) => {
      const current = { ...(prev[tileKey] ?? {}) };
      delete current[teamId];
      return { ...prev, [tileKey]: current };
    });
  };

  const handleUndoAllTileAwards = (tileKey: string) => {
    const current = tileAwards[tileKey];
    if (!current) return;

    setTeams((prev) =>
      prev.map((team) =>
        current[team.id] ? { ...team, score: team.score - current[team.id] } : team
      )
    );

    setTileAwards((prev) => {
      const next = { ...prev };
      delete next[tileKey];
      return next;
    });
  };

  const handleApplyFinalResults = (deltasByTeamId: FinalJeopardyAwardMap) => {
    // Reverse any previously applied FJ awards so re-running Final Jeopardy never double-counts
    setTeams((prev) =>
      prev.map((team) => {
        const oldDelta = fjAwards[team.id] ?? 0;
        const newDelta = deltasByTeamId[team.id] ?? 0;
        return { ...team, score: team.score - oldDelta + newDelta };
      })
    );
    setFjAwards(deltasByTeamId);
    playSound('final', soundEnabled);
    setResultsOpen(true);
  };

  const handleCopyCurrentPlayUrl = async () => {
    setHostMenuOpen(false);
    if (game.id) {
      await handleCopyUrl(buildCloudUrls(game.id).playUrl);
      return;
    }
    const { playUrl } = await buildHashUrls(game);
    await handleCopyUrl(playUrl);
  };

  const handleCopyBuzzerUrl = async () => {
    setHostMenuOpen(false);
    if (!buzzerUrl) {
      showToast('Buzzer link is still initializing.');
      return;
    }
    await handleCopyUrl(buzzerUrl);
    showToast('Copied Buzzer URL to clipboard.');
  };

  const canEditDirect = !game.ownerId || (user !== null && user.uid === game.ownerId);
  const currentEditingCat = editingTile ? game.categories[editingTile.col] : null;
  const currentEditingClue =
    editingTile && currentEditingCat ? currentEditingCat.clues[editingTile.row] : null;

  return (
    <ErrorBoundary>
      <div className="min-h-screen stage-backdrop text-white">
        {bootLoading ? (
          <div className="min-h-screen flex items-center justify-center">
            <p className="font-display-board text-3xl font-bold text-gold-400 tracking-wide">
              Loading Board...
            </p>
          </div>
        ) : viewMode === 'BUZZER' ? (
          <BuzzerView roomId={buzzerRoomId} />
        ) : editGateState ? (
          <main className="min-h-screen flex items-center justify-center p-6">
            <div className="w-full max-w-md bg-stage-850 border border-stage-600 rounded-2xl p-7 shadow-2xl text-center space-y-5 animate-clue-pop">
              <div className="w-14 h-14 mx-auto rounded-full bg-stage-900 border border-gold-400/60 flex items-center justify-center">
                <Lock className="w-7 h-7 text-gold-400" />
              </div>
              <div className="space-y-2">
                <h1 className="font-display-board text-4xl font-black uppercase text-gold-400 tracking-wide">
                  {editGateState.type === 'SIGN_IN_REQUIRED'
                    ? 'Sign In to Edit'
                    : 'Access Restricted'}
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {editGateState.type === 'SIGN_IN_REQUIRED'
                    ? editGateState.title
                      ? `Sign in as the creator of "${editGateState.title}" to edit this game.`
                      : 'Sign in to access and edit your saved Jeopardy games.'
                    : 'Only the signed-in owner of this game can edit it.'}
                </p>
              </div>
              <div className="flex flex-col gap-2.5 pt-1">
                {editGateState.type === 'SIGN_IN_REQUIRED' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setPendingAfterAuth('EDIT_ROUTE');
                      setAuthModalOpen(true);
                    }}
                    className="w-full px-5 py-3 rounded-xl bg-gold-500 text-stage-950 font-bold text-sm hover:bg-gold-400 transition-colors cursor-pointer"
                  >
                    Sign in
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setEditGateState(null);
                        window.history.replaceState(null, '', '/');
                        setViewMode('BUILDER');
                        setSavedModalOpen(true);
                      }}
                      className="w-full px-5 py-3 rounded-xl bg-gold-500 text-stage-950 font-bold text-sm hover:bg-gold-400 transition-colors cursor-pointer"
                    >
                      Open My Saved Games
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPendingAfterAuth('EDIT_ROUTE');
                        setAuthModalOpen(true);
                      }}
                      className="w-full px-5 py-2.5 rounded-xl bg-stage-800 border border-stage-600 text-white font-semibold text-sm hover:bg-stage-700 transition-colors cursor-pointer"
                    >
                      Switch Account
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditGateState(null);
                    window.history.replaceState(null, '', '/');
                    setViewMode('BUILDER');
                  }}
                  className="text-xs font-semibold text-slate-400 hover:text-white pt-1 cursor-pointer"
                >
                  Return to Home
                </button>
              </div>
            </div>
          </main>
        ) : viewMode === 'BUILDER' && !user ? (
          <main className="min-h-screen flex items-center justify-center p-6">
            <div className="w-full max-w-md bg-stage-850 border border-stage-600 rounded-2xl p-7 shadow-2xl text-center space-y-5 animate-clue-pop">
              <div className="w-14 h-14 mx-auto rounded-full bg-stage-900 border border-gold-400/60 flex items-center justify-center">
                <Lock className="w-7 h-7 text-gold-400" />
              </div>
              <div className="space-y-2">
                <h1 className="font-display-board text-4xl font-black uppercase text-gold-400 tracking-wide">
                  Jeopardy
                </h1>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Sign in to create, edit, and host your own Jeopardy games with live mobile buzzers.
                </p>
              </div>
              <button
                type="button"
                onClick={handleOpenSignIn}
                className="w-full px-5 py-3 rounded-xl bg-gold-500 text-stage-950 font-bold text-sm hover:bg-gold-400 transition-colors cursor-pointer"
              >
                Sign in
              </button>
            </div>
          </main>
        ) : viewMode === 'BUILDER' ? (
          <BuilderView
            game={game}
            user={user}
            cloudGames={cloudGames}
            localHistory={localHistory}
            hasActiveGame={hasLiveSession}
            activePlayedCount={usedTiles.size}
            onTitleChange={handleTitleChange}
            onCategoryTitleChange={handleCategoryTitleChange}
            onOpenTileEditor={(col, row) => setEditingTile({ col, row })}
            onChangeColumns={handleChangeColumns}
            onChangeRows={handleChangeRows}
            onTogglePointScale={handleTogglePointScale}
            onFinalJeopardyChange={handleFinalJeopardyChange}
            onResetBlank={handleRequestNewBlank}
            onLoadSample={handleLoadSample}
            onPreviewPlay={handleEnterOrResumePlay}
            onSaveAndShare={handleSaveAndShare}
            isSaving={isSaving}
            onGoHome={() => {
              setViewMode('BUILDER');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onImportJsonFile={handleImportJsonFile}
            onOpenSavedModal={() => setSavedModalOpen(true)}
            onSignIn={handleOpenSignIn}
            onSignOut={handleSignOut}
            onOpenUrl={handleOpenUrl}
          />
        ) : (
          <PlayView
            game={game}
            teams={teams}
            usedTiles={usedTiles}
            tileAwards={tileAwards}
            tileWagers={tileWagers}
            soundEnabled={soundEnabled}
            buzzerUrl={buzzerUrl}
            activeBuzzes={activeBuzzes}
            isModalOpen={
              hostMenuOpen ||
              teamManagerOpen ||
              fjOpen ||
              resultsOpen ||
              buzzerQrOpen ||
              authModalOpen ||
              confirmNewBlankOpen ||
              savedModalOpen ||
              shareOpen
            }
            onOpenHostMenu={() => setHostMenuOpen(true)}
            onOpenTeamManager={() => setTeamManagerOpen(true)}
            onOpenFinalJeopardy={() => setFjOpen(true)}
            onOpenResults={() => {
              playSound('final', soundEnabled);
              setResultsOpen(true);
            }}
            onOpenBuzzerQr={() => setBuzzerQrOpen(true)}
            onClearBuzzes={handleClearBuzzes}
            onActiveClueSync={handleActiveClueSync}
            onMarkTileUsed={handleMarkTileUsed}
            onSetTileWager={handleSetTileWager}
            onToggleTileRestore={handleToggleTileRestore}
            onSetTeamCount={handleSetTeamCount}
            onRenameTeam={handleRenameTeam}
            onSetTeamEmoji={handleSetTeamEmoji}
            onAdjustScore={handleAdjustScore}
            onSetScore={handleSetScore}
            onAwardTilePoints={handleAwardTilePoints}
            onUndoTileTeamAward={handleUndoTileTeamAward}
            onUndoAllTileAwards={handleUndoAllTileAwards}
            onActiveOverlayChange={setClueOverlayOpen}
            revealSignal={revealSignal}
            closeSignal={closeSignal}
          />
        )}

        {/* Modals */}
        {currentEditingCat && currentEditingClue && (
          <ClueEditorModal
            open={Boolean(editingTile)}
            categoryTitle={currentEditingCat.title}
            clue={currentEditingClue}
            onClose={() => setEditingTile(null)}
            onSave={handleSaveClue}
            onClear={handleClearClue}
          />
        )}

        <ShareUrlModal
          open={shareOpen}
          gameTitle={game.title}
          playUrl={shareUrls.playUrl}
          editUrl={shareUrls.editUrl}
          isCloud={shareUrls.isCloud}
          isSignedIn={Boolean(user)}
          isSavingToCloud={isSaving}
          onClose={() => setShareOpen(false)}
          onOpenPlayNow={() => {
            setShareOpen(false);
            handleOpenUrl(shareUrls.playUrl);
          }}
          onSignInAndSaveCloud={handleSignInAndSaveCloud}
        />

        <SavedGamesModal
          open={savedModalOpen}
          user={user}
          cloudGames={cloudGames}
          localHistory={localHistory}
          loadingCloud={loadingCloud}
          onClose={() => setSavedModalOpen(false)}
          onSignIn={handleOpenSignIn}
          onSignOut={handleSignOut}
          onOpenUrl={handleOpenUrl}
          onCopyUrl={handleCopyUrl}
          onDeleteCloudGame={handleDeleteCloud}
          onRemoveLocalEntry={handleRemoveLocal}
          onImportJsonFile={handleImportJsonFile}
        />

        <TeamManagerModal
          open={teamManagerOpen}
          teams={teams}
          claims={roomClaims}
          onClose={() => setTeamManagerOpen(false)}
          onAddTeam={handleAddTeam}
          onRemoveTeam={handleRemoveTeam}
          onRenameTeam={handleRenameTeam}
          onSetTeamEmoji={handleSetTeamEmoji}
          onAddPlayer={handleAddPlayer}
          onRenamePlayer={handleRenamePlayer}
          onMovePlayer={handleMovePlayer}
          onRemovePlayer={handleRemovePlayer}
          onUnlockPlayerClaim={handleUnlockPlayerClaim}
        />

        <HostMenuModal
          open={hostMenuOpen}
          canEditDirect={canEditDirect && Boolean(user)}
          soundEnabled={soundEnabled}
          onToggleSound={() => setSoundEnabled((prev) => !prev)}
          onClose={() => setHostMenuOpen(false)}
          onEditGame={() => {
            setHostMenuOpen(false);
            setHasLiveSession(true);
            setViewMode('BUILDER');
          }}
          onDuplicateGame={() => {
            setHostMenuOpen(false);
            if (!user) {
              setPendingAfterAuth('NONE');
              setAuthModalOpen(true);
              return;
            }
            setGame((prev) => ({ ...prev, id: null, ownerId: null }));
            clearBuzzerRoomState(true);
            setHasLiveSession(true);
            window.history.replaceState(null, '', '/');
            setViewMode('BUILDER');
            showToast('Created an editable copy with your live progress kept.');
          }}
          onOpenTeamManager={() => {
            setHostMenuOpen(false);
            setTeamManagerOpen(true);
          }}
          onOpenResults={() => {
            setHostMenuOpen(false);
            playSound('final', soundEnabled);
            setResultsOpen(true);
          }}
          onResetProgress={() => {
            setHostMenuOpen(false);
            resetLiveBoardProgress(true);
            if (buzzerRoomId && buzzerRoomSynced && user) {
              cleanupRoomTransientData(buzzerRoomId);
            }
            setResultsOpen(false);
            showToast('Board and scores reset.');
          }}
          onCopyPlayUrl={handleCopyCurrentPlayUrl}
          onCopyBuzzerUrl={handleCopyBuzzerUrl}
          onCreateNew={() => {
            setHostMenuOpen(false);
            handleRequestNewBlank();
          }}
        />

        <BuzzerQrModal
          open={buzzerQrOpen}
          isSignedIn={Boolean(user)}
          buzzerUrl={buzzerUrl}
          gameTitle={game.title}
          playerCount={teams.reduce((sum, t) => sum + t.players.length, 0)}
          reactions={floatingReactions}
          onClose={() => setBuzzerQrOpen(false)}
          onCopyUrl={handleCopyBuzzerUrl}
          onSignIn={() => {
            setBuzzerQrOpen(false);
            handleOpenSignIn();
          }}
        />

        <ConfirmNewBlankModal
          open={confirmNewBlankOpen}
          isSignedIn={Boolean(user)}
          isSaving={isSaving}
          onCancel={() => setConfirmNewBlankOpen(false)}
          onResetWithoutSaving={() => performResetBlank()}
          onSaveAndReset={handleSaveAndResetBlank}
        />

        <AuthModal
          open={authModalOpen}
          initialStep={authInitialStep}
          onClose={() => {
            setAuthModalOpen(false);
            setAuthInitialStep('CHOOSE');
            setPendingAfterAuth('NONE');
          }}
          onAuthenticated={handleAuthenticated}
        />

        <FinalJeopardyModal
          open={fjOpen}
          finalJeopardy={game.finalJeopardy}
          teams={teams}
          onClose={() => setFjOpen(false)}
          onApplyResults={handleApplyFinalResults}
        />

        <GameResultsModal
          open={resultsOpen}
          game={game}
          teams={teams}
          tileAwards={tileAwards}
          fjAwards={fjAwards}
          pointStep={game.pointStep}
          onClose={() => setResultsOpen(false)}
          onAdjustScore={handleAdjustScore}
          onSetScore={handleSetScore}
          onEditGame={() => {
            setResultsOpen(false);
            setHasLiveSession(true);
            setViewMode('BUILDER');
          }}
          onPlayAgain={() => {
            setResultsOpen(false);
            resetLiveBoardProgress(true);
            if (buzzerRoomId && buzzerRoomSynced && user) {
              cleanupRoomTransientData(buzzerRoomId);
            }
            showToast('Ready for a fresh round!');
          }}
        />

        {/* Printable Host Answer Key */}
        <PrintAnswerKey game={game} />

        {/* Transient Toast */}
        {toastMsg && (
          <div className="no-print fixed bottom-6 left-1/2 -translate-x-1/2 z-[100] bg-gold-500 text-stage-950 font-bold text-sm px-5 py-2.5 rounded-lg shadow-xl">
            {toastMsg}
          </div>
        )}
      </div>
    </ErrorBoundary>
  );
}
