import crypto from 'crypto';
import type http from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import {
  applyBomb,
  applyDrawLine,
  applyShield,
  applySwap,
  createMatch,
  getLegalEdges,
  resolveSuddenDeathTimeout,
} from '../shared/game/engine.ts';
import { updateGlicko2 } from '../shared/game/glicko2.ts';
import {
  ALL_PLAYER_IDS,
  ALL_POWERUPS,
  MAX_ONLINE_PLAYERS,
  type CosmeticType,
  type GameRoomState,
  type GridSize,
  type MatchRecord,
  type PlayerId,
  type PowerUpMode,
  type PowerUpType,
  type RecordedMoveEvent,
} from '../shared/game/types.ts';
import {
  appendAudit,
  appendLedger,
  getDb,
  sanitizeAccount,
  verifySessionToken,
  withTransaction,
} from '../utils/store.ts';
import { evaluateServerRealMoneyEligibility } from '../utils/compliance.ts';
import { getGuestSession, isGuestId } from '../utils/guestStore.ts';
import type { MatchEscrowRecord, ServerAccount, ServerDatabase } from '../utils/types.ts';

interface ClientConn {
  ws: WebSocket;
  accountId: string;
  role: 'GUEST' | 'PLAYER' | 'ADMIN' | 'SUPER_ADMIN';
  isGuest: boolean;
  displayName: string;
  roomId: string | null;
  lastEmoteAt: number;
  msgWindowStart: number;
  msgCount: number;
}

interface LiveRoom {
  roomId: string;
  code: string;
  title: string;
  isPublic: boolean;
  maxPlayers: number;
  gridSize: GridSize;
  powerUpMode: PowerUpMode;
  turnDurationSec: number;
  entryFeeEtb: number; // 0 = Free Play, >0 = Real Money ETB stake per player
  platformFeePercent: number;
  escrowId: string | null;
  escrowStatus: 'NONE' | 'OPEN' | 'IN_PLAY' | 'PENDING_ADMIN_APPROVAL' | 'DISTRIBUTED' | 'REFUNDED' | 'CANCELLED';
  hostAccountId: string;
  players: Partial<Record<PlayerId, string>>;
  playerNames: Record<PlayerId, string>;
  state: GameRoomState | null;
  startedAt: string;
  events: RecordedMoveEvent[];
  p1InitialLoadout: PowerUpType[];
  p2InitialLoadout: PowerUpType[];
  turnInterval: ReturnType<typeof setInterval> | null;
  graceTimers: Partial<Record<PlayerId, ReturnType<typeof setTimeout>>>;
  waitingGraceTimers: Partial<Record<PlayerId, ReturnType<typeof setTimeout>>>;
  ended: boolean;
}

const WAITING_ROOM_DISCONNECT_GRACE_MS = 120_000;

function createDefaultPlayerNames(hostName = 'Host'): Record<PlayerId, string> {
  const names = {} as Record<PlayerId, string>;
  ALL_PLAYER_IDS.forEach((seat, idx) => {
    names[seat] = idx === 0 ? hostName : 'Open Slot';
  });
  return names;
}

export function extractRoomCode(raw: string): string {
  const trimmed = String(raw ?? '').trim().replace(/^['"]|['"]$/g, '');
  if (!trimmed) return '';
  const queryMatch = trimmed.match(/[?&#]room=([A-Za-z0-9_-]+)/i);
  if (queryMatch?.[1]) return queryMatch[1].trim().toUpperCase();
  const pathMatch = trimmed.match(/\/rooms?\/([A-Za-z0-9_-]+)/i);
  if (pathMatch?.[1]) return pathMatch[1].trim().toUpperCase();
  const alphaNum = trimmed.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return alphaNum;
}

const MIN_STAKE_ETB = 10;
const MAX_STAKE_ETB = 50000;

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function computeEscrowSplit(totalEtb: number, feePercent: number) {
  const totalEscrowedEtb = round2(totalEtb);
  const platformFeeEtb = round2((totalEscrowedEtb * feePercent) / 100);
  const winnerPrizeEtb = round2(totalEscrowedEtb - platformFeeEtb);
  return { totalEscrowedEtb, platformFeeEtb, winnerPrizeEtb };
}

function recomputeEscrowTotals(escrow: MatchEscrowRecord): void {
  const activeTotal = escrow.participants
    .filter((p) => !p.refundedAt)
    .reduce((sum, p) => sum + p.stakeEtb, 0);
  const split = computeEscrowSplit(activeTotal, escrow.platformFeePercent);
  escrow.totalEscrowedEtb = split.totalEscrowedEtb;
  escrow.platformFeeEtb = split.platformFeeEtb;
  escrow.winnerPrizeEtb = split.winnerPrizeEtb;
}

function lockPlayerStakeInDb(
  db: ServerDatabase,
  escrow: MatchEscrowRecord,
  acc: ServerAccount,
  seat: PlayerId,
  stakeEtb: number,
  roomCode: string
): void {
  const attempt = escrow.participants.filter((p) => p.accountId === acc.id).length + 1;
  acc.availableEtb = round2(acc.availableEtb - stakeEtb);
  acc.lockedEtb = round2(acc.lockedEtb + stakeEtb);
  appendLedger(db, {
    accountId: acc.id,
    currency: 'ETB',
    bucket: 'available',
    delta: -stakeEtb,
    reason: 'MATCH_ESCROW_LOCK',
    externalId: `${escrow.id}:${acc.id}:a${attempt}:lock`,
    balanceAfter: acc.availableEtb,
    note: `Entry stake locked for room ${roomCode}`,
  });
  appendLedger(db, {
    accountId: acc.id,
    currency: 'ETB',
    bucket: 'locked',
    delta: stakeEtb,
    reason: 'MATCH_ESCROW_LOCK',
    externalId: `${escrow.id}:${acc.id}:a${attempt}:hold`,
    balanceAfter: acc.availableEtb,
    note: `Escrow hold for room ${roomCode}`,
  });
  escrow.participants.push({
    accountId: acc.id,
    displayName: acc.displayName,
    seat,
    stakeEtb,
    lockedAt: new Date().toISOString(),
  });
  recomputeEscrowTotals(escrow);
}

function refundPlayerStakeInDb(
  db: ServerDatabase,
  escrow: MatchEscrowRecord,
  acc: ServerAccount,
  participantIndex: number,
  roomCode: string,
  note: string
): void {
  const part = escrow.participants[participantIndex];
  if (!part || part.refundedAt) return;
  const attempt = escrow.participants
    .slice(0, participantIndex + 1)
    .filter((p) => p.accountId === acc.id).length;
  const refundAmt = part.stakeEtb;
  acc.lockedEtb = Math.max(0, round2(acc.lockedEtb - refundAmt));
  acc.availableEtb = round2(acc.availableEtb + refundAmt);
  part.refundedAt = new Date().toISOString();
  appendLedger(db, {
    accountId: acc.id,
    currency: 'ETB',
    bucket: 'locked',
    delta: -refundAmt,
    reason: 'MATCH_ESCROW_REFUND',
    externalId: `${escrow.id}:${acc.id}:a${attempt}:unlock`,
    balanceAfter: acc.availableEtb,
    note: `Escrow released for room ${roomCode}: ${note}`,
  });
  appendLedger(db, {
    accountId: acc.id,
    currency: 'ETB',
    bucket: 'available',
    delta: refundAmt,
    reason: 'MATCH_ESCROW_REFUND',
    externalId: `${escrow.id}:${acc.id}:a${attempt}:refund`,
    balanceAfter: acc.availableEtb,
    note: `Stake refunded from room ${roomCode}: ${note}`,
  });
  recomputeEscrowTotals(escrow);
}

const clients = new Set<ClientConn>();
const rooms = new Map<string, LiveRoom>();
const matchmakingQueue: Array<{
  accountId: string;
  displayName: string;
  gridSize: GridSize;
  matchAnyGrid: boolean;
  joinedAt: number;
}> = [];

function sendJson(ws: WebSocket, type: string, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, payload }));
  }
}

export function pushToAccount(accountId: string, type: string, payload: unknown): void {
  for (const c of clients) {
    if (c.accountId === accountId) sendJson(c.ws, type, payload);
  }
}

export function pushToAdmins(type: string, payload: unknown): void {
  for (const c of clients) {
    if (c.role === 'ADMIN' || c.role === 'SUPER_ADMIN') sendJson(c.ws, type, payload);
  }
}

export function getRealtimeStats() {
  let activeMatches = 0;
  let openRooms = 0;
  for (const r of rooms.values()) {
    if (r.ended) continue;
    if (r.state) activeMatches += 1;
    else openRooms += 1;
  }
  return {
    connectedClients: clients.size,
    activeMatches,
    openRooms,
    queueDepth: matchmakingQueue.length,
  };
}

function getSeatedAccountIds(room: LiveRoom): string[] {
  return ALL_PLAYER_IDS.map((seat) => room.players[seat]).filter((id): id is string => Boolean(id));
}

function getSeatedSeats(room: LiveRoom): PlayerId[] {
  return ALL_PLAYER_IDS.filter((seat) => Boolean(room.players[seat]));
}

function broadcastRoom(room: LiveRoom, type: string, payload: unknown): void {
  const memberIds = new Set(getSeatedAccountIds(room));
  for (const c of clients) {
    if (memberIds.has(c.accountId)) {
      sendJson(c.ws, type, payload);
    }
  }
}

function listOpenRooms() {
  const list: Array<{
    roomId: string;
    code: string;
    title: string;
    hostName: string;
    gridSize: GridSize;
    maxPlayers: number;
    seatedCount: number;
    powerUpMode: PowerUpMode;
    turnDurationSec: number;
    entryFeeEtb: number;
    platformFeePercent: number;
    totalEscrowedEtb: number;
    winnerPrizeEtb: number;
    createdAt: string;
  }> = [];
  for (const r of rooms.values()) {
    if (r.ended || r.state !== null || !r.isPublic) continue;
    const seatedCount = getSeatedSeats(r).length;
    if (seatedCount >= r.maxPlayers || seatedCount === 0) continue;
    const hostSeat = getSeat(r, r.hostAccountId) ?? 'P1';
    const split = computeEscrowSplit(r.entryFeeEtb * seatedCount, r.platformFeePercent);
    list.push({
      roomId: r.roomId,
      code: r.code,
      title: r.title,
      hostName: r.playerNames[hostSeat] || 'Host',
      gridSize: r.gridSize,
      maxPlayers: r.maxPlayers,
      seatedCount,
      powerUpMode: r.powerUpMode,
      turnDurationSec: r.turnDurationSec,
      entryFeeEtb: r.entryFeeEtb,
      platformFeePercent: r.platformFeePercent,
      totalEscrowedEtb: split.totalEscrowedEtb,
      winnerPrizeEtb: split.winnerPrizeEtb,
      createdAt: r.startedAt,
    });
  }
  return list;
}

function getQueueSnapshot() {
  // Drop stale entries whose socket is no longer connected
  for (let i = matchmakingQueue.length - 1; i >= 0; i--) {
    const q = matchmakingQueue[i];
    const alive = Array.from(clients).some((c) => c.accountId === q.accountId && c.ws.readyState === WebSocket.OPEN && !c.roomId);
    if (!alive) matchmakingQueue.splice(i, 1);
  }
  return {
    queueDepth: matchmakingQueue.length,
    queuedGrids: Array.from(new Set(matchmakingQueue.map((q) => (q.matchAnyGrid ? 0 : q.gridSize)))),
  };
}

export function getPublicOpenRoomsSnapshot() {
  const queue = getQueueSnapshot();
  return {
    rooms: listOpenRooms(),
    queueDepth: queue.queueDepth,
    queuedGrids: queue.queuedGrids,
  };
}

function broadcastOpenRooms(): void {
  const snap = getPublicOpenRoomsSnapshot();
  for (const c of clients) {
    sendJson(c.ws, 'ROOMS_UPDATED', snap);
  }
}

function broadcastQueueUpdates(): void {
  const snap = getQueueSnapshot();
  for (const q of matchmakingQueue) {
    const count = matchmakingQueue.filter(
      (o) => o.matchAnyGrid || q.matchAnyGrid || o.gridSize === q.gridSize
    ).length;
    pushToAccount(q.accountId, 'QUEUE_WAITING', {
      gridSize: q.gridSize,
      matchAnyGrid: q.matchAnyGrid,
      position: count,
      queueCount: count,
      totalQueueDepth: snap.queueDepth,
    });
  }
  broadcastOpenRooms();
}

function roomSnapshot(room: LiveRoom) {
  const seatedCount = getSeatedSeats(room).length;
  const escrowSplit = computeEscrowSplit(room.entryFeeEtb * seatedCount, room.platformFeePercent);
  const db = getDb();
  const playerCosmetics: Partial<Record<PlayerId, Partial<Record<CosmeticType, string>>>> = {};
  const playerRatings: Partial<Record<PlayerId, number>> = {};
  const playerPurchasedInventory: Partial<Record<PlayerId, Record<PowerUpType, number>>> = {};
  for (const seat of ALL_PLAYER_IDS) {
    const accId = room.players[seat];
    if (!accId) continue;
    const acc = db.accounts.find((a) => a.id === accId);
    if (!acc) continue;
    playerCosmetics[seat] = { ...(acc.equippedCosmetics ?? {}) };
    playerRatings[seat] = acc.rating;
    playerPurchasedInventory[seat] =
      room.entryFeeEtb > 0
        ? { HAMMER: 0, BOMB: 0, SHIELD: 0, SWAP: 0 }
        : {
            HAMMER: acc.inventory?.HAMMER ?? 0,
            BOMB: acc.inventory?.BOMB ?? 0,
            SHIELD: acc.inventory?.SHIELD ?? 0,
            SWAP: acc.inventory?.SWAP ?? 0,
          };
  }
  return {
    roomId: room.roomId,
    code: room.code,
    title: room.title,
    isPublic: room.isPublic,
    maxPlayers: room.maxPlayers,
    gridSize: room.gridSize,
    powerUpMode: room.powerUpMode,
    turnDurationSec: room.turnDurationSec,
    entryFeeEtb: room.entryFeeEtb,
    platformFeePercent: room.platformFeePercent,
    escrowId: room.escrowId,
    escrowStatus: room.escrowStatus,
    totalEscrowedEtb: escrowSplit.totalEscrowedEtb,
    platformFeeEtb: escrowSplit.platformFeeEtb,
    winnerPrizeEtb: escrowSplit.winnerPrizeEtb,
    hostAccountId: room.hostAccountId,
    players: room.players,
    playerNames: room.playerNames,
    playerCosmetics,
    playerRatings,
    playerPurchasedInventory,
    state: room.state,
    ended: room.ended,
  };
}

function getSeat(room: LiveRoom, accountId: string): PlayerId | null {
  for (const seat of ALL_PLAYER_IDS) {
    if (room.players[seat] === accountId) return seat;
  }
  return null;
}

function getNextOpenSeat(room: LiveRoom): PlayerId | null {
  const allowed = ALL_PLAYER_IDS.slice(0, room.maxPlayers);
  for (const seat of allowed) {
    if (!room.players[seat]) return seat;
  }
  return null;
}

function normalizePowerUpMode(raw: unknown): PowerUpMode {
  if (raw === 'CLASSIC_2' || raw === 'NONE' || raw === 'ALL_4') return raw;
  return 'ALL_4';
}

function normalizeTurnDuration(raw: unknown): number {
  const n = Math.floor(Number(raw ?? 30));
  if ([15, 30, 45, 60].includes(n)) return n;
  return 30;
}

function normalizeMaxPlayers(raw: unknown): number {
  const n = Math.floor(Number(raw ?? 2));
  if (!Number.isFinite(n) || n < 2) return 2;
  return Math.min(MAX_ONLINE_PLAYERS, n);
}

function clearRoomTimers(room: LiveRoom): void {
  if (room.turnInterval) {
    clearInterval(room.turnInterval);
    room.turnInterval = null;
  }
  for (const seat of ALL_PLAYER_IDS) {
    if (room.graceTimers[seat]) {
      clearTimeout(room.graceTimers[seat]);
      delete room.graceTimers[seat];
    }
    if (room.waitingGraceTimers[seat]) {
      clearTimeout(room.waitingGraceTimers[seat]);
      delete room.waitingGraceTimers[seat];
    }
  }
}

async function finalizeLiveMatch(room: LiveRoom): Promise<void> {
  if (room.ended || !room.state) return;
  const seatedSeats = getSeatedSeats(room);
  if (seatedSeats.length < 2) return;

  room.ended = true;
  clearRoomTimers(room);

  const st = room.state;
  const winnerSeat: PlayerId = st.winner ?? seatedSeats[0];
  const winnerAccId = room.players[winnerSeat] ?? room.hostAccountId;

  const record: MatchRecord = {
    matchId: st.matchId,
    gridSize: room.gridSize,
    seed: st.seed,
    mode: 'PVP_SIM',
    aiDifficulty: 'PRO',
    p1Score: st.scores.P1.totalPoints,
    p2Score: st.scores.P2.totalPoints,
    p1Homes: st.scores.P1.homes,
    winner: winnerSeat,
    tiebreaker: st.tiebreaker,
    startedAt: room.startedAt,
    endedAt: new Date().toISOString(),
    events: room.events,
    p1InitialLoadout: room.p1InitialLoadout,
    p2InitialLoadout: room.p2InitialLoadout,
  };

  const hasRegisteredPlayer = seatedSeats.some((s) => {
    const id = room.players[s];
    return Boolean(id && !isGuestId(id));
  });

  // Never persist guest-only matches to Neon PostgreSQL
  if (!hasRegisteredPlayer && room.entryFeeEtb === 0) {
    broadcastRoom(room, 'MATCH_ENDED', {
      room: roomSnapshot(room),
      winnerSeat,
      winnerAccountId: winnerAccId,
      escrowStatus: 'NONE',
      guestOnly: true,
    });
    return;
  }

  let updatedEscrow: MatchEscrowRecord | null = null;
  await withTransaction((db) => {
    db.matches.unshift(record);
    if (db.matches.length > 200) db.matches.length = 200;

    if (room.entryFeeEtb > 0 && room.escrowId) {
      const escrow = db.matchEscrows.find((e) => e.id === room.escrowId);
      if (escrow && (escrow.status === 'IN_PLAY' || escrow.status === 'OPEN')) {
        const winnerAcc = db.accounts.find((a) => a.id === winnerAccId);
        escrow.status = 'PENDING_ADMIN_APPROVAL';
        escrow.matchId = st.matchId;
        escrow.winnerAccountId = winnerAccId;
        escrow.winnerName = winnerAcc?.displayName ?? room.playerNames[winnerSeat] ?? winnerSeat;
        escrow.winnerSeat = winnerSeat;
        escrow.finalScores = Object.fromEntries(seatedSeats.map((s) => [s, st.scores[s].totalPoints]));
        escrow.tiebreaker = st.tiebreaker ?? null;
        escrow.endedAt = record.endedAt;
        recomputeEscrowTotals(escrow);
        room.escrowStatus = 'PENDING_ADMIN_APPROVAL';
        updatedEscrow = { ...escrow };

        appendAudit(
          db,
          'ESCROW_PENDING_ADMIN_APPROVAL',
          {
            escrowId: escrow.id,
            roomCode: room.code,
            matchId: st.matchId,
            winnerAccountId: winnerAccId,
            totalEscrowedEtb: escrow.totalEscrowedEtb,
            platformFeeEtb: escrow.platformFeeEtb,
            winnerPrizeEtb: escrow.winnerPrizeEtb,
          },
          { matchId: st.matchId, accountId: winnerAccId }
        );
      }
    }

    if (seatedSeats.length === 2) {
      const seatA = seatedSeats[0];
      const seatB = seatedSeats[1];
      const accA = db.accounts.find((a) => a.id === room.players[seatA]);
      const accB = db.accounts.find((a) => a.id === room.players[seatB]);
      if (accA && accB) {
        const aWon = winnerSeat === seatA;
        const aStreakAfter = aWon ? accA.winStreak + 1 : 0;
        const bStreakAfter = !aWon ? accB.winStreak + 1 : 0;

        const uA = updateGlicko2(accA.rating, accA.rd, accA.volatility, accB.rating, accB.rd, aWon, aStreakAfter, st.streaks[seatA].fireActive);
        const uB = updateGlicko2(accB.rating, accB.rd, accB.volatility, accA.rating, accA.rd, !aWon, bStreakAfter, st.streaks[seatB].fireActive);

        accA.rating = uA.rating; accA.rd = uA.rd; accA.volatility = uA.volatility;
        accB.rating = uB.rating; accB.rd = uB.rd; accB.volatility = uB.volatility;
      }
    }

    for (const seat of seatedSeats) {
      const acc = db.accounts.find((a) => a.id === room.players[seat]);
      if (!acc) continue;
      const won = winnerSeat === seat;
      const coins = won ? 20 + (seatedSeats.length - 2) * 10 : 5;
      if (won) {
        acc.wins += 1;
        acc.winStreak += 1;
        acc.bestWinStreak = Math.max(acc.bestWinStreak, acc.winStreak);
      } else {
        acc.losses += 1;
        acc.winStreak = 0;
      }
      acc.coinBalance += coins;
      acc.totalHomesClaimed += st.scores[seat].homes;
      acc.premiumHomesClaimed += st.scores[seat].premiumHomes;
      acc.roundsSinceLastDeposit += 1;

      appendLedger(db, {
        accountId: acc.id,
        currency: 'COINS',
        bucket: 'available',
        delta: coins,
        reason: won ? 'MATCH_WIN' : 'MATCH_LOSS',
        externalId: st.matchId,
        balanceAfter: acc.coinBalance,
        note: `Online ${seatedSeats.length}P room ${room.code}`,
      });

      if (acc.activeClanId) {
        const clan = db.clans.find((c) => c.id === acc.activeClanId);
        if (clan) {
          clan.weeklyHomes += st.scores[seat].homes;
          const m = clan.members.find((mm) => mm.accountId === acc.id);
          if (m) m.homesContributed += st.scores[seat].homes;
        }
      }
      pushToAccount(acc.id, 'account:updated', sanitizeAccount(acc));
    }

    appendAudit(
      db,
      'ONLINE_MATCH_ENDED',
      {
        matchId: st.matchId,
        roomCode: room.code,
        playerCount: seatedSeats.length,
        winnerSeat,
        winnerAccountId: winnerAccId,
        entryFeeEtb: room.entryFeeEtb,
        escrowId: room.escrowId,
        scores: Object.fromEntries(seatedSeats.map((s) => [s, st.scores[s].totalPoints])),
        tiebreaker: st.tiebreaker ?? null,
      },
      { matchId: st.matchId, accountId: winnerAccId }
    );
  });

  if (updatedEscrow) {
    pushToAdmins('admin:escrow_updated', updatedEscrow);
  }

  broadcastRoom(room, 'MATCH_ENDED', {
    room: roomSnapshot(room),
    winnerSeat,
    winnerAccountId: winnerAccId,
    escrowStatus: room.escrowStatus,
  });
}

function startTurnLoop(room: LiveRoom): void {
  if (room.turnInterval) clearInterval(room.turnInterval);
  room.turnInterval = setInterval(() => {
    if (room.ended || !room.state || room.state.phase === 'ENDED') {
      clearRoomTimers(room);
      return;
    }
    const st = room.state;
    st.turnTimer = Math.max(0, st.turnTimer - 1);

    for (const seat of st.playerOrder) {
      if (!st.presence[seat].connected && st.presence[seat].graceRemaining > 0) {
        st.presence[seat].graceRemaining = Math.max(0, st.presence[seat].graceRemaining - 1);
      }
    }

    if (st.turnTimer <= 0) {
      if (st.phase === 'SUDDEN_DEATH') {
        room.state = resolveSuddenDeathTimeout(st);
        broadcastRoom(room, 'STATE_PATCH', { room: roomSnapshot(room) });
        void finalizeLiveMatch(room);
        return;
      }
      const legal = getLegalEdges(st, st.activePlayer);
      if (legal.length > 0) {
        const edgeId = legal[crypto.randomInt(0, legal.length)];
        const res = applyDrawLine(st, st.activePlayer, edgeId, false, getDb().flags.FEATURE_SUDDEN_DEATH);
        if (res.ok) {
          room.events.push({
            seq: room.events.length + 1,
            type: 'TIMEOUT_AUTO_PLAY',
            player: st.activePlayer,
            edgeId,
            timestamp: new Date().toISOString(),
          });
          room.state = res.state;
          broadcastRoom(room, 'STATE_PATCH', {
            room: roomSnapshot(room),
            autoPlayedEdge: edgeId,
            events: res.events,
          });
          if (room.state.phase === 'ENDED') {
            void finalizeLiveMatch(room);
          }
          return;
        }
      }
    }
    broadcastRoom(room, 'TIMER_TICK', {
      roomId: room.roomId,
      turnTimer: st.turnTimer,
      activePlayer: st.activePlayer,
      presence: st.presence,
    });
  }, 1000);
}

function resolveSeatLoadout(room: LiveRoom, accountId: string | undefined): PowerUpType[] {
  if (room.powerUpMode === 'NONE') return [];
  if (room.powerUpMode === 'ALL_4') return [...ALL_POWERUPS];
  const acc = accountId ? getDb().accounts.find((a) => a.id === accountId) : undefined;
  const saved = acc?.defaultLoadout?.filter((p) => ALL_POWERUPS.includes(p)) ?? [];
  if (saved.length >= 2) return saved.slice(0, 2);
  return ['HAMMER', 'SHIELD'];
}

function startMatchInRoom(room: LiveRoom): void {
  const seatedSeats = getSeatedSeats(room);
  if (seatedSeats.length < 2) return;

  room.ended = false;
  room.events = [];
  room.startedAt = new Date().toISOString();
  const loadouts: Partial<Record<PlayerId, PowerUpType[]>> = {};
  for (const seat of seatedSeats) {
    loadouts[seat] = resolveSeatLoadout(room, room.players[seat]);
  }
  room.p1InitialLoadout = [...(loadouts.P1 ?? [])];
  room.p2InitialLoadout = [...(loadouts.P2 ?? [])];

  room.state = createMatch({
    gridSize: room.gridSize,
    mode: 'PVP_SIM',
    aiDifficulty: 'PRO',
    playerCount: Math.min(MAX_ONLINE_PLAYERS, Math.max(2, seatedSeats.length)),
    playerOrder: seatedSeats,
    playerNames: room.playerNames,
    powerUpMode: room.powerUpMode,
    p1Loadout: loadouts.P1,
    p2Loadout: loadouts.P2,
    premiumRatio: 0.16,
    turnDurationSec: room.turnDurationSec,
  });

  startTurnLoop(room);
  if (room.entryFeeEtb > 0 && room.escrowId && room.state) {
    room.escrowStatus = 'IN_PLAY';
    const matchId = room.state.matchId;
    const escrowId = room.escrowId;
    void withTransaction((db) => {
      const escrow = db.matchEscrows.find((e) => e.id === escrowId);
      if (escrow) {
        escrow.status = 'IN_PLAY';
        escrow.matchId = matchId;
        escrow.startedAt = room.startedAt;
      }
    }).then(() => {
      pushToAdmins('admin:escrow_updated', { escrowId, status: 'IN_PLAY' });
    });
  }
  broadcastRoom(room, 'ROOM_STARTED', { room: roomSnapshot(room) });
  broadcastOpenRooms();
}

function createRoomObject(
  creator: ClientConn,
  opts: {
    gridSize: GridSize;
    title?: string;
    isPublic?: boolean;
    maxPlayers?: number;
    powerUpMode?: PowerUpMode;
    turnDurationSec?: number;
    entryFeeEtb?: number;
    platformFeePercent?: number;
    escrowId?: string | null;
  }
): LiveRoom {
  const roomId = `rm_${crypto.randomBytes(5).toString('hex')}`;
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  const maxPlayers = normalizeMaxPlayers(opts.maxPlayers ?? 2);
  const cleanTitle = (opts.title ?? '').trim().slice(0, 42) || `${creator.displayName}'s Room`;
  const entryFeeEtb = opts.entryFeeEtb ? round2(opts.entryFeeEtb) : 0;
  const room: LiveRoom = {
    roomId,
    code,
    title: cleanTitle,
    isPublic: opts.isPublic !== false,
    maxPlayers,
    gridSize: opts.gridSize,
    powerUpMode: opts.powerUpMode ?? 'ALL_4',
    turnDurationSec: opts.turnDurationSec ?? 30,
    entryFeeEtb,
    platformFeePercent: opts.platformFeePercent ?? getDb().platformFeePercent,
    escrowId: opts.escrowId ?? null,
    escrowStatus: entryFeeEtb > 0 ? 'OPEN' : 'NONE',
    hostAccountId: creator.accountId,
    players: { P1: creator.accountId },
    playerNames: createDefaultPlayerNames(creator.displayName),
    state: null,
    startedAt: new Date().toISOString(),
    events: [],
    p1InitialLoadout: [],
    p2InitialLoadout: [],
    turnInterval: null,
    graceTimers: {},
    waitingGraceTimers: {},
    ended: false,
  };
  rooms.set(roomId, room);
  creator.roomId = roomId;
  return room;
}

function findRoomByCode(code: string): LiveRoom | null {
  const norm = extractRoomCode(code);
  if (!norm) return null;
  for (const r of rooms.values()) {
    if (r.code === norm && !r.ended) return r;
  }
  return null;
}

export function getPublicRoomInfo(rawCode: string): {
  status: 'OPEN' | 'PLAYING' | 'FULL' | 'NOT_FOUND';
  code: string;
  title?: string;
  hostName?: string;
  gridSize?: GridSize;
  maxPlayers?: number;
  seatedCount?: number;
  powerUpMode?: PowerUpMode;
  turnDurationSec?: number;
  entryFeeEtb?: number;
  platformFeePercent?: number;
  totalEscrowedEtb?: number;
  winnerPrizeEtb?: number;
  isPublic?: boolean;
} {
  const cleanCode = extractRoomCode(rawCode);
  if (!cleanCode) return { status: 'NOT_FOUND', code: '' };
  const room = findRoomByCode(cleanCode);
  if (!room) return { status: 'NOT_FOUND', code: cleanCode };
  const seatedCount = getSeatedSeats(room).length;
  const hostSeat = getSeat(room, room.hostAccountId) ?? 'P1';
  const status = room.state !== null ? 'PLAYING' : seatedCount >= room.maxPlayers ? 'FULL' : 'OPEN';
  const split = computeEscrowSplit(room.entryFeeEtb * seatedCount, room.platformFeePercent);
  return {
    status,
    code: room.code,
    title: room.title,
    hostName: room.playerNames[hostSeat] || 'Host',
    gridSize: room.gridSize,
    maxPlayers: room.maxPlayers,
    seatedCount,
    powerUpMode: room.powerUpMode,
    turnDurationSec: room.turnDurationSec,
    entryFeeEtb: room.entryFeeEtb,
    platformFeePercent: room.platformFeePercent,
    totalEscrowedEtb: split.totalEscrowedEtb,
    winnerPrizeEtb: split.winnerPrizeEtb,
    isPublic: room.isPublic,
  };
}

function removeFromQueue(accountId: string): void {
  const idx = matchmakingQueue.findIndex((q) => q.accountId === accountId);
  if (idx >= 0) matchmakingQueue.splice(idx, 1);
}

function removeSeatFromWaitingRoom(room: LiveRoom, accountId: string, seat: PlayerId | null): void {
  if (seat) {
    if (room.waitingGraceTimers[seat]) {
      clearTimeout(room.waitingGraceTimers[seat]);
      delete room.waitingGraceTimers[seat];
    }
    delete room.players[seat];
    room.playerNames[seat] = 'Open Slot';
  }
  const remainingSeats = getSeatedSeats(room);
  if (room.entryFeeEtb > 0 && room.escrowId) {
    const escrowId = room.escrowId;
    const roomCode = room.code;
    const isLastPlayer = remainingSeats.length === 0;
    void withTransaction((db) => {
      const escrow = db.matchEscrows.find((e) => e.id === escrowId);
      if (!escrow) return;
      const pIdx = escrow.participants.findIndex((p) => p.accountId === accountId && !p.refundedAt);
      const acc = db.accounts.find((a) => a.id === accountId);
      if (pIdx >= 0 && acc) {
        refundPlayerStakeInDb(db, escrow, acc, pIdx, roomCode, 'Left waiting room');
        pushToAccount(acc.id, 'account:updated', sanitizeAccount(acc));
        pushToAccount(acc.id, 'ESCROW_REFUNDED', {
          roomCode,
          amountEtb: escrow.participants[pIdx].stakeEtb,
        });
      }
      if (isLastPlayer) {
        escrow.status = 'CANCELLED';
        escrow.endedAt = new Date().toISOString();
      }
    }).then(() => {
      pushToAdmins('admin:escrow_updated', { escrowId });
    });
  }
  if (remainingSeats.length === 0) {
    clearRoomTimers(room);
    rooms.delete(room.roomId);
  } else {
    if (room.hostAccountId === accountId) {
      room.hostAccountId = room.players[remainingSeats[0]]!;
    }
    broadcastRoom(room, 'ROOM_UPDATED', { room: roomSnapshot(room) });
  }
  broadcastOpenRooms();
}

function handleLeaveRoom(conn: ClientConn): void {
  const prevRoomId = conn.roomId;
  // Also scan rooms in case conn.roomId was cleared before explicit ROOM_LEAVE
  const room =
    (prevRoomId ? rooms.get(prevRoomId) : undefined) ??
    Array.from(rooms.values()).find((r) => Boolean(getSeat(r, conn.accountId)));
  conn.roomId = null;
  if (!room) return;

  const seat = getSeat(room, conn.accountId);
  if (!seat) return;

  if (room.graceTimers[seat]) {
    clearTimeout(room.graceTimers[seat]);
    delete room.graceTimers[seat];
  }
  if (room.waitingGraceTimers[seat]) {
    clearTimeout(room.waitingGraceTimers[seat]);
    delete room.waitingGraceTimers[seat];
  }

  if (!room.state) {
    // Waiting room: remove seat cleanly & refund locked ETB stake if real-money room
    removeSeatFromWaitingRoom(room, conn.accountId, seat);
    return;
  }

  if (room.ended) {
    // Remove leaver's seat from ended room so they won't bounce back on reconnect
    delete room.players[seat];
    const stillConnected = getSeatedAccountIds(room).some((id) =>
      Array.from(clients).some((c) => c.accountId === id && c.roomId === room.roomId)
    );
    if (!stillConnected) {
      clearRoomTimers(room);
      rooms.delete(room.roomId);
    }
    return;
  }

  // ACTIVE MATCH: explicit unjoin/forfeit — NEVER leave them seated to bounce back!
  const leaverName = room.playerNames[seat] || conn.displayName;
  const remainingOrder = room.state.playerOrder.filter((s) => s !== seat);
  room.state.presence[seat] = { connected: false, graceRemaining: 0 };

  if (remainingOrder.length < 2) {
    // Award match to the remaining highest-scoring player before deleting leaver's seat
    const winnerSeat = remainingOrder[0] ?? getSeatedSeats(room).find((s) => s !== seat);
    if (winnerSeat) {
      room.state.phase = 'ENDED';
      room.state.winner = winnerSeat;
      broadcastRoom(room, 'PLAYER_LEFT', {
        roomId: room.roomId,
        seat,
        displayName: leaverName,
        ended: true,
        winnerSeat,
      });
      void finalizeLiveMatch(room).finally(() => {
        delete room.players[seat];
      });
    } else {
      delete room.players[seat];
      room.ended = true;
      clearRoomTimers(room);
      rooms.delete(room.roomId);
    }
    broadcastOpenRooms();
    return;
  }

  // 3+ player match: remove leaving player cleanly from turn order and keep game going
  delete room.players[seat];
  room.playerNames[seat] = `${leaverName} (Left)`;
  const wasActive = room.state.activePlayer === seat;
  room.state.playerOrder = remainingOrder;
  if (room.hostAccountId === conn.accountId) {
    room.hostAccountId = room.players[remainingOrder[0]] ?? room.hostAccountId;
  }
  if (wasActive) {
    room.state.activePlayer = remainingOrder[0];
    room.state.turnTimer = room.state.turnDuration;
    room.state.powerUpUsedThisTurn = false;
    room.state.lastTurnStartedAt = Date.now();
  }
  broadcastRoom(room, 'PLAYER_LEFT', {
    roomId: room.roomId,
    seat,
    displayName: leaverName,
    ended: false,
  });
  broadcastRoom(room, 'STATE_PATCH', { room: roomSnapshot(room) });
}

export function attachWebSocketServer(server: http.Server): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    let conn: ClientConn | null = null;

    ws.on('message', async (raw) => {
      // Per-socket anti-spam rate limit (max 30 messages per second)
      if (conn) {
        const now = Date.now();
        if (now - conn.msgWindowStart > 1000) {
          conn.msgWindowStart = now;
          conn.msgCount = 0;
        }
        conn.msgCount += 1;
        if (conn.msgCount > 30) {
          sendJson(ws, 'ERROR', { error: 'Rate limit exceeded. Slow down a little.' });
          return;
        }
      }

      let msg: { type?: string; token?: string; payload?: Record<string, unknown> };
      try {
        msg = JSON.parse(raw.toString()) as { type?: string; token?: string; payload?: Record<string, unknown> };
      } catch {
        return;
      }

      if (msg.type === 'AUTH') {
        const token = typeof msg.token === 'string' ? msg.token : '';
        const verified = verifySessionToken(token);
        if (!verified || verified.typ === 'refresh') {
          sendJson(ws, 'AUTH_ERROR', { error: 'Invalid or expired session token.' });
          return;
        }
        const guestMode = verified.role === 'GUEST' || Boolean(verified.isGuest) || isGuestId(verified.sub);
        const acc = guestMode
          ? getGuestSession(verified.sub)
          : getDb().accounts.find((a) => a.id === verified.sub && a.enabled);
        if (!acc) {
          sendJson(ws, 'AUTH_ERROR', {
            error: guestMode
              ? 'Guest session expired. Enter a nickname to play again.'
              : 'Account unavailable.',
          });
          return;
        }
        conn = {
          ws,
          accountId: acc.id,
          role: acc.role,
          isGuest: guestMode,
          displayName: acc.displayName,
          roomId: null,
          lastEmoteAt: 0,
          msgWindowStart: Date.now(),
          msgCount: 0,
        };
        clients.add(conn);

        // Reconnect to any active or waiting room this account belongs to
        let activeRoom: LiveRoom | null = null;
        for (const r of rooms.values()) {
          const seat = getSeat(r, acc.id);
          if (!r.ended && seat) {
            activeRoom = r;
            if (r.waitingGraceTimers[seat]) {
              clearTimeout(r.waitingGraceTimers[seat]);
              delete r.waitingGraceTimers[seat];
            }
            if (r.state) {
              r.state.presence[seat] = { connected: true, graceRemaining: 60 };
              if (r.graceTimers[seat]) {
                clearTimeout(r.graceTimers[seat]);
                delete r.graceTimers[seat];
              }
            }
            conn.roomId = r.roomId;
            break;
          }
        }

        const dirSnap = getPublicOpenRoomsSnapshot();
        sendJson(ws, 'AUTH_OK', {
          accountId: acc.id,
          displayName: acc.displayName,
          role: acc.role,
          activeRoom: activeRoom ? roomSnapshot(activeRoom) : null,
          rooms: dirSnap.rooms,
          queueDepth: dirSnap.queueDepth,
          queuedGrids: dirSnap.queuedGrids,
        });
        if (activeRoom) {
          broadcastRoom(activeRoom, activeRoom.state ? 'STATE_PATCH' : 'ROOM_UPDATED', { room: roomSnapshot(activeRoom) });
        }
        return;
      }

      if (!conn) {
        sendJson(ws, 'ERROR', { error: 'Authenticate first.' });
        return;
      }

      const payload = msg.payload ?? {};

      if (msg.type === 'ROOMS_LIST') {
        sendJson(ws, 'ROOMS_UPDATED', getPublicOpenRoomsSnapshot());
        return;
      }

      if (msg.type === 'ROOM_CREATE') {
        const gsRaw = Math.floor(Number(payload.gridSize ?? 4));
        const gridSize: GridSize = Number.isInteger(gsRaw) && gsRaw >= 3 && gsRaw <= 20 ? gsRaw : 4;
        const rawStake = Number(payload.entryFeeEtb ?? 0);
        const entryFeeEtb = Number.isFinite(rawStake) && rawStake > 0 ? round2(rawStake) : 0;
        if (entryFeeEtb > 0 && conn.isGuest) {
          sendJson(ws, 'ERROR', {
            error: 'Guests can only create free-play rooms. Sign in or create a free account for real-money matches.',
          });
          return;
        }
        if (entryFeeEtb > 0 && (entryFeeEtb < MIN_STAKE_ETB || entryFeeEtb > MAX_STAKE_ETB)) {
          sendJson(ws, 'ERROR', {
            error: `Entry stake must be between ${MIN_STAKE_ETB.toLocaleString()} and ${MAX_STAKE_ETB.toLocaleString()} ETB.`,
          });
          return;
        }

        const feePercent = getDb().platformFeePercent;
        const maxPlayers = normalizeMaxPlayers(payload.maxPlayers);
        const powerUpMode = normalizePowerUpMode(payload.powerUpMode);
        const turnDurationSec = normalizeTurnDuration(payload.turnDurationSec);
        const cleanTitle =
          typeof payload.title === 'string' && payload.title.trim().length > 0
            ? payload.title.trim().slice(0, 42)
            : `${conn.displayName}'s Room`;

        const creatorConn = conn;
        void (async () => {
          let escrowId: string | null = null;
          let roomCodeDraft = crypto.randomBytes(3).toString('hex').toUpperCase();
          if (entryFeeEtb > 0) {
            const tx = await withTransaction((db) => {
              const acc = db.accounts.find((a) => a.id === creatorConn.accountId && a.enabled);
              if (!acc) return { error: 'Account unavailable.' as const };
              if (acc.selfExcludedUntil && new Date(acc.selfExcludedUntil).getTime() > Date.now()) {
                return { error: 'Real-money play is paused during self-exclusion.' as const };
              }
              const elig = evaluateServerRealMoneyEligibility(db, acc, entryFeeEtb);
              if (!elig.eligible) {
                return { error: elig.reasons[0] || 'Real-money play is not enabled in your jurisdiction.' as const };
              }
              if (acc.availableEtb < entryFeeEtb) {
                return {
                  error: `Insufficient ETB balance. Need ${entryFeeEtb.toLocaleString()} ETB, have ${acc.availableEtb.toLocaleString()} ETB. Deposit in Wallet first.` as const,
                };
              }
              const eid = `esc_${crypto.randomBytes(5).toString('hex')}`;
              const escrow: MatchEscrowRecord = {
                id: eid,
                roomId: 'pending',
                roomCode: roomCodeDraft,
                roomTitle: cleanTitle,
                matchId: null,
                gridSize,
                maxPlayers,
                entryFeeEtb,
                platformFeePercent: feePercent,
                totalEscrowedEtb: 0,
                platformFeeEtb: 0,
                winnerPrizeEtb: 0,
                status: 'OPEN',
                participants: [],
                winnerAccountId: null,
                winnerName: null,
                winnerSeat: null,
                finalScores: null,
                tiebreaker: null,
                createdAt: new Date().toISOString(),
                startedAt: null,
                endedAt: null,
                reviewedBy: null,
                reviewedAt: null,
                reviewNote: null,
              };
              lockPlayerStakeInDb(db, escrow, acc, 'P1', entryFeeEtb, roomCodeDraft);
              db.matchEscrows.unshift(escrow);
              appendAudit(
                db,
                'ESCROW_ROOM_CREATED',
                { escrowId: eid, roomCode: roomCodeDraft, entryFeeEtb, maxPlayers, platformFeePercent: feePercent },
                { accountId: acc.id }
              );
              return { escrowId: eid, safeAcc: sanitizeAccount(acc) };
            });

            if ('error' in tx) {
              sendJson(ws, 'ERROR', { error: tx.error });
              return;
            }
            escrowId = tx.escrowId;
            pushToAccount(creatorConn.accountId, 'account:updated', tx.safeAcc);
          }

          removeFromQueue(creatorConn.accountId);
          if (creatorConn.roomId) handleLeaveRoom(creatorConn);
          const room = createRoomObject(creatorConn, {
            gridSize,
            title: cleanTitle,
            isPublic: payload.isPublic !== false,
            maxPlayers,
            powerUpMode,
            turnDurationSec,
            entryFeeEtb,
            platformFeePercent: feePercent,
            escrowId,
          });
          // Sync generated roomId & code onto escrow record
          if (escrowId) {
            const eid = escrowId;
            void withTransaction((db) => {
              const e = db.matchEscrows.find((x) => x.id === eid);
              if (e) {
                e.roomId = room.roomId;
                e.roomCode = room.code;
              }
            }).then(() => {
              pushToAdmins('admin:escrow_updated', { escrowId: eid });
            });
          }
          sendJson(ws, 'ROOM_CREATED', { room: roomSnapshot(room) });
          broadcastOpenRooms();
        })();
        return;
      }

      if (msg.type === 'ROOM_JOIN') {
        const cleanCode = extractRoomCode(String(payload.code ?? ''));
        const room = findRoomByCode(cleanCode);
        if (!room) {
          sendJson(ws, 'ERROR', { error: 'Room code not found or already ended.' });
          return;
        }
        const existingSeat = getSeat(room, conn.accountId);
        if (existingSeat) {
          conn.roomId = room.roomId;
          sendJson(ws, 'ROOM_JOINED', { room: roomSnapshot(room) });
          return;
        }
        if (room.state !== null) {
          sendJson(ws, 'ERROR', { error: 'That match is already in progress.' });
          return;
        }
        const openSeat = getNextOpenSeat(room);
        if (!openSeat) {
          sendJson(ws, 'ERROR', { error: 'Room is already full.' });
          return;
        }

        const joinerConn = conn;
        if (room.entryFeeEtb > 0 && joinerConn.isGuest) {
          sendJson(ws, 'ERROR', {
            error: 'This is a real-money room. Sign in or create a free account to join.',
          });
          return;
        }
        void (async () => {
          if (room.entryFeeEtb > 0 && room.escrowId) {
            const eid = room.escrowId;
            const tx = await withTransaction((db) => {
              const acc = db.accounts.find((a) => a.id === joinerConn.accountId && a.enabled);
              if (!acc) return { error: 'Account unavailable.' as const };
              if (acc.selfExcludedUntil && new Date(acc.selfExcludedUntil).getTime() > Date.now()) {
                return { error: 'Real-money play is paused during self-exclusion.' as const };
              }
              const elig = evaluateServerRealMoneyEligibility(db, acc, room.entryFeeEtb);
              if (!elig.eligible) {
                return { error: elig.reasons[0] || 'Real-money play is not enabled in your jurisdiction.' as const };
              }
              if (acc.availableEtb < room.entryFeeEtb) {
                return {
                  error: `Insufficient ETB balance to join. Entry is ${room.entryFeeEtb.toLocaleString()} ETB, your wallet has ${acc.availableEtb.toLocaleString()} ETB.` as const,
                };
              }
              const escrow = db.matchEscrows.find((e) => e.id === eid && e.status === 'OPEN');
              if (!escrow) return { error: 'Room escrow is no longer open.' as const };
              if (escrow.participants.some((p) => p.accountId === acc.id && !p.refundedAt)) {
                return { alreadyLocked: true as const, safeAcc: sanitizeAccount(acc) };
              }
              lockPlayerStakeInDb(db, escrow, acc, openSeat, room.entryFeeEtb, room.code);
              appendAudit(
                db,
                'ESCROW_PLAYER_JOINED',
                { escrowId: eid, roomCode: room.code, seat: openSeat, stakeEtb: room.entryFeeEtb, totalEscrowedEtb: escrow.totalEscrowedEtb },
                { accountId: acc.id }
              );
              return { safeAcc: sanitizeAccount(acc), escrowId: eid };
            });

            if ('error' in tx) {
              sendJson(ws, 'ERROR', { error: tx.error });
              return;
            }
            pushToAccount(joinerConn.accountId, 'account:updated', tx.safeAcc);
            pushToAdmins('admin:escrow_updated', { escrowId: eid });
          }

          // Re-verify room still open after async wallet transaction
          if (room.state !== null || room.ended) {
            sendJson(ws, 'ERROR', { error: 'Match started before you finished joining.' });
            return;
          }
          const finalSeat = getSeat(room, joinerConn.accountId) ?? getNextOpenSeat(room);
          if (!finalSeat) {
            sendJson(ws, 'ERROR', { error: 'Room became full.' });
            return;
          }

          removeFromQueue(joinerConn.accountId);
          if (joinerConn.roomId) handleLeaveRoom(joinerConn);
          room.players[finalSeat] = joinerConn.accountId;
          room.playerNames[finalSeat] = joinerConn.displayName;
          joinerConn.roomId = room.roomId;

          const seatedCount = getSeatedSeats(room).length;
          if (seatedCount >= room.maxPlayers) {
            startMatchInRoom(room);
          } else {
            sendJson(ws, 'ROOM_JOINED', { room: roomSnapshot(room) });
            broadcastRoom(room, 'ROOM_UPDATED', { room: roomSnapshot(room) });
            broadcastOpenRooms();
          }
        })().catch((err) => {
          console.error('[ws] ROOM_JOIN error:', err);
          sendJson(ws, 'ERROR', { error: 'Could not join room. Please try again.' });
        });
        return;
      }

      if (msg.type === 'ROOM_START') {
        if (!conn.roomId) return;
        const room = rooms.get(conn.roomId);
        if (!room || room.state !== null) return;
        if (room.hostAccountId !== conn.accountId) {
          sendJson(ws, 'ERROR', { error: 'Only the room host can start early.' });
          return;
        }
        if (getSeatedSeats(room).length < 2) {
          sendJson(ws, 'ERROR', { error: 'Invite at least 1 more player before starting.' });
          return;
        }
        startMatchInRoom(room);
        return;
      }

      if (msg.type === 'REMATCH_REQUEST') {
        if (!conn.roomId) return;
        const room = rooms.get(conn.roomId);
        if (!room || !room.ended) return;
        const seatedSeats = getSeatedSeats(room);
        if (seatedSeats.length < 2) {
          sendJson(ws, 'ERROR', { error: 'Not enough players left for a rematch.' });
          return;
        }
        if (room.entryFeeEtb > 0) {
          void (async () => {
            const tx = await withTransaction((db) => {
              const missing: string[] = [];
              for (const seat of seatedSeats) {
                const acc = db.accounts.find((a) => a.id === room.players[seat]);
                if (!acc || acc.availableEtb < room.entryFeeEtb) {
                  missing.push(acc?.displayName ?? room.playerNames[seat]);
                }
              }
              if (missing.length > 0) {
                return { error: `Insufficient ETB balance for rematch (${room.entryFeeEtb} ETB needed): ${missing.join(', ')}.` as const };
              }
              const eid = `esc_${crypto.randomBytes(5).toString('hex')}`;
              const escrow: MatchEscrowRecord = {
                id: eid,
                roomId: room.roomId,
                roomCode: room.code,
                roomTitle: room.title,
                matchId: null,
                gridSize: room.gridSize,
                maxPlayers: room.maxPlayers,
                entryFeeEtb: room.entryFeeEtb,
                platformFeePercent: room.platformFeePercent,
                totalEscrowedEtb: 0,
                platformFeeEtb: 0,
                winnerPrizeEtb: 0,
                status: 'OPEN',
                participants: [],
                winnerAccountId: null,
                winnerName: null,
                winnerSeat: null,
                finalScores: null,
                tiebreaker: null,
                createdAt: new Date().toISOString(),
                startedAt: null,
                endedAt: null,
                reviewedBy: null,
                reviewedAt: null,
                reviewNote: null,
              };
              const safeUpdates: Array<ReturnType<typeof sanitizeAccount>> = [];
              for (const seat of seatedSeats) {
                const acc = db.accounts.find((a) => a.id === room.players[seat])!;
                lockPlayerStakeInDb(db, escrow, acc, seat, room.entryFeeEtb, room.code);
                safeUpdates.push(sanitizeAccount(acc));
              }
              db.matchEscrows.unshift(escrow);
              return { escrowId: eid, safeUpdates };
            });
            if ('error' in tx) {
              broadcastRoom(room, 'ERROR', { error: tx.error });
              return;
            }
            for (const sAcc of tx.safeUpdates) {
              pushToAccount(sAcc.id, 'account:updated', sAcc);
            }
            room.escrowId = tx.escrowId;
            room.escrowStatus = 'OPEN';
            startMatchInRoom(room);
          })();
          return;
        }
        startMatchInRoom(room);
        return;
      }

      if (msg.type === 'EMOTE') {
        if (!conn.roomId) return;
        const room = rooms.get(conn.roomId);
        if (!room) return;
        const now = Date.now();
        if (now - conn.lastEmoteAt < 3000) return;
        conn.lastEmoteAt = now;
        const seat = getSeat(room, conn.accountId);
        const text = String(payload.text ?? '').trim().slice(0, 40);
        if (!seat || !text) return;
        broadcastRoom(room, 'EMOTE', {
          roomId: room.roomId,
          seat,
          displayName: conn.displayName,
          text,
          timestamp: new Date().toISOString(),
        });
        return;
      }

      if (msg.type === 'QUEUE_JOIN') {
        const gsRaw = Math.floor(Number(payload.gridSize ?? 4));
        const matchAnyGrid = Boolean(payload.matchAnyGrid) || gsRaw === 0;
        const gridSize: GridSize = Number.isInteger(gsRaw) && gsRaw >= 3 && gsRaw <= 20 ? gsRaw : 4;
        removeFromQueue(conn.accountId);
        // Prune dead queue entries first
        getQueueSnapshot();
        const oppIdx = matchmakingQueue.findIndex(
          (q) =>
            q.accountId !== conn!.accountId &&
            (matchAnyGrid || q.matchAnyGrid || q.gridSize === gridSize)
        );
        if (oppIdx >= 0) {
          const opp = matchmakingQueue.splice(oppIdx, 1)[0];
          const oppConn = Array.from(clients).find(
            (c) => c.accountId === opp.accountId && c.ws.readyState === WebSocket.OPEN && !c.roomId
          );
          if (oppConn) {
            if (conn.roomId) handleLeaveRoom(conn);
            const matchedGrid = matchAnyGrid ? opp.gridSize : gridSize;
            const room = createRoomObject(oppConn, {
              gridSize: matchedGrid,
              title: 'Quick Match',
              isPublic: false,
              maxPlayers: 2,
              powerUpMode: 'ALL_4',
              turnDurationSec: 30,
            });
            room.players.P2 = conn.accountId;
            room.playerNames.P2 = conn.displayName;
            conn.roomId = room.roomId;
            startMatchInRoom(room);
            broadcastQueueUpdates();
            return;
          }
        }
        matchmakingQueue.push({
          accountId: conn.accountId,
          displayName: conn.displayName,
          gridSize,
          matchAnyGrid,
          joinedAt: Date.now(),
        });
        broadcastQueueUpdates();
        return;
      }

      if (msg.type === 'QUEUE_LEAVE') {
        removeFromQueue(conn.accountId);
        sendJson(ws, 'QUEUE_LEFT', {});
        broadcastQueueUpdates();
        return;
      }

      if (msg.type === 'ROOM_LEAVE') {
        handleLeaveRoom(conn);
        sendJson(ws, 'ROOM_LEFT', {});
        return;
      }

      if (msg.type === 'DRAW_LINE' || msg.type === 'USE_POWERUP') {
        if (!conn.roomId) return;
        const room = rooms.get(conn.roomId);
        if (!room || !room.state || room.ended) return;
        const seat = getSeat(room, conn.accountId);
        if (!seat) return;

        const suddenEnabled = getDb().flags.FEATURE_SUDDEN_DEATH;
        const prevPhase = room.state.phase;
        let res;
        let usedPurchasedType: PowerUpType | null = null;
        let updatedMoverAccount: ReturnType<typeof sanitizeAccount> | null = null;

        if (msg.type === 'DRAW_LINE') {
          const edgeId = String(payload.edgeId ?? '');
          res = applyDrawLine(room.state, seat, edgeId, false, suddenEnabled);
        } else {
          const pType = String(payload.powerUpType ?? '') as PowerUpType;
          if (!ALL_POWERUPS.includes(pType)) {
            sendJson(ws, 'MOVE_REJECTED', { reason: 'Unknown power-up.' });
            return;
          }

          const hasInMatchLoadout = (room.state.loadouts[seat] ?? []).includes(pType);
          let workingState = room.state;

          // Enforce rule: purchased inventory power-ups work ONLY in free-play games (entryFeeEtb === 0)
          if (!hasInMatchLoadout) {
            if (conn.isGuest) {
              sendJson(ws, 'MOVE_REJECTED', {
                errorCode: 'ERR_GUEST_RESTRICTED',
                reason: 'Sign in or create a free account to use purchased bag power-ups.',
              });
              return;
            }
            if (room.entryFeeEtb > 0) {
              sendJson(ws, 'MOVE_REJECTED', {
                errorCode: 'ERR_POWERUP_REAL_MONEY_BLOCKED',
                reason: 'Purchased power-ups are disabled in real-money games. Use this match’s power-ups only.',
              });
              return;
            }
            if (room.state.activePlayer !== seat) {
              sendJson(ws, 'MOVE_REJECTED', { errorCode: 'ERR_MOVE_NOT_YOUR_TURN', reason: 'Not your turn.' });
              return;
            }
            if (room.state.phase !== 'ACTIVE') {
              sendJson(ws, 'MOVE_REJECTED', {
                errorCode: 'ERR_POWERUP_PHASE_INVALID',
                reason: `${pType} cannot be used during ${room.state.phase}.`,
              });
              return;
            }
            if (room.state.powerUpUsedThisTurn) {
              sendJson(ws, 'MOVE_REJECTED', {
                errorCode: 'ERR_POWERUP_ALREADY_USED_TURN',
                reason: 'Only one power-up may be used per turn.',
              });
              return;
            }
            const dbCheck = getDb();
            const invAcc = dbCheck.accounts.find((a) => a.id === conn!.accountId);
            const bagCount = invAcc?.inventory?.[pType] ?? 0;
            if (bagCount <= 0) {
              sendJson(ws, 'MOVE_REJECTED', {
                errorCode: 'ERR_POWERUP_NOT_OWNED',
                reason: `No ${pType} left in this match or your purchased inventory.`,
              });
              return;
            }
            // Temporarily inject the purchased power-up into a shallow clone so the engine validates target/rules cleanly
            workingState = {
              ...room.state,
              loadouts: {
                ...room.state.loadouts,
                [seat]: [...(room.state.loadouts[seat] ?? []), pType],
              },
            };
            usedPurchasedType = pType;
          }

          if (pType === 'HAMMER') {
            res = applyDrawLine(workingState, seat, String(payload.targetEdgeId ?? ''), true, suddenEnabled);
          } else if (pType === 'SHIELD') {
            res = applyShield(workingState, seat, String(payload.homeId ?? ''));
          } else if (pType === 'BOMB') {
            res = applyBomb(workingState, seat, String(payload.targetEdgeId ?? ''));
          } else {
            res = applySwap(workingState, seat, String(payload.ownHomeId ?? ''), String(payload.oppHomeId ?? ''));
          }

          // Deduct from purchased inventory ONLY after the engine confirms the move is valid
          if (res.ok && usedPurchasedType) {
            const pUsed = usedPurchasedType;
            const debitRes = await withTransaction((db) => {
              const acc = db.accounts.find((a) => a.id === conn!.accountId);
              if (!acc || (acc.inventory?.[pUsed] ?? 0) <= 0) {
                return { ok: false as const };
              }
              acc.inventory[pUsed] = (acc.inventory[pUsed] ?? 0) - 1;
              appendAudit(
                db,
                'PURCHASED_POWERUP_CONSUMED',
                { roomCode: room.code, matchId: room.state?.matchId ?? null, powerUpType: pUsed, remaining: acc.inventory[pUsed] },
                { matchId: room.state?.matchId ?? undefined, accountId: acc.id }
              );
              return { ok: true as const, account: sanitizeAccount(acc) };
            });
            if (!debitRes.ok) {
              sendJson(ws, 'MOVE_REJECTED', {
                errorCode: 'ERR_POWERUP_NOT_OWNED',
                reason: `Purchased ${pUsed} is no longer available.`,
              });
              return;
            }
            updatedMoverAccount = debitRes.account;
          }
        }

        if (!res.ok) {
          sendJson(ws, 'MOVE_REJECTED', {
            errorCode: res.errorCode,
            reason: res.reason,
            edgeId: typeof payload.edgeId === 'string' ? payload.edgeId : typeof payload.targetEdgeId === 'string' ? payload.targetEdgeId : undefined,
            events: res.events,
          });
          return;
        }

        const turnElapsedMs = Math.max(0, Date.now() - (room.state.lastTurnStartedAt || Date.now()));
        const moverAcc = getDb().accounts.find((a) => a.id === conn!.accountId);
        if (moverAcc) {
          moverAcc.turnTimingsMs = [...(moverAcc.turnTimingsMs ?? []), turnElapsedMs].slice(-60);
        }

        room.state = res.state;
        room.events.push({
          seq: room.events.length + 1,
          type: msg.type,
          player: seat,
          edgeId: typeof payload.edgeId === 'string' ? payload.edgeId : typeof payload.targetEdgeId === 'string' ? payload.targetEdgeId : undefined,
          homeId: typeof payload.homeId === 'string' ? payload.homeId : undefined,
          ownHomeId: typeof payload.ownHomeId === 'string' ? payload.ownHomeId : undefined,
          oppHomeId: typeof payload.oppHomeId === 'string' ? payload.oppHomeId : undefined,
          powerUpType: typeof payload.powerUpType === 'string' ? (payload.powerUpType as PowerUpType) : undefined,
          timestamp: new Date().toISOString(),
          timingMs: turnElapsedMs,
        });

        if (updatedMoverAccount) {
          pushToAccount(conn.accountId, 'account:updated', updatedMoverAccount);
        }

        broadcastRoom(room, 'STATE_PATCH', {
          room: roomSnapshot(room),
          events: res.events,
        });
        if (prevPhase !== 'SUDDEN_DEATH' && room.state.phase === 'SUDDEN_DEATH') {
          broadcastRoom(room, 'SUDDEN_DEATH_START', { room: roomSnapshot(room) });
        }
        if (room.state.phase === 'ENDED') {
          void finalizeLiveMatch(room);
        }
      }
    });

    ws.on('close', () => {
      if (!conn) return;
      const closedConn = conn;
      clients.delete(closedConn);
      removeFromQueue(closedConn.accountId);
      broadcastQueueUpdates();
      const stillHasOtherSocket = Array.from(clients).some(
        (c) => c.accountId === closedConn.accountId && c.ws.readyState === WebSocket.OPEN
      );
      if (stillHasOtherSocket) return;
      if (closedConn.roomId) {
        const room = rooms.get(closedConn.roomId);
        if (room && !room.ended) {
          const seat = getSeat(room, closedConn.accountId);
          if (!room.state) {
            // Waiting room: keep room alive for 2 minutes on brief tab switch / refresh!
            if (seat) {
              if (room.waitingGraceTimers[seat]) clearTimeout(room.waitingGraceTimers[seat]);
              room.waitingGraceTimers[seat] = setTimeout(() => {
                delete room.waitingGraceTimers[seat];
                const reconnected = Array.from(clients).some(
                  (c) => c.accountId === closedConn.accountId && c.ws.readyState === WebSocket.OPEN
                );
                if (!reconnected && !room.state && !room.ended && room.players[seat] === closedConn.accountId) {
                  removeSeatFromWaitingRoom(room, closedConn.accountId, seat);
                }
              }, WAITING_ROOM_DISCONNECT_GRACE_MS);
            }
          } else if (seat) {
            room.state.presence[seat] = { connected: false, graceRemaining: 60 };
            broadcastRoom(room, 'STATE_PATCH', { room: roomSnapshot(room) });
            room.graceTimers[seat] = setTimeout(() => {
              if (!room.ended && room.state && !room.state.presence[seat].connected) {
                const abandonAccId = room.players[seat];
                const matchId = room.state.matchId;
                if (abandonAccId && !isGuestId(abandonAccId)) {
                  void withTransaction((db) => {
                    db.abandonmentFlags.unshift({
                      id: `abn_${crypto.randomBytes(4).toString('hex')}`,
                      accountId: abandonAccId,
                      matchId,
                      reason: 'GRACE_EXPIRED',
                      createdAt: new Date().toISOString(),
                    });
                    const existingWarn = db.warningFlags.find(
                      (w) => w.accountId === abandonAccId && w.type === 'ABANDONMENT_REPEATED'
                    );
                    if (existingWarn) {
                      existingWarn.count += 1;
                      existingWarn.updatedAt = new Date().toISOString();
                    } else {
                      db.warningFlags.unshift({
                        id: `wrn_${crypto.randomBytes(4).toString('hex')}`,
                        accountId: abandonAccId,
                        type: 'ABANDONMENT_REPEATED',
                        count: 1,
                        updatedAt: new Date().toISOString(),
                      });
                    }
                    appendAudit(
                      db,
                      'ABANDONMENT_FLAG',
                      { matchId, roomCode: room.code, seat, reason: 'GRACE_EXPIRED' },
                      { matchId, accountId: abandonAccId }
                    );
                  });
                }
                const activeOthers = room.state.playerOrder.filter((p) => p !== seat && room.state!.presence[p].connected);
                if (activeOthers.length >= 1) {
                  activeOthers.sort((a, b) => room.state!.scores[b].totalPoints - room.state!.scores[a].totalPoints);
                  room.state.phase = 'ENDED';
                  room.state.winner = activeOthers[0];
                  void finalizeLiveMatch(room);
                }
              }
            }, 60000);
          }
        }
      }
    });
  });

  return wss;
}
