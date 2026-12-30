import type { AiDifficulty, RankTier } from './types.ts';

// Glicko-2 constants (PDF §7.1–7.3)
const TAU = 0.5;
const SCALE = 173.7178;

export function getRankTier(rating: number): RankTier {
  if (rating >= 2100) return 'Master';
  if (rating >= 1800) return 'Diamond';
  if (rating >= 1500) return 'Gold';
  if (rating >= 1200) return 'Silver';
  return 'Bronze';
}

export function getRankProgress(rating: number): { current: RankTier; next: RankTier | null; pct: number; target: number } {
  if (rating >= 2100) return { current: 'Master', next: null, pct: 100, target: 2100 };
  if (rating >= 1800) return { current: 'Diamond', next: 'Master', pct: ((rating - 1800) / 300) * 100, target: 2100 };
  if (rating >= 1500) return { current: 'Gold', next: 'Diamond', pct: ((rating - 1500) / 300) * 100, target: 1800 };
  if (rating >= 1200) return { current: 'Silver', next: 'Gold', pct: ((rating - 1200) / 300) * 100, target: 1500 };
  return { current: 'Bronze', next: 'Silver', pct: Math.max(0, (rating / 1200) * 100), target: 1200 };
}

export function getOpponentRating(difficulty: AiDifficulty): { rating: number; rd: number } {
  switch (difficulty) {
    case 'ROOKIE':
      return { rating: 1280, rd: 140 };
    case 'PRO':
      return { rating: 1560, rd: 110 };
    case 'MASTER':
      return { rating: 1920, rd: 85 };
  }
}

export function getStreakMultiplier(winStreak: number): number {
  if (winStreak >= 5) return 2.0;
  if (winStreak >= 3) return 1.5;
  return 1.0;
}

/**
 * Single-match Glicko-2 update with the blueprint's loss-aversion shield
 * (losing never deducts rank points) and win-streak + Home Streak Fire multipliers.
 */
export function updateGlicko2(
  rating: number,
  rd: number,
  volatility: number,
  oppRating: number,
  oppRd: number,
  won: boolean,
  winStreakAfter: number,
  streakFireActive: boolean
): { rating: number; rd: number; volatility: number; delta: number } {
  const mu = (rating - 1500) / SCALE;
  const phi = rd / SCALE;
  const muJ = (oppRating - 1500) / SCALE;
  const phiJ = oppRd / SCALE;

  const g = 1 / Math.sqrt(1 + (3 * phiJ * phiJ) / (Math.PI * Math.PI));
  const e = 1 / (1 + Math.exp(-g * (mu - muJ)));
  const score = won ? 1 : 0;

  const v = 1 / (g * g * e * (1 - e));
  const delta = v * g * (score - e);

  // Illinois method to solve for new volatility sigma'
  const a = Math.log(volatility * volatility);
  const f = (x: number) => {
    const ex = Math.exp(x);
    const num = ex * (delta * delta - phi * phi - v - ex);
    const den = 2 * Math.pow(phi * phi + v + ex, 2);
    return num / den - (x - a) / (TAU * TAU);
  };

  let A = a;
  let B: number;
  if (delta * delta > phi * phi + v) {
    B = Math.log(delta * delta - phi * phi - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0 && k < 20) k++;
    B = a - k * TAU;
  }

  let fA = f(A);
  let fB = f(B);
  const eps = 1e-6;
  for (let i = 0; i < 30 && Math.abs(B - A) > eps; i++) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);
    if (fC * fB < 0) {
      A = B;
      fA = fB;
    } else {
      fA = fA / 2;
    }
    B = C;
    fB = fC;
  }

  const newSigma = Math.exp(A / 2);
  const phiStar = Math.sqrt(phi * phi + newSigma * newSigma);
  const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
  const newMu = mu + newPhi * newPhi * g * (score - e);

  const rawDelta = Math.round(newMu * SCALE + 1500 - rating);
  // Loss-aversion protection (PDF §7.3 & §11.1): losing never deducts rank points
  let finalDelta = 0;
  if (won) {
    const streakMult = getStreakMultiplier(winStreakAfter);
    const fireMult = streakFireActive ? 1.5 : 1.0;
    finalDelta = Math.max(12, Math.round(Math.max(8, rawDelta) * streakMult * fireMult));
  }

  return {
    rating: rating + finalDelta,
    rd: Math.max(45, Math.min(350, Math.round(newPhi * SCALE))),
    volatility: Number(newSigma.toFixed(4)),
    delta: finalDelta,
  };
}
