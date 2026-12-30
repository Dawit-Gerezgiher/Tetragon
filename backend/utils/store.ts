import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { getPrisma, isPostgresConfigured } from './prisma.ts';
import {
  loadDatabaseFromPrisma,
  syncDatabaseDiffToPrisma,
  takeSnapshot,
  type SyncSnapshot,
} from './prismaSync.ts';
import type { ServerAccount, ServerAuditEvent, ServerDatabase, ServerLedgerEntry } from './types.ts';

let DATA_DIR = path.resolve(process.cwd(), 'data');
export let PRIVATE_UPLOADS_DIR = path.join(DATA_DIR, 'private_uploads');

// Runtime signing secrets (read from env, random in-memory fallback — never hardcoded!)
const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const AUDIT_SIGNING_KEY = process.env.AUDIT_SIGNING_KEY || crypto.randomBytes(32).toString('hex');

export function ensureDataDirs(): void {
  try {
    fs.mkdirSync(PRIVATE_UPLOADS_DIR, { recursive: true });
    fs.accessSync(PRIVATE_UPLOADS_DIR, fs.constants.W_OK);
  } catch {
    DATA_DIR = path.join(os.tmpdir(), 'tetragon-uploads');
    PRIVATE_UPLOADS_DIR = path.join(DATA_DIR, 'private_uploads');
    fs.mkdirSync(PRIVATE_UPLOADS_DIR, { recursive: true });
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(keyHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export interface SessionPayload {
  sub: string;
  role: 'GUEST' | 'PLAYER' | 'ADMIN' | 'SUPER_ADMIN';
  isGuest?: boolean;
  typ?: 'access' | 'refresh';
  ver?: number;
  iat: number;
  exp: number;
}

export function issueSessionToken(
  account:
    | Pick<ServerAccount, 'id' | 'role' | 'refreshTokenVersion' | 'isGuest'>
    | Pick<ServerAccount, 'id' | 'role' | 'isGuest'>
): string {
  const now = Math.floor(Date.now() / 1000);
  const isGuest = account.role === 'GUEST' || Boolean(account.isGuest);
  const payload: SessionPayload = {
    sub: account.id,
    role: account.role,
    ...(isGuest ? { isGuest: true } : {}),
    typ: 'access',
    ver: 'refreshTokenVersion' in account ? account.refreshTokenVersion : 0,
    iat: now,
    exp: now + (isGuest ? 60 * 60 * 24 : 60 * 60 * 24 * 7), // 24h guests, 7d registered users
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function issueRefreshToken(account: Pick<ServerAccount, 'id' | 'role' | 'refreshTokenVersion'>): string {
  const now = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    sub: account.id,
    role: account.role,
    typ: 'refresh',
    ver: account.refreshTokenVersion ?? 0,
    iat: now,
    exp: now + 60 * 60 * 24 * 30, // 30 days
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string): SessionPayload | null {
  try {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload;
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function signFileAccessToken(storageKey: string, ttlSeconds = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const body = Buffer.from(JSON.stringify({ k: storageKey, exp })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(`file:${body}`).digest('base64url');
  return `${body}.${sig}`;
}

export function verifyFileAccessToken(token: string): string | null {
  try {
    const [body, sig] = token.split('.');
    if (!body || !sig) return null;
    const expected = crypto.createHmac('sha256', SESSION_SECRET).update(`file:${body}`).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { k: string; exp: number };
    if (typeof payload.exp !== 'number' || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload.k;
  } catch {
    return null;
  }
}

export function savePrivateUpload(filename: string, buffer: Buffer): string {
  ensureDataDirs();
  const safeName = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolved = path.resolve(PRIVATE_UPLOADS_DIR, safeName);
  if (!resolved.startsWith(PRIVATE_UPLOADS_DIR + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  fs.writeFileSync(resolved, buffer);
  return safeName;
}

export function resolvePrivateUpload(storageKey: string): string | null {
  const safeName = path.basename(storageKey);
  const resolved = path.resolve(PRIVATE_UPLOADS_DIR, safeName);
  if (!resolved.startsWith(PRIVATE_UPLOADS_DIR + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return resolved;
}

export function signAuditRecord(event: Omit<ServerAuditEvent, 'signature'>): string {
  const canonical = JSON.stringify({
    id: event.id,
    matchId: event.matchId,
    accountId: event.accountId,
    type: event.type,
    payload: event.payload,
    createdAt: event.createdAt,
  });
  return crypto.createHmac('sha256', AUDIT_SIGNING_KEY).update(canonical).digest('hex');
}

export function verifyAuditRecord(event: ServerAuditEvent): boolean {
  const expected = signAuditRecord({
    id: event.id,
    matchId: event.matchId,
    accountId: event.accountId,
    type: event.type,
    payload: event.payload,
    createdAt: event.createdAt,
  });
  const a = Buffer.from(event.signature, 'hex');
  const b = Buffer.from(expected, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function buildDefaultDatabase(): ServerDatabase {
  const now = new Date().toISOString();
  const weekStart = new Date();
  const jan1 = new Date(Date.UTC(weekStart.getUTCFullYear(), 0, 1));
  const weekNum = Math.ceil(((weekStart.getTime() - jan1.getTime()) / 86400000 + jan1.getUTCDay() + 1) / 7);
  const weekKey = `${weekStart.getUTCFullYear()}-W${String(weekNum).padStart(2, '0')}`;

  return {
    version: 1,
    superAdminClaimed: false,
    accounts: [],
    receipts: [],
    withdrawals: [],
    ledger: [],
    telegramNotifications: [],
    matches: [],
    clans: [
      {
        id: 'clan_meridian',
        name: 'Meridian Tactics',
        tag: 'MRD',
        description: 'Open competitive clan focused on double-cross tactics.',
        ownerId: 'system',
        maxMembers: 50,
        members: [],
        weeklyHomes: 0,
        coinPool: 0,
        weekKey,
        createdAt: now,
      },
    ],
    auditEvents: [],
    matchEscrows: [],
    platformFeeBalanceEtb: 0,
    platformFeePercent: (() => {
      const n = Number(process.env.MATCH_PLATFORM_FEE_PERCENT);
      return Number.isFinite(n) && n >= 0 && n <= 30 ? Math.round(n * 100) / 100 : 10;
    })(),
    // All jurisdictions default to realMoneyEnabled=false until Super Admin explicitly approves legal sign-off!
    jurisdictions: [
      { countryCode: 'ET', regionCode: 'ALL', label: 'Ethiopia', legalSignOff: false, legalDocRef: null, realMoneyEnabled: false, maxEntryEtb: 5000, requiresKyc: true, retentionYears: 7, updatedBy: null, updatedAt: now },
      { countryCode: 'KE', regionCode: 'ALL', label: 'Kenya', legalSignOff: false, legalDocRef: null, realMoneyEnabled: false, maxEntryEtb: 5000, requiresKyc: true, retentionYears: 7, updatedBy: null, updatedAt: now },
      { countryCode: 'ZA', regionCode: 'ALL', label: 'South Africa', legalSignOff: false, legalDocRef: null, realMoneyEnabled: false, maxEntryEtb: 5000, requiresKyc: true, retentionYears: 7, updatedBy: null, updatedAt: now },
      { countryCode: 'US', regionCode: 'NY', label: 'United States — New York', legalSignOff: false, legalDocRef: null, realMoneyEnabled: false, maxEntryEtb: 2500, requiresKyc: true, retentionYears: 7, updatedBy: null, updatedAt: now },
      { countryCode: 'GB', regionCode: 'ALL', label: 'United Kingdom', legalSignOff: false, legalDocRef: null, realMoneyEnabled: false, maxEntryEtb: 2500, requiresKyc: true, retentionYears: 7, updatedBy: null, updatedAt: now },
      { countryCode: 'CA', regionCode: 'ON', label: 'Canada — Ontario', legalSignOff: false, legalDocRef: null, realMoneyEnabled: false, maxEntryEtb: 2500, requiresKyc: true, retentionYears: 7, updatedBy: null, updatedAt: now },
      { countryCode: 'DE', regionCode: 'ALL', label: 'Germany', legalSignOff: false, legalDocRef: null, realMoneyEnabled: false, maxEntryEtb: 1500, requiresKyc: true, retentionYears: 7, updatedBy: null, updatedAt: now },
      { countryCode: 'AE', regionCode: 'ALL', label: 'United Arab Emirates', legalSignOff: false, legalDocRef: null, realMoneyEnabled: false, maxEntryEtb: 0, requiresKyc: true, retentionYears: 7, updatedBy: null, updatedAt: now },
      { countryCode: 'CW', regionCode: 'ALL', label: 'Curaçao', legalSignOff: false, legalDocRef: null, realMoneyEnabled: false, maxEntryEtb: 5000, requiresKyc: true, retentionYears: 7, updatedBy: null, updatedAt: now },
      { countryCode: 'IN', regionCode: 'ALL', label: 'India (PROGA 2025 Restricted)', legalSignOff: false, legalDocRef: null, realMoneyEnabled: false, maxEntryEtb: 0, requiresKyc: true, retentionYears: 7, updatedBy: null, updatedAt: now },
    ],
    geoAttestations: [],
    antiCheatFlags: [],
    abandonmentFlags: [],
    warningFlags: [],
    amlRules: [
      { id: 'aml_velocity', name: 'Withdrawal Velocity', type: 'VELOCITY', severity: 'MEDIUM', description: 'Flags withdrawals exceeding 50,000 ETB/day (or 10,000 ETB/day for new KYC <30d).', thresholdValue: 50000, isActive: true },
      { id: 'aml_structuring', name: 'Deposit Structuring', type: 'STRUCTURING', severity: 'HIGH', description: 'Flags 3+ deposits near reporting threshold within 24 hours.', thresholdValue: 9000, isActive: true },
      { id: 'aml_sanctions', name: 'Sanctions Hit', type: 'SANCTIONS', severity: 'CRITICAL', description: 'Immediate account hold & SAR draft on OFAC/EU/UN list match.', thresholdValue: 1, isActive: true },
      { id: 'aml_behavioral', name: 'Behavioral Shift', type: 'BEHAVIORAL', severity: 'MEDIUM', description: 'Flags sudden jump in stake size or anomalous anti-cheat score.', thresholdValue: 0.75, isActive: true },
      { id: 'aml_round', name: 'Round-Number Pattern', type: 'ROUND_NUMBER', severity: 'LOW', description: 'Flags 5+ exact round-number deposits within 1 hour.', thresholdValue: 5, isActive: true },
    ],
    sarReports: [],
    tournamentTiers: [
      { id: 'MICRO', name: 'Micro Skill Contest', entryFeeEtb: 50, minPlayers: 2, maxPlayers: 10, rakePercent: 0.15, firstPercent: 0.7, secondPercent: 0.3, isActive: true },
      { id: 'STANDARD', name: 'Standard Skill Contest', entryFeeEtb: 250, minPlayers: 2, maxPlayers: 10, rakePercent: 0.12, firstPercent: 0.7, secondPercent: 0.3, isActive: true },
      { id: 'HIGH_STAKES', name: 'High-Stakes Championship', entryFeeEtb: 1000, minPlayers: 2, maxPlayers: 10, rakePercent: 0.1, firstPercent: 0.7, secondPercent: 0.3, isActive: true },
    ],
    tournaments: [],
    regulatoryExports: [],
    gauntletRuns: [],
    season: {
      id: 'season_2026_s1',
      name: 'Season 1 — Meridian Circuit',
      startsAt: '2026-12-01T00:00:00.000Z',
      endsAt: '2027-03-01T00:00:00.000Z',
    },
    flags: {
      FEATURE_POWERUPS: true,
      FEATURE_CLANS: true,
      FEATURE_COSMETICS: true,
      FEATURE_REAL_MONEY: false,
      FEATURE_SUDDEN_DEATH: true,
      FEATURE_ANTI_CHEAT: true,
    },
    paymentConfig: (() => {
      const envNum = (raw: string | undefined, fallback: number): number => {
        const n = Number(raw);
        return raw !== undefined && raw.trim() !== '' && Number.isFinite(n) && n >= 0 ? n : fallback;
      };
      return {
        minDepositEtb: envNum(process.env.PAYMENT_MIN_DEPOSIT_ETB, 10),
        maxDepositEtb: envNum(process.env.PAYMENT_MAX_DEPOSIT_ETB, 200000),
        expiryHours: envNum(process.env.PAYMENT_EXPIRY_HOURS, 24),
        amountToleranceEtb: envNum(process.env.PAYMENT_AMOUNT_TOLERANCE_ETB, 0.5),
        maxUploadsPerHour: Math.max(1, Math.floor(envNum(process.env.MAX_UPLOAD_ATTEMPTS_PER_HOUR, 5))),
        maxUploadsPerDay: Math.max(1, Math.floor(envNum(process.env.MAX_UPLOAD_ATTEMPTS_PER_DAY, 15))),
        maxReceiptSizeMb: Math.max(1, Math.floor(envNum(process.env.MAX_RECEIPT_SIZE_MB, 5))),
        dualApprovalDepositEtb: envNum(process.env.DUAL_APPROVAL_DEPOSIT_ETB, 20000),
        dualApprovalWithdrawalEtb: envNum(process.env.DUAL_APPROVAL_WITHDRAWAL_ETB, 10000),
      };
    })(),
    uploadAttempts: [],
  };
}

let cachedDb: ServerDatabase | null = null;
let lastSnapshot: SyncSnapshot | null = null;
let prismaActive = false;
let missingUrlWarned = false;
let writeChain: Promise<unknown> = Promise.resolve();

export function isPrismaStoreActive(): boolean {
  return prismaActive;
}

function applyEnvSuperAdmin(db: ServerDatabase): boolean {
  const envEmail = process.env.SUPER_ADMIN_EMAIL?.trim().toLowerCase();
  const envPass = process.env.SUPER_ADMIN_PASSWORD;
  if (!envEmail || !envPass) return false;

  const existing = db.accounts.find((a) => a.email.toLowerCase() === envEmail);
  if (existing) {
    existing.role = 'SUPER_ADMIN';
    existing.enabled = true;
    existing.passwordHash = hashPassword(envPass);
  } else {
    db.accounts.push(
      createAccountObject({
        email: envEmail,
        phone: '',
        displayName: 'Super Admin',
        passwordHash: hashPassword(envPass),
        role: 'SUPER_ADMIN',
      })
    );
  }
  db.superAdminClaimed = true;
  return true;
}

/**
 * Connects and loads the authoritative database from Neon PostgreSQL via Prisma.
 * No local JSON database files are ever read or written at runtime.
 *
 * If DATABASE_URL/DIRECT_URL is not yet present (e.g. during container pre-warming
 * before secrets are injected), initializes an empty in-memory state so the HTTP
 * server stays healthy instead of dying, and automatically hydrates once available.
 */
export async function initStoreFromPrisma(): Promise<ServerDatabase> {
  const defaults = buildDefaultDatabase();

  if (!isPostgresConfigured()) {
    if (!cachedDb) {
      applyEnvSuperAdmin(defaults);
      cachedDb = defaults;
      lastSnapshot = takeSnapshot(defaults);
    }
    prismaActive = false;
    if (!missingUrlWarned) {
      missingUrlWarned = true;
      console.warn(
        '[tetragon] DATABASE_URL / DIRECT_URL not set yet — running in standby memory mode until Neon Postgres URL is available (no local JSON DB created).'
      );
    }
    return cachedDb;
  }

  try {
    const prisma = getPrisma();
    await prisma.$connect();

    const loaded = await loadDatabaseFromPrisma(defaults);
    const envChanged = applyEnvSuperAdmin(loaded);

    const needSeedDefaults =
      (await prisma.jurisdictionConfig.count()) === 0 ||
      (await prisma.amlRule.count()) === 0 ||
      (await prisma.tournamentTier.count()) === 0 ||
      (await prisma.featureFlag.count()) === 0 ||
      (await prisma.season.count()) === 0;

    if (needSeedDefaults || envChanged) {
      const emptySnap = takeSnapshot({
        ...defaults,
        superAdminClaimed: !loaded.superAdminClaimed,
        platformFeeBalanceEtb: -1,
        platformFeePercent: -1,
        paymentConfig: { ...defaults.paymentConfig, minDepositEtb: -1 },
        season: { ...defaults.season, id: '__none__' },
        flags: {
          FEATURE_POWERUPS: !loaded.flags.FEATURE_POWERUPS,
          FEATURE_CLANS: !loaded.flags.FEATURE_CLANS,
          FEATURE_COSMETICS: !loaded.flags.FEATURE_COSMETICS,
          FEATURE_REAL_MONEY: !loaded.flags.FEATURE_REAL_MONEY,
          FEATURE_SUDDEN_DEATH: !loaded.flags.FEATURE_SUDDEN_DEATH,
          FEATURE_ANTI_CHEAT: !loaded.flags.FEATURE_ANTI_CHEAT,
        },
        accounts: [],
        receipts: [],
        withdrawals: [],
        ledger: [],
        telegramNotifications: [],
        matches: [],
        clans: [],
        auditEvents: [],
        matchEscrows: [],
        jurisdictions: [],
        geoAttestations: [],
        antiCheatFlags: [],
        abandonmentFlags: [],
        warningFlags: [],
        amlRules: [],
        sarReports: [],
        tournamentTiers: [],
        tournaments: [],
        regulatoryExports: [],
        gauntletRuns: [],
        uploadAttempts: [],
      });
      cachedDb = loaded;
      lastSnapshot = await syncDatabaseDiffToPrisma(emptySnap, loaded);
    } else {
      cachedDb = loaded;
      lastSnapshot = takeSnapshot(loaded);
    }

    prismaActive = true;
    missingUrlWarned = false;
    console.log(
      `[tetragon] loaded from Neon Postgres via Prisma (accounts: ${loaded.accounts.length}, matches: ${loaded.matches.length}, jurisdictions: ${loaded.jurisdictions.length})`
    );
    return loaded;
  } catch (err) {
    prismaActive = false;
    console.error(
      '[tetragon] could not connect to Neon Postgres on startup (will retry automatically):',
      err instanceof Error ? err.message : err
    );
    if (!cachedDb) {
      applyEnvSuperAdmin(defaults);
      cachedDb = defaults;
      lastSnapshot = takeSnapshot(defaults);
    }
    return cachedDb;
  }
}

export async function refreshStoreFromPrisma(): Promise<ServerDatabase> {
  const defaults = buildDefaultDatabase();
  const loaded = await loadDatabaseFromPrisma(defaults);
  cachedDb = loaded;
  lastSnapshot = takeSnapshot(loaded);
  prismaActive = true;
  return loaded;
}

export function getDb(): ServerDatabase {
  if (!cachedDb) {
    const defaults = buildDefaultDatabase();
    applyEnvSuperAdmin(defaults);
    cachedDb = defaults;
    lastSnapshot = takeSnapshot(defaults);
  }
  return cachedDb;
}

/**
 * Serialized atomic transaction helper backed by Neon PostgreSQL via Prisma $transaction.
 * Persists every mutated/inserted/deleted row directly to Neon Postgres with retry on
 * transient idle-connection closures and rollback on real errors.
 */
export function withTransaction<T>(fn: (db: ServerDatabase) => T | Promise<T>): Promise<T> {
  const run = writeChain.then(async () => {
    if (!prismaActive && isPostgresConfigured()) {
      await initStoreFromPrisma();
    }
    const db = getDb();
    if (!prismaActive) {
      return await fn(db);
    }
    const prevSnap = lastSnapshot ?? takeSnapshot(db);
    const backup = structuredClone(db);
    try {
      const result = await fn(db);
      const nextSnap = await syncDatabaseDiffToPrisma(prevSnap, db);
      lastSnapshot = nextSnap;
      return result;
    } catch (err) {
      cachedDb = backup;
      lastSnapshot = prevSnap;
      throw err;
    }
  });
  writeChain = run.catch(() => undefined);
  return run;
}

export function createAccountObject(params: {
  email: string;
  phone: string;
  displayName: string;
  passwordHash: string;
  role: 'PLAYER' | 'ADMIN' | 'SUPER_ADMIN';
}): ServerAccount {
  const now = new Date().toISOString();
  const id = `acc_${crypto.randomBytes(6).toString('hex')}`;
  return {
    id,
    email: params.email.trim().toLowerCase(),
    phone: params.phone.trim(),
    displayName: params.displayName.trim(),
    passwordHash: params.passwordHash,
    role: params.role,
    enabled: true,
    assignedBanks: [],
    telegramChatId: null,
    telegramHandle: null,
    telegramLinkCode: `LL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
    telegramLinkedAt: null,
    telegramOtpHash: null,
    telegramOtpExpiresAt: null,
    telegramOtpAttempts: 0,
    rating: 0, // Bronze starter tier (0–1199)
    rd: 200,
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
    depositsFrozen: false,
    dailyDepositLimitEtb: 50000,
    dailyLossLimitEtb: 15000,
    selfExcludedUntil: null,
    vipTier: 'BRONZE',
    knownPayoutAccounts: [],
    kycStatus: 'NONE',
    kycFullName: params.displayName.trim(),
    kycVerifiedAt: null,
    sanctionsCleared: true,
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
}

export function appendAudit(
  db: ServerDatabase,
  type: string,
  payload: Record<string, unknown>,
  opts?: { matchId?: string; accountId?: string }
): ServerAuditEvent {
  const base = {
    id: `aud_${crypto.randomBytes(6).toString('hex')}`,
    matchId: opts?.matchId ?? null,
    accountId: opts?.accountId ?? null,
    type,
    payload,
    createdAt: new Date().toISOString(),
  };
  const ev: ServerAuditEvent = { ...base, signature: signAuditRecord(base) };
  db.auditEvents.unshift(ev);
  if (db.auditEvents.length > 1000) db.auditEvents.length = 1000;
  return ev;
}

export function appendLedger(
  db: ServerDatabase,
  entry: Omit<ServerLedgerEntry, 'id' | 'createdAt'>
): ServerLedgerEntry {
  // Enforce idempotency on (reason, externalId) for deposits/payouts
  if (entry.externalId) {
    const existing = db.ledger.find(
      (e) => e.reason === entry.reason && e.externalId === entry.externalId
    );
    if (existing) {
      throw new Error('DUPLICATE_LEDGER_ENTRY');
    }
  }
  const row: ServerLedgerEntry = {
    ...entry,
    id: `ldg_${crypto.randomBytes(6).toString('hex')}`,
    createdAt: new Date().toISOString(),
  };
  db.ledger.unshift(row);
  return row;
}

export function sanitizeAccount(acc: ServerAccount) {
  const { passwordHash: _pw, telegramOtpHash: _otp, ...safe } = acc;
  return safe;
}
