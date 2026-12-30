import {
  ALL_PLAYER_IDS,
  ALL_POWERUPS,
  MAX_ONLINE_PLAYERS,
  type AiDifficulty,
  type ChainInfo,
  type ErrorCode,
  type GameMode,
  type GameRoomState,
  type GridSize,
  type HomeCell,
  type MatchRecord,
  type PlayerId,
  type PowerUpMode,
  type PowerUpType,
  type ProtocolLogEntry,
} from './types.ts';

function createSeatMap<T>(factory: (seat: PlayerId, index: number) => T): Record<PlayerId, T> {
  const map = {} as Record<PlayerId, T>;
  ALL_PLAYER_IDS.forEach((seat, idx) => {
    map[seat] = factory(seat, idx);
  });
  return map;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function otherPlayer(p: PlayerId, order: PlayerId[] = ['P1', 'P2']): PlayerId {
  const list: PlayerId[] = order.length >= 2 ? order : ['P1', 'P2'];
  const idx = list.indexOf(p);
  if (idx < 0) return list[0];
  return list[(idx + 1) % list.length];
}

export function getNextPlayer(state: GameRoomState, p: PlayerId = state.activePlayer): PlayerId {
  return otherPlayer(p, state.playerOrder ?? ['P1', 'P2']);
}

export function getLeader(state: GameRoomState): { winner: PlayerId; tied: PlayerId[] } {
  const order = state.playerOrder && state.playerOrder.length >= 2 ? state.playerOrder : (['P1', 'P2'] as PlayerId[]);
  let maxPts = -1;
  for (const pid of order) {
    const pts = state.scores[pid]?.totalPoints ?? 0;
    if (pts > maxPts) maxPts = pts;
  }
  const tied = order.filter((pid) => (state.scores[pid]?.totalPoints ?? 0) === maxPts);
  return { winner: tied[0] ?? 'P1', tied };
}

export function getHomeEdges(row: number, col: number): string[] {
  return [`H:${row}:${col}`, `H:${row + 1}:${col}`, `V:${row}:${col}`, `V:${row}:${col + 1}`];
}

export function getAdjacentHomeIds(edgeId: string, gridSize: GridSize): string[] {
  const [kind, rStr, cStr] = edgeId.split(':');
  const r = Number(rStr);
  const c = Number(cStr);
  const res: string[] = [];
  if (kind === 'H') {
    if (r > 0) res.push(`${r - 1},${c}`);
    if (r < gridSize) res.push(`${r},${c}`);
  } else {
    if (c > 0) res.push(`${r},${c - 1}`);
    if (c < gridSize) res.push(`${r},${c}`);
  }
  return res;
}

export function countPlacedEdgesForHome(state: GameRoomState, homeId: string): number {
  const home = state.homes[homeId];
  if (!home) return 0;
  let count = 0;
  for (const eid of getHomeEdges(home.row, home.col)) {
    if (state.lines[eid] !== null && state.lines[eid] !== undefined) count++;
  }
  return count;
}

export function getUnclaimedEdges(state: GameRoomState): string[] {
  return Object.keys(state.lines).filter((k) => state.lines[k] === null);
}

export function getRemovableBombEdges(state: GameRoomState): string[] {
  return Object.keys(state.lines).filter((eid) => {
    if (state.lines[eid] === null) return false;
    const adj = getAdjacentHomeIds(eid, state.gridSize);
    return adj.every((hid) => state.homes[hid] && state.homes[hid].ownerId === null);
  });
}

export function isHomeShieldedAgainst(home: HomeCell, player: PlayerId, turnNumber: number): boolean {
  return (
    home.ownerId === null &&
    home.shieldedBy !== null &&
    home.shieldedBy !== player &&
    home.shieldedUntilTurn !== null &&
    turnNumber <= home.shieldedUntilTurn
  );
}

export function isEdgeAllowed(
  state: GameRoomState,
  edgeId: string,
  player: PlayerId
): { ok: boolean; reason?: string; errorCode?: ErrorCode } {
  if (!(edgeId in state.lines)) {
    return { ok: false, reason: 'Edge does not exist on this grid.', errorCode: 'ERR_MOVE_EDGE_INVALID' };
  }
  if (state.lines[edgeId] !== null) {
    return { ok: false, reason: 'Edge is already claimed.', errorCode: 'ERR_MOVE_EDGE_OCCUPIED' };
  }
  const adj = getAdjacentHomeIds(edgeId, state.gridSize);
  for (const hid of adj) {
    const h = state.homes[hid];
    if (!h || h.ownerId !== null) continue;
    if (countPlacedEdgesForHome(state, hid) === 3 && isHomeShieldedAgainst(h, player, state.turnNumber)) {
      return {
        ok: false,
        reason: `Home ${hid} is shielded until turn ${h.shieldedUntilTurn}.`,
        errorCode: 'ERR_POWERUP_TARGET_INVALID',
      };
    }
  }
  return { ok: true };
}

export function getLegalEdges(state: GameRoomState, player: PlayerId = state.activePlayer): string[] {
  return getUnclaimedEdges(state).filter((eid) => isEdgeAllowed(state, eid, player).ok);
}

export function recomputeScores(
  homes: Record<string, HomeCell>
): Record<PlayerId, { homes: number; premiumHomes: number; totalPoints: number }> {
  const scores = createSeatMap(() => ({ homes: 0, premiumHomes: 0, totalPoints: 0 }));
  for (const h of Object.values(homes)) {
    if (!h.ownerId || !scores[h.ownerId]) continue;
    scores[h.ownerId].homes += 1;
    if (h.isPremium) scores[h.ownerId].premiumHomes += 1;
    scores[h.ownerId].totalPoints += h.value;
  }
  return scores;
}

export function cloneState(state: GameRoomState): GameRoomState {
  const homes: Record<string, HomeCell> = {};
  for (const [k, v] of Object.entries(state.homes)) {
    homes[k] = { ...v };
  }
  return {
    ...state,
    playerOrder: [...(state.playerOrder ?? ['P1', 'P2'])],
    playerNames: createSeatMap((seat, idx) => state.playerNames?.[seat] ?? `Player ${idx + 1}`),
    lines: { ...state.lines },
    homes,
    scores: createSeatMap((seat) => ({ ...(state.scores[seat] ?? { homes: 0, premiumHomes: 0, totalPoints: 0 }) })),
    loadouts: createSeatMap((seat) => [...(state.loadouts[seat] ?? [])]),
    streaks: createSeatMap((seat) => ({
      ...(state.streaks[seat] ?? { count: 0, misses: 0, fireActive: false, lastClaimTurn: null }),
    })),
    presence: createSeatMap((seat) => ({ ...(state.presence[seat] ?? { connected: true, graceRemaining: 60 }) })),
    lastClaimedHomeIds: [...state.lastClaimedHomeIds],
    stats: { ...state.stats },
    p1TurnTimingsMs: [...state.p1TurnTimingsMs],
  };
}

function makeTimestamp(): string {
  return new Date().toTimeString().slice(0, 8);
}

export function createLogEntry(
  direction: 'C->S' | 'S->C',
  type: ProtocolLogEntry['type'],
  summary: string,
  payload: Record<string, unknown>,
  errorCode?: ErrorCode
): ProtocolLogEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: makeTimestamp(),
    direction,
    type,
    summary,
    errorCode,
    payload,
  };
}

export interface CreateMatchOptions {
  gridSize: GridSize;
  mode: GameMode;
  aiDifficulty: AiDifficulty;
  playerCount?: number;
  playerOrder?: PlayerId[];
  playerNames?: Partial<Record<PlayerId, string>>;
  powerUpMode?: PowerUpMode;
  p1Loadout?: PowerUpType[];
  p2Loadout?: PowerUpType[];
  turnDurationSec?: number;
  premiumRatio?: number;
  allPremium2x?: boolean;
  shortTimer15s?: boolean;
  noExtraTurn?: boolean;
  seed?: number;
  modifier?: string;
  gauntletId?: string;
}

export function createMatch(opts: CreateMatchOptions): GameRoomState {
  const { gridSize, mode, aiDifficulty, allPremium2x } = opts;
  const clampedGrid = Math.max(3, Math.min(20, Math.floor(gridSize)));
  const seed = opts.seed ?? Math.floor(Math.random() * 1_000_000);
  const rand = mulberry32(seed);

  const lines: Record<string, PlayerId | null> = {};
  for (let r = 0; r <= clampedGrid; r++) {
    for (let c = 0; c < clampedGrid; c++) {
      lines[`H:${r}:${c}`] = null;
    }
  }
  for (let r = 0; r < clampedGrid; r++) {
    for (let c = 0; c <= clampedGrid; c++) {
      lines[`V:${r}:${c}`] = null;
    }
  }

  const totalHomes = clampedGrid * clampedGrid;
  const allIds: string[] = [];
  const homes: Record<string, HomeCell> = {};
  for (let r = 0; r < clampedGrid; r++) {
    for (let c = 0; c < clampedGrid; c++) {
      const id = `${r},${c}`;
      allIds.push(id);
      homes[id] = {
        id,
        row: r,
        col: c,
        ownerId: null,
        value: allPremium2x ? 2 : 1,
        isPremium: Boolean(allPremium2x),
        shieldedBy: null,
        shieldedUntilTurn: null,
      };
    }
  }

  if (!allPremium2x) {
    // Seeded 10–20% premium homes, distribution 60% 2× / 30% 3× / 10% 5× (v3 Increment 1.1)
    const ratio = opts.premiumRatio ?? 0.1 + rand() * 0.1;
    const premiumCount = Math.max(1, Math.min(totalHomes - 1, Math.round(totalHomes * ratio)));
    for (let i = allIds.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [allIds[i], allIds[j]] = [allIds[j], allIds[i]];
    }
    const chosen = allIds.slice(0, premiumCount);
    chosen.forEach((id) => {
      const roll = rand();
      const value = roll >= 0.9 ? 5 : roll >= 0.6 ? 3 : 2;
      homes[id].isPremium = true;
      homes[id].value = value;
    });
  }

  const count = opts.playerOrder ? opts.playerOrder.length : (opts.playerCount ?? 2);
  const playerOrder: PlayerId[] =
    opts.playerOrder && opts.playerOrder.length >= 2
      ? opts.playerOrder.slice(0, MAX_ONLINE_PLAYERS)
      : ALL_PLAYER_IDS.slice(0, Math.max(2, Math.min(MAX_ONLINE_PLAYERS, count)));

  const playerNames = createSeatMap((seat, idx) => {
    const custom = opts.playerNames?.[seat]?.trim();
    if (custom) return custom;
    if (seat === 'P2' && mode === 'AI') return `AI (${aiDifficulty})`;
    return `Player ${idx + 1}`;
  });

  const powerUpMode: PowerUpMode = opts.powerUpMode ?? 'ALL_4';
  const buildSeatLoadout = (seat: PlayerId): PowerUpType[] => {
    if (powerUpMode === 'NONE') return [];
    if (powerUpMode === 'ALL_4') return [...ALL_POWERUPS];
    if (seat === 'P1') return (opts.p1Loadout && opts.p1Loadout.length > 0 ? opts.p1Loadout : (['HAMMER', 'SHIELD'] as PowerUpType[])).slice(0, 2);
    if (seat === 'P2') return (opts.p2Loadout && opts.p2Loadout.length > 0 ? opts.p2Loadout : opts.p1Loadout && opts.p1Loadout.length > 0 ? opts.p1Loadout : (['HAMMER', 'SHIELD'] as PowerUpType[])).slice(0, 2);
    return ['HAMMER', 'SHIELD'];
  };

  const turnDuration = opts.shortTimer15s ? 15 : opts.turnDurationSec ?? 30;

  return {
    matchId: `match_${seed.toString(36)}`,
    mode,
    aiDifficulty,
    gridSize: clampedGrid,
    seed,
    phase: 'ACTIVE',
    turnNumber: 1,
    activePlayer: playerOrder[0],
    playerOrder,
    playerNames,
    powerUpMode,
    turnTimer: turnDuration,
    turnDuration,
    lines,
    homes,
    scores: createSeatMap(() => ({ homes: 0, premiumHomes: 0, totalPoints: 0 })),
    loadouts: createSeatMap((seat) => buildSeatLoadout(seat)),
    powerUpUsedThisTurn: false,
    streaks: createSeatMap(() => ({ count: 0, misses: 0, fireActive: false, lastClaimTurn: null })),
    winner: null,
    lastEdgeId: null,
    lastClaimedHomeIds: [],
    stats: {
      doubleCrosses: 0,
      chainsForced: 0,
      movesCount: 0,
      rejections: 0,
    },
    modifier: opts.modifier,
    noExtraTurnModifier: Boolean(opts.noExtraTurn),
    gauntletId: opts.gauntletId,
    suddenDeathTriggered: false,
    presence: createSeatMap(() => ({ connected: true, graceRemaining: 60 })),
    p1TurnTimingsMs: [],
    lastTurnStartedAt: Date.now(),
  };
}

export function createSuddenDeathState(previous: GameRoomState): GameRoomState {
  const gs: GridSize = 3;
  const lines: Record<string, PlayerId | null> = {};
  for (let r = 0; r <= gs; r++) {
    for (let c = 0; c < gs; c++) {
      lines[`H:${r}:${c}`] = 'P1';
    }
  }
  for (let r = 0; r < gs; r++) {
    for (let c = 0; c <= gs; c++) {
      lines[`V:${r}:${c}`] = 'P2';
    }
  }
  // 3 single-line tiebreak homes per Increment 3.5
  lines['H:0:0'] = null;
  lines['V:1:2'] = null;
  lines['H:3:2'] = null;

  const homes: Record<string, HomeCell> = {};
  for (let r = 0; r < gs; r++) {
    for (let c = 0; c < gs; c++) {
      const id = `${r},${c}`;
      const isOpen = id === '0,0' || id === '1,1' || id === '2,2';
      homes[id] = {
        id,
        row: r,
        col: c,
        ownerId: isOpen ? null : (r + c) % 2 === 0 ? 'P1' : 'P2',
        value: id === '1,1' ? 3 : 2,
        isPremium: id === '1,1',
        shieldedBy: null,
        shieldedUntilTurn: null,
      };
    }
  }

  return {
    ...previous,
    gridSize: gs,
    phase: 'SUDDEN_DEATH',
    turnNumber: previous.turnNumber + 1,
    turnDuration: 60,
    turnTimer: 60,
    activePlayer: getNextPlayer(previous),
    lines,
    homes,
    powerUpUsedThisTurn: false,
    lastEdgeId: null,
    lastClaimedHomeIds: [],
    suddenDeathTriggered: true,
    loadouts: createSeatMap(() => [] as PowerUpType[]),
    lastTurnStartedAt: Date.now(),
  };
}

/**
 * Deterministic Sudden Death timeout tiebreaker (Increment 3.5):
 * highest total homes -> highest score -> first mover in Sudden Death
 */
export function resolveSuddenDeathTimeout(state: GameRoomState): GameRoomState {
  const next = cloneState(state);
  next.phase = 'ENDED';
  next.tiebreaker = 'SUDDEN_DEATH_TIMEOUT';
  const order = next.playerOrder ?? (['P1', 'P2'] as PlayerId[]);
  const sorted = [...order].sort((a, b) => {
    const hDiff = next.scores[b].homes - next.scores[a].homes;
    if (hDiff !== 0) return hDiff;
    const pDiff = next.scores[b].totalPoints - next.scores[a].totalPoints;
    if (pDiff !== 0) return pDiff;
    return a === next.activePlayer ? -1 : b === next.activePlayer ? 1 : 0;
  });
  next.winner = sorted[0] ?? 'P1';
  return next;
}

export function detectChains(state: GameRoomState): ChainInfo[] {
  const unclaimed = Object.values(state.homes).filter((h) => h.ownerId === null);
  const candidateSet = new Set<string>();
  const capturableSet = new Set<string>();

  for (const h of unclaimed) {
    const walls = countPlacedEdgesForHome(state, h.id);
    if (walls >= 2) {
      candidateSet.add(h.id);
      if (walls === 3) capturableSet.add(h.id);
    }
  }

  const visited = new Set<string>();
  const chains: ChainInfo[] = [];
  let idCounter = 1;

  for (const startId of candidateSet) {
    if (visited.has(startId)) continue;
    const queue = [startId];
    visited.add(startId);
    const component: string[] = [];
    let hasCapturable = false;

    while (queue.length > 0) {
      const curr = queue.shift()!;
      component.push(curr);
      if (capturableSet.has(curr)) hasCapturable = true;
      const h = state.homes[curr];
      const neighbors: Array<{ r: number; c: number; edge: string }> = [
        { r: h.row - 1, c: h.col, edge: `H:${h.row}:${h.col}` },
        { r: h.row + 1, c: h.col, edge: `H:${h.row + 1}:${h.col}` },
        { r: h.row, c: h.col - 1, edge: `V:${h.row}:${h.col}` },
        { r: h.row, c: h.col + 1, edge: `V:${h.row}:${h.col + 1}` },
      ];
      for (const n of neighbors) {
        if (state.lines[n.edge] !== null) continue;
        const nid = `${n.r},${n.c}`;
        if (candidateSet.has(nid) && !visited.has(nid)) {
          visited.add(nid);
          queue.push(nid);
        }
      }
    }

    if (component.length >= 2 || hasCapturable) {
      chains.push({
        id: idCounter++,
        homeIds: component,
        length: component.length,
        isCapturableNow: hasCapturable,
      });
    }
  }

  return chains.sort((a, b) => b.length - a.length);
}

/**
 * Public read-only chain analysis API (Increment 1.1)
 */
export function analyzePosition(state: GameRoomState): {
  chains: ChainInfo[];
  longChainCount: number;
  parity: 'ODD_FIRST_MOVER' | 'EVEN_SECOND_MOVER';
  suggestedOpens: string[];
} {
  const chains = detectChains(state);
  const longChainCount = chains.filter((c) => c.length >= 3).length;
  const safeEdges = getLegalEdges(state).filter((eid) =>
    getAdjacentHomeIds(eid, state.gridSize).every((hid) => {
      const h = state.homes[hid];
      return !h || h.ownerId !== null || countPlacedEdgesForHome(state, hid) < 2;
    })
  );
  return {
    chains,
    longChainCount,
    parity: longChainCount % 2 === 1 ? 'ODD_FIRST_MOVER' : 'EVEN_SECOND_MOVER',
    suggestedOpens: safeEdges.slice(0, 3),
  };
}

export interface MoveResult {
  ok: boolean;
  state: GameRoomState;
  reason?: string;
  errorCode?: ErrorCode;
  claimedHomeIds: string[];
  grantedExtraTurn: boolean;
  events: ProtocolLogEntry[];
}

function expireShields(state: GameRoomState) {
  for (const h of Object.values(state.homes)) {
    if (h.shieldedUntilTurn !== null && state.turnNumber > h.shieldedUntilTurn) {
      h.shieldedBy = null;
      h.shieldedUntilTurn = null;
    }
  }
}

function isBoardFull(state: GameRoomState): boolean {
  return Object.values(state.homes).every((h) => h.ownerId !== null);
}

export function applyDrawLine(
  current: GameRoomState,
  player: PlayerId,
  edgeId: string,
  viaHammer = false,
  suddenDeathEnabled = true
): MoveResult {
  const events: ProtocolLogEntry[] = [
    createLogEntry(
      'C->S',
      viaHammer ? 'USE_POWERUP' : 'DRAW_LINE',
      viaHammer ? `Hammer edge ${edgeId}` : `Draw edge ${edgeId}`,
      viaHammer ? { powerUpType: 'HAMMER', targetEdgeId: edgeId } : { edgeId }
    ),
  ];

  // Check 1: Phase & Turn check
  if (current.phase === 'ENDED') {
    const s = cloneState(current);
    s.stats.rejections += 1;
    events.push(createLogEntry('S->C', 'MOVE_REJECTED', 'Match already ended', { edgeId }, 'ERR_MOVE_MATCH_ENDED'));
    return { ok: false, state: s, reason: 'Match has already ended.', errorCode: 'ERR_MOVE_MATCH_ENDED', claimedHomeIds: [], grantedExtraTurn: false, events };
  }
  if (current.activePlayer !== player) {
    const s = cloneState(current);
    s.stats.rejections += 1;
    events.push(createLogEntry('S->C', 'MOVE_REJECTED', `Not ${player}'s turn`, { edgeId }, 'ERR_MOVE_NOT_YOUR_TURN'));
    return { ok: false, state: s, reason: 'Not your turn.', errorCode: 'ERR_MOVE_NOT_YOUR_TURN', claimedHomeIds: [], grantedExtraTurn: false, events };
  }

  // Check 2: Line legality
  const legality = isEdgeAllowed(current, edgeId, player);
  if (!legality.ok) {
    const s = cloneState(current);
    s.stats.rejections += 1;
    events.push(createLogEntry('S->C', 'MOVE_REJECTED', legality.reason ?? 'Illegal move', { edgeId }, legality.errorCode));
    return { ok: false, state: s, reason: legality.reason, errorCode: legality.errorCode, claimedHomeIds: [], grantedExtraTurn: false, events };
  }

  // Check 3, 4, 5 for Hammer power-up
  if (viaHammer) {
    if (current.phase !== 'ACTIVE') {
      const s = cloneState(current);
      s.stats.rejections += 1;
      events.push(createLogEntry('S->C', 'MOVE_REJECTED', 'Hammer invalid in Sudden Death', { edgeId }, 'ERR_POWERUP_PHASE_INVALID'));
      return { ok: false, state: s, reason: 'Power-ups disabled during Sudden Death.', errorCode: 'ERR_POWERUP_PHASE_INVALID', claimedHomeIds: [], grantedExtraTurn: false, events };
    }
    if (!current.loadouts[player].includes('HAMMER')) {
      const s = cloneState(current);
      s.stats.rejections += 1;
      events.push(createLogEntry('S->C', 'MOVE_REJECTED', 'Hammer not owned', { edgeId }, 'ERR_POWERUP_NOT_OWNED'));
      return { ok: false, state: s, reason: 'Hammer not in active loadout.', errorCode: 'ERR_POWERUP_NOT_OWNED', claimedHomeIds: [], grantedExtraTurn: false, events };
    }
    if (current.powerUpUsedThisTurn) {
      const s = cloneState(current);
      s.stats.rejections += 1;
      events.push(createLogEntry('S->C', 'MOVE_REJECTED', 'One power-up per turn', { edgeId }, 'ERR_POWERUP_ALREADY_USED_TURN'));
      return { ok: false, state: s, reason: 'Only one power-up may be used per turn.', errorCode: 'ERR_POWERUP_ALREADY_USED_TURN', claimedHomeIds: [], grantedExtraTurn: false, events };
    }
  }

  const chainsBefore = detectChains(current);
  const next = cloneState(current);
  next.lines[edgeId] = player;
  next.lastEdgeId = edgeId;
  next.stats.movesCount += 1;

  if (player === 'P1' && current.lastTurnStartedAt > 0) {
    const dt = Date.now() - current.lastTurnStartedAt;
    if (dt >= 0 && dt < 65000) {
      next.p1TurnTimingsMs.push(dt);
    }
  }

  if (viaHammer) {
    const idx = next.loadouts[player].indexOf('HAMMER');
    if (idx >= 0) next.loadouts[player].splice(idx, 1);
    next.powerUpUsedThisTurn = true;
  }

  const adjIds = getAdjacentHomeIds(edgeId, next.gridSize);
  const claimedHomeIds: string[] = [];

  for (const hid of adjIds) {
    const home = next.homes[hid];
    if (home.ownerId !== null) continue;
    if (countPlacedEdgesForHome(next, hid) === 4) {
      home.ownerId = player;
      home.shieldedBy = null;
      home.shieldedUntilTurn = null;
      claimedHomeIds.push(hid);
    }
  }

  next.lastClaimedHomeIds = claimedHomeIds;
  next.scores = recomputeScores(next.homes);

  if (claimedHomeIds.length === 2) next.stats.doubleCrosses += 1;
  const chainsAfter = detectChains(next);
  if (claimedHomeIds.length === 0 && chainsAfter.some((c) => c.isCapturableNow && c.length >= 2)) {
    const wasCapturable = chainsBefore.some((c) => c.isCapturableNow && c.length >= 2);
    if (!wasCapturable) next.stats.chainsForced += 1;
  }

  // Home Streak Fire (Increment 2.6)
  const streak = next.streaks[player];
  if (claimedHomeIds.length > 0) {
    streak.count += 1;
    streak.misses = 0;
    streak.lastClaimTurn = next.turnNumber;
    if (streak.count >= 3) streak.fireActive = true;
  } else {
    streak.misses += 1;
    if (streak.misses >= 3) {
      streak.count = 0;
      streak.fireActive = false;
    }
  }

  if (viaHammer) {
    events.push(
      createLogEntry('S->C', 'POWERUP_ACTIVATED', `${player} used Hammer (no extra turn)`, {
        playerId: player,
        powerUpType: 'HAMMER',
        edgeId,
        claimedHomeIds,
      })
    );
  } else {
    events.push(
      createLogEntry(
        'S->C',
        'MOVE_ACCEPTED',
        claimedHomeIds.length > 0 ? `${player} claimed ${claimedHomeIds.join(', ')}` : `${player} placed ${edgeId}`,
        { edgeId, resultingHomeClaim: claimedHomeIds.length > 0 ? claimedHomeIds : null }
      )
    );
  }

  // Sudden Death immediate win check
  if (next.phase === 'SUDDEN_DEATH' && claimedHomeIds.length > 0) {
    next.phase = 'ENDED';
    next.winner = player;
    next.tiebreaker = 'SUDDEN_DEATH';
    events.push(
      createLogEntry('S->C', 'MATCH_ENDED', `${player} won Sudden Death!`, {
        winner: player,
        tiebreaker: 'SUDDEN_DEATH',
        finalScores: next.scores,
      })
    );
    return { ok: true, state: next, claimedHomeIds, grantedExtraTurn: false, events };
  }

  if (isBoardFull(next)) {
    const { winner, tied } = getLeader(next);
    if (tied.length > 1 && !next.suddenDeathTriggered && suddenDeathEnabled) {
      const sd = createSuddenDeathState(next);
      events.push(createLogEntry('S->C', 'SUDDEN_DEATH_START', 'Tied leaders! 60s Lightning Round started', { duration: 60, tied }));
      return { ok: true, state: sd, claimedHomeIds, grantedExtraTurn: false, events };
    }
    next.phase = 'ENDED';
    next.winner = winner;
    const summary = (next.playerOrder ?? ['P1', 'P2']).map((pid) => `${next.playerNames?.[pid] ?? pid}: ${next.scores[pid].totalPoints}`).join(' · ');
    events.push(
      createLogEntry('S->C', 'MATCH_ENDED', `${next.playerNames?.[next.winner] ?? next.winner} wins (${summary})`, {
        winner: next.winner,
        finalScores: next.scores,
      })
    );
    return { ok: true, state: next, claimedHomeIds, grantedExtraTurn: false, events };
  }

  // Anti-exploit Check 5: Hammer NEVER grants an extra turn; NO_EXTRA_TURN modifier also disables extra turns
  const grantedExtraTurn = !viaHammer && !next.noExtraTurnModifier && claimedHomeIds.length > 0;
  next.lastTurnStartedAt = Date.now();
  if (!grantedExtraTurn) {
    next.activePlayer = getNextPlayer(next, player);
    next.turnNumber += 1;
    next.powerUpUsedThisTurn = false;
    expireShields(next);
    next.turnTimer = next.turnDuration;
    events.push(
      createLogEntry('S->C', 'TURN_CHANGED', `Turn ${next.turnNumber} · ${next.activePlayer}`, {
        playerId: next.activePlayer,
        turnTimer: next.turnTimer,
      })
    );
  } else {
    next.turnTimer = next.turnDuration;
    events.push(createLogEntry('S->C', 'STATE_PATCH', `${player} earns extra turn`, { activePlayer: player, claimedHomeIds }));
  }

  return { ok: true, state: next, claimedHomeIds, grantedExtraTurn, events };
}

// 5-check validation pipeline for Shield, Bomb, Swap (Increment 3.3)
function validatePowerUpCommon(current: GameRoomState, player: PlayerId, type: PowerUpType): { ok: boolean; reason?: string; errorCode?: ErrorCode } {
  if (current.activePlayer !== player) {
    return { ok: false, reason: 'Not your turn.', errorCode: 'ERR_MOVE_NOT_YOUR_TURN' };
  }
  if (!current.loadouts[player].includes(type)) {
    return { ok: false, reason: `${type} not in active loadout.`, errorCode: 'ERR_POWERUP_NOT_OWNED' };
  }
  if (current.phase !== 'ACTIVE') {
    return { ok: false, reason: `${type} cannot be used during ${current.phase}.`, errorCode: 'ERR_POWERUP_PHASE_INVALID' };
  }
  if (current.powerUpUsedThisTurn) {
    return { ok: false, reason: 'Only one power-up allowed per turn.', errorCode: 'ERR_POWERUP_ALREADY_USED_TURN' };
  }
  return { ok: true };
}

export function applyShield(current: GameRoomState, player: PlayerId, homeId: string): MoveResult {
  const events: ProtocolLogEntry[] = [
    createLogEntry('C->S', 'USE_POWERUP', `Shield home ${homeId}`, { powerUpType: 'SHIELD', targetHomeId: homeId }),
  ];
  const check = validatePowerUpCommon(current, player, 'SHIELD');
  if (!check.ok) {
    events.push(createLogEntry('S->C', 'MOVE_REJECTED', check.reason ?? 'Rejected', { powerUpType: 'SHIELD' }, check.errorCode));
    return { ok: false, state: current, reason: check.reason, errorCode: check.errorCode, claimedHomeIds: [], grantedExtraTurn: false, events };
  }
  const home = current.homes[homeId];
  if (!home || !home.isPremium || home.ownerId !== null) {
    events.push(createLogEntry('S->C', 'MOVE_REJECTED', 'Shield requires unclaimed premium home', { targetHomeId: homeId }, 'ERR_POWERUP_TARGET_INVALID'));
    return { ok: false, state: current, reason: 'Select an unclaimed premium home (2×, 3×, or 5×).', errorCode: 'ERR_POWERUP_TARGET_INVALID', claimedHomeIds: [], grantedExtraTurn: false, events };
  }

  const next = cloneState(current);
  const idx = next.loadouts[player].indexOf('SHIELD');
  next.loadouts[player].splice(idx, 1);
  next.powerUpUsedThisTurn = true;
  next.homes[homeId].shieldedBy = player;
  next.homes[homeId].shieldedUntilTurn = next.turnNumber + 3;

  events.push(
    createLogEntry('S->C', 'POWERUP_ACTIVATED', `${player} shielded ${homeId} until turn ${next.turnNumber + 3}`, {
      playerId: player,
      powerUpType: 'SHIELD',
      targetHomeId: homeId,
      shieldedUntilTurn: next.turnNumber + 3,
    })
  );
  return { ok: true, state: next, claimedHomeIds: [], grantedExtraTurn: true, events };
}

export function applyBomb(current: GameRoomState, player: PlayerId, edgeId: string): MoveResult {
  const events: ProtocolLogEntry[] = [
    createLogEntry('C->S', 'USE_POWERUP', `Bomb edge ${edgeId}`, { powerUpType: 'BOMB', targetEdgeId: edgeId }),
  ];
  const check = validatePowerUpCommon(current, player, 'BOMB');
  if (!check.ok) {
    events.push(createLogEntry('S->C', 'MOVE_REJECTED', check.reason ?? 'Rejected', { powerUpType: 'BOMB' }, check.errorCode));
    return { ok: false, state: current, reason: check.reason, errorCode: check.errorCode, claimedHomeIds: [], grantedExtraTurn: false, events };
  }
  const removable = getRemovableBombEdges(current);
  if (!removable.includes(edgeId)) {
    events.push(createLogEntry('S->C', 'MOVE_REJECTED', 'Edge borders a claimed home or is empty', { targetEdgeId: edgeId }, 'ERR_POWERUP_TARGET_INVALID'));
    return { ok: false, state: current, reason: 'Select a placed line between unclaimed homes.', errorCode: 'ERR_POWERUP_TARGET_INVALID', claimedHomeIds: [], grantedExtraTurn: false, events };
  }

  const next = cloneState(current);
  const idx = next.loadouts[player].indexOf('BOMB');
  next.loadouts[player].splice(idx, 1);
  next.powerUpUsedThisTurn = true;
  next.lines[edgeId] = null;
  next.lastEdgeId = null;

  events.push(
    createLogEntry('S->C', 'POWERUP_ACTIVATED', `${player} bombed ${edgeId}`, {
      playerId: player,
      powerUpType: 'BOMB',
      removedEdgeId: edgeId,
    })
  );
  return { ok: true, state: next, claimedHomeIds: [], grantedExtraTurn: true, events };
}

export function applySwap(current: GameRoomState, player: PlayerId, ownHomeId: string, oppHomeId: string): MoveResult {
  const events: ProtocolLogEntry[] = [
    createLogEntry('C->S', 'USE_POWERUP', `Swap ${ownHomeId} ↔ ${oppHomeId}`, { powerUpType: 'SWAP', ownHomeId, oppHomeId }),
  ];
  const check = validatePowerUpCommon(current, player, 'SWAP');
  if (!check.ok) {
    events.push(createLogEntry('S->C', 'MOVE_REJECTED', check.reason ?? 'Rejected', { powerUpType: 'SWAP' }, check.errorCode));
    return { ok: false, state: current, reason: check.reason, errorCode: check.errorCode, claimedHomeIds: [], grantedExtraTurn: false, events };
  }
  const own = current.homes[ownHomeId];
  const opp = current.homes[oppHomeId];
  if (!own || !opp || own.ownerId !== player || opp.ownerId === null || opp.ownerId === player) {
    events.push(createLogEntry('S->C', 'MOVE_REJECTED', 'Pick one own home and one opponent home', { ownHomeId, oppHomeId }, 'ERR_POWERUP_TARGET_INVALID'));
    return { ok: false, state: current, reason: 'Pick one of your claimed homes and one opponent home.', errorCode: 'ERR_POWERUP_TARGET_INVALID', claimedHomeIds: [], grantedExtraTurn: false, events };
  }
  // Strict v3 §3.3 beneficial swap check: value(ownHome) < value(opponentHome)
  if (own.value >= opp.value) {
    events.push(createLogEntry('S->C', 'MOVE_REJECTED', 'Swap requires own value < opponent value', { ownHomeId, oppHomeId }, 'ERR_POWERUP_TARGET_INVALID'));
    return { ok: false, state: current, reason: `Your home (${own.value}×) must be lower value than opponent's (${opp.value}×).`, errorCode: 'ERR_POWERUP_TARGET_INVALID', claimedHomeIds: [], grantedExtraTurn: false, events };
  }

  const next = cloneState(current);
  const oppOwner = opp.ownerId;
  const idx = next.loadouts[player].indexOf('SWAP');
  next.loadouts[player].splice(idx, 1);
  next.powerUpUsedThisTurn = true;
  next.homes[ownHomeId].ownerId = oppOwner;
  next.homes[oppHomeId].ownerId = player;
  next.scores = recomputeScores(next.homes);

  events.push(
    createLogEntry('S->C', 'POWERUP_ACTIVATED', `${player} swapped ${ownHomeId} (${own.value}×) → ${oppHomeId} (${opp.value}×)`, {
      playerId: player,
      powerUpType: 'SWAP',
      ownHomeId,
      oppHomeId,
    })
  );
  return { ok: true, state: next, claimedHomeIds: [], grantedExtraTurn: true, events };
}

/**
 * Deterministic Replay Verifier (Increments 1.1, 1.8, 2.4, 4.6)
 */
export function replayMatchRecord(record: MatchRecord): { ok: boolean; matchesRecorded: boolean; finalP1: number; finalP2: number; winner: PlayerId | null; replayedEvents: number } {
  const powerUpMode =
    record.p1InitialLoadout.length === 0 && record.p2InitialLoadout.length === 0
      ? 'NONE'
      : record.p1InitialLoadout.length <= 2 && record.p2InitialLoadout.length <= 2
      ? 'CLASSIC_2'
      : 'ALL_4';
  let s = createMatch({
    gridSize: record.gridSize,
    mode: record.mode,
    aiDifficulty: record.aiDifficulty,
    p1Loadout: record.p1InitialLoadout,
    p2Loadout: record.p2InitialLoadout,
    powerUpMode,
    premiumRatio: record.premiumRatio,
    allPremium2x: record.allPremium2x,
    seed: record.seed,
  });

  let count = 0;
  for (const ev of record.events) {
    if (s.phase === 'ENDED') break;
    let res: MoveResult | null = null;
    if (ev.type === 'USE_POWERUP' && ev.powerUpType === 'SHIELD' && ev.homeId) {
      res = applyShield(s, ev.player, ev.homeId);
    } else if (ev.type === 'USE_POWERUP' && ev.powerUpType === 'BOMB' && ev.edgeId) {
      res = applyBomb(s, ev.player, ev.edgeId);
    } else if (ev.type === 'USE_POWERUP' && ev.powerUpType === 'SWAP' && ev.ownHomeId && ev.oppHomeId) {
      res = applySwap(s, ev.player, ev.ownHomeId, ev.oppHomeId);
    } else if (ev.edgeId) {
      res = applyDrawLine(s, ev.player, ev.edgeId, ev.powerUpType === 'HAMMER');
    }
    if (res?.ok) {
      s = res.state;
      count++;
    }
  }

  const matchesRecorded =
    s.scores.P1.totalPoints === record.p1Score &&
    s.scores.P2.totalPoints === record.p2Score &&
    s.winner === record.winner;

  return {
    ok: true,
    matchesRecorded,
    finalP1: s.scores.P1.totalPoints,
    finalP2: s.scores.P2.totalPoints,
    winner: s.winner,
    replayedEvents: count,
  };
}
