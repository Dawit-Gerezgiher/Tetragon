import {
  applyDrawLine,
  countPlacedEdgesForHome,
  detectChains,
  getAdjacentHomeIds,
  getLegalEdges,
} from './engine.ts';
import type { GameRoomState, PlayerId } from './types.ts';

function evaluateState(state: GameRoomState, maximizingFor: PlayerId): number {
  const opponents = state.playerOrder.filter((p) => p !== maximizingFor);
  const maxOppScore = opponents.reduce((best, p) => Math.max(best, state.scores[p]?.totalPoints ?? 0), 0);
  const scoreDiff = (state.scores[maximizingFor]?.totalPoints ?? 0) - maxOppScore;

  // Immediate capturable value vs sacrificed 3-wall boxes
  let hangingPenalty = 0;
  let immediateBonus = 0;
  for (const h of Object.values(state.homes)) {
    if (h.ownerId !== null) continue;
    const walls = countPlacedEdgesForHome(state, h.id);
    if (walls === 3) {
      if (state.activePlayer === maximizingFor) {
        immediateBonus += h.value * 0.9;
      } else {
        hangingPenalty += h.value * 1.15;
      }
    }
  }

  // Chain parity heuristic inspired by Sprague-Grundy / Nimstring (PDF §4.3)
  const chains = detectChains(state);
  const longChains = chains.filter((c) => c.length >= 3).length;
  const parityBonus = state.activePlayer === maximizingFor ? (longChains % 2 === 1 ? 0.65 : -0.35) : 0;

  return scoreDiff * 3.0 + immediateBonus - hangingPenalty + parityBonus;
}

function alphaBeta(
  state: GameRoomState,
  depth: number,
  alpha: number,
  beta: number,
  maximizingFor: PlayerId,
  budget: { left: number; deadlineMs: number },
  extLeft: number
): number {
  if (depth <= 0 || state.phase === 'ENDED' || budget.left <= 0 || Date.now() >= budget.deadlineMs) {
    return evaluateState(state, maximizingFor);
  }
  budget.left--;

  const legal = getLegalEdges(state, state.activePlayer);
  if (legal.length === 0) return evaluateState(state, maximizingFor);

  // Move ordering: prioritize capturing high-value homes, then safe edges
  const scoredMoves = legal.map((edgeId) => {
    const adj = getAdjacentHomeIds(edgeId, state.gridSize);
    let priority = 0;
    for (const hid of adj) {
      const h = state.homes[hid];
      if (!h || h.ownerId !== null) continue;
      const w = countPlacedEdgesForHome(state, hid);
      if (w === 3) priority += 10 + h.value;
      else if (w === 2) priority -= 8 + h.value;
    }
    return { edgeId, priority };
  });
  scoredMoves.sort((a, b) => b.priority - a.priority);
  const candidates = scoredMoves.slice(0, depth >= 3 ? 10 : 14);

  const isMax = state.activePlayer === maximizingFor;
  if (isMax) {
    let best = -Infinity;
    for (const { edgeId } of candidates) {
      if (budget.left <= 0 || Date.now() >= budget.deadlineMs) break;
      const res = applyDrawLine(state, state.activePlayer, edgeId, false);
      if (!res.ok) continue;
      const extend = res.grantedExtraTurn && extLeft > 0;
      const val = alphaBeta(
        res.state,
        extend ? depth : depth - 1,
        alpha,
        beta,
        maximizingFor,
        budget,
        extend ? extLeft - 1 : extLeft
      );
      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha) break;
    }
    return best === -Infinity ? evaluateState(state, maximizingFor) : best;
  } else {
    let best = Infinity;
    for (const { edgeId } of candidates) {
      if (budget.left <= 0 || Date.now() >= budget.deadlineMs) break;
      const res = applyDrawLine(state, state.activePlayer, edgeId, false);
      if (!res.ok) continue;
      const extend = res.grantedExtraTurn && extLeft > 0;
      const val = alphaBeta(
        res.state,
        extend ? depth : depth - 1,
        alpha,
        beta,
        maximizingFor,
        budget,
        extend ? extLeft - 1 : extLeft
      );
      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha) break;
    }
    return best === Infinity ? evaluateState(state, maximizingFor) : best;
  }
}

export interface AiDecision {
  kind: 'DRAW_LINE' | 'SHIELD' | 'BOMB' | 'SWAP';
  edgeId?: string;
  homeId?: string;
  ownHomeId?: string;
  oppHomeId?: string;
}

/**
 * Selects the AI's move according to difficulty tier (PDF §4.3 & Table 12):
 * - ROOKIE (~30% target): 2-ply lookahead with occasional suboptimal picks
 * - PRO (~55% target): chain-aware Alpha-Beta evaluation
 * - MASTER (~80% target): deeper Alpha-Beta + Nimstring chain-parity & premium weighting
 */
export function chooseAiMove(state: GameRoomState, player: PlayerId = 'P2'): AiDecision | null {
  const legal = getLegalEdges(state, player);
  if (legal.length === 0) return null;

  const tier = state.aiDifficulty;

  // Opportunity check for strategic power-up (Pro & Master)
  if (state.phase === 'ACTIVE' && !state.powerUpUsedThisTurn && tier !== 'ROOKIE') {
    const loadout = state.loadouts[player] ?? [];
    if (loadout.includes('SWAP')) {
      const mine = Object.values(state.homes)
        .filter((h) => h.ownerId === player)
        .sort((a, b) => a.value - b.value);
      const theirs = Object.values(state.homes)
        .filter((h) => h.ownerId !== null && h.ownerId !== player)
        .sort((a, b) => b.value - a.value);
      if (mine.length > 0 && theirs.length > 0 && theirs[0].value - mine[0].value >= 2) {
        return { kind: 'SWAP', ownHomeId: mine[0].id, oppHomeId: theirs[0].id };
      }
    }
    if (loadout.includes('SHIELD')) {
      const threat = Object.values(state.homes)
        .filter((h) => h.ownerId === null && h.isPremium && h.shieldedBy === null && countPlacedEdgesForHome(state, h.id) === 2)
        .sort((a, b) => b.value - a.value);
      if (threat.length > 0 && threat[0].value >= 3) {
        return { kind: 'SHIELD', homeId: threat[0].id };
      }
    }
  }

  // Categorize moves cleanly
  const capturing: Array<{ edgeId: string; gain: number }> = [];
  const safe: string[] = [];
  const sacrifice: Array<{ edgeId: string; risk: number }> = [];

  for (const eid of legal) {
    const adj = getAdjacentHomeIds(eid, state.gridSize);
    let gain = 0;
    let risk = 0;
    for (const hid of adj) {
      const h = state.homes[hid];
      if (!h || h.ownerId !== null) continue;
      const w = countPlacedEdgesForHome(state, hid);
      if (w === 3) gain += h.value;
      else if (w === 2) risk += h.value;
    }
    if (gain > 0) capturing.push({ edgeId: eid, gain });
    else if (risk === 0) safe.push(eid);
    else sacrifice.push({ edgeId: eid, risk });
  }

  // Rookie: occasional intentional suboptimal move
  if (tier === 'ROOKIE') {
    if (capturing.length > 0 && Math.random() > 0.25) {
      capturing.sort((a, b) => b.gain - a.gain);
      return { kind: 'DRAW_LINE', edgeId: capturing[0].edgeId };
    }
    if (safe.length > 0 && Math.random() > 0.35) {
      return { kind: 'DRAW_LINE', edgeId: safe[Math.floor(Math.random() * safe.length)] };
    }
    return { kind: 'DRAW_LINE', edgeId: legal[Math.floor(Math.random() * legal.length)] };
  }

  // Instant capture in Sudden Death
  if (state.phase === 'SUDDEN_DEATH' && capturing.length > 0) {
    return { kind: 'DRAW_LINE', edgeId: capturing[0].edgeId };
  }

  // Fast tactical path for large boards (9×9 through 20×20) to keep moves snappy
  if (state.gridSize >= 9 && legal.length > 45) {
    if (capturing.length > 0) {
      capturing.sort((a, b) => b.gain - a.gain);
      return { kind: 'DRAW_LINE', edgeId: capturing[0].edgeId };
    }
    if (safe.length > 0) {
      return { kind: 'DRAW_LINE', edgeId: safe[Math.floor(Math.random() * safe.length)] };
    }
    sacrifice.sort((a, b) => a.risk - b.risk);
    return { kind: 'DRAW_LINE', edgeId: sacrifice[0]?.edgeId ?? legal[0] };
  }

  // Master & Pro: Alpha-Beta search over best candidates (hard time + node + chain caps)
  const depth = tier === 'MASTER' ? (legal.length <= 16 ? 4 : 3) : 2;
  const budget = {
    left: tier === 'MASTER' ? 280 : 100,
    deadlineMs: Date.now() + (tier === 'MASTER' ? 650 : 300),
  };
  const maxExt = tier === 'MASTER' ? 3 : 2;

  const ordered = [
    ...capturing.sort((a, b) => b.gain - a.gain).map((x) => x.edgeId),
    ...safe.sort(() => Math.random() - 0.5),
    ...sacrifice.sort((a, b) => a.risk - b.risk).map((x) => x.edgeId),
  ].slice(0, tier === 'MASTER' ? 14 : 10);

  let bestEdge = ordered[0];
  let bestScore = -Infinity;

  for (const edgeId of ordered) {
    if (budget.left <= 0 || Date.now() >= budget.deadlineMs) break;
    const res = applyDrawLine(state, player, edgeId, false);
    if (!res.ok) continue;
    const extend = res.grantedExtraTurn && maxExt > 0;
    const score = alphaBeta(
      res.state,
      extend ? depth : depth - 1,
      -Infinity,
      Infinity,
      player,
      budget,
      extend ? maxExt - 1 : maxExt
    );
    const jitter = tier === 'PRO' ? (Math.random() - 0.5) * 0.45 : (Math.random() - 0.5) * 0.08;
    if (score + jitter > bestScore) {
      bestScore = score + jitter;
      bestEdge = edgeId;
    }
  }

  return { kind: 'DRAW_LINE', edgeId: bestEdge };
}
