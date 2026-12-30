import crypto from 'crypto';
import type { ServerAccount } from './types.ts';

const GUEST_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_GUEST_SESSIONS = 5000;

interface GuestEntry {
  account: ServerAccount;
  expiresAt: number;
}

const g = globalThis as unknown as {
  __tetragonGuestSessions?: Map<string, GuestEntry>;
};

function getGuestMap(): Map<string, GuestEntry> {
  if (!g.__tetragonGuestSessions) {
    g.__tetragonGuestSessions = new Map<string, GuestEntry>();
  }
  return g.__tetragonGuestSessions;
}

export function isGuestId(id: string | undefined | null): boolean {
  return typeof id === 'string' && id.startsWith('guest_');
}

export function cleanupExpiredGuests(): number {
  const map = getGuestMap();
  const now = Date.now();
  let removed = 0;
  for (const [key, entry] of map.entries()) {
    if (entry.expiresAt <= now) {
      map.delete(key);
      removed += 1;
    }
  }
  return removed;
}

/**
 * Creates an ephemeral in-memory guest profile for free-play live rooms ONLY.
 * Guest sessions are NEVER written to Neon PostgreSQL or Prisma.
 */
export function createGuestSession(rawDisplayName: string): ServerAccount {
  const map = getGuestMap();
  cleanupExpiredGuests();

  if (map.size >= MAX_GUEST_SESSIONS) {
    // Evict oldest session first to keep memory strictly bounded
    const oldestKey = map.keys().next().value;
    if (oldestKey) map.delete(oldestKey);
  }

  const cleanName = rawDisplayName.trim().slice(0, 24) || 'Guest';
  const id = `guest_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();

  const account: ServerAccount = {
    id,
    email: '',
    phone: '',
    displayName: cleanName,
    passwordHash: '',
    role: 'GUEST',
    isGuest: true,
    authProvider: 'GUEST',
    authProviderSubject: null,
    enabled: true,
    assignedBanks: [],
    telegramChatId: null,
    telegramHandle: null,
    telegramLinkCode: '',
    telegramLinkedAt: null,
    telegramOtpHash: null,
    telegramOtpExpiresAt: null,
    telegramOtpAttempts: 0,
    rating: 0, // Bronze starter tier
    rd: 350,
    volatility: 0.06,
    wins: 0,
    losses: 0,
    winStreak: 0,
    bestWinStreak: 0,
    totalHomesClaimed: 0,
    premiumHomesClaimed: 0,
    claimedMilestones: [],
    coinBalance: 0,
    inventory: { HAMMER: 0, SHIELD: 0, SWAP: 0, BOMB: 0 },
    defaultLoadout: [],
    ownedCosmetics: [
      'line_teal',
      'home_standard',
      'emote_classic',
      'frame_plain',
      'title_rookie',
      'theme_blueprint',
      'banner_slate',
    ],
    equippedCosmetics: {
      LINE_SKIN: 'line_teal',
      HOME_EFFECT: 'home_standard',
      EMOTE_PACK: 'emote_classic',
      BADGE_FRAME: 'frame_plain',
      TITLE: 'title_rookie',
      BOARD_THEME: 'theme_blueprint',
      VICTORY_BANNER: 'banner_slate',
    },
    activeClanId: null,
    dailyDonatedCoins: 0,
    availableEtb: 0,
    bonusEtb: 0,
    lockedEtb: 0,
    wageringRequiredEtb: 0,
    wageringDoneEtb: 0,
    roundsSinceLastDeposit: 0,
    depositStrikes: 0,
    depositsFrozen: true,
    dailyDepositLimitEtb: 0,
    dailyLossLimitEtb: 0,
    selfExcludedUntil: null,
    vipTier: 'BRONZE',
    knownPayoutAccounts: [],
    kycStatus: 'NONE',
    kycFullName: '',
    kycVerifiedAt: null,
    sanctionsCleared: false,
    countryCode: null,
    regionCode: null,
    geoVerifiedAt: null,
    geoMatchStatus: 'UNVERIFIED',
    deviceId: null,
    ipHash: null,
    refreshTokenVersion: 0,
    turnTimingsMs: [],
    createdAt: now,
    lastSeenAt: now,
  };

  map.set(id, { account, expiresAt: Date.now() + GUEST_TTL_MS });
  return account;
}

export function getGuestSession(guestId: string): ServerAccount | null {
  if (!isGuestId(guestId)) return null;
  const map = getGuestMap();
  const entry = map.get(guestId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    map.delete(guestId);
    return null;
  }
  entry.account.lastSeenAt = new Date().toISOString();
  // Sliding expiration on active play
  entry.expiresAt = Date.now() + GUEST_TTL_MS;
  return entry.account;
}

export function deleteGuestSession(guestId: string): void {
  if (!isGuestId(guestId)) return;
  getGuestMap().delete(guestId);
}

export function getActiveGuestCount(): number {
  cleanupExpiredGuests();
  return getGuestMap().size;
}
