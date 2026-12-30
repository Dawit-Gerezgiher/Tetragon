import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ArrowLeftRight,
  Bomb,
  Clock,
  Copy,
  Flame,
  Hammer,
  Link2,
  Loader2,
  LogOut,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Send,
  Share2,
  Shield,
  Swords,
  Trophy,
  Users,
  X,
} from "lucide-react";
import {
  ALL_PLAYER_IDS,
  ALL_POWERUPS,
  MAX_ONLINE_PLAYERS,
  PLAYER_PALETTE,
  POWERUP_CATALOG,
  type CosmeticItem,
  type GridSize,
  type PlayerId,
  type PowerUpMode,
  type PowerUpType,
  type ProtocolDirection,
  type ProtocolLogEntry,
  type ProtocolMessageType,
} from "../game/types";
import {
  getBannerBackground,
  getEquippedCosmetic,
  getFrameStyle,
  getPlayerEmotes,
} from "../domain/cosmetics";
import {
  api,
  realtime,
  type LiveRoomSnapshot,
  type LobbyRoomSummary,
  type ServerSafeAccount,
} from "../services/api";
import { GameBoard } from "../components/GameBoard";
import { ProtocolLogView } from "./ProtocolLogView";

interface OnlinePvpArenaProps {
  account: ServerSafeAccount;
  initialInviteCode?: string;
  onClearInviteCode?: () => void;
  onNotify: (msg: string, tone?: "ok" | "err" | "warn") => void;
}

const POWER_ICON: Record<PowerUpType, typeof Hammer> = {
  HAMMER: Hammer,
  BOMB: Bomb,
  SHIELD: Shield,
  SWAP: ArrowLeftRight,
};

const GRID_PRESETS: GridSize[] = [3, 4, 6, 8, 12, 16, 20];
const PLAYER_PRESETS = [2, 3, 4, 6, 8, 12];
const TIMER_OPTIONS = [15, 30, 45, 60];

export function extractRoomCode(input: string): string {
  const cleaned = String(input ?? "")
    .trim()
    .replace(/^['"]+|['"]+$/g, "");
  if (!cleaned) return "";
  const paramMatch = cleaned.match(/[?&#]room=([A-Za-z0-9_-]+)/i);
  if (paramMatch?.[1]) {
    return paramMatch[1]
      .replace(/[^A-Za-z0-9]/g, "")
      .toUpperCase()
      .slice(0, 12);
  }
  const pathMatch = cleaned.match(/\/rooms?\/([A-Za-z0-9_-]+)/i);
  if (pathMatch?.[1]) {
    return pathMatch[1]
      .replace(/[^A-Za-z0-9]/g, "")
      .toUpperCase()
      .slice(0, 12);
  }
  return cleaned
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase()
    .slice(0, 12);
}

function clearRoomQueryParam(): void {
  try {
    const url = new URL(window.location.href);
    if (url.searchParams.has("room")) {
      url.searchParams.delete("room");
      const next = url.pathname + (url.search ? url.search : "") + url.hash;
      window.history.replaceState({}, "", next);
    }
  } catch {
    // ignore invalid URL environments
  }
}

export const OnlinePvpArena: React.FC<OnlinePvpArenaProps> = ({
  account,
  initialInviteCode = "",
  onClearInviteCode,
  onNotify,
}) => {
  // Lobby creation settings
  const [roomTitle, setRoomTitle] = useState(
    `${account.displayName.split(" ")[0]}'s Arena`,
  );
  const [gridSize, setGridSize] = useState<GridSize>(4);
  const [maxPlayers, setMaxPlayers] = useState<number>(2);
  const [isPublic, setIsPublic] = useState(true);
  const [powerUpMode, setPowerUpMode] = useState<PowerUpMode>("ALL_4");
  const [turnDurationSec, setTurnDurationSec] = useState(30);
  const [matchStakeMode, setMatchStakeMode] = useState<"FREE" | "ETB">("FREE");
  const [stakeEtbInput, setStakeEtbInput] = useState("50");
  const [escrowCfg, setEscrowCfg] = useState<{
    minStakeEtb: number;
    maxStakeEtb: number;
    platformFeePercent: number;
  }>({
    minStakeEtb: 10,
    maxStakeEtb: 50000,
    platformFeePercent: 10,
  });
  const [geoEligibility, setGeoEligibility] = useState<{
    eligible: boolean;
    reason: string | null;
  } | null>(null);

  // Lobby join & directory
  const [joinCode, setJoinCode] = useState(initialInviteCode);
  const [openRooms, setOpenRooms] = useState<LobbyRoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [waitingQueue, setWaitingQueue] = useState(false);
  const [queueMatchAny, setQueueMatchAny] = useState(true);
  const [queueSeconds, setQueueSeconds] = useState(0);
  const [queueCount, setQueueCount] = useState(1);
  const [totalQueueDepth, setTotalQueueDepth] = useState(0);
  const [queuedGrids, setQueuedGrids] = useState<number[]>([]);

  // Active room & match state
  const [room, setRoom] = useState<LiveRoomSnapshot | null>(null);
  const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);
  const [activePowerUp, setActivePowerUp] = useState<PowerUpType | null>(null);
  const [swapOwnHomeId, setSwapOwnHomeId] = useState<string | null>(null);
  const [pendingEdgeId, setPendingEdgeId] = useState<string | null>(null);
  const [rejectedEdgeId, setRejectedEdgeId] = useState<string | null>(null);
  const [connected, setConnected] = useState(realtime.isConnected());
  const [lastEmote, setLastEmote] = useState<{
    seat: PlayerId;
    name: string;
    text: string;
  } | null>(null);
  const [emoteCooldown, setEmoteCooldown] = useState(0);
  const [showLogPage, setShowLogPage] = useState(false);
  const [focusBoard, setFocusBoard] = useState(false);
  const [logs, setLogs] = useState<ProtocolLogEntry[]>([]);

  const onNotifyRef = useRef(onNotify);
  const onClearInviteRef = useRef(onClearInviteCode);
  const initialInviteRef = useRef(initialInviteCode);
  const autoJoinedCodeRef = useRef("");
  const pendingInviteAttemptRef = useRef("");

  useEffect(() => {
    onNotifyRef.current = onNotify;
  }, [onNotify]);

  useEffect(() => {
    onClearInviteRef.current = onClearInviteCode;
  }, [onClearInviteCode]);

  useEffect(() => {
    initialInviteRef.current = initialInviteCode;
  }, [initialInviteCode]);

  const clearLoadedInvite = useCallback(() => {
    clearRoomQueryParam();
    onClearInviteRef.current?.();
  }, []);

  const refreshOpenRooms = useCallback(async () => {
    setLoadingRooms(true);
    try {
      const snap = await api.listOpenRooms();
      if (Array.isArray(snap.rooms)) setOpenRooms(snap.rooms);
      if (typeof snap.queueDepth === "number")
        setTotalQueueDepth(snap.queueDepth);
      if (Array.isArray(snap.queuedGrids)) setQueuedGrids(snap.queuedGrids);
    } catch {
      // Fallback to WebSocket directory request if REST fails
    } finally {
      setLoadingRooms(false);
    }
    realtime.send("ROOMS_LIST");
  }, []);

  const updateMaxPlayers = useCallback((next: number) => {
    const clamped = Math.max(2, Math.min(MAX_ONLINE_PLAYERS, Math.floor(next)));
    setMaxPlayers(clamped);
    if (clamped >= 5) {
      setGridSize((curr) => (curr < 6 ? 6 : curr));
    }
  }, []);

  const addLog = (
    direction: ProtocolDirection,
    type: ProtocolMessageType,
    summary: string,
    payload: Record<string, unknown> = {},
    errorCode?: ProtocolLogEntry["errorCode"],
  ) => {
    const entry: ProtocolLogEntry = {
      id: `ws_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: new Date().toLocaleTimeString([], {
        hour12: false,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      }),
      direction,
      type,
      summary,
      payload,
      errorCode,
    };
    setLogs((prev) => [entry, ...prev].slice(0, 200));
  };

  useEffect(() => {
    if (initialInviteCode) {
      const extracted = extractRoomCode(initialInviteCode);
      setJoinCode(extracted);
      if (
        connected &&
        !room &&
        extracted &&
        extracted !== autoJoinedCodeRef.current
      ) {
        autoJoinedCodeRef.current = extracted;
        pendingInviteAttemptRef.current = extracted;
        realtime.send("ROOM_JOIN", { code: extracted });
      }
    }
  }, [initialInviteCode, connected, room]);

  useEffect(() => {
    void refreshOpenRooms();
  }, [refreshOpenRooms]);

  useEffect(() => {
    api
      .escrowConfig()
      .then((cfg) => setEscrowCfg(cfg))
      .catch(() => undefined);
  }, []);

  const isGuest = account.role === "GUEST" || Boolean(account.isGuest);

  useEffect(() => {
    if (matchStakeMode !== "ETB" || isGuest) {
      setGeoEligibility(null);
      return;
    }
    const stakeNum = Math.round((Number(stakeEtbInput) || 0) * 100) / 100;
    api
      .complianceEligibility(stakeNum)
      .then((res) =>
        setGeoEligibility({
          eligible: res.eligible,
          reason: res.reasons[0] ?? null,
        }),
      )
      .catch(() =>
        setGeoEligibility({
          eligible: false,
          reason: "Could not verify location eligibility.",
        }),
      );
  }, [
    matchStakeMode,
    stakeEtbInput,
    isGuest,
    account.countryCode,
    account.geoMatchStatus,
    account.kycStatus,
  ]);

  useEffect(() => {
    if (!waitingQueue) {
      setQueueSeconds(0);
      return;
    }
    const t = window.setInterval(() => setQueueSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [waitingQueue]);

  useEffect(() => {
    if (emoteCooldown <= 0) return;
    const t = window.setTimeout(
      () => setEmoteCooldown((c) => Math.max(0, c - 1)),
      1000,
    );
    return () => window.clearTimeout(t);
  }, [emoteCooldown]);

  useEffect(() => {
    realtime.connect();
    if (realtime.isConnected()) {
      setConnected(true);
      realtime.send("ROOMS_LIST");
    }
    const unsub = realtime.subscribe((type, payload) => {
      const p = (payload ?? {}) as Record<string, unknown>;
      if (type === "AUTH_OK") {
        setConnected(true);
        if (p.activeRoom) {
          setRoom(p.activeRoom as LiveRoomSnapshot);
        } else {
          setRoom(null);
        }
        if (Array.isArray(p.rooms)) setOpenRooms(p.rooms as LobbyRoomSummary[]);
        if (typeof p.queueDepth === "number") setTotalQueueDepth(p.queueDepth);
        if (Array.isArray(p.queuedGrids))
          setQueuedGrids(p.queuedGrids as number[]);
        if (!Array.isArray(p.rooms)) realtime.send("ROOMS_LIST");

        const inviteRaw = initialInviteRef.current;
        if (inviteRaw && !p.activeRoom) {
          const clean = extractRoomCode(inviteRaw);
          if (clean && clean !== autoJoinedCodeRef.current) {
            autoJoinedCodeRef.current = clean;
            pendingInviteAttemptRef.current = clean;
            realtime.send("ROOM_JOIN", { code: clean });
          }
        }
      } else if (type === "ROOMS_UPDATED") {
        if (Array.isArray(p.rooms)) setOpenRooms(p.rooms as LobbyRoomSummary[]);
        if (typeof p.queueDepth === "number") setTotalQueueDepth(p.queueDepth);
        if (Array.isArray(p.queuedGrids))
          setQueuedGrids(p.queuedGrids as number[]);
      } else if (type === "AUTH_ERROR") {
        setConnected(false);
        onNotifyRef.current(String(p.error ?? "WebSocket auth failed."), "err");
      } else if (
        type === "ROOM_CREATED" ||
        type === "ROOM_JOINED" ||
        type === "ROOM_UPDATED"
      ) {
        setWaitingQueue(false);
        setShowLogPage(false);
        setConfirmLeaveOpen(false);
        pendingInviteAttemptRef.current = "";
        setRoom(p.room as LiveRoomSnapshot);
      } else if (type === "ROOM_STARTED") {
        setWaitingQueue(false);
        setShowLogPage(false);
        setConfirmLeaveOpen(false);
        setActivePowerUp(null);
        setSwapOwnHomeId(null);
        setPendingEdgeId(null);
        pendingInviteAttemptRef.current = "";
        const snap = p.room as LiveRoomSnapshot;
        setRoom(snap);
        setLogs([]);
        addLog(
          "S->C",
          "STATE_PATCH",
          `Live room ${snap.code} started (${snap.gridSize}×${snap.gridSize}).`,
          { code: snap.code },
        );
        onNotifyRef.current("Live match started! All players ready.", "ok");
      } else if (type === "STATE_PATCH") {
        setPendingEdgeId(null);
        setActivePowerUp(null);
        setSwapOwnHomeId(null);
        const snap = p.room as LiveRoomSnapshot;
        setRoom(snap);
        const evs = Array.isArray(p.events)
          ? (p.events as ProtocolLogEntry[])
          : [];
        if (evs.length > 0) {
          setLogs((prev) => [...evs, ...prev].slice(0, 200));
        } else {
          addLog(
            "S->C",
            "STATE_PATCH",
            `State synced (Turn ${snap.state?.turnNumber ?? 1}).`,
            { roomId: snap.roomId },
          );
        }
      } else if (type === "PLAYER_LEFT") {
        const who = String(p.displayName ?? p.seat ?? "A player");
        if (p.ended) {
          onNotifyRef.current(
            `${who} left the match. Remaining player wins!`,
            "warn",
          );
        } else {
          onNotifyRef.current(`${who} left the room. Match continues!`, "warn");
        }
      } else if (type === "TIMER_TICK") {
        setRoom((prev) => {
          if (!prev || !prev.state || prev.roomId !== p.roomId) return prev;
          return {
            ...prev,
            state: {
              ...prev.state,
              turnTimer: Number(p.turnTimer ?? prev.state.turnTimer),
              activePlayer:
                (p.activePlayer as PlayerId) ?? prev.state.activePlayer,
              presence:
                (p.presence as typeof prev.state.presence) ??
                prev.state.presence,
            },
          };
        });
      } else if (type === "EMOTE") {
        const seat = (p.seat as PlayerId) ?? "P1";
        const txt = String(p.text ?? "");
        setLastEmote({
          seat,
          name: String(p.displayName ?? seat),
          text: txt,
        });
        addLog("S->C", "EMOTE", `${String(p.displayName ?? seat)}: ${txt}`, {
          seat,
          text: txt,
        });
        window.setTimeout(() => setLastEmote(null), 3500);
      } else if (type === "SUDDEN_DEATH_START") {
        setRoom(p.room as LiveRoomSnapshot);
        addLog(
          "S->C",
          "SUDDEN_DEATH_START",
          "Tied board — 60s Sudden Death round started.",
          {},
        );
        onNotifyRef.current("SUDDEN DEATH — 60s Lightning Round!", "warn");
      } else if (type === "MATCH_ENDED") {
        setConfirmLeaveOpen(false);
        setRoom(p.room as LiveRoomSnapshot);
        addLog(
          "S->C",
          "MATCH_ENDED",
          "Match finished and standings recorded.",
          p,
        );
        const endedRoom = p.room as LiveRoomSnapshot;
        if (endedRoom.entryFeeEtb > 0) {
          onNotifyRef.current(
            p.winnerAccountId === account.id
              ? "Victory! Escrowed pot is pending Admin verification & payout."
              : "Match finished. Escrowed pot is pending Admin settlement.",
            p.winnerAccountId === account.id ? "ok" : "warn",
          );
        } else {
          onNotifyRef.current(
            p.winnerAccountId === account.id
              ? "Victory! Rating & coins updated."
              : "Match finished. Results recorded.",
            p.winnerAccountId === account.id ? "ok" : "warn",
          );
        }
      } else if (type === "MOVE_REJECTED") {
        setPendingEdgeId(null);
        setRejectedEdgeId(String(p.edgeId ?? ""));
        setTimeout(() => setRejectedEdgeId(null), 450);
        addLog(
          "S->C",
          "MOVE_REJECTED",
          String(p.reason ?? "Move rejected."),
          p,
          p.errorCode as ProtocolLogEntry["errorCode"],
        );
        onNotifyRef.current(
          String(p.reason ?? "Move rejected by server."),
          "err",
        );
      } else if (type === "QUEUE_WAITING") {
        setWaitingQueue(true);
        setQueueCount(Number(p.queueCount ?? 1));
        if (typeof p.totalQueueDepth === "number")
          setTotalQueueDepth(p.totalQueueDepth);
        if (typeof p.matchAnyGrid === "boolean")
          setQueueMatchAny(p.matchAnyGrid);
      } else if (type === "QUEUE_LEFT") {
        setWaitingQueue(false);
      } else if (type === "ROOM_LEFT") {
        setRoom(null);
        setConfirmLeaveOpen(false);
        setShowLogPage(false);
        setActivePowerUp(null);
        setSwapOwnHomeId(null);
        setPendingEdgeId(null);
        clearLoadedInvite();
        void refreshOpenRooms();
      } else if (type === "ERROR") {
        const msg = String(p.error ?? "Room error.");
        if (
          pendingInviteAttemptRef.current &&
          /not found|ended|full|started/i.test(msg)
        ) {
          pendingInviteAttemptRef.current = "";
          clearLoadedInvite();
        }
        onNotifyRef.current(msg, "err");
      }
    });
    return unsub;
  }, [account.id, clearLoadedInvite, refreshOpenRooms]);

  const mySeat: PlayerId | null = useMemo(() => {
    if (!room) return null;
    for (const seat of ALL_PLAYER_IDS) {
      if (room.players[seat] === account.id) return seat;
    }
    return null;
  }, [room, account.id]);

  const isHost = Boolean(room && room.hostAccountId === account.id);
  const seatedSeats = room
    ? ALL_PLAYER_IDS.filter((s) => Boolean(room.players[s]))
    : [];
  const isMyTurn = Boolean(
    room?.state &&
    mySeat &&
    room.state.activePlayer === mySeat &&
    room.state.phase !== "ENDED",
  );

  const getInviteUrl = (code: string) =>
    `${window.location.origin}/?room=${code}`;

  const copyInviteLink = (code: string) => {
    const url = getInviteUrl(code);
    void navigator.clipboard?.writeText(url);
    onNotify(
      `Invite link copied for room ${code}! Share it with friends anywhere.`,
      "ok",
    );
  };

  const shareInvite = (code: string, title: string) => {
    const url = getInviteUrl(code);
    const text = `Join my Tetragon game "${title}" (Code: ${code})!`;
    if (typeof navigator !== "undefined" && navigator.share) {
      void navigator
        .share({ title: "Tetragon Invite", text, url })
        .catch(() => copyInviteLink(code));
    } else {
      copyInviteLink(code);
    }
  };

  const handleEdgeClick = (edgeId: string) => {
    if (!room?.state || !isMyTurn) return;
    if (activePowerUp === "HAMMER" || activePowerUp === "BOMB") {
      addLog("C->S", "USE_POWERUP", `${activePowerUp} targeting ${edgeId}`, {
        powerUpType: activePowerUp,
        targetEdgeId: edgeId,
      });
      realtime.send("USE_POWERUP", {
        powerUpType: activePowerUp,
        targetEdgeId: edgeId,
      });
      setActivePowerUp(null);
      return;
    }
    setPendingEdgeId(edgeId);
    addLog("C->S", "DRAW_LINE", `Draw line ${edgeId}`, { edgeId });
    realtime.send("DRAW_LINE", { edgeId });
  };

  const handleHomeClick = (homeId: string) => {
    if (!room?.state || !isMyTurn || !activePowerUp) return;
    if (activePowerUp === "SHIELD") {
      addLog("C->S", "USE_POWERUP", `SHIELD targeting ${homeId}`, {
        powerUpType: "SHIELD",
        homeId,
      });
      realtime.send("USE_POWERUP", { powerUpType: "SHIELD", homeId });
      setActivePowerUp(null);
    } else if (activePowerUp === "SWAP") {
      if (!swapOwnHomeId) {
        const h = room.state.homes[homeId];
        if (h?.ownerId === mySeat) {
          setSwapOwnHomeId(homeId);
        } else {
          onNotify("Select one of your own claimed homes first.", "warn");
        }
      } else {
        addLog("C->S", "USE_POWERUP", `SWAP ${swapOwnHomeId} with ${homeId}`, {
          powerUpType: "SWAP",
          ownHomeId: swapOwnHomeId,
          oppHomeId: homeId,
        });
        realtime.send("USE_POWERUP", {
          powerUpType: "SWAP",
          ownHomeId: swapOwnHomeId,
          oppHomeId: homeId,
        });
        setSwapOwnHomeId(null);
        setActivePowerUp(null);
      }
    }
  };

  const handleSendEmote = (text: string) => {
    if (emoteCooldown > 0) return;
    realtime.send("EMOTE", { text });
    setEmoteCooldown(3);
  };

  // --- ONLINE LOBBY & ROOM DIRECTORY ---
  if (!room) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-4 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2 bg-[#121B2E] border border-white/[0.08] rounded-2xl px-5 py-4">
          <div>
            <h3 className="font-display text-lg font-bold text-white flex items-center gap-2">
              <Radio className="w-4 h-4 text-teal-300" /> Online Multiplayer
              Lobby
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Create a 2–{MAX_ONLINE_PLAYERS} player room, invite friends by
              link or code, join an open room, or enter quick matchmaking.
            </p>
          </div>
          <span
            className={`text-xs font-mono font-semibold ${connected ? "text-teal-300" : "text-amber-300"}`}
          >
            {connected ? "Live Server Ready" : "Connecting…"}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Create Room Form */}
          <section className="lg:col-span-7 bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-4">
            <h4 className="font-display text-base font-bold text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-amber-300" /> Create Room
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-400">
                  Room Name
                </span>
                <input
                  value={roomTitle}
                  onChange={(e) => setRoomTitle(e.target.value)}
                  maxLength={42}
                  placeholder="Friends Night Arena"
                  className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-xs text-white outline-none focus:border-teal-400"
                />
              </label>

              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-400">
                  Visibility
                </span>
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B1220] rounded-lg border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setIsPublic(true)}
                    className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${isPublic ? "bg-[#1D2A44] text-white" : "text-slate-400"}`}
                  >
                    Public
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsPublic(false)}
                    className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${!isPublic ? "bg-[#1D2A44] text-white" : "text-slate-400"}`}
                  >
                    Private
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1 sm:col-span-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-400">
                    Max Players (2–{MAX_ONLINE_PLAYERS})
                  </span>
                  <div className="inline-flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => updateMaxPlayers(maxPlayers - 1)}
                      disabled={maxPlayers <= 2}
                      aria-label="Decrease max players"
                      className="w-6 h-6 rounded bg-[#0B1220] border border-white/[0.1] flex items-center justify-center text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                    >
                      <Minus className="w-3 h-3" />
                    </button>
                    <span className="min-w-[2.5rem] text-center font-mono text-xs font-bold text-teal-300 tabular-nums">
                      {maxPlayers}P
                    </span>
                    <button
                      type="button"
                      onClick={() => updateMaxPlayers(maxPlayers + 1)}
                      disabled={maxPlayers >= MAX_ONLINE_PLAYERS}
                      aria-label="Increase max players"
                      className="w-6 h-6 rounded bg-[#0B1220] border border-white/[0.1] flex items-center justify-center text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                    >
                      <Plus className="w-3 h-3" />
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-6 gap-1 p-1 bg-[#0B1220] rounded-lg border border-white/[0.08]">
                  {PLAYER_PRESETS.map((cnt) => (
                    <button
                      key={cnt}
                      type="button"
                      onClick={() => updateMaxPlayers(cnt)}
                      className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${maxPlayers === cnt ? "bg-teal-400 text-[#0B1220]" : "text-slate-300 hover:text-white"}`}
                    >
                      {cnt}P
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-400">
                  Power-Ups
                </span>
                <div className="grid grid-cols-3 gap-1 p-1 bg-[#0B1220] rounded-lg border border-white/[0.08]">
                  {[
                    { id: "ALL_4" as PowerUpMode, label: "All 4" },
                    { id: "CLASSIC_2" as PowerUpMode, label: "2" },
                    { id: "NONE" as PowerUpMode, label: "Off" },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPowerUpMode(opt.id)}
                      className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${powerUpMode === opt.id ? "bg-amber-400 text-[#0B1220]" : "text-slate-300"}`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <span className="text-[11px] font-semibold text-slate-400">
                  Turn Clock
                </span>
                <div className="grid grid-cols-4 gap-1 p-1 bg-[#0B1220] rounded-lg border border-white/[0.08]">
                  {TIMER_OPTIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setTurnDurationSec(sec)}
                      className={`py-1.5 text-[11px] font-mono font-semibold rounded-md cursor-pointer ${turnDurationSec === sec ? "bg-teal-400 text-[#0B1220]" : "text-slate-300"}`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="bg-[#0B1220] border border-white/[0.07] rounded-xl p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400 font-medium">
                  Board Size (3×3 – 20×20)
                </span>
                <span className="font-mono font-semibold text-teal-300 tabular-nums">
                  {gridSize}×{gridSize} · {gridSize * gridSize} homes
                </span>
              </div>
              <input
                type="range"
                min={3}
                max={20}
                value={gridSize}
                onChange={(e) =>
                  setGridSize(Number(e.target.value) as GridSize)
                }
                className="w-full accent-teal-400 cursor-pointer"
              />
              <div className="grid grid-cols-7 gap-1">
                {GRID_PRESETS.map((gs) => (
                  <button
                    key={gs}
                    type="button"
                    onClick={() => setGridSize(gs)}
                    className={`py-1 text-[11px] font-mono font-semibold rounded cursor-pointer ${
                      gridSize === gs
                        ? "bg-[#1D2A44] text-teal-300 border border-teal-400/50"
                        : "text-slate-400 hover:text-white"
                    }`}
                  >
                    {gs}
                  </button>
                ))}
              </div>
            </div>

            {/* Match Type & Real-Money Escrow Stake */}
            <div className="bg-[#0B1220] border border-white/[0.08] rounded-xl p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-1 bg-[#121B2E] rounded-lg border border-white/[0.08]">
                  <button
                    type="button"
                    onClick={() => setMatchStakeMode("FREE")}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                      matchStakeMode === "FREE"
                        ? "bg-teal-400 text-[#0B1220]"
                        : "text-slate-300"
                    }`}
                  >
                    Free Play
                  </button>
                  <button
                    type="button"
                    disabled={isGuest}
                    title={
                      isGuest
                        ? "Sign in or create an account to play real-money matches"
                        : undefined
                    }
                    onClick={() => {
                      if (isGuest) {
                        onNotify(
                          "Sign in or register to create real-money matches.",
                          "warn",
                        );
                        return;
                      }
                      setMatchStakeMode("ETB");
                    }}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md disabled:opacity-40 cursor-pointer ${
                      matchStakeMode === "ETB"
                        ? "bg-amber-400 text-[#0B1220]"
                        : "text-slate-300"
                    }`}
                  >
                    Real Money (ETB)
                  </button>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-300">
                  {isGuest ? (
                    <span className="text-amber-300 font-semibold">
                      Guest Mode · Free Play Only
                    </span>
                  ) : (
                    <>
                      Avail:{" "}
                      <span className="text-teal-300 font-bold">
                        {account.availableEtb.toLocaleString()} ETB
                      </span>
                      {account.lockedEtb > 0 && (
                        <span className="text-amber-300 ml-2">
                          · Locked: {account.lockedEtb.toLocaleString()}
                        </span>
                      )}
                    </>
                  )}
                </div>
              </div>

              {matchStakeMode === "ETB" &&
                (() => {
                  const stakeNum =
                    Math.round((Number(stakeEtbInput) || 0) * 100) / 100;
                  const maxPot = Math.round(stakeNum * maxPlayers * 100) / 100;
                  const feeEtb =
                    Math.round(
                      maxPot * (escrowCfg.platformFeePercent / 100) * 100,
                    ) / 100;
                  const prizeEtb = Math.round((maxPot - feeEtb) * 100) / 100;
                  const short = stakeNum > account.availableEtb;
                  return (
                    <div className="space-y-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="number"
                          min={escrowCfg.minStakeEtb}
                          max={escrowCfg.maxStakeEtb}
                          step="1"
                          value={stakeEtbInput}
                          onChange={(e) => setStakeEtbInput(e.target.value)}
                          className="w-32 px-3 py-1.5 rounded-lg bg-[#121B2E] border border-amber-400/40 font-mono text-xs text-white outline-none focus:border-amber-300"
                        />
                        <span className="text-[11px] text-slate-400 font-mono">
                          ETB per player
                        </span>
                        <div className="flex flex-wrap gap-1 ml-auto">
                          {[50, 100, 250, 500, 1000].map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => setStakeEtbInput(String(amt))}
                              className={`px-2 py-1 rounded text-[11px] font-mono cursor-pointer ${
                                stakeNum === amt
                                  ? "bg-amber-400 text-[#0B1220] font-bold"
                                  : "bg-[#121B2E] text-slate-300 hover:text-white"
                              }`}
                            >
                              {amt}
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-[11px] font-mono bg-[#121B2E] rounded-lg p-2.5 border border-white/[0.06]">
                        <div>
                          <div className="text-slate-400">
                            Max Pot ({maxPlayers}P)
                          </div>
                          <div className="text-white font-bold">
                            {maxPot.toLocaleString()} ETB
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">
                            Fee ({escrowCfg.platformFeePercent}%)
                          </div>
                          <div className="text-slate-200 font-bold">
                            {feeEtb.toLocaleString()} ETB
                          </div>
                        </div>
                        <div>
                          <div className="text-slate-400">Winner Takes</div>
                          <div className="text-amber-300 font-bold">
                            {prizeEtb.toLocaleString()} ETB
                          </div>
                        </div>
                      </div>
                      <p
                        className={`text-[11px] ${short ? "text-rose-300 font-semibold" : "text-slate-400"}`}
                      >
                        {short
                          ? `Insufficient available balance (${account.availableEtb.toLocaleString()} ETB). Deposit in Wallet first.`
                          : "Your stake is locked in platform escrow on create; every player who joins pays the same stake. Admin verifies and releases winner payout + platform fee after the match."}
                      </p>
                      {geoEligibility && !geoEligibility.eligible && (
                        <div className="rounded-lg bg-rose-500/10 border border-rose-400/35 px-3 py-2 text-[11px] text-rose-200">
                          <strong>Geo / Compliance Gate:</strong>{" "}
                          {geoEligibility.reason ??
                            "Real-money play is not enabled in your location."}{" "}
                          Open <strong>Wallet → Geo &amp; Tournaments</strong>{" "}
                          to verify your location.
                        </div>
                      )}
                    </div>
                  );
                })()}
            </div>

            {(() => {
              const requestedStake =
                matchStakeMode === "ETB"
                  ? Math.round((Number(stakeEtbInput) || 0) * 100) / 100
                  : 0;
              const geoBlocked =
                matchStakeMode === "ETB" &&
                geoEligibility !== null &&
                !geoEligibility.eligible;
              const invalidStake =
                matchStakeMode === "ETB" &&
                (requestedStake < escrowCfg.minStakeEtb ||
                  requestedStake > escrowCfg.maxStakeEtb ||
                  requestedStake > account.availableEtb ||
                  geoBlocked);
              return (
                <button
                  type="button"
                  disabled={!connected || invalidStake}
                  onClick={() =>
                    realtime.send("ROOM_CREATE", {
                      title: roomTitle,
                      gridSize,
                      maxPlayers,
                      isPublic,
                      powerUpMode,
                      turnDurationSec,
                      entryFeeEtb: requestedStake,
                    })
                  }
                  className={`w-full py-2.5 px-4 rounded-xl text-[#0B1220] text-sm font-bold disabled:opacity-40 cursor-pointer ${
                    matchStakeMode === "ETB"
                      ? "bg-amber-400 hover:bg-amber-300"
                      : "bg-teal-400 hover:bg-teal-300"
                  }`}
                >
                  {matchStakeMode === "ETB"
                    ? `Lock ${requestedStake.toLocaleString()} ETB & Create ${maxPlayers}P ${gridSize}×${gridSize} Room`
                    : `Create Free ${maxPlayers}-Player ${gridSize}×${gridSize} Room`}
                </button>
              );
            })()}
          </section>

          {/* Right Rail: Invite Join & Quick Queue */}
          <aside className="lg:col-span-5 space-y-4">
            <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-3">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Link2 className="w-4 h-4 text-teal-300" /> Join by Code or
                Invite Link
              </h4>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const clean = extractRoomCode(joinCode);
                  if (!connected || clean.length < 4) return;
                  pendingInviteAttemptRef.current = clean;
                  realtime.send("ROOM_JOIN", { code: clean });
                }}
              >
                <input
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value)}
                  placeholder="Enter code (e.g. A1B2C3) or paste full link"
                  className="flex-1 px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] font-mono text-xs text-white outline-none focus:border-teal-400"
                />
                <button
                  type="submit"
                  disabled={!connected || extractRoomCode(joinCode).length < 4}
                  className="px-4 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-bold disabled:opacity-40 whitespace-nowrap cursor-pointer"
                >
                  Join
                </button>
              </form>
              {joinCode.trim().length > 0 &&
                extractRoomCode(joinCode).length >= 4 &&
                extractRoomCode(joinCode) !== joinCode.trim().toUpperCase() && (
                  <p className="text-[11px] font-mono text-teal-300">
                    Detected code:{" "}
                    <span className="font-bold">
                      {extractRoomCode(joinCode)}
                    </span>
                  </p>
                )}
            </div>

            <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-bold text-white flex items-center gap-2">
                  <Swords className="w-4 h-4 text-teal-300" /> Quick Matchmaking
                  Queue
                </h4>
                <span className="text-[11px] font-mono text-slate-300 tabular-nums">
                  {totalQueueDepth} searching
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B1220] rounded-lg border border-white/[0.08]">
                <button
                  type="button"
                  disabled={waitingQueue}
                  onClick={() => setQueueMatchAny(true)}
                  className={`py-1.5 text-[11px] font-semibold rounded-md cursor-pointer disabled:opacity-60 ${
                    queueMatchAny
                      ? "bg-teal-400 text-[#0B1220]"
                      : "text-slate-300"
                  }`}
                >
                  Any Size (Faster)
                </button>
                <button
                  type="button"
                  disabled={waitingQueue}
                  onClick={() => setQueueMatchAny(false)}
                  className={`py-1.5 text-[11px] font-semibold rounded-md cursor-pointer disabled:opacity-60 ${
                    !queueMatchAny
                      ? "bg-teal-400 text-[#0B1220]"
                      : "text-slate-300"
                  }`}
                >
                  Only {gridSize}×{gridSize}
                </button>
              </div>
              <p className="text-xs text-slate-400">
                {queueMatchAny
                  ? "Pairs you with the next online player on any grid size for faster matches (All 4 power-ups enabled)."
                  : `Pairs you with the next online player waiting for a ${gridSize}×${gridSize} match (All 4 power-ups enabled).`}
                {queuedGrids.length > 0 && (
                  <span className="block mt-1 font-mono text-[11px] text-teal-300">
                    Active queues:{" "}
                    {queuedGrids
                      .map((g) => (g === 0 ? "Any" : `${g}×${g}`))
                      .join(", ")}
                  </span>
                )}
              </p>
              {waitingQueue ? (
                <div className="space-y-2.5 bg-[#0B1220] border border-teal-400/35 rounded-xl p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="inline-flex items-center gap-2 text-teal-300 font-semibold">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" /> Waiting
                      in{" "}
                      {queueMatchAny ? "Any Size" : `${gridSize}×${gridSize}`}{" "}
                      queue
                    </span>
                    <span className="font-mono text-white tabular-nums">
                      {queueSeconds}s
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono">
                    {queueCount} matching · {totalQueueDepth} total searching
                    online
                  </div>
                  <button
                    type="button"
                    onClick={() => realtime.send("QUEUE_LEAVE")}
                    className="w-full py-2 rounded-lg border border-rose-500/40 text-rose-300 text-xs font-semibold cursor-pointer"
                  >
                    Leave Queue
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={!connected}
                  onClick={() =>
                    realtime.send("QUEUE_JOIN", {
                      gridSize: queueMatchAny ? 0 : gridSize,
                      matchAnyGrid: queueMatchAny,
                    })
                  }
                  className="w-full py-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-bold disabled:opacity-40 cursor-pointer"
                >
                  Find Live Opponent (
                  {queueMatchAny ? "Any Size" : `${gridSize}×${gridSize}`})
                </button>
              )}
            </div>
          </aside>
        </div>

        {/* Open Public Rooms Directory */}
        <section className="bg-[#121B2E] border border-white/[0.08] rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <h4 className="text-sm font-bold text-white">
              Open Rooms ({openRooms.length})
            </h4>
            <button
              type="button"
              onClick={() => void refreshOpenRooms()}
              className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingRooms ? "animate-spin" : ""}`}
              />{" "}
              Refresh
            </button>
          </div>
          {openRooms.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              No public waiting rooms yet. Create one above and share the invite
              link with friends!
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {openRooms.map((r) => (
                <div
                  key={r.roomId}
                  className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-white truncate">
                        {r.title}
                      </span>
                      <span className="text-[11px] font-mono text-amber-300">
                        {r.code}
                      </span>
                      {r.entryFeeEtb > 0 ? (
                        <span className="text-[11px] font-mono font-bold text-amber-200 bg-amber-500/15 border border-amber-400/35 px-2 py-0.5 rounded">
                          {r.entryFeeEtb.toLocaleString()} ETB ENTRY
                        </span>
                      ) : (
                        <span className="text-[11px] font-mono text-teal-300">
                          FREE
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 font-mono mt-0.5">
                      Host {r.hostName} · {r.seatedCount}/{r.maxPlayers} players
                      · {r.gridSize}×{r.gridSize} ·{" "}
                      {r.powerUpMode === "ALL_4"
                        ? "All 4 power-ups"
                        : r.powerUpMode === "CLASSIC_2"
                          ? "Classic 2"
                          : "No power-ups"}{" "}
                      · {r.turnDurationSec}s
                      {r.entryFeeEtb > 0 && (
                        <span className="text-amber-300">
                          {" "}
                          · Pot {r.totalEscrowedEtb.toLocaleString()} ETB (Win{" "}
                          {r.winnerPrizeEtb.toLocaleString()})
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={
                      r.entryFeeEtb > 0 &&
                      (isGuest || account.availableEtb < r.entryFeeEtb)
                    }
                    onClick={() => realtime.send("ROOM_JOIN", { code: r.code })}
                    className="px-4 py-1.5 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-bold whitespace-nowrap disabled:opacity-40 cursor-pointer"
                  >
                    {r.entryFeeEtb > 0
                      ? isGuest
                        ? "Sign In Required"
                        : account.availableEtb < r.entryFeeEtb
                          ? `Need ${r.entryFeeEtb} ETB`
                          : `Join (${r.entryFeeEtb} ETB)`
                      : "Join Room"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    );
  }

  // --- WAITING ROOM (pre-match lobby with seated players & invite share) ---
  if (!room.state) {
    return (
      <div className="max-w-2xl mx-auto my-6 px-4 sm:px-0">
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-mono text-teal-300">
                {room.isPublic ? "PUBLIC ROOM" : "PRIVATE ROOM"} ·{" "}
                {room.gridSize}×{room.gridSize} · {room.turnDurationSec}s Clock
              </div>
              <h3 className="font-display text-xl font-bold text-white mt-0.5">
                {room.title}
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                {seatedSeats.length}/{room.maxPlayers} players seated ·{" "}
                {room.powerUpMode === "ALL_4"
                  ? "All 4 power-ups enabled for every player"
                  : room.powerUpMode === "CLASSIC_2"
                    ? "Classic 2 power-ups"
                    : "No power-ups"}
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                realtime.send("ROOM_LEAVE");
                clearLoadedInvite();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/[0.12] text-xs text-slate-300 hover:text-white cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />{" "}
              {room.entryFeeEtb > 0 ? "Leave & Refund" : "Leave"}
            </button>
          </div>

          {/* Live Escrow Pool Banner */}
          {room.entryFeeEtb > 0 && (
            <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-amber-200">
                  Real-Money Escrowed Room · {room.entryFeeEtb.toLocaleString()}{" "}
                  ETB Entry
                </span>
                <span className="font-mono text-[11px] text-amber-300">
                  Status: {room.escrowStatus}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs font-mono">
                <div className="bg-[#0B1220]/70 rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-400">Escrowed Now</div>
                  <div className="text-white font-bold">
                    {room.totalEscrowedEtb.toLocaleString()} ETB
                  </div>
                </div>
                <div className="bg-[#0B1220]/70 rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-400">
                    Fee ({room.platformFeePercent}%)
                  </div>
                  <div className="text-slate-200 font-bold">
                    {room.platformFeeEtb.toLocaleString()} ETB
                  </div>
                </div>
                <div className="bg-[#0B1220]/70 rounded-lg p-2.5">
                  <div className="text-[11px] text-slate-400">
                    Winner Payout
                  </div>
                  <div className="text-amber-300 font-bold">
                    {room.winnerPrizeEtb.toLocaleString()} ETB
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-amber-100/80">
                All seated players have locked{" "}
                {room.entryFeeEtb.toLocaleString()} ETB in escrow. Leaving
                before the match starts refunds your stake immediately. After
                the match finishes, Admin verifies and distributes the winner
                payout + platform fee.
              </p>
            </div>
          )}

          {/* Invite code & cross-platform share links */}
          <div className="bg-[#0B1220] border border-white/[0.08] rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <span className="text-[11px] font-mono text-slate-400 uppercase">
                  Room Code (Share Anywhere)
                </span>
                <div className="font-mono text-2xl font-extrabold text-amber-300 tracking-[0.2em]">
                  {room.code}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(room.code);
                    onNotify("Room code copied.", "ok");
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/[0.12] text-xs font-semibold text-white hover:border-teal-400/50 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5" /> Code
                </button>
                <button
                  type="button"
                  onClick={() => copyInviteLink(room.code)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-bold cursor-pointer"
                >
                  <Link2 className="w-3.5 h-3.5" /> Copy Link
                </button>
                <button
                  type="button"
                  onClick={() => shareInvite(room.code, room.title)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-white/[0.12] text-xs font-semibold text-white hover:border-teal-400/50 cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" /> Share
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
              <span className="text-[11px] text-slate-400">
                Invite directly:
              </span>
              <a
                href={`https://t.me/share/url?url=${encodeURIComponent(getInviteUrl(room.code))}&text=${encodeURIComponent(`Join my Tetragon game "${room.title}" (Code: ${room.code})!`)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-sky-400/30 text-sky-300 text-[11px] font-semibold hover:bg-sky-500/10"
              >
                <Send className="w-3 h-3" /> Telegram
              </a>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Join my Tetragon game "${room.title}" (Code: ${room.code}): ${getInviteUrl(room.code)}`)}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-400/30 text-emerald-300 text-[11px] font-semibold hover:bg-emerald-500/10"
              >
                <MessageSquare className="w-3 h-3" /> WhatsApp
              </a>
            </div>
          </div>

          {/* Seated player slots */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5 max-h-[360px] overflow-y-auto pr-1">
            {ALL_PLAYER_IDS.slice(0, room.maxPlayers).map((seat) => {
              const occId = room.players[seat];
              const pal = PLAYER_PALETTE[seat];
              const isSeatHost = occId === room.hostAccountId;
              const seatCos =
                room.playerCosmetics?.[seat] ??
                (occId === account.id ? account.equippedCosmetics : undefined);
              const seatFrame = getEquippedCosmetic(seatCos, "BADGE_FRAME");
              const seatTitle = getEquippedCosmetic(seatCos, "TITLE");
              const seatBanner = getEquippedCosmetic(seatCos, "VICTORY_BANNER");
              return (
                <div
                  key={seat}
                  className={`rounded-xl p-3.5 border flex items-center gap-3 ${
                    occId
                      ? "bg-[#18243D] border-white/[0.12]"
                      : "bg-[#0B1220]/70 border-dashed border-white/[0.12]"
                  }`}
                  style={
                    occId
                      ? {
                          background:
                            getBannerBackground(seatBanner) ?? "#18243D",
                          borderColor: `${seatFrame?.colorHex ?? "#334155"}88`,
                        }
                      : undefined
                  }
                >
                  <span
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-xs font-mono font-bold text-[#0B1220] shrink-0 border"
                    style={{
                      backgroundColor: occId ? pal.hex : "#334155",
                      ...(occId
                        ? getFrameStyle(seatFrame)
                        : { borderColor: "transparent" }),
                    }}
                  >
                    {pal.badge}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-xs font-bold text-white truncate">
                        {occId ? room.playerNames[seat] : "Waiting for player…"}
                      </span>
                      {occId && seatTitle && (
                        <span
                          className="text-[9px] font-bold px-1.5 py-0.5 rounded border shrink-0"
                          style={{
                            color: seatTitle.colorHex,
                            borderColor: `${seatTitle.colorHex}55`,
                            backgroundColor: `${seatTitle.colorHex}18`,
                          }}
                        >
                          {seatTitle.titleText ?? seatTitle.name}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-slate-400">
                      {seat}
                      {isSeatHost ? " · Host" : ""}
                      {occId === account.id ? " · You" : ""}
                      {occId && room.playerRatings?.[seat]
                        ? ` · ${Math.round(room.playerRatings[seat]!)} ELO`
                        : ""}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <span className="inline-flex items-center gap-2 text-xs text-slate-400">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-300" />
              {seatedSeats.length >= room.maxPlayers
                ? "Starting match…"
                : `Auto-starts at ${room.maxPlayers} players, or host can start at 2+.`}
            </span>
            {isHost && (
              <button
                type="button"
                disabled={seatedSeats.length < 2}
                onClick={() => realtime.send("ROOM_START")}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" /> Start Match (
                {seatedSeats.length} seated)
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // --- STANDALONE PROTOCOL LOG PAGE (ONLINE) ---
  if (showLogPage) {
    return (
      <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-4">
        <ProtocolLogView
          logs={logs}
          title={`Room ${room.code} — Protocol Log`}
          subtitle="Live WebSocket moves, power-ups, server validations, and emotes for this match."
          movesCount={room.state.stats.movesCount}
          onBack={() => setShowLogPage(false)}
          onClear={() => setLogs([])}
        />
      </div>
    );
  }

  // --- LIVE ONLINE MATCH (Non-Scrolling 3-Column Viewport) ---
  const st = room.state;
  const activeSeat = st.activePlayer;
  const activePal = PLAYER_PALETTE[activeSeat];
  const activeName = room.playerNames[activeSeat] || activePal.label;
  const myLoadout = mySeat ? (st.loadouts[mySeat] ?? []) : [];
  const isRealMoneyMatch = room.entryFeeEtb > 0;
  const myPurchasedBag = !isRealMoneyMatch
    ? (mySeat && room.playerPurchasedInventory?.[mySeat]) || account.inventory
    : { HAMMER: 0, BOMB: 0, SHIELD: 0, SWAP: 0 };
  const myCosmetics = account.equippedCosmetics;
  const myBoardTheme = getEquippedCosmetic(myCosmetics, "BOARD_THEME");
  const myEmotes = getPlayerEmotes(myCosmetics);
  const playerLineSkins: Partial<Record<PlayerId, CosmeticItem>> = {};
  const playerHomeEffects: Partial<Record<PlayerId, CosmeticItem>> = {};
  for (const s of st.playerOrder) {
    const cos =
      room.playerCosmetics?.[s] ?? (s === mySeat ? myCosmetics : undefined);
    const lSkin = getEquippedCosmetic(cos, "LINE_SKIN");
    const hFx = getEquippedCosmetic(cos, "HOME_EFFECT");
    if (lSkin) playerLineSkins[s] = lSkin;
    if (hFx) playerHomeEffects[s] = hFx;
  }
  const timerPct =
    st.turnDuration > 0
      ? Math.max(0, Math.min(1, st.turnTimer / st.turnDuration))
      : 0;

  const powerShortEffect: Record<PowerUpType, string> = {
    HAMMER: "Extra line",
    BOMB: "Remove line",
    SHIELD: "Lock 3 turns",
    SWAP: "Upgrade home",
  };

  const standings = [...st.playerOrder]
    .map((s) => ({ seat: s, name: room.playerNames[s] || s, ...st.scores[s] }))
    .sort((a, b) => b.totalPoints - a.totalPoints || b.homes - a.homes);

  return (
    <div className="w-full max-w-[1680px] mx-auto px-2 sm:px-3 py-1 flex flex-col gap-1.5 lg:h-[calc(100dvh-96px)] lg:overflow-hidden">
      {/* Ultra-Compact Top Turn Indicator Bar */}
      <div
        className="shrink-0 rounded-xl overflow-hidden border bg-[#121B2E]"
        style={{
          borderColor:
            st.phase === "ENDED"
              ? "rgba(148,163,184,0.2)"
              : `${activePal.hex}99`,
        }}
      >
        <div className="px-2 py-1 flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="w-6 h-6 rounded-md flex items-center justify-center text-[10px] font-mono font-extrabold text-[#0B1220] shrink-0"
              style={{
                backgroundColor:
                  st.phase === "ENDED" ? "#94A3B8" : activePal.hex,
              }}
            >
              {st.phase === "ENDED" ? "GG" : activePal.badge}
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span
                  className="text-[13px] font-bold truncate leading-tight"
                  style={{
                    color: st.phase === "ENDED" ? "#E2E8F0" : activePal.hex,
                  }}
                >
                  {st.phase === "ENDED"
                    ? `${standings[0]?.name ?? "Winner"} Won!`
                    : isMyTurn
                      ? "YOUR TURN"
                      : `${activeName}'s Turn`}
                </span>
                <span className="text-[10px] font-mono text-slate-400">
                  Room {room.code} · T{st.turnNumber}
                </span>
              </div>
              <p className="text-[11px] text-slate-300 truncate leading-tight">
                {st.phase === "ENDED"
                  ? "Final standings locked on server."
                  : st.phase === "SUDDEN_DEATH"
                    ? "Sudden Death! Claim any single-line home first."
                    : activePowerUp === "SWAP"
                      ? swapOwnHomeId
                        ? "Swap step 2/2 — tap a higher-value opponent home."
                        : "Swap step 1/2 — tap one of your claimed homes."
                      : activePowerUp
                        ? `${POWERUP_CATALOG[activePowerUp].label} armed — choose your target on the board.`
                        : isMyTurn
                          ? "Tap an open line or arm one of your power-ups on the right."
                          : `Waiting for ${activeName} to move…`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0B1220] border border-white/[0.08] text-xs font-bold font-mono tabular-nums ${
                st.turnTimer <= 8 && st.phase !== "ENDED"
                  ? "text-rose-400"
                  : "text-white"
              }`}
            >
              <Clock className="w-3 h-3 opacity-80" />{" "}
              {st.phase === "ENDED" ? "--" : `${st.turnTimer}s`}
            </div>
            <button
              type="button"
              onClick={() => copyInviteLink(room.code)}
              title="Copy room invite link"
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border bg-[#0B1220] border-white/[0.08] text-[11px] text-teal-300 hover:border-teal-400/50 cursor-pointer"
            >
              <Link2 className="w-3 h-3" />
              <span className="hidden md:inline">Invite</span>
            </button>
            <button
              type="button"
              onClick={() => setFocusBoard((v) => !v)}
              title={focusBoard ? "Show sidebars" : "Maximize board"}
              className={`hidden lg:inline-flex items-center gap-1 px-1.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                focusBoard
                  ? "bg-teal-400/20 border-teal-400/60 text-teal-200"
                  : "bg-[#0B1220] border-white/[0.08] text-slate-300 hover:text-white"
              }`}
            >
              {focusBoard ? (
                <Minimize2 className="w-3 h-3" />
              ) : (
                <Maximize2 className="w-3 h-3" />
              )}
              <span>{focusBoard ? "Panels" : "Max"}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowLogPage(true)}
              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg border bg-[#0B1220] border-white/[0.08] text-[11px] text-slate-300 hover:text-white cursor-pointer"
            >
              <ScrollText className="w-3 h-3" />
              <span className="hidden md:inline">Log</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (st.phase === "ENDED") {
                  realtime.send("ROOM_LEAVE");
                  clearLoadedInvite();
                  setRoom(null);
                } else {
                  setConfirmLeaveOpen(true);
                }
              }}
              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-lg border bg-[#0B1220] border-rose-500/35 text-[11px] text-rose-300 hover:border-rose-400 hover:text-rose-200 cursor-pointer"
            >
              <LogOut className="w-3 h-3" />
              <span className="hidden sm:inline">
                {st.phase === "ENDED" ? "Lobby" : "Unjoin"}
              </span>
            </button>
          </div>
        </div>
        {st.phase !== "ENDED" && (
          <div className="h-0.5 w-full bg-[#0B1220] overflow-hidden">
            <div
              className="h-full w-full origin-left transition-transform duration-700 ease-linear"
              style={{
                transform: `scaleX(${timerPct})`,
                backgroundColor: st.turnTimer <= 8 ? "#EF4444" : activePal.hex,
              }}
            />
          </div>
        )}
      </div>

      {/* Main 3-Column Maximum-Board Live Stage */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-1.5 lg:overflow-hidden">
        {/* LEFT RAIL: Slim 2-12 Player Scoreboard */}
        <aside
          className={`${focusBoard ? "lg:hidden" : "lg:w-[152px]"} shrink-0 flex flex-col gap-1 lg:h-full lg:min-h-0`}
        >
          <div className="grid grid-cols-2 lg:grid-cols-1 gap-1 flex-1 min-h-0 overflow-y-auto pr-0.5">
            {st.playerOrder.map((seat) => {
              const pal = PLAYER_PALETTE[seat];
              const sc = st.scores[seat];
              const isActive = st.activePlayer === seat && st.phase !== "ENDED";
              const isOnline = st.presence[seat]?.connected ?? true;
              const seatPowerUps = st.loadouts[seat] ?? [];
              const seatCos =
                room.playerCosmetics?.[seat] ??
                (seat === mySeat ? myCosmetics : undefined);
              const seatFrame = getEquippedCosmetic(seatCos, "BADGE_FRAME");
              const seatTitle = getEquippedCosmetic(seatCos, "TITLE");
              const seatBanner = getEquippedCosmetic(seatCos, "VICTORY_BANNER");
              const seatColor = playerLineSkins[seat]?.colorHex ?? pal.hex;
              return (
                <div
                  key={seat}
                  className="rounded-lg px-2 py-1.5 border flex flex-col justify-between"
                  style={{
                    background:
                      getBannerBackground(seatBanner) ??
                      (isActive ? "#18243D" : "#121B2E"),
                    borderColor: isActive
                      ? seatColor
                      : seatFrame
                        ? `${seatFrame.colorHex}88`
                        : "rgba(255,255,255,0.08)",
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className="w-4 h-4 rounded text-[10px] font-mono font-bold text-[#0B1220] flex items-center justify-center shrink-0 border"
                        style={{
                          backgroundColor: seatColor,
                          ...getFrameStyle(seatFrame),
                        }}
                      >
                        {pal.badge}
                      </span>
                      <div className="min-w-0">
                        <div className="text-[11px] font-bold text-white truncate leading-tight">
                          {room.playerNames[seat]}
                          {seat === mySeat ? " (You)" : ""}
                        </div>
                        {seatTitle && (
                          <div
                            className="text-[9px] font-semibold truncate leading-tight"
                            style={{ color: seatTitle.colorHex }}
                          >
                            {seatTitle.titleText ?? seatTitle.name}
                          </div>
                        )}
                      </div>
                    </div>
                    {isActive && (
                      <span
                        className="text-[9px] font-mono font-bold uppercase shrink-0"
                        style={{ color: seatColor }}
                      >
                        TURN
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex items-baseline justify-between">
                    <div className="flex items-baseline gap-1">
                      <span className="text-xl font-bold font-mono tabular-nums text-white leading-none">
                        {sc.totalPoints}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        {sc.homes}h
                      </span>
                    </div>
                    {!isOnline ? (
                      <span className="text-[9px] font-mono text-amber-300">
                        DC {st.presence[seat].graceRemaining}s
                      </span>
                    ) : st.streaks[seat]?.fireActive ? (
                      <span className="inline-flex items-center gap-0.5 text-[10px] text-amber-300">
                        <Flame className="w-2.5 h-2.5" />{" "}
                        {st.streaks[seat].count}
                      </span>
                    ) : (
                      <span className="text-[9px] font-mono text-slate-500">
                        {isOnline ? "Online" : "Offline"}
                      </span>
                    )}
                  </div>
                  {st.powerUpMode !== "NONE" && (
                    <div className="mt-1 flex items-center gap-0.5">
                      {ALL_POWERUPS.map((p) => {
                        const Icon = POWER_ICON[p];
                        const avail = seatPowerUps.includes(p);
                        return (
                          <span
                            key={p}
                            title={`${POWERUP_CATALOG[p].label}: ${avail ? "Ready" : "Used"}`}
                            className={`w-4 h-4 rounded flex items-center justify-center ${
                              avail
                                ? "bg-amber-400/20 text-amber-300"
                                : "bg-white/[0.04] text-slate-600"
                            }`}
                          >
                            <Icon className="w-2.5 h-2.5" />
                          </span>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <div className="hidden lg:flex flex-col gap-0.5 bg-[#121B2E] border border-white/[0.08] rounded-lg p-2 text-[11px] shrink-0">
            <div className="flex items-center justify-between text-slate-300 font-mono">
              <span>
                {st.gridSize}×{st.gridSize} · {st.turnDuration}s
              </span>
              <span className="text-amber-300">{room.code}</span>
            </div>
            {room.entryFeeEtb > 0 ? (
              <div className="flex items-center justify-between text-[10px] font-mono text-amber-300 pt-0.5">
                <span>Pot {room.totalEscrowedEtb.toLocaleString()} ETB</span>
                <span>Win {room.winnerPrizeEtb.toLocaleString()}</span>
              </div>
            ) : (
              <div className="flex items-center justify-between text-[10px] text-slate-400">
                <span>{st.playerOrder.length}P Live Online</span>
                <span className="font-mono tabular-nums">
                  {st.stats.movesCount} moves
                </span>
              </div>
            )}
          </div>
        </aside>

        {/* CENTER STAGE: Maximum-Space Board */}
        <section className="flex-1 min-w-0 min-h-[min(94vw,620px)] aspect-square lg:aspect-auto lg:min-h-0 flex items-center justify-center overflow-hidden p-0.5">
          <GameBoard
            state={st}
            activePowerUp={activePowerUp}
            swapOwnHomeId={swapOwnHomeId}
            pendingEdgeId={pendingEdgeId}
            rejectedEdgeId={rejectedEdgeId}
            showChainHints={false}
            disabled={!isMyTurn}
            playerLineSkins={playerLineSkins}
            playerHomeEffects={playerHomeEffects}
            boardTheme={myBoardTheme}
            playerNames={room.playerNames}
            onEdgeClick={handleEdgeClick}
            onHomeClick={handleHomeClick}
            onCancelPowerUp={() => {
              setActivePowerUp(null);
              setSwapOwnHomeId(null);
            }}
            fitViewport
          />
        </section>

        {/* RIGHT RAIL: Slim Power-Up Dock + Emotes + Log */}
        <aside
          className={`${focusBoard ? "lg:hidden" : "lg:w-[152px]"} shrink-0 bg-[#121B2E] border border-white/[0.08] rounded-lg p-1.5 flex flex-col justify-between gap-1.5 lg:h-full`}
        >
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-1.5">
              <div className="min-w-0">
                <h2 className="text-[11px] font-bold text-white leading-tight">
                  Your Power-Ups
                </h2>
                <p className="text-[10px] text-slate-400 leading-tight">
                  {st.powerUpMode === "NONE"
                    ? "No power-ups mode"
                    : st.phase === "SUDDEN_DEATH"
                      ? "Off in Sudden Death"
                      : !isMyTurn
                        ? "Waiting for your turn"
                        : st.powerUpUsedThisTurn
                          ? "Used — draw a line"
                          : "Tap to arm (1 per turn)"}
                </p>
              </div>
              {activePowerUp && (
                <button
                  type="button"
                  onClick={() => {
                    setActivePowerUp(null);
                    setSwapOwnHomeId(null);
                  }}
                  className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-white cursor-pointer shrink-0"
                >
                  <X className="w-2.5 h-2.5" /> Cancel
                </button>
              )}
            </div>

            {isRealMoneyMatch && (
              <div className="rounded-md px-1.5 py-1 bg-amber-500/10 border border-amber-400/35 text-[9px] font-semibold text-amber-200 leading-tight">
                Real-Money Match: Match power-ups only (bag disabled).
              </div>
            )}

            {st.powerUpMode !== "NONE" && (
              <div className="grid grid-cols-2 lg:grid-cols-1 gap-1">
                {ALL_POWERUPS.map((p) => {
                  const Icon = POWER_ICON[p];
                  const inMatch = myLoadout.includes(p);
                  const bagCount = !isRealMoneyMatch
                    ? (myPurchasedBag[p] ?? 0)
                    : 0;
                  const avail = inMatch || bagCount > 0;
                  const selected = activePowerUp === p;
                  const disabled =
                    !isMyTurn ||
                    !avail ||
                    st.phase !== "ACTIVE" ||
                    st.powerUpUsedThisTurn;
                  return (
                    <button
                      key={p}
                      type="button"
                      disabled={disabled}
                      onClick={() => {
                        setSwapOwnHomeId(null);
                        setActivePowerUp((cur) => (cur === p ? null : p));
                      }}
                      title={
                        isRealMoneyMatch
                          ? `${POWERUP_CATALOG[p].rule} (Real-money match: match copy only)`
                          : inMatch
                            ? `${POWERUP_CATALOG[p].rule} (Match copy)`
                            : bagCount > 0
                              ? `${POWERUP_CATALOG[p].rule} (Uses 1 purchased bag copy)`
                              : POWERUP_CATALOG[p].rule
                      }
                      className={`px-1.5 py-1.5 rounded-md border text-left cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-between gap-1 ${
                        selected
                          ? "bg-amber-400 text-[#0B1220] border-amber-300"
                          : avail
                            ? "bg-[#0B1220] text-white border-white/[0.12] hover:border-amber-400/60"
                            : "bg-[#0B1220]/60 text-slate-500 border-white/[0.05]"
                      }`}
                    >
                      <div className="flex items-center gap-1 min-w-0">
                        <Icon
                          className={`w-3 h-3 shrink-0 ${
                            selected
                              ? "text-[#0B1220]"
                              : avail
                                ? "text-amber-300"
                                : "text-slate-600"
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-[10px] font-bold leading-tight truncate">
                            {POWERUP_CATALOG[p].label}
                          </div>
                          <div
                            className={`text-[9px] leading-tight truncate ${
                              selected ? "text-[#0B1220]/80" : "text-slate-400"
                            }`}
                          >
                            {!isRealMoneyMatch && inMatch && bagCount > 0
                              ? `Match · Bag ×${bagCount}`
                              : !isRealMoneyMatch && !inMatch && bagCount > 0
                                ? `Bag ×${bagCount}`
                                : powerShortEffect[p]}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`text-[9px] font-mono font-bold shrink-0 ${
                          selected
                            ? "text-[#0B1220]"
                            : inMatch
                              ? "text-teal-300"
                              : bagCount > 0
                                ? "text-amber-300"
                                : "text-slate-600"
                        }`}
                      >
                        {selected
                          ? "ARMED"
                          : inMatch
                            ? "READY"
                            : bagCount > 0
                              ? "BAG"
                              : "USED"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            {activePowerUp && (
              <div className="rounded-md px-2 py-1.5 bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-200 leading-snug">
                {activePowerUp === "HAMMER" &&
                  "Tap any open line on the board (no extra turn)."}
                {activePowerUp === "BOMB" &&
                  "Tap a highlighted line to reopen a chain."}
                {activePowerUp === "SHIELD" &&
                  "Tap an unclaimed 2×, 3×, or 5× premium home."}
                {activePowerUp === "SWAP" &&
                  (swapOwnHomeId
                    ? "Step 2/2: Tap an opponent home with higher value."
                    : "Step 1/2: Tap one of your own claimed homes.")}
              </div>
            )}
          </div>

          <div className="space-y-1.5 pt-1.5 border-t border-white/[0.06]">
            <div className="flex items-center justify-between gap-1.5 text-[10px]">
              <span className="inline-flex items-center gap-1 text-slate-400">
                <MessageSquare className="w-2.5 h-2.5" /> Quick Say
              </span>
              {lastEmote && (
                <span
                  className="font-semibold truncate"
                  style={{ color: PLAYER_PALETTE[lastEmote.seat].hex }}
                >
                  {lastEmote.name}: &ldquo;{lastEmote.text}&rdquo;
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1">
              {myEmotes.map((em) => (
                <button
                  key={em}
                  type="button"
                  disabled={emoteCooldown > 0}
                  onClick={() => handleSendEmote(em)}
                  className="px-1.5 py-0.5 text-[10px] rounded-md border border-white/[0.08] text-slate-300 hover:border-teal-400/50 disabled:opacity-40 truncate cursor-pointer"
                >
                  {em}
                </button>
              ))}
            </div>

            {st.phase === "ENDED" ? (
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => realtime.send("REMATCH_REQUEST")}
                  className="py-1.5 rounded-md bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" /> Rematch
                </button>
                <button
                  type="button"
                  onClick={() => {
                    realtime.send("ROOM_LEAVE");
                    clearLoadedInvite();
                    setRoom(null);
                  }}
                  className="py-1.5 rounded-md border border-white/[0.12] text-[10px] font-semibold text-white cursor-pointer"
                >
                  Lobby
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setShowLogPage(true)}
                className="w-full py-1 px-2 rounded-md border border-white/[0.1] hover:border-teal-400/40 text-[10px] font-semibold text-slate-300 inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <ScrollText className="w-3 h-3" /> Open Protocol Log (
                {logs.length})
              </button>
            )}
          </div>
        </aside>
      </div>

      {/* End of Match Overlay Modal */}
      {st.phase === "ENDED" && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-md bg-[#121B2E] border border-amber-400/40 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Trophy className="w-6 h-6 text-amber-400" />
                <h4 className="font-display text-xl font-bold text-white">
                  Final Standings
                </h4>
              </div>
              <span className="text-xs font-mono text-slate-400">
                Room {room.code}
              </span>
            </div>
            <div className="space-y-2 py-2 border-y border-white/[0.08]">
              {standings.map((row, idx) => (
                <div
                  key={row.seat}
                  className="flex items-center justify-between bg-[#0B1220] px-3 py-2.5 rounded-lg text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-slate-400">#{idx + 1}</span>
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: PLAYER_PALETTE[row.seat].hex }}
                    />
                    <span className="font-semibold text-white">{row.name}</span>
                  </div>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {row.totalPoints} pts ({row.homes}h)
                  </span>
                </div>
              ))}
            </div>
            {room.entryFeeEtb > 0 && (
              <div className="rounded-xl bg-amber-500/10 border border-amber-400/35 p-3 text-xs space-y-1">
                <div className="font-bold text-amber-200 flex items-center justify-between">
                  <span>
                    Escrow Pool · {room.totalEscrowedEtb.toLocaleString()} ETB
                  </span>
                  <span className="font-mono text-[11px] text-amber-300">
                    {room.escrowStatus}
                  </span>
                </div>
                <p className="text-[11px] text-amber-100/85 leading-relaxed">
                  {room.escrowStatus === "DISTRIBUTED"
                    ? `Distributed by Admin: ${room.winnerPrizeEtb.toLocaleString()} ETB to winner, ${room.platformFeeEtb.toLocaleString()} ETB platform fee.`
                    : room.escrowStatus === "REFUNDED"
                      ? "Match voided and all stakes refunded by Admin."
                      : `Held safely in escrow pending Admin verification & approval. Winner payout: ${room.winnerPrizeEtb.toLocaleString()} ETB · Platform fee (${room.platformFeePercent}%): ${room.platformFeeEtb.toLocaleString()} ETB.`}
                </p>
              </div>
            )}
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  realtime.send("ROOM_LEAVE");
                  clearLoadedInvite();
                  setRoom(null);
                }}
                className="flex-1 py-2.5 rounded-lg border border-white/[0.12] text-xs font-semibold text-white cursor-pointer"
              >
                Back to Lobby
              </button>
              <button
                type="button"
                onClick={() => realtime.send("REMATCH_REQUEST")}
                className="flex-1 py-2.5 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Rematch
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Active-Match Leave / Unjoin Modal */}
      {confirmLeaveOpen && st.phase !== "ENDED" && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm bg-[#121B2E] border border-rose-500/40 rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2 text-rose-300">
              <LogOut className="w-5 h-5" />
              <h4 className="font-display text-lg font-bold text-white">
                Leave Room {room.code}?
              </h4>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {st.playerOrder.length <= 2
                ? "Leaving now forfeits this match and awards victory to your opponent. You will return straight to the lobby and will not be redirected back."
                : "Leaving now removes your seat from this match so the remaining players can continue playing without interruption."}
            </p>
            <div className="flex items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setConfirmLeaveOpen(false)}
                className="flex-1 py-2.5 rounded-lg border border-white/[0.12] text-xs font-semibold text-white hover:border-white/30 cursor-pointer"
              >
                Stay in Match
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmLeaveOpen(false);
                  realtime.send("ROOM_LEAVE");
                  clearLoadedInvite();
                  setRoom(null);
                  void refreshOpenRooms();
                }}
                className="flex-1 py-2.5 rounded-lg bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold cursor-pointer"
              >
                Leave &amp; Unjoin
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
