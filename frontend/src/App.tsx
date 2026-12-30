import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { MatchArena } from "./pages/MatchArena";
import { OnlineInviteGate } from "./components/OnlineInviteGate";
import { OnlinePvpArena } from "./pages/OnlinePvpArena";
import { AuthPanel } from "./components/common/AuthPanel";
import {
  api,
  getRefreshToken,
  getSessionToken,
  realtime,
  setRefreshToken,
  setSessionToken,
  type ServerSafeAccount,
} from "./services/api";

const PaymentsPanel = lazy(() =>
  import("./components/PaymentsPanel").then((m) => ({
    default: m.PaymentsPanel,
  })),
);
const AdminPaymentsPanel = lazy(() =>
  import("./components/admin/AdminPaymentsPanel").then((m) => ({
    default: m.AdminPaymentsPanel,
  })),
);
const SocialView = lazy(() =>
  import("./pages/SocialView").then((m) => ({ default: m.SocialView })),
);
const StoreView = lazy(() =>
  import("./pages/StoreView").then((m) => ({ default: m.StoreView })),
);
const GuideView = lazy(() =>
  import("./pages/GuideView").then((m) => ({ default: m.GuideView })),
);

import {
  applyBomb,
  applyDrawLine,
  applyShield,
  applySwap,
  createLogEntry,
  createMatch,
  getLegalEdges,
  resolveSuddenDeathTimeout,
} from "./game/engine";
import { chooseAiMove } from "./game/ai";
import { soundEngine } from "./game/audio";
import {
  getOpponentRating,
  getRankTier,
  getStreakMultiplier,
  updateGlicko2,
} from "./game/glicko2";
import {
  applyWalletLedger,
  createInitialAppState,
  loadAppState,
  randomPowerUp,
  saveAppState,
} from "./game/storage";
import { DAILY_GAUNTLET, getDateSeed, WEEKLY_GAUNTLET } from "./game/gauntlets";
import { TERRITORY_MILESTONES } from "./domain/catalog";
import {
  createAuditEvent,
  generateSyntheticCollusionFlags,
  isAccountHeld,
} from "./domain/auditAndSecurity";
import {
  buildRegulatoryExport,
  checkVelocityLimits,
  screenSanctions,
  simulateTournament,
  triggerSyntheticSar,
} from "./domain/compliance";
import { generateTelegramOtp } from "./domain/payments";
import {
  ALL_PLAYER_IDS,
  ALL_POWERUPS,
  AdminBankAccount,
  AiDifficulty,
  AppState,
  CosmeticItem,
  DepositReceipt,
  FeatureFlags,
  GameMode,
  GameRoomState,
  GauntletStage,
  GridSize,
  ManualWithdrawal,
  MatchRecord,
  MatchRewardSummary,
  MatchTier,
  PLAYER_PALETTE,
  POWERUP_CATALOG,
  PlayerId,
  PowerUpMode,
  PowerUpType,
  ProtocolLogEntry,
  RecordedMoveEvent,
  RegulatoryExport,
  TelegramNotification,
  TournamentTierConfig,
} from "./game/types";

type Tab = "play" | "social" | "store" | "guide" | "ops";

export default function App() {
  const initialRoomCode = (() => {
    try {
      const code =
        new URLSearchParams(window.location.search).get("room") ?? "";
      return code.trim().toUpperCase();
    } catch {
      return "";
    }
  })();

  const [tab, setTab] = useState<Tab>("play");
  const [playSubMode, setPlaySubMode] = useState<"PRACTICE" | "ONLINE">(
    initialRoomCode ? "ONLINE" : "PRACTICE",
  );
  const [inviteCode, setInviteCode] = useState(initialRoomCode);
  const [walletSubTab, setWalletSubTab] = useState<"ETB" | "COSMETICS">("ETB");
  const [superAdminClaimed, setSuperAdminClaimed] = useState<boolean>(true);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [authAccount, setAuthAccount] = useState<ServerSafeAccount | null>(
    null,
  );
  const [showAuthModal, setShowAuthModal] = useState(false);
  const [toast, setToast] = useState<{
    msg: string;
    tone: "ok" | "err" | "warn";
  } | null>(null);
  const [appState, setAppState] = useState<AppState>(() => loadAppState());

  const role = authAccount?.role ?? "GUEST";
  const isGuest = role === "GUEST" || Boolean(authAccount?.isGuest);
  const isRegistered = Boolean(authAccount && !isGuest);
  const isStaff = role === "ADMIN" || role === "SUPER_ADMIN";
  const isSuperAdmin = role === "SUPER_ADMIN";

  const navItems: Array<{ id: Tab; label: string }> = isSuperAdmin
    ? [
        { id: "ops", label: "Super Admin" },
        { id: "play", label: "Play" },
        { id: "guide", label: "Guide" },
      ]
    : role === "ADMIN"
      ? [
          { id: "ops", label: "Admin Desk" },
          { id: "play", label: "Play" },
          { id: "guide", label: "Guide" },
        ]
      : role === "PLAYER"
        ? [
            { id: "play", label: "Play" },
            { id: "store", label: "Wallet" },
            { id: "social", label: "Social" },
            { id: "guide", label: "Guide" },
          ]
        : [
            { id: "play", label: "Play" },
            { id: "store", label: "Wallet" },
            { id: "guide", label: "Guide" },
          ];

  const notify = useCallback(
    (msg: string, tone: "ok" | "err" | "warn" = "ok") => {
      setToast({ msg, tone });
      window.setTimeout(() => {
        setToast((curr) => (curr?.msg === msg ? null : curr));
      }, 4500);
    },
    [],
  );

  const syncAccountIntoAppState = useCallback(
    (acc: ServerSafeAccount, resetProfile = false) => {
      setAppState((prev) => {
        const base = resetProfile ? createInitialAppState() : prev;
        return {
          ...base,
          rating: acc.rating ?? 0,
          rd: acc.rd ?? 200,
          volatility: acc.volatility ?? 0.06,
          wins: acc.wins ?? 0,
          losses: acc.losses ?? 0,
          winStreak: acc.winStreak ?? 0,
          bestWinStreak: acc.bestWinStreak ?? 0,
          totalHomesClaimed: acc.totalHomesClaimed ?? 0,
          premiumHomesClaimed: acc.premiumHomesClaimed ?? 0,
          claimedMilestones: acc.claimedMilestones ?? [],
          walletBalance: acc.coinBalance ?? 0,
          activeClanId: acc.activeClanId ?? null,
          dailyDonatedCoins: acc.dailyDonatedCoins ?? 0,
          ownedCosmetics: acc.ownedCosmetics?.length
            ? acc.ownedCosmetics
            : base.ownedCosmetics,
          equippedCosmetics: acc.equippedCosmetics ?? base.equippedCosmetics,
          inventory: acc.inventory ?? {
            HAMMER: 0,
            SHIELD: 0,
            SWAP: 0,
            BOMB: 0,
          },
          defaultLoadout: acc.defaultLoadout ?? [],
          etbWallet: {
            ...base.etbWallet,
            availableEtb: acc.availableEtb ?? 0,
            bonusEtb: acc.bonusEtb ?? 0,
            lockedEtb: acc.lockedEtb ?? 0,
            vipTier: acc.vipTier ?? "BRONZE",
          },
          account: {
            ...base.account,
            id: acc.id,
            displayName: acc.displayName || "Player",
            email: acc.email || "",
          },
        };
      });
    },
    [],
  );

  const handleAuthenticated = useCallback(
    (acc: ServerSafeAccount, showWelcome = false) => {
      setAuthAccount(acc);
      syncAccountIntoAppState(acc, true);
      if (acc.role === "SUPER_ADMIN") setSuperAdminClaimed(true);
      setShowAuthModal(false);
      realtime.connect();
      if (acc.role === "ADMIN" || acc.role === "SUPER_ADMIN") {
        setTab("ops");
      } else {
        setTab((curr) => (curr === "ops" ? "play" : curr));
      }
      if (showWelcome) {
        const label =
          acc.role === "SUPER_ADMIN"
            ? "Super Admin"
            : acc.role === "ADMIN"
              ? "Admin Desk"
              : acc.role === "GUEST" || acc.isGuest
                ? "Guest · Free Play"
                : "Player";
        notify(`Signed in as ${acc.displayName} (${label}).`, "ok");
      }
    },
    [notify, syncAccountIntoAppState],
  );

  useEffect(() => {
    if (tab === "ops" && !isStaff) {
      setTab("play");
    }
  }, [tab, isStaff]);

  useEffect(() => {
    void api
      .authStatus()
      .then((s) => {
        setSuperAdminClaimed(s.superAdminClaimed);
        if (!s.superAdminClaimed) {
          setShowAuthModal(true);
        }
      })
      .catch(() => undefined)
      .finally(() => setAuthLoaded(true));
  }, []);
  useEffect(() => {
    const token = getSessionToken();
    const refreshTok = getRefreshToken();
    if (!token && !refreshTok) return;
  
    let cancelled = false;
    async function restoreSession() {
      try {
        if (token) {
          const meRes = await api.me();
          if (!cancelled) {
            handleAuthenticated(meRes.account, false);
          }
          return;
        }
      } catch {
        // Token may be expired; try refresh token below
      }
  
      if (refreshTok) {
        try {
          const refRes = await api.refreshSession(refreshTok);
          setSessionToken(refRes.token);
          setRefreshToken(refRes.refreshToken);
          if (!cancelled) {
            handleAuthenticated(refRes.account, false);
          }
          return;
        } catch {
          // Refresh token invalid/expired
        }
      }
  
      if (!cancelled) {
        setSessionToken(null);
        setRefreshToken(null);
      }
    }
  
    void restoreSession();
    return () => {
      cancelled = true;
    };
  }, [handleAuthenticated]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const oidcStatus = params.get("oidc");
    const oidcError = params.get("oidc_error");
    if (!oidcStatus && !oidcError) return;

    params.delete("oidc");
    params.delete("oidc_error");
    const cleanSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ""}${window.location.hash}`;
    window.history.replaceState({}, "", cleanUrl);

    if (oidcError) {
      notify(oidcError, "err");
      setShowAuthModal(true);
      return;
    }

    if (oidcStatus === "success") {
      void api
        .oidcExchangeSession()
        .then((res) => {
          setSessionToken(res.token);
          setRefreshToken(res.refreshToken ?? null);
          handleAuthenticated(res.account, true);
        })
        .catch((err) => {
          notify(
            err instanceof Error
              ? err.message
              : "Could not complete verified sign-in.",
            "err",
          );
          setShowAuthModal(true);
        });
    }
  }, [handleAuthenticated, notify]);

  useEffect(() => {
    if (!authAccount) return;
    realtime.connect();
    const unsub = realtime.subscribe((type, payload) => {
      if (
        type === "account:updated" &&
        payload &&
        typeof payload === "object"
      ) {
        const nextAcc = payload as ServerSafeAccount;
        setAuthAccount(nextAcc);
        syncAccountIntoAppState(nextAcc);
      }
    });
    return unsub;
  }, [authAccount, syncAccountIntoAppState]);

  const [pendingConfig, setPendingConfig] = useState<{
    gridSize: GridSize;
    mode: GameMode;
    aiDifficulty: AiDifficulty;
    playerCount: 2 | 3 | 4;
    playerNames: Record<PlayerId, string>;
    powerUpMode: PowerUpMode;
    turnDurationSec: number;
    loadout: PowerUpType[];
  }>(() => ({
    gridSize: 4,
    mode: "LOCAL",
    aiDifficulty: "PRO",
    playerCount: 2,
    playerNames: {
      P1: PLAYER_PALETTE.P1.label,
      P2: PLAYER_PALETTE.P2.label,
      P3: PLAYER_PALETTE.P3.label,
      P4: PLAYER_PALETTE.P4.label,
      P5: PLAYER_PALETTE.P5.label,
      P6: PLAYER_PALETTE.P6.label,
      P7: PLAYER_PALETTE.P7.label,
      P8: PLAYER_PALETTE.P8.label,
      P9: PLAYER_PALETTE.P9.label,
      P10: PLAYER_PALETTE.P10.label,
      P11: PLAYER_PALETTE.P11.label,
      P12: PLAYER_PALETTE.P12.label,
    },
    powerUpMode: "ALL_4",
    turnDurationSec: 30,
    loadout: [...ALL_POWERUPS],
  }));

  const [gameState, setGameState] = useState<GameRoomState>(() =>
    createMatch({
      gridSize: 4,
      mode: "LOCAL",
      aiDifficulty: "PRO",
      playerCount: 2,
      powerUpMode: "ALL_4",
      turnDurationSec: 30,
    }),
  );
  const [logs, setLogs] = useState<ProtocolLogEntry[]>(() => [
    createLogEntry(
      "S->C",
      "STATE_PATCH",
      "Match initialized · 4×4 board ready",
      {
        gridSize: 4,
        phase: "ACTIVE",
      },
    ),
  ]);
  const [activePowerUp, setActivePowerUp] = useState<PowerUpType | null>(null);
  const [swapOwnHomeId, setSwapOwnHomeId] = useState<string | null>(null);
  const [pendingEdgeId, setPendingEdgeId] = useState<string | null>(null);
  const [rejectedEdgeId, setRejectedEdgeId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    kind: "info" | "error" | "warn";
    text: string;
  } | null>(null);
  const [showChainHints, setShowChainHints] = useState(true);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [aiThinking, setAiThinking] = useState(false);
  const [simulatedLatencyMs, setSimulatedLatencyMs] = useState(0);
  const [lastEmote, setLastEmote] = useState<string | null>(null);
  const [emoteCooldown, setEmoteCooldown] = useState(0);
  const [rewardSummary, setRewardSummary] = useState<MatchRewardSummary | null>(
    null,
  );

  const rewardedMatchIdRef = useRef<string | null>(null);
  const moveEventsRef = useRef<RecordedMoveEvent[]>([]);
  const initialLoadoutsRef = useRef<{ p1: PowerUpType[]; p2: PowerUpType[] }>({
    p1: [...ALL_POWERUPS],
    p2: [...ALL_POWERUPS],
  });
  const snapshotRef = useRef<GameRoomState | null>(null);

  useEffect(() => {
    soundEngine.enabled = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    saveAppState(appState);
  }, [appState]);

  useEffect(() => {
    if (emoteCooldown <= 0) return;
    const t = window.setTimeout(
      () => setEmoteCooldown((c) => Math.max(0, c - 1)),
      1000,
    );
    return () => window.clearTimeout(t);
  }, [emoteCooldown]);

  const recordAudit = useCallback(
    (
      type: string,
      payload: Record<string, unknown>,
      opts?: { matchId?: string; accountId?: string },
    ) => {
      void createAuditEvent(type, payload, opts).then((ev) => {
        setAppState((prev) => ({
          ...prev,
          auditEvents: [ev, ...prev.auditEvents].slice(0, 120),
        }));
      });
    },
    [],
  );

  const appendLogs = useCallback((entries: ProtocolLogEntry[]) => {
    setLogs((prev) => [...entries.slice().reverse(), ...prev].slice(0, 60));
  }, []);

  const flashBanner = useCallback(
    (kind: "info" | "error" | "warn", text: string) => {
      setStatusBanner({ kind, text });
    },
    [],
  );

  // Process rewards, double-entry ledger, territory milestones, clan contribution & MatchRecord
  const handleMatchEnd = useCallback(
    (ended: GameRoomState) => {
      if (ended.phase !== "ENDED") return;
      if (rewardedMatchIdRef.current === ended.matchId) return;
      rewardedMatchIdRef.current = ended.matchId;

      const won = ended.winner === "P1";
      soundEngine.playVictory(won);

      const record: MatchRecord = {
        matchId: ended.matchId,
        gridSize: ended.gridSize,
        seed: ended.seed,
        mode: ended.mode,
        aiDifficulty: ended.aiDifficulty,
        p1Score: ended.scores.P1.totalPoints,
        p2Score: ended.scores.P2.totalPoints,
        p1Homes: ended.scores.P1.homes,
        winner: ended.winner ?? "P2",
        tiebreaker: ended.tiebreaker,
        startedAt: new Date(Date.now() - 60000).toISOString(),
        endedAt: new Date().toISOString(),
        events: [...moveEventsRef.current],
        p1InitialLoadout: [...initialLoadoutsRef.current.p1],
        p2InitialLoadout: [...initialLoadoutsRef.current.p2],
      };

      const gauntlet = [...DAILY_GAUNTLET, ...WEEKLY_GAUNTLET].find(
        (g) => g.id === ended.gauntletId,
      );
      const streakFireBonus = ended.streaks.P1.fireActive;
      const earnedPowerUp: PowerUpType | null =
        (won && gauntlet?.rewardPowerUp) ||
        (won && streakFireBonus ? randomPowerUp() : null);

      recordAudit(
        "MATCH_ENDED",
        {
          matchId: ended.matchId,
          winner: ended.winner,
          p1Score: ended.scores.P1.totalPoints,
          p2Score: ended.scores.P2.totalPoints,
          tiebreaker: ended.tiebreaker ?? null,
        },
        { matchId: ended.matchId, accountId: appState.account.id },
      );

      if (ended.mode === "LOCAL") {
        setRewardSummary({
          won: ended.winner === "P1",
          ratingBefore: appState.rating,
          ratingAfter: appState.rating,
          ratingDelta: 0,
          streakMultiplier: 1,
          streakFireBonus: false,
          coinsEarned: 0,
          earnedPowerUp: null,
          gauntletCompletedTitle: null,
          milestonesClaimed: [],
          rankBefore: getRankTier(appState.rating),
          rankAfter: getRankTier(appState.rating),
        });
        setAppState((prev) => ({
          ...prev,
          matchHistory: [record, ...prev.matchHistory].slice(0, 30),
        }));
        return;
      }

      setAppState((prev) => {
        const opp = getOpponentRating(ended.aiDifficulty);
        const nextStreak = won ? prev.winStreak + 1 : 0;
        const ratingBefore = prev.rating;
        const rankBefore = getRankTier(ratingBefore);
        const glicko = updateGlicko2(
          prev.rating,
          prev.rd,
          prev.volatility,
          opp.rating,
          opp.rd,
          won,
          nextStreak,
          streakFireBonus,
        );
        const rankAfter = getRankTier(glicko.rating);

        // v3 §3.1 double-entry earn rules (+10 win / +3 loss + gauntlet rewards)
        let working = { ...prev };
        let totalCoins = 0;
        const matchCoinDelta = won ? 10 : 3;
        const w1 = applyWalletLedger(
          working,
          matchCoinDelta,
          won ? "MATCH_WIN" : "MATCH_LOSS",
          ended.matchId,
        );
        working = {
          ...working,
          walletBalance: w1.walletBalance,
          ledger: w1.ledger,
        };
        totalCoins += matchCoinDelta;

        const alreadyCleared = gauntlet
          ? working.completedGauntlets.includes(gauntlet.id)
          : true;
        if (won && gauntlet && !alreadyCleared) {
          const wg = applyWalletLedger(
            working,
            gauntlet.rewardCoins,
            "GAUNTLET_REWARD",
            gauntlet.id,
          );
          working = {
            ...working,
            walletBalance: wg.walletBalance,
            ledger: wg.ledger,
          };
          totalCoins += gauntlet.rewardCoins;
        }

        // Territory Map milestone rewards (10, 25, 50, 100, 200 homes)
        const newTotalHomes = working.totalHomesClaimed + ended.scores.P1.homes;
        const milestonesClaimed: number[] = [];
        const nextClaimedMilestones = [...working.claimedMilestones];
        const nextOwnedCosmetics = [...working.ownedCosmetics];

        for (const m of TERRITORY_MILESTONES) {
          if (newTotalHomes >= m.at && !nextClaimedMilestones.includes(m.at)) {
            nextClaimedMilestones.push(m.at);
            milestonesClaimed.push(m.at);
            const wm = applyWalletLedger(
              working,
              m.coins,
              "TERRITORY_MILESTONE",
              `milestone_${m.at}`,
            );
            working = {
              ...working,
              walletBalance: wm.walletBalance,
              ledger: wm.ledger,
            };
            totalCoins += m.coins;
            if (m.cosmeticId && !nextOwnedCosmetics.includes(m.cosmeticId)) {
              nextOwnedCosmetics.push(m.cosmeticId);
            }
          }
        }

        if (
          won &&
          gauntlet?.rewardCosmeticId &&
          !nextOwnedCosmetics.includes(gauntlet.rewardCosmeticId)
        ) {
          nextOwnedCosmetics.push(gauntlet.rewardCosmeticId);
        }

        const nextInventory = { ...working.inventory };
        if (earnedPowerUp) {
          nextInventory[earnedPowerUp] =
            (nextInventory[earnedPowerUp] ?? 0) + 1;
        }

        // Update clan weekly collective homes
        const nextClans = working.clans.map((c) => {
          if (c.id !== working.activeClanId) return c;
          return {
            ...c,
            weeklyHomes: c.weeklyHomes + ended.scores.P1.homes,
            members: c.members.map((mem) =>
              mem.accountId === working.account.id
                ? {
                    ...mem,
                    homesContributed:
                      mem.homesContributed + ended.scores.P1.homes,
                  }
                : mem,
            ),
          };
        });

        setRewardSummary({
          won,
          ratingBefore,
          ratingAfter: glicko.rating,
          ratingDelta: glicko.delta,
          streakMultiplier: won ? getStreakMultiplier(nextStreak) : 1,
          streakFireBonus,
          coinsEarned: totalCoins,
          earnedPowerUp,
          gauntletCompletedTitle:
            won && gauntlet && !alreadyCleared ? gauntlet.title : null,
          milestonesClaimed,
          rankBefore,
          rankAfter,
        });

        return {
          ...working,
          rating: glicko.rating,
          rd: glicko.rd,
          volatility: glicko.volatility,
          wins: working.wins + (won ? 1 : 0),
          losses: working.losses + (won ? 0 : 1),
          winStreak: nextStreak,
          bestWinStreak: Math.max(working.bestWinStreak, nextStreak),
          totalHomesClaimed: newTotalHomes,
          premiumHomesClaimed:
            working.premiumHomesClaimed + ended.scores.P1.premiumHomes,
          claimedMilestones: nextClaimedMilestones,
          ownedCosmetics: nextOwnedCosmetics,
          doubleCrosses: working.doubleCrosses + ended.stats.doubleCrosses,
          chainsForced: working.chainsForced + ended.stats.chainsForced,
          suddenDeathWins:
            working.suddenDeathWins +
            (won && ended.suddenDeathTriggered ? 1 : 0),
          inventory: nextInventory,
          completedGauntlets:
            won && gauntlet && !alreadyCleared
              ? [...working.completedGauntlets, gauntlet.id]
              : working.completedGauntlets,
          matchHistory: [record, ...working.matchHistory].slice(0, 30),
          turnTimingsMs: [
            ...working.turnTimingsMs,
            ...ended.p1TurnTimingsMs,
          ].slice(-120),
          clans: nextClans,
          etbWallet: {
            ...working.etbWallet,
            roundsSinceLastDeposit:
              working.etbWallet.roundsSinceLastDeposit + 1,
          },
        };
      });
    },
    [appState.account.id, appState.rating, recordAudit],
  );

  const commitResult = useCallback(
    (
      res: ReturnType<typeof applyDrawLine>,
      attemptedEdgeId?: string,
      recordedEvent?: Omit<RecordedMoveEvent, "seq" | "timestamp">,
    ) => {
      appendLogs(res.events);
      setPendingEdgeId(null);

      if (!res.ok) {
        soundEngine.playReject();
        if (attemptedEdgeId) {
          setRejectedEdgeId(attemptedEdgeId);
          setTimeout(
            () =>
              setRejectedEdgeId((curr) =>
                curr === attemptedEdgeId ? null : curr,
              ),
            360,
          );
        }
        flashBanner(
          "error",
          `${res.errorCode ? `${res.errorCode}: ` : ""}${res.reason ?? "Move rejected."}`,
        );
        setGameState(res.state);
        return;
      }

      snapshotRef.current = res.state;
      if (recordedEvent) {
        moveEventsRef.current.push({
          ...recordedEvent,
          seq: moveEventsRef.current.length + 1,
          timestamp: new Date().toISOString(),
        });
      }

      setGameState(res.state);
      setActivePowerUp(null);
      setSwapOwnHomeId(null);

      if (res.state.phase === "SUDDEN_DEATH" && !res.state.lastEdgeId) {
        soundEngine.playSuddenDeath();
        flashBanner(
          "warn",
          "Tied board! Sudden Death 60s Lightning Round started.",
        );
      } else if (res.claimedHomeIds.length > 0) {
        const hadPremium = res.claimedHomeIds.some(
          (hid) => res.state.homes[hid]?.isPremium,
        );
        const streakFire =
          res.state.streaks[res.state.activePlayer]?.fireActive ?? false;
        soundEngine.playClaim(hadPremium, streakFire);
        setStatusBanner(
          res.grantedExtraTurn
            ? {
                kind: "info",
                text: `Claimed ${res.claimedHomeIds.length} home${res.claimedHomeIds.length > 1 ? "s" : ""} — extra turn earned.`,
              }
            : {
                kind: "warn",
                text: res.state.noExtraTurnModifier
                  ? "NO_EXTRA_TURN modifier active — turn passed."
                  : "Hammer completed a home — no extra turn granted.",
              },
        );
      } else {
        soundEngine.playLinePlace();
        setStatusBanner(null);
      }

      if (res.state.phase === "ENDED") {
        handleMatchEnd(res.state);
      }
    },
    [appendLogs, flashBanner, handleMatchEnd],
  );

  const startNewMatch = useCallback(
    (opts?: { modeOverride?: GameMode }) => {
      const mode = opts?.modeOverride ?? pendingConfig.mode;
      const effectivePowerUpMode: PowerUpMode = appState.flags.FEATURE_POWERUPS
        ? pendingConfig.powerUpMode
        : "NONE";
      const playerCount: 2 | 3 | 4 =
        mode === "AI" ? 2 : pendingConfig.playerCount;
      const playerOrder = ALL_PLAYER_IDS.slice(0, playerCount);
      const next = createMatch({
        gridSize: pendingConfig.gridSize,
        mode,
        aiDifficulty: pendingConfig.aiDifficulty,
        playerCount,
        playerOrder,
        playerNames:
          mode === "AI"
            ? {
                ...pendingConfig.playerNames,
                P1:
                  authAccount?.displayName ||
                  pendingConfig.playerNames.P1 ||
                  "Player 1",
                P2: `AI (${pendingConfig.aiDifficulty})`,
              }
            : pendingConfig.playerNames,
        powerUpMode: effectivePowerUpMode,
        turnDurationSec: pendingConfig.turnDurationSec,
        p1Loadout:
          effectivePowerUpMode === "ALL_4"
            ? [...ALL_POWERUPS]
            : effectivePowerUpMode === "CLASSIC_2"
              ? ["HAMMER", "SHIELD"]
              : [],
      });
      rewardedMatchIdRef.current = null;
      moveEventsRef.current = [];
      initialLoadoutsRef.current = {
        p1: [...next.loadouts.P1],
        p2: [...next.loadouts.P2],
      };
      snapshotRef.current = next;
      setGameState(next);
      setActivePowerUp(null);
      setSwapOwnHomeId(null);
      setPendingEdgeId(null);
      setRejectedEdgeId(null);
      setStatusBanner(null);
      setRewardSummary(null);
      setAiThinking(false);
      setLogs([
        createLogEntry(
          "S->C",
          "STATE_PATCH",
          `New ${playerCount}P ${next.gridSize}×${next.gridSize} match started (${effectivePowerUpMode})`,
          { matchId: next.matchId, seed: next.seed },
        ),
      ]);
      setTab("play");
    },
    [appState.flags.FEATURE_POWERUPS, authAccount?.displayName, pendingConfig],
  );

  const handleLaunchGauntlet = useCallback(
    (stage: GauntletStage) => {
      const p1Loadout =
        stage.allowPowerUps && appState.flags.FEATURE_POWERUPS
          ? pendingConfig.loadout.slice(0, 2)
          : [];
      const next = createMatch({
        gridSize: stage.gridSize,
        mode: "AI",
        aiDifficulty: stage.aiDifficulty,
        p1Loadout,
        p2Loadout: stage.allowPowerUps ? ["HAMMER", "SHIELD"] : [],
        premiumRatio: stage.premiumRatio,
        allPremium2x: stage.allPremium2x,
        shortTimer15s: stage.shortTimer15s,
        noExtraTurn: stage.noExtraTurn,
        seed: stage.kind === "DAILY" ? getDateSeed(stage.id) : undefined,
        modifier: `${stage.kind === "DAILY" ? "Daily" : "Weekly"} · ${stage.title}: ${stage.modifier}`,
        gauntletId: stage.id,
      });
      rewardedMatchIdRef.current = null;
      moveEventsRef.current = [];
      initialLoadoutsRef.current = { p1: p1Loadout, p2: [...next.loadouts.P2] };
      snapshotRef.current = next;
      setGameState(next);
      setActivePowerUp(null);
      setSwapOwnHomeId(null);
      setPendingEdgeId(null);
      setRejectedEdgeId(null);
      setStatusBanner(null);
      setRewardSummary(null);
      setAiThinking(false);
      setLogs([
        createLogEntry(
          "S->C",
          "STATE_PATCH",
          `Gauntlet started: ${stage.title} (seed ${next.seed})`,
          {
            stageId: stage.id,
          },
        ),
      ]);
      setTab("play");
    },
    [appState.flags.FEATURE_POWERUPS, pendingConfig.loadout],
  );

  const consumePurchasedBagItem = useCallback(
    (pType: PowerUpType) => {
      const remaining = Math.max(0, (appState.inventory[pType] ?? 0) - 1);
      setAppState((prev) => ({
        ...prev,
        inventory: {
          ...prev.inventory,
          [pType]: Math.max(0, (prev.inventory[pType] ?? 0) - 1),
        },
      }));
      flashBanner(
        "info",
        `Used purchased ${POWERUP_CATALOG[pType].label} (×${remaining} left in bag).`,
      );
    },
    [appState.inventory, flashBanner],
  );

  const executeEdgeAction = useCallback(
    (edgeId: string) => {
      const seat = gameState.activePlayer;
      const withTempBag = (
        pType: PowerUpType,
      ): { working: GameRoomState; viaBag: boolean } => {
        const hasMatchCopy = (gameState.loadouts[seat] ?? []).includes(pType);
        const viaBag =
          !hasMatchCopy &&
          seat === "P1" &&
          (appState.inventory[pType] ?? 0) > 0;
        if (!viaBag) return { working: gameState, viaBag: false };
        return {
          viaBag: true,
          working: {
            ...gameState,
            loadouts: {
              ...gameState.loadouts,
              P1: [...(gameState.loadouts.P1 ?? []), pType],
            },
          },
        };
      };

      if (activePowerUp === "BOMB") {
        const { working, viaBag } = withTempBag("BOMB");
        const res = applyBomb(working, seat, edgeId);
        if (res.ok) {
          soundEngine.playPowerUp();
          if (viaBag) consumePurchasedBagItem("BOMB");
          recordAudit(
            "POWERUP_USED",
            {
              type: "BOMB",
              edgeId,
              source: viaBag ? "PURCHASED_INVENTORY" : "MATCH_LOADOUT",
            },
            { matchId: gameState.matchId, accountId: appState.account.id },
          );
        }
        commitResult(
          !res.ok && viaBag ? { ...res, state: gameState } : res,
          edgeId,
          { type: "USE_POWERUP", player: seat, powerUpType: "BOMB", edgeId },
        );
        return;
      }

      const viaHammer = activePowerUp === "HAMMER";
      const { working, viaBag } = viaHammer
        ? withTempBag("HAMMER")
        : { working: gameState, viaBag: false };
      const res = applyDrawLine(
        working,
        seat,
        edgeId,
        viaHammer,
        appState.flags.FEATURE_SUDDEN_DEATH,
      );
      if (viaHammer && res.ok) {
        soundEngine.playPowerUp();
        if (viaBag) consumePurchasedBagItem("HAMMER");
        recordAudit(
          "POWERUP_USED",
          {
            type: "HAMMER",
            edgeId,
            source: viaBag ? "PURCHASED_INVENTORY" : "MATCH_LOADOUT",
          },
          { matchId: gameState.matchId, accountId: appState.account.id },
        );
      }
      commitResult(
        !res.ok && viaBag ? { ...res, state: gameState } : res,
        edgeId,
        {
          type: viaHammer ? "USE_POWERUP" : "DRAW_LINE",
          player: seat,
          powerUpType: viaHammer ? "HAMMER" : undefined,
          edgeId,
        },
      );
    },
    [
      activePowerUp,
      appState.account.id,
      appState.flags.FEATURE_SUDDEN_DEATH,
      appState.inventory,
      commitResult,
      consumePurchasedBagItem,
      gameState,
      recordAudit,
    ],
  );

  // Local visual prediction wrapper (Increment 1.4)
  const handleEdgeClick = useCallback(
    (edgeId: string) => {
      if (gameState.phase === "ENDED") return;
      if (gameState.mode === "AI" && gameState.activePlayer === "P2") return;
      if (pendingEdgeId) return;

      if (simulatedLatencyMs > 0 && activePowerUp !== "BOMB") {
        setPendingEdgeId(edgeId);
        window.setTimeout(() => executeEdgeAction(edgeId), simulatedLatencyMs);
      } else {
        executeEdgeAction(edgeId);
      }
    },
    [
      activePowerUp,
      executeEdgeAction,
      gameState,
      pendingEdgeId,
      simulatedLatencyMs,
    ],
  );

  const handleHomeClick = useCallback(
    (homeId: string) => {
      if (gameState.phase !== "ACTIVE") return;
      if (gameState.mode === "AI" && gameState.activePlayer === "P2") return;

      const seat = gameState.activePlayer;
      const withTempBag = (
        pType: PowerUpType,
      ): { working: GameRoomState; viaBag: boolean } => {
        const hasMatchCopy = (gameState.loadouts[seat] ?? []).includes(pType);
        const viaBag =
          !hasMatchCopy &&
          seat === "P1" &&
          (appState.inventory[pType] ?? 0) > 0;
        if (!viaBag) return { working: gameState, viaBag: false };
        return {
          viaBag: true,
          working: {
            ...gameState,
            loadouts: {
              ...gameState.loadouts,
              P1: [...(gameState.loadouts.P1 ?? []), pType],
            },
          },
        };
      };

      if (activePowerUp === "SHIELD") {
        const { working, viaBag } = withTempBag("SHIELD");
        const res = applyShield(working, seat, homeId);
        if (res.ok) {
          soundEngine.playPowerUp();
          if (viaBag) consumePurchasedBagItem("SHIELD");
          recordAudit(
            "POWERUP_USED",
            {
              type: "SHIELD",
              homeId,
              source: viaBag ? "PURCHASED_INVENTORY" : "MATCH_LOADOUT",
            },
            { matchId: gameState.matchId, accountId: appState.account.id },
          );
        }
        commitResult(
          !res.ok && viaBag ? { ...res, state: gameState } : res,
          undefined,
          { type: "USE_POWERUP", player: seat, powerUpType: "SHIELD", homeId },
        );
        return;
      }

      if (activePowerUp === "SWAP") {
        if (!swapOwnHomeId) {
          const h = gameState.homes[homeId];
          if (h?.ownerId === seat) {
            setSwapOwnHomeId(homeId);
            flashBanner(
              "info",
              `Selected your ${h.value}× home (${homeId}). Now pick a higher-value opponent home.`,
            );
          } else {
            flashBanner("error", "Select one of your own claimed homes first.");
          }
          return;
        }
        const { working, viaBag } = withTempBag("SWAP");
        const res = applySwap(working, seat, swapOwnHomeId, homeId);
        if (res.ok) {
          soundEngine.playPowerUp();
          if (viaBag) consumePurchasedBagItem("SWAP");
          recordAudit(
            "POWERUP_USED",
            {
              type: "SWAP",
              ownHomeId: swapOwnHomeId,
              oppHomeId: homeId,
              source: viaBag ? "PURCHASED_INVENTORY" : "MATCH_LOADOUT",
            },
            { matchId: gameState.matchId, accountId: appState.account.id },
          );
        }
        commitResult(
          !res.ok && viaBag ? { ...res, state: gameState } : res,
          undefined,
          {
            type: "USE_POWERUP",
            player: seat,
            powerUpType: "SWAP",
            ownHomeId: swapOwnHomeId,
            oppHomeId: homeId,
          },
        );
      }
    },
    [
      activePowerUp,
      appState.account.id,
      appState.inventory,
      commitResult,
      consumePurchasedBagItem,
      flashBanner,
      gameState,
      recordAudit,
      swapOwnHomeId,
    ],
  );

  // AI Turn Loop
  useEffect(() => {
    if (
      gameState.mode !== "AI" ||
      gameState.phase === "ENDED" ||
      gameState.activePlayer !== "P2"
    ) {
      setAiThinking(false);
      return;
    }
    setAiThinking(true);
    const timer = window.setTimeout(() => {
      const decision = chooseAiMove(gameState, "P2");
      setAiThinking(false);
      if (!decision) return;
      if (decision.kind === "SHIELD" && decision.homeId) {
        const res = applyShield(gameState, "P2", decision.homeId);
        commitResult(res, undefined, {
          type: "USE_POWERUP",
          player: "P2",
          powerUpType: "SHIELD",
          homeId: decision.homeId,
        });
      } else if (
        decision.kind === "SWAP" &&
        decision.ownHomeId &&
        decision.oppHomeId
      ) {
        const res = applySwap(
          gameState,
          "P2",
          decision.ownHomeId,
          decision.oppHomeId,
        );
        commitResult(res, undefined, {
          type: "USE_POWERUP",
          player: "P2",
          powerUpType: "SWAP",
          ownHomeId: decision.ownHomeId,
          oppHomeId: decision.oppHomeId,
        });
      } else if (decision.edgeId) {
        const res = applyDrawLine(
          gameState,
          "P2",
          decision.edgeId,
          false,
          appState.flags.FEATURE_SUDDEN_DEATH,
        );
        commitResult(res, decision.edgeId, {
          type: "DRAW_LINE",
          player: "P2",
          edgeId: decision.edgeId,
        });
      }
    }, 520);
    return () => window.clearTimeout(timer);
  }, [gameState, appState.flags.FEATURE_SUDDEN_DEATH, commitResult]);

  // Authoritative Turn Timer & Disconnect 60s Grace Countdown
  useEffect(() => {
    if (gameState.phase === "ENDED" || tab !== "play") return;
    const interval = window.setInterval(() => {
      setGameState((prev) => {
        if (prev.phase === "ENDED") return prev;
        // Handle P1 disconnect grace timer (Increment 2.9)
        if (!prev.presence.P1.connected) {
          const nextGrace = prev.presence.P1.graceRemaining - 1;
          if (nextGrace <= 0) {
            setAppState((a) => ({
              ...a,
              abandonmentFlags: [
                {
                  id: `abn_${Date.now()}`,
                  accountId: a.account.id,
                  matchId: prev.matchId,
                  reason: "GRACE_EXPIRED",
                  createdAt: new Date().toISOString(),
                },
                ...a.abandonmentFlags,
              ],
            }));
            recordAudit(
              "ABANDONMENT_FLAG",
              { matchId: prev.matchId, reason: "GRACE_EXPIRED" },
              { matchId: prev.matchId, accountId: appState.account.id },
            );
            flashBanner(
              "error",
              "60s grace window expired — AbandonmentFlag recorded. Auto-playing legal move.",
            );
            const legal = getLegalEdges(prev, prev.activePlayer);
            if (legal.length > 0) {
              const res = applyDrawLine(
                prev,
                prev.activePlayer,
                legal[0],
                false,
                appState.flags.FEATURE_SUDDEN_DEATH,
              );
              appendLogs(res.events);
              if (res.state.phase === "ENDED")
                window.setTimeout(() => handleMatchEnd(res.state), 0);
              return {
                ...res.state,
                presence: {
                  ...res.state.presence,
                  P1: { connected: true, graceRemaining: 60 },
                },
              };
            }
          }
          return {
            ...prev,
            presence: {
              ...prev.presence,
              P1: { connected: false, graceRemaining: nextGrace },
            },
          };
        }

        if (prev.turnTimer > 1)
          return { ...prev, turnTimer: prev.turnTimer - 1 };

        // Timeout handling
        if (prev.phase === "SUDDEN_DEATH") {
          const resolved = resolveSuddenDeathTimeout(prev);
          window.setTimeout(() => handleMatchEnd(resolved), 0);
          return resolved;
        }
        const legal = getLegalEdges(prev, prev.activePlayer);
        if (legal.length === 0) return prev;
        const pick = legal[Math.floor(Math.random() * legal.length)];
        const res = applyDrawLine(
          prev,
          prev.activePlayer,
          pick,
          false,
          appState.flags.FEATURE_SUDDEN_DEATH,
        );
        appendLogs(res.events);
        moveEventsRef.current.push({
          seq: moveEventsRef.current.length + 1,
          type: "TIMEOUT_AUTO_PLAY",
          player: prev.activePlayer,
          edgeId: pick,
          timestamp: new Date().toISOString(),
        });
        if (res.state.phase === "ENDED")
          window.setTimeout(() => handleMatchEnd(res.state), 0);
        return res.state;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [
    gameState.phase,
    tab,
    appState.account.id,
    appState.flags.FEATURE_SUDDEN_DEATH,
    appendLogs,
    flashBanner,
    handleMatchEnd,
    recordAudit,
  ]);

  const handleSendEmote = (text: string) => {
    if (emoteCooldown > 0) return;
    setLastEmote(text);
    setEmoteCooldown(5);
    appendLogs([
      createLogEntry("C->S", "EMOTE", `Sent emote "${text}"`, {
        emoteId: text,
      }),
    ]);
    window.setTimeout(
      () => setLastEmote((curr) => (curr === text ? null : curr)),
      3200,
    );
  };

  // --- Store Handlers ---
  const handleBuyCosmetic = (item: CosmeticItem) => {
    if (authAccount) {
      void api
        .buyCosmetic(item.id)
        .then((res) => {
          setAuthAccount(res.account);
          syncAccountIntoAppState(res.account);
          recordAudit(
            "COSMETIC_PURCHASED",
            { cosmeticId: item.id, priceCoins: item.priceCoins },
            { accountId: res.account.id },
          );
          notify(`Unlocked & equipped "${item.name}".`, "ok");
        })
        .catch((err) =>
          notify(
            err instanceof Error ? err.message : "Purchase failed.",
            "err",
          ),
        );
      return;
    }
    setAppState((prev) => {
      if (prev.ownedCosmetics.includes(item.id)) return prev;
      const w = applyWalletLedger(
        prev,
        -item.priceCoins,
        "COSMETIC_PURCHASE",
        item.id,
      );
      if (!w.ok) return prev;
      recordAudit(
        "COSMETIC_PURCHASED",
        { cosmeticId: item.id, priceCoins: item.priceCoins },
        { accountId: prev.account.id },
      );
      return {
        ...prev,
        walletBalance: w.walletBalance,
        ledger: w.ledger,
        ownedCosmetics: [...prev.ownedCosmetics, item.id],
        equippedCosmetics: { ...prev.equippedCosmetics, [item.type]: item.id },
      };
    });
  };

  const handleEquipCosmetic = (item: CosmeticItem) => {
    if (authAccount) {
      void api
        .equipCosmetic(item.id)
        .then((res) => {
          setAuthAccount(res.account);
          syncAccountIntoAppState(res.account);
          notify(`Equipped "${item.name}".`, "ok");
        })
        .catch((err) =>
          notify(
            err instanceof Error ? err.message : "Could not equip item.",
            "err",
          ),
        );
      return;
    }
    setAppState((prev) => ({
      ...prev,
      equippedCosmetics: { ...prev.equippedCosmetics, [item.type]: item.id },
    }));
  };

  const handleBuyPowerUp = (type: PowerUpType) => {
    if (authAccount) {
      void api
        .buyPowerUp(type)
        .then((res) => {
          setAuthAccount(res.account);
          syncAccountIntoAppState(res.account);
          recordAudit(
            "WALLET_DEBIT",
            {
              reason: "POWERUP_PURCHASE",
              type,
              price: POWERUP_CATALOG[type].priceCoins,
            },
            { accountId: res.account.id },
          );
          notify(
            `Added 1 ${POWERUP_CATALOG[type].label} to your free-play bag.`,
            "ok",
          );
        })
        .catch((err) =>
          notify(
            err instanceof Error ? err.message : "Could not buy power-up.",
            "err",
          ),
        );
      return;
    }
    const price = POWERUP_CATALOG[type].priceCoins;
    setAppState((prev) => {
      const w = applyWalletLedger(prev, -price, "POWERUP_PURCHASE", type);
      if (!w.ok) return prev;
      recordAudit(
        "WALLET_DEBIT",
        { reason: "POWERUP_PURCHASE", type, price },
        { accountId: prev.account.id },
      );
      return {
        ...prev,
        walletBalance: w.walletBalance,
        ledger: w.ledger,
        inventory: {
          ...prev.inventory,
          [type]: (prev.inventory[type] ?? 0) + 1,
        },
      };
    });
  };

  const handleToggleDefaultLoadout = (p: PowerUpType) => {
    const updater = (list: PowerUpType[]) => {
      if (list.includes(p)) return list.filter((x) => x !== p);
      if (list.length >= 2) return [list[1], p];
      return [...list, p];
    };
    const nextLoadout = updater(appState.defaultLoadout);
    if (authAccount) {
      void api
        .setLoadout(nextLoadout)
        .then((res) => {
          setAuthAccount(res.account);
          syncAccountIntoAppState(res.account);
        })
        .catch((err) =>
          notify(
            err instanceof Error ? err.message : "Could not save loadout.",
            "err",
          ),
        );
    }
    setAppState((prev) => ({
      ...prev,
      defaultLoadout: updater(prev.defaultLoadout),
    }));
    setPendingConfig((prev) => ({ ...prev, loadout: updater(prev.loadout) }));
  };

  // --- Clan Handlers ---
  const handleCreateClan = (
    name: string,
    tag: string,
    description: string,
  ): { ok: boolean; error?: string } => {
    const n = name.trim();
    const t = tag.trim().toUpperCase();
    if (n.length < 3 || t.length < 3 || t.length > 5) {
      return { ok: false, error: "Name ≥ 3 chars and tag 3–5 chars required." };
    }
    if (appState.clans.some((c) => c.name.toLowerCase() === n.toLowerCase())) {
      return { ok: false, error: "ERR_CLAN_NAME_TAKEN" };
    }
    if (appState.clans.some((c) => c.tag.toUpperCase() === t)) {
      return { ok: false, error: "ERR_CLAN_TAG_TAKEN" };
    }
    const id = `clan_${Date.now().toString(36)}`;
    const now = new Date().toISOString();
    setAppState((prev) => ({
      ...prev,
      activeClanId: id,
      clans: [
        ...prev.clans,
        {
          id,
          name: n,
          tag: t,
          description: description.trim() || "Competitive Tetragon clan.",
          ownerId: prev.account.id,
          maxMembers: 50,
          weeklyHomes: 0,
          coinPool: 0,
          weekKey: prev.clans[0]?.weekKey ?? "2026-W51",
          members: [
            {
              accountId: prev.account.id,
              name: prev.account.displayName,
              role: "OWNER",
              homesContributed: 0,
              coinsDonated: 0,
              joinedAt: now,
            },
          ],
          ledger: [],
        },
      ],
    }));
    return { ok: true };
  };

  const handleJoinClan = (clanId: string) => {
    const now = new Date().toISOString();
    setAppState((prev) => ({
      ...prev,
      activeClanId: clanId,
      clans: prev.clans.map((c) => {
        const cleaned = c.members.filter(
          (m) => m.accountId !== prev.account.id,
        );
        if (c.id !== clanId) return { ...c, members: cleaned };
        return {
          ...c,
          members: [
            ...cleaned,
            {
              accountId: prev.account.id,
              name: prev.account.displayName,
              role: "MEMBER",
              homesContributed: 0,
              coinsDonated: 0,
              joinedAt: now,
            },
          ],
        };
      }),
    }));
  };

  const handleLeaveClan = () => {
    setAppState((prev) => ({
      ...prev,
      activeClanId: null,
      clans: prev.clans.map((c) => ({
        ...c,
        members: c.members.filter((m) => m.accountId !== prev.account.id),
      })),
    }));
  };

  const handleDonateClan = (
    amount: number,
  ): { ok: boolean; error?: string } => {
    if (!appState.activeClanId)
      return { ok: false, error: "Join a clan first." };
    if (amount <= 0 || appState.dailyDonatedCoins + amount > 500) {
      return {
        ok: false,
        error: "ERR_CLAN_DONATION_CAP: Max 500 Line Coins per day.",
      };
    }
    const w = applyWalletLedger(
      appState,
      -amount,
      "CLAN_DONATION",
      appState.activeClanId,
    );
    if (!w.ok) return { ok: false, error: w.error };
    recordAudit(
      "CLAN_DONATION",
      { clanId: appState.activeClanId, amount },
      { accountId: appState.account.id },
    );
    setAppState((prev) => ({
      ...prev,
      walletBalance: w.walletBalance,
      ledger: w.ledger,
      dailyDonatedCoins: prev.dailyDonatedCoins + amount,
      clans: prev.clans.map((c) => {
        if (c.id !== prev.activeClanId) return c;
        const nextPool = c.coinPool + amount;
        return {
          ...c,
          coinPool: nextPool,
          ledger: [
            {
              id: `cl_${Date.now()}`,
              clanId: c.id,
              delta: amount,
              reason: "MEMBER_CONTRIBUTION",
              accountId: prev.account.id,
              balanceAfter: nextPool,
              createdAt: new Date().toISOString(),
            },
            ...c.ledger,
          ],
        };
      }),
    }));
    return { ok: true };
  };

  const handleTriggerClanRollover = () => {
    setAppState((prev) => {
      const sorted = [...prev.clans].sort(
        (a, b) => b.weeklyHomes - a.weeklyHomes,
      );
      const top3 = new Set(sorted.slice(0, 3).map((c) => c.id));
      const bonus = prev.activeClanId && top3.has(prev.activeClanId) ? 25 : 0;
      let working = { ...prev };
      if (bonus > 0) {
        const w = applyWalletLedger(
          working,
          bonus,
          "CLAN_REWARD",
          prev.activeClanId ?? "clan",
        );
        working = {
          ...working,
          walletBalance: w.walletBalance,
          ledger: w.ledger,
        };
      }
      return {
        ...working,
        clans: working.clans.map((c) => ({ ...c, weeklyHomes: 0 })),
      };
    });
  };

  // --- Manual Payments, Telegram & Multi-Admin Handlers ---
  const appendTelegramNotifs = (
    prev: AppState,
    items: TelegramNotification[],
  ) => [...items, ...prev.telegramNotifications].slice(0, 60);

  const handleSubmitReceipt = (
    receipt: DepositReceipt,
    meta: {
      autoFlagged: boolean;
      strikesAdded: number;
      notifications: TelegramNotification[];
    },
  ) => {
    recordAudit(
      "RECEIPT_UPLOADED",
      {
        receiptId: receipt.id,
        bankCode: receipt.bankCode,
        declaredAmountEtb: receipt.declaredAmountEtb,
        status: receipt.status,
        assignedAdminId: receipt.assignedAdminId,
      },
      { accountId: receipt.accountId },
    );

    setAppState((prev) => {
      const nextStrikes = prev.etbWallet.depositStrikes + meta.strikesAdded;
      return {
        ...prev,
        depositReceipts: [receipt, ...prev.depositReceipts],
        uploadTimestamps: [
          ...prev.uploadTimestamps,
          new Date().toISOString(),
        ].slice(-40),
        etbWallet: {
          ...prev.etbWallet,
          depositStrikes: nextStrikes,
          depositsFrozen: prev.etbWallet.depositsFrozen || nextStrikes >= 3,
        },
        telegramNotifications: appendTelegramNotifs(prev, meta.notifications),
      };
    });
  };

  const handleLinkTelegram = (handle: string) => {
    const clean = handle.startsWith("@") ? handle : `@${handle}`;
    const now = new Date().toISOString();
    setAppState((prev) => ({
      ...prev,
      telegram: {
        ...prev.telegram,
        linked: true,
        handle: clean,
        chatId: `tg_${Math.floor(100000000 + Math.random() * 899999999)}`,
        linkedAt: now,
      },
      telegramNotifications: appendTelegramNotifs(prev, [
        {
          id: `tg_${Date.now()}`,
          recipient: "PLAYER",
          recipientLabel: prev.account.displayName,
          category: "LINK",
          message: `Telegram account ${clean} verified and linked for OTP & deposit alerts.`,
          createdAt: now,
        },
      ]),
    }));
  };

  const handleUnlinkTelegram = () => {
    setAppState((prev) => ({
      ...prev,
      telegram: {
        ...prev.telegram,
        linked: false,
        chatId: "",
        pendingOtpCode: undefined,
      },
    }));
  };

  const handleRequestTelegramOtp = (): string => {
    const code = generateTelegramOtp();
    const now = new Date().toISOString();
    setAppState((prev) => ({
      ...prev,
      telegram: {
        ...prev.telegram,
        pendingOtpCode: code,
        pendingOtpExpiresAt: new Date(Date.now() + 10 * 60000).toISOString(),
      },
      telegramNotifications: appendTelegramNotifs(prev, [
        {
          id: `tg_otp_${Date.now()}`,
          recipient: "PLAYER",
          recipientLabel: prev.account.displayName,
          category: "WITHDRAWAL_OTP",
          message: `Your withdrawal verification code is ${code}. Expires in 10 minutes. Never share this code.`,
          createdAt: now,
        },
      ]),
    }));
    return code;
  };

  const handleSubmitWithdrawal = (withdrawal: ManualWithdrawal) => {
    recordAudit(
      "WITHDRAWAL_REQUESTED",
      {
        withdrawalId: withdrawal.id,
        amountEtb: withdrawal.amountEtb,
        bankCode: withdrawal.bankCode,
      },
      { accountId: withdrawal.accountId },
    );

    setAppState((prev) => {
      const nextAvail =
        Math.round((prev.etbWallet.availableEtb - withdrawal.amountEtb) * 100) /
        100;
      const nextLocked =
        Math.round((prev.etbWallet.lockedEtb + withdrawal.amountEtb) * 100) /
        100;
      const now = new Date().toISOString();
      return {
        ...prev,
        telegram: {
          ...prev.telegram,
          pendingOtpCode: undefined,
          pendingOtpExpiresAt: undefined,
        },
        manualWithdrawals: [withdrawal, ...prev.manualWithdrawals],
        etbWallet: {
          ...prev.etbWallet,
          availableEtb: Math.max(0, nextAvail),
          lockedEtb: nextLocked,
          ledger: [
            {
              id: `etb_wlock_${Date.now()}`,
              deltaEtb: -withdrawal.amountEtb,
              bucket: "available",
              reason: "WITHDRAWAL_LOCK",
              externalId: withdrawal.id,
              balanceAfterAvailable: Math.max(0, nextAvail),
              note: `Locked for manual withdrawal (${withdrawal.bankCode})`,
              createdAt: now,
            },
            {
              id: `etb_wlock_b_${Date.now()}`,
              deltaEtb: withdrawal.amountEtb,
              bucket: "locked",
              reason: "WITHDRAWAL_LOCK",
              externalId: withdrawal.id,
              balanceAfterAvailable: Math.max(0, nextAvail),
              note: `Held in lockedBalance`,
              createdAt: now,
            },
            ...prev.etbWallet.ledger,
          ],
        },
        telegramNotifications: appendTelegramNotifs(prev, [
          {
            id: `tg_w_${Date.now()}`,
            recipient: "ADMIN",
            recipientLabel: "Finance Queue",
            category: "ADMIN_ALERT",
            message: `New withdrawal request: ${withdrawal.amountEtb.toLocaleString()} ETB to ${withdrawal.bankCode} (${withdrawal.accountHolderName}).`,
            createdAt: now,
          },
        ]),
      };
    });
  };

  const handleUpdateEtbLimits = (patch: {
    dailyDepositLimitEtb?: number;
    dailyLossLimitEtb?: number;
    selfExcludedUntil?: string | null;
  }) => {
    setAppState((prev) => ({
      ...prev,
      etbWallet: { ...prev.etbWallet, ...patch },
    }));
  };

  const handleApproveReceipt = (params: {
    receiptId: string;
    adjustedAmountEtb: number | null;
    adjustmentReason?: string;
    adminNote?: string;
    statementVerified: boolean;
  }): { ok: boolean; msg: string } => {
    const activeAdmin = appState.adminUsers.find(
      (a) => a.id === appState.activeAdminId,
    );
    if (!activeAdmin || !activeAdmin.enabled)
      return { ok: false, msg: "Active admin account is disabled." };
    if (!params.statementVerified) {
      return {
        ok: false,
        msg: 'Tick "I verified this transaction in the bank statement/app" before approving.',
      };
    }
    const receipt = appState.depositReceipts.find(
      (r) => r.id === params.receiptId,
    );
    if (!receipt) return { ok: false, msg: "Receipt not found." };
    if (receipt.accountId === activeAdmin.id) {
      return { ok: false, msg: "You cannot approve your own account receipt." };
    }
    if (params.adjustedAmountEtb !== null && !params.adjustmentReason?.trim()) {
      return {
        ok: false,
        msg: "A reason is required when adjusting the credited amount.",
      };
    }

    const creditAmt = params.adjustedAmountEtb ?? receipt.declaredAmountEtb;
    const needsDual = creditAmt > appState.paymentConfig.dualApprovalDepositEtb;
    const now = new Date().toISOString();

    if (needsDual && !receipt.firstApprovedBy) {
      recordAudit("DEPOSIT_FIRST_APPROVED", {
        receiptId: receipt.id,
        adminId: activeAdmin.id,
        creditAmt,
      });
      setAppState((prev) => ({
        ...prev,
        depositReceipts: prev.depositReceipts.map((r) =>
          r.id === receipt.id
            ? {
                ...r,
                firstApprovedBy: activeAdmin.name,
                firstApprovedAt: now,
                adjustedAmountEtb: params.adjustedAmountEtb,
                adjustmentReason: params.adjustmentReason,
                statementVerified: true,
              }
            : r,
        ),
      }));
      return {
        ok: true,
        msg: `First approval recorded by ${activeAdmin.name}. Switch Active Operator to a second admin to finalize.`,
      };
    }

    if (needsDual && receipt.firstApprovedBy === activeAdmin.name) {
      return {
        ok: false,
        msg: "Dual approval required: switch to a different admin to complete approval.",
      };
    }

    recordAudit("DEPOSIT_APPROVED", {
      receiptId: receipt.id,
      creditAmt,
      ref: receipt.extractedReference ?? receipt.referenceCode,
      approvedBy: activeAdmin.id,
    });

    setAppState((prev) => {
      const creditPlayer = receipt.accountId === prev.account.id;
      const nextAvail = creditPlayer
        ? Math.round((prev.etbWallet.availableEtb + creditAmt) * 100) / 100
        : prev.etbWallet.availableEtb;

      return {
        ...prev,
        depositReceipts: prev.depositReceipts.map((r) =>
          r.id === receipt.id
            ? {
                ...r,
                status: "APPROVED",
                adjustedAmountEtb: params.adjustedAmountEtb,
                adjustmentReason: params.adjustmentReason,
                secondApprovedBy: r.firstApprovedBy
                  ? activeAdmin.name
                  : undefined,
                reviewedBy: activeAdmin.name,
                reviewedAt: now,
                statementVerified: true,
                adminNote: params.adminNote || "Verified in bank statement.",
              }
            : r,
        ),
        etbWallet: creditPlayer
          ? {
              ...prev.etbWallet,
              availableEtb: nextAvail,
              roundsSinceLastDeposit: 0,
              ledger: [
                {
                  id: `etb_dep_${Date.now()}`,
                  deltaEtb: creditAmt,
                  bucket: "available",
                  reason: "DEPOSIT",
                  externalId:
                    receipt.extractedReference ?? receipt.referenceCode,
                  balanceAfterAvailable: nextAvail,
                  note:
                    params.adjustmentReason ||
                    `Approved deposit (${receipt.bankCode})`,
                  createdAt: now,
                },
                ...prev.etbWallet.ledger,
              ],
            }
          : prev.etbWallet,
        telegramNotifications: appendTelegramNotifs(prev, [
          {
            id: `tg_app_${Date.now()}`,
            recipient: "PLAYER",
            recipientLabel: receipt.playerName,
            category: "DEPOSIT_APPROVED",
            message: `Deposit approved: ${creditAmt.toLocaleString()} ETB credited (Ref: ${receipt.extractedReference ?? receipt.referenceCode}).`,
            createdAt: now,
          },
        ]),
      };
    });
    return {
      ok: true,
      msg: `Approved ${creditAmt.toLocaleString()} ETB and posted DEPOSIT ledger entry.`,
    };
  };

  const handleRejectReceipt = (params: {
    receiptId: string;
    reason: string;
  }): { ok: boolean; msg: string } => {
    const activeAdmin = appState.adminUsers.find(
      (a) => a.id === appState.activeAdminId,
    );
    const receipt = appState.depositReceipts.find(
      (r) => r.id === params.receiptId,
    );
    if (!activeAdmin || !receipt)
      return { ok: false, msg: "Receipt or admin not found." };
    const now = new Date().toISOString();
    recordAudit("DEPOSIT_REJECTED", {
      receiptId: receipt.id,
      reason: params.reason,
      adminId: activeAdmin.id,
    });
    setAppState((prev) => ({
      ...prev,
      depositReceipts: prev.depositReceipts.map((r) =>
        r.id === receipt.id
          ? {
              ...r,
              status: "REJECTED",
              reviewedBy: activeAdmin.name,
              reviewedAt: now,
              adminNote: params.reason,
            }
          : r,
      ),
      telegramNotifications: appendTelegramNotifs(prev, [
        {
          id: `tg_rej_${Date.now()}`,
          recipient: "PLAYER",
          recipientLabel: receipt.playerName,
          category: "DEPOSIT_REJECTED",
          message: `Deposit receipt ${receipt.referenceCode} rejected: ${params.reason}. You may re-upload a clear receipt.`,
          createdAt: now,
        },
      ]),
    }));
    return {
      ok: true,
      msg: `Receipt ${receipt.referenceCode} rejected and player notified via Telegram.`,
    };
  };

  const handleReviewManualWithdrawal = (params: {
    withdrawalId: string;
    action: "APPROVE" | "MARK_PAID" | "REJECT";
    payoutTxnId?: string;
    payoutProofFileName?: string;
    adminNote?: string;
  }): { ok: boolean; msg: string } => {
    const activeAdmin = appState.adminUsers.find(
      (a) => a.id === appState.activeAdminId,
    );
    const w = appState.manualWithdrawals.find(
      (x) => x.id === params.withdrawalId,
    );
    if (!activeAdmin || !w) return { ok: false, msg: "Withdrawal not found." };
    const now = new Date().toISOString();
    const needsDual =
      w.amountEtb >= appState.paymentConfig.dualApprovalWithdrawalEtb;

    if (params.action === "APPROVE") {
      setAppState((prev) => ({
        ...prev,
        manualWithdrawals: prev.manualWithdrawals.map((mw) =>
          mw.id === w.id
            ? {
                ...mw,
                status: "APPROVED",
                firstApprovedBy: activeAdmin.name,
                adminNote: params.adminNote,
              }
            : mw,
        ),
      }));
      return {
        ok: true,
        msg: `Step 1/2 approved by ${activeAdmin.name}. Switch operator to mark paid.`,
      };
    }

    if (params.action === "MARK_PAID") {
      if (needsDual && w.firstApprovedBy === activeAdmin.name) {
        return {
          ok: false,
          msg: "Dual approval required: a second admin must complete this payout.",
        };
      }
      if (!params.payoutTxnId?.trim()) {
        return {
          ok: false,
          msg: "Enter the bank payout transaction ID before marking paid.",
        };
      }
      recordAudit("MANUAL_WITHDRAWAL_PAID", {
        withdrawalId: w.id,
        txnId: params.payoutTxnId,
        amountEtb: w.amountEtb,
      });
      setAppState((prev) => {
        const nextLocked = Math.max(
          0,
          Math.round((prev.etbWallet.lockedEtb - w.amountEtb) * 100) / 100,
        );
        const known = prev.etbWallet.knownPayoutAccounts.some(
          (k) =>
            k.bankCode === w.bankCode && k.accountNumber === w.accountNumber,
        )
          ? prev.etbWallet.knownPayoutAccounts
          : [
              ...prev.etbWallet.knownPayoutAccounts,
              {
                bankCode: w.bankCode,
                accountNumber: w.accountNumber,
                addedAt: now,
              },
            ];
        return {
          ...prev,
          manualWithdrawals: prev.manualWithdrawals.map((mw) =>
            mw.id === w.id
              ? {
                  ...mw,
                  status: "PAID",
                  payoutTxnId: params.payoutTxnId?.trim(),
                  payoutProofFileName: params.payoutProofFileName,
                  payoutProofPublicId: params.payoutProofFileName
                    ? `xfor/payout-proofs/${w.id}`
                    : undefined,
                  secondApprovedBy: mw.firstApprovedBy
                    ? activeAdmin.name
                    : undefined,
                  reviewedBy: activeAdmin.name,
                  reviewedAt: now,
                  adminNote: params.adminNote,
                }
              : mw,
          ),
          etbWallet: {
            ...prev.etbWallet,
            lockedEtb: nextLocked,
            knownPayoutAccounts: known,
            ledger: [
              {
                id: `etb_wpaid_${Date.now()}`,
                deltaEtb: -w.amountEtb,
                bucket: "locked",
                reason: "WITHDRAWAL_PAID",
                externalId: params.payoutTxnId?.trim(),
                balanceAfterAvailable: prev.etbWallet.availableEtb,
                note: `Paid out via ${w.bankCode}`,
                createdAt: now,
              },
              ...prev.etbWallet.ledger,
            ],
          },
          telegramNotifications: appendTelegramNotifs(prev, [
            {
              id: `tg_wp_${Date.now()}`,
              recipient: "PLAYER",
              recipientLabel: w.playerName,
              category: "WITHDRAWAL_UPDATE",
              message: `Withdrawal paid: ${w.amountEtb.toLocaleString()} ETB sent to ${w.bankCode} (${params.payoutTxnId}).`,
              createdAt: now,
            },
          ]),
        };
      });
      return {
        ok: true,
        msg: `Withdrawal marked PAID (${params.payoutTxnId}).`,
      };
    }

    // REJECT -> refund lockedBalance back to availableEtb
    setAppState((prev) => {
      const nextLocked = Math.max(
        0,
        Math.round((prev.etbWallet.lockedEtb - w.amountEtb) * 100) / 100,
      );
      const nextAvail =
        Math.round((prev.etbWallet.availableEtb + w.amountEtb) * 100) / 100;
      return {
        ...prev,
        manualWithdrawals: prev.manualWithdrawals.map((mw) =>
          mw.id === w.id
            ? {
                ...mw,
                status: "REJECTED",
                reviewedBy: activeAdmin.name,
                reviewedAt: now,
                adminNote: params.adminNote || "Rejected",
              }
            : mw,
        ),
        etbWallet: {
          ...prev.etbWallet,
          availableEtb: nextAvail,
          lockedEtb: nextLocked,
          ledger: [
            {
              id: `etb_wref_l_${Date.now()}`,
              deltaEtb: -w.amountEtb,
              bucket: "locked",
              reason: "WITHDRAWAL_REFUND",
              externalId: w.id,
              balanceAfterAvailable: nextAvail,
              note: "Withdrawal rejected — unlocked",
              createdAt: now,
            },
            {
              id: `etb_wref_a_${Date.now()}`,
              deltaEtb: w.amountEtb,
              bucket: "available",
              reason: "WITHDRAWAL_REFUND",
              externalId: w.id,
              balanceAfterAvailable: nextAvail,
              note: "Withdrawal rejected — refunded",
              createdAt: now,
            },
            ...prev.etbWallet.ledger,
          ],
        },
        telegramNotifications: appendTelegramNotifs(prev, [
          {
            id: `tg_wr_${Date.now()}`,
            recipient: "PLAYER",
            recipientLabel: w.playerName,
            category: "WITHDRAWAL_UPDATE",
            message: `Withdrawal rejected and ${w.amountEtb.toLocaleString()} ETB refunded to your available balance. ${params.adminNote ?? ""}`,
            createdAt: now,
          },
        ]),
      };
    });
    return {
      ok: true,
      msg: `Withdrawal rejected and ${w.amountEtb.toLocaleString()} ETB refunded to available balance.`,
    };
  };

  const handleCreateAdmin = (
    name: string,
    email: string,
  ): { ok: boolean; msg: string } => {
    const active = appState.adminUsers.find(
      (a) => a.id === appState.activeAdminId,
    );
    if (active?.role !== "SUPER_ADMIN")
      return { ok: false, msg: "Only Super Admin can create sub-admins." };
    if (name.trim().length < 2 || !email.includes("@"))
      return { ok: false, msg: "Enter a valid name and email." };
    const id = `admin_${Date.now().toString(36)}`;
    setAppState((prev) => ({
      ...prev,
      adminUsers: [
        ...prev.adminUsers,
        {
          id,
          name: name.trim(),
          email: email.trim(),
          role: "ADMIN",
          enabled: true,
          assignedBanks: [],
          createdAt: new Date().toISOString(),
        },
      ],
    }));
    return {
      ok: true,
      msg: `Created sub-admin ${name.trim()}. Assign bank accounts below.`,
    };
  };

  const handleToggleAdminEnabled = (adminId: string) => {
    setAppState((prev) => ({
      ...prev,
      adminUsers: prev.adminUsers.map((a) =>
        a.id === adminId && a.role !== "SUPER_ADMIN"
          ? { ...a, enabled: !a.enabled }
          : a,
      ),
    }));
  };

  const handleAddAdminBank = (
    adminId: string,
    bank: Omit<AdminBankAccount, "id">,
  ) => {
    setAppState((prev) => ({
      ...prev,
      adminUsers: prev.adminUsers.map((a) =>
        a.id === adminId
          ? {
              ...a,
              assignedBanks: [
                ...a.assignedBanks,
                { ...bank, id: `bank_${Date.now().toString(36)}` },
              ],
            }
          : a,
      ),
    }));
  };

  const handleToggleAdminBank = (adminId: string, bankId: string) => {
    setAppState((prev) => ({
      ...prev,
      adminUsers: prev.adminUsers.map((a) =>
        a.id === adminId
          ? {
              ...a,
              assignedBanks: a.assignedBanks.map((b) =>
                b.id === bankId ? { ...b, enabled: !b.enabled } : b,
              ),
            }
          : a,
      ),
    }));
  };

  const handleRemoveAdminBank = (adminId: string, bankId: string) => {
    setAppState((prev) => ({
      ...prev,
      adminUsers: prev.adminUsers.map((a) =>
        a.id === adminId
          ? {
              ...a,
              assignedBanks: a.assignedBanks.filter((b) => b.id !== bankId),
            }
          : a,
      ),
    }));
  };

  const handleUnfreezePlayerDeposits = () => {
    setAppState((prev) => ({
      ...prev,
      etbWallet: {
        ...prev.etbWallet,
        depositStrikes: 0,
        depositsFrozen: false,
      },
    }));
  };

  return (
    <div className="min-h-screen bg-[#0B1220] text-[#E6EDF7] flex flex-col">
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-40 bg-[#0B1220]/95 backdrop-blur-sm border-b border-white/[0.07]">
        <div className="max-w-[1280px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setTab(isStaff ? "ops" : "play")}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-2.5"
          >
            <span>Tetragon</span>
            {isSuperAdmin && (
              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300">
                Super Admin
              </span>
            )}
            {role === "ADMIN" && (
              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-teal-400/15 border border-teal-400/40 text-teal-300">
                Admin
              </span>
            )}
            {authAccount && isGuest && (
              <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-slate-700/70 border border-slate-600 text-slate-200">
                Guest · Free Play
              </span>
            )}
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => {
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`py-1 whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer ${
                    active
                      ? "text-white border-teal-400"
                      : "text-slate-400 border-transparent hover:text-slate-200"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => {
              if (authAccount) {
                setSessionToken(null);
                setRefreshToken(null);
                realtime.disconnect();
                setAuthAccount(null);
                setAppState(createInitialAppState());
                setTab((curr) => (curr === "ops" ? "play" : curr));
                void api.logout().catch(() => undefined);
                notify(isGuest ? "Guest session ended." : "Signed out.", "ok");
              } else {
                setShowAuthModal(true);
              }
            }}
            className="px-4 py-2 text-xs font-semibold rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {authAccount
              ? isGuest
                ? `${authAccount.displayName.split(" ")[0]} · Exit Guest`
                : `${authAccount.displayName.split(" ")[0]} · Sign Out`
              : !superAdminClaimed && authLoaded
                ? "Claim Admin"
                : "Sign In"}
          </button>
        </div>

        <nav className="md:hidden flex items-center gap-1 px-4 pb-2 overflow-x-auto">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                tab === item.id ? "bg-[#1D2A44] text-white" : "text-slate-400"
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="flex-1">
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 max-w-sm px-4 py-2.5 rounded-xl border text-xs font-semibold shadow-2xl bg-[#121B2E] border-slate-700 text-white">
            <span
              className={
                toast.tone === "err"
                  ? "text-rose-300"
                  : toast.tone === "warn"
                    ? "text-amber-300"
                    : "text-[#2DD4BF]"
              }
            >
              {toast.msg}
            </span>
          </div>
        )}

        {showAuthModal && (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
            <AuthPanel
              superAdminClaimed={superAdminClaimed}
              onClose={() => setShowAuthModal(false)}
              onAuthenticated={(acc) => handleAuthenticated(acc, true)}
            />
          </div>
        )}

        {tab === "play" && (
          <div>
            <div className="w-full max-w-[1680px] mx-auto px-2 sm:px-3 pt-1 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-1 bg-[#121B2E] p-0.5 rounded-lg border border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setPlaySubMode("PRACTICE")}
                  className={`px-3 py-1 rounded-md text-[11px] font-semibold transition whitespace-nowrap cursor-pointer ${
                    playSubMode === "PRACTICE"
                      ? "bg-teal-400 text-[#0B1220]"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Offline Multi (2–4P) &amp; AI
                </button>
                <button
                  type="button"
                  onClick={() => setPlaySubMode("ONLINE")}
                  className={`px-3 py-1 rounded-md text-[11px] font-semibold transition whitespace-nowrap cursor-pointer ${
                    playSubMode === "ONLINE"
                      ? "bg-teal-400 text-[#0B1220]"
                      : "text-slate-300 hover:text-white"
                  }`}
                >
                  Online Rooms &amp; Friends
                </button>
              </div>
              {inviteCode && playSubMode === "ONLINE" && (
                <button
                  type="button"
                  onClick={() => {
                    setInviteCode("");
                    try {
                      const url = new URL(window.location.href);
                      if (url.searchParams.has("room")) {
                        url.searchParams.delete("room");
                        window.history.replaceState(
                          {},
                          "",
                          url.pathname + url.search + url.hash,
                        );
                      }
                    } catch {
                      // ignore
                    }
                  }}
                  className="text-xs font-mono text-amber-300 hover:underline cursor-pointer"
                >
                  Invite loaded: {inviteCode}
                </button>
              )}
            </div>

            {playSubMode === "ONLINE" ? (
              authAccount ? (
                <OnlinePvpArena
                  account={authAccount}
                  initialInviteCode={inviteCode}
                  onClearInviteCode={() => {
                    setInviteCode("");
                    try {
                      const url = new URL(window.location.href);
                      if (url.searchParams.has("room")) {
                        url.searchParams.delete("room");
                        window.history.replaceState(
                          {},
                          "",
                          url.pathname + url.search + url.hash,
                        );
                      }
                    } catch {
                      // ignore
                    }
                  }}
                  onNotify={notify}
                />
              ) : (
                <OnlineInviteGate
                  inviteCode={inviteCode}
                  onAuthenticated={(acc) => {
                    setAuthAccount(acc);
                    syncAccountIntoAppState(acc, true);
                    if (acc.role === "SUPER_ADMIN") setSuperAdminClaimed(true);
                    realtime.connect();
                  }}
                  onOpenSignIn={() => setShowAuthModal(true)}
                  onNotify={notify}
                />
              )
            ) : (
              <MatchArena
                state={gameState}
                appState={appState}
                logs={logs}
                onClearLogs={() => setLogs([])}
                activePowerUp={activePowerUp}
                swapOwnHomeId={swapOwnHomeId}
                pendingEdgeId={pendingEdgeId}
                rejectedEdgeId={rejectedEdgeId}
                statusBanner={statusBanner}
                showChainHints={showChainHints}
                soundEnabled={soundEnabled}
                aiThinking={aiThinking}
                simulatedLatencyMs={simulatedLatencyMs}
                lastEmote={lastEmote}
                emoteCooldown={emoteCooldown}
                pendingConfig={pendingConfig}
                rewardSummary={rewardSummary}
                onConfigChange={(patch) =>
                  setPendingConfig((prev) => ({ ...prev, ...patch }))
                }
                onStartNewMatch={startNewMatch}
                onLaunchGauntlet={handleLaunchGauntlet}
                onEdgeClick={handleEdgeClick}
                onHomeClick={handleHomeClick}
                onSelectPowerUp={(p) => {
                  setSwapOwnHomeId(null);
                  setStatusBanner(null);
                  setActivePowerUp((curr) => (curr === p ? null : p));
                }}
                onCancelPowerUp={() => {
                  setActivePowerUp(null);
                  setSwapOwnHomeId(null);
                }}
                onToggleChainHints={() => setShowChainHints((v) => !v)}
                onToggleSound={() => setSoundEnabled((v) => !v)}
                onLatencyChange={setSimulatedLatencyMs}
                onSendEmote={handleSendEmote}
                onToggleDisconnect={() =>
                  setGameState((prev) => ({
                    ...prev,
                    presence: {
                      ...prev.presence,
                      P1: prev.presence.P1.connected
                        ? { connected: false, graceRemaining: 60 }
                        : { connected: true, graceRemaining: 60 },
                    },
                  }))
                }
                onSimulateCrashRecovery={() => {
                  if (snapshotRef.current) {
                    setGameState(snapshotRef.current);
                    flashBanner(
                      "info",
                      "Crash recovery succeeded: state restored from latest snapshot.",
                    );
                    appendLogs([
                      createLogEntry(
                        "S->C",
                        "STATE_PATCH",
                        "Recovered match state from snapshot",
                        { matchId: snapshotRef.current.matchId },
                      ),
                    ]);
                  } else {
                    flashBanner(
                      "info",
                      "No prior snapshot yet — make a move to save one.",
                    );
                  }
                }}
                onDismissReward={() => setRewardSummary(null)}
                onSwitchToOnline={() => setPlaySubMode("ONLINE")}
              />
            )}
          </div>
        )}

        <Suspense
          fallback={
            <div className="max-w-[1280px] mx-auto px-4 py-12 text-center text-xs font-mono text-slate-400">
              Loading module…
            </div>
          }
        >
          {tab === "social" &&
            (isRegistered ? (
              <SocialView
                appState={appState}
                authAccount={authAccount}
                onAuthAccountUpdated={(acc) => setAuthAccount(acc)}
                onRequestSignIn={() => setShowAuthModal(true)}
                onCreateClan={handleCreateClan}
                onJoinClan={handleJoinClan}
                onLeaveClan={handleLeaveClan}
                onDonateClan={handleDonateClan}
                onTriggerClanRollover={handleTriggerClanRollover}
                onUpdateAccount={(patch) =>
                  setAppState((prev) => ({
                    ...prev,
                    account: {
                      ...prev.account,
                      ...patch,
                      lastSeenAt: new Date().toISOString(),
                    },
                  }))
                }
                onRotateSession={(nextVersion) =>
                  setAppState((prev) => ({
                    ...prev,
                    account: {
                      ...prev.account,
                      refreshTokenVersion:
                        nextVersion ?? prev.account.refreshTokenVersion + 1,
                    },
                  }))
                }
              />
            ) : (
              <div className="max-w-[1280px] mx-auto px-4 py-8 flex justify-center">
                <AuthPanel
                  superAdminClaimed={superAdminClaimed}
                  title="Sign In to Access Clans & Rankings"
                  onAuthenticated={(acc) => handleAuthenticated(acc, true)}
                />
              </div>
            ))}

          {tab === "store" && (
            <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 space-y-5">
              {isRegistered ? (
                <>
                  <div className="flex gap-1.5 bg-[#121B2E] p-1 rounded-xl border border-slate-800 w-fit">
                    <button
                      onClick={() => setWalletSubTab("ETB")}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        walletSubTab === "ETB"
                          ? "bg-[#2DD4BF] text-[#0B1220]"
                          : "text-slate-300"
                      }`}
                    >
                      ETB Deposits & Withdrawals
                    </button>
                    <button
                      onClick={() => setWalletSubTab("COSMETICS")}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${
                        walletSubTab === "COSMETICS"
                          ? "bg-[#2DD4BF] text-[#0B1220]"
                          : "text-slate-300"
                      }`}
                    >
                      Line Coins Store
                    </button>
                  </div>

                  {walletSubTab === "ETB" ? (
                    <PaymentsPanel
                      account={authAccount!}
                      onAccountUpdated={setAuthAccount}
                      onNotify={notify}
                    />
                  ) : (
                    <StoreView
                      appState={appState}
                      availableEtb={authAccount ? authAccount.availableEtb : 0}
                      playerName={authAccount?.displayName}
                      onBuyCosmetic={handleBuyCosmetic}
                      onEquipCosmetic={handleEquipCosmetic}
                      onBuyPowerUp={handleBuyPowerUp}
                      onToggleDefaultLoadout={handleToggleDefaultLoadout}
                      onSubmitReceipt={handleSubmitReceipt}
                      onRequestTelegramOtp={handleRequestTelegramOtp}
                      onLinkTelegram={handleLinkTelegram}
                      onUnlinkTelegram={handleUnlinkTelegram}
                      onSubmitWithdrawal={handleSubmitWithdrawal}
                      onUpdateEtbLimits={handleUpdateEtbLimits}
                    />
                  )}
                </>
              ) : (
                <div className="flex justify-center py-6">
                  <AuthPanel
                    superAdminClaimed={superAdminClaimed}
                    title="Sign In to Access Wallet, Real Money & Store"
                    onAuthenticated={(acc) => handleAuthenticated(acc, true)}
                  />
                </div>
              )}
            </div>
          )}

          {tab === "ops" && authAccount && isStaff && (
            <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6">
              <AdminPaymentsPanel account={authAccount} onNotify={notify} />
            </div>
          )}

          {tab === "guide" && (
            <GuideView onStartPlaying={() => setTab("play")} />
          )}
        </Suspense>
      </main>
    </div>
  );
}
