import type { GauntletStage } from './types.ts';

// Daily (3 escalating boards) & Weekly (5 modifier boards) Gauntlets per v3 Increment 2.7
export const DAILY_GAUNTLET: GauntletStage[] = [
  {
    id: 'daily-1',
    kind: 'DAILY',
    index: 1,
    title: 'Warm-Up Courtyard',
    gridSize: 3,
    premiumRatio: 0.14,
    aiDifficulty: 'ROOKIE',
    modifier: 'Standard rules · 14% premium homes',
    rewardCoins: 50,
    allowPowerUps: true,
  },
  {
    id: 'daily-2',
    kind: 'DAILY',
    index: 2,
    title: 'Gilded Corridor',
    gridSize: 4,
    premiumRatio: 0.20,
    aiDifficulty: 'PRO',
    modifier: 'Escalated 20% premium density · 15s clock',
    rewardCoins: 75,
    allowPowerUps: true,
    shortTimer15s: true,
  },
  {
    id: 'daily-3',
    kind: 'DAILY',
    index: 3,
    title: 'Grand Exchange',
    gridSize: 5,
    premiumRatio: 0.28,
    aiDifficulty: 'MASTER',
    modifier: '28% premium board · completes Daily Gauntlet',
    rewardCoins: 120,
    rewardPowerUp: 'SWAP',
    allowPowerUps: true,
  },
];

export const WEEKLY_GAUNTLET: GauntletStage[] = [
  {
    id: 'weekly-1',
    kind: 'WEEKLY',
    index: 1,
    title: 'Purist Trial',
    gridSize: 4,
    premiumRatio: 0.15,
    aiDifficulty: 'PRO',
    modifier: 'NO_POWERUPS · Pure lines only',
    rewardCoins: 100,
    allowPowerUps: false,
  },
  {
    id: 'weekly-2',
    kind: 'WEEKLY',
    index: 2,
    title: 'Double Estate',
    gridSize: 4,
    premiumRatio: 1.0,
    aiDifficulty: 'PRO',
    modifier: 'ALL_PREMIUM_2X · Every home worth 2×',
    rewardCoins: 140,
    allowPowerUps: true,
    allPremium2x: true,
  },
  {
    id: 'weekly-3',
    kind: 'WEEKLY',
    index: 3,
    title: 'Speed Blitz',
    gridSize: 4,
    premiumRatio: 0.22,
    aiDifficulty: 'PRO',
    modifier: 'SHORT_TIMER_15S · 15-second turn clock',
    rewardCoins: 160,
    allowPowerUps: true,
    shortTimer15s: true,
  },
  {
    id: 'weekly-4',
    kind: 'WEEKLY',
    index: 4,
    title: 'Alternating Iron',
    gridSize: 5,
    premiumRatio: 0.25,
    aiDifficulty: 'MASTER',
    modifier: 'NO_EXTRA_TURN · Turn always passes after claiming',
    rewardCoins: 200,
    allowPowerUps: false,
    noExtraTurn: true,
  },
  {
    id: 'weekly-5',
    kind: 'WEEKLY',
    index: 5,
    title: 'Crown Championship',
    gridSize: 6,
    premiumRatio: 0.30,
    aiDifficulty: 'MASTER',
    modifier: 'Full 36-home arena · unlocks cosmetics & power-up',
    rewardCoins: 280,
    rewardPowerUp: 'HAMMER',
    rewardCosmeticId: 'home_prism',
    allowPowerUps: true,
  },
];

export function getDateSeed(stageId: string): number {
  const day = new Date().toISOString().slice(0, 10);
  const str = `${day}:${stageId}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0) % 1_000_000;
}
