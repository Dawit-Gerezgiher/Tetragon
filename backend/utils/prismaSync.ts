import type { Prisma } from '@prisma/client';
import type {
  AdminBankAccount,
  BankCode,
  CosmeticType,
  DepositReceipt,
  FeatureFlags,
  MatchRecord,
  PaymentConfig,
  PowerUpType,
  TelegramNotification,
} from '../shared/game/types.ts';
import { withPrismaRetry } from './prisma.ts';
import type {
  MatchEscrowParticipant,
  MatchEscrowRecord,
  ServerAbandonmentFlag,
  ServerAccount,
  ServerAmlRule,
  ServerAntiCheatFlag,
  ServerAuditEvent,
  ServerClan,
  ServerDatabase,
  ServerGauntletRun,
  ServerGeoAttestation,
  ServerJurisdictionConfig,
  ServerLedgerEntry,
  ServerReceiptRecord,
  ServerRegulatoryExport,
  ServerSarReport,
  ServerTournament,
  ServerTournamentEntry,
  ServerTournamentTier,
  ServerWarningFlag,
  ServerWithdrawalRecord,
} from './types.ts';

function toJson(val: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(val ?? null)) as Prisma.InputJsonValue;
}

function asDate(value: string | Date | null | undefined, fallback?: Date): Date {
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string' && value.trim()) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return fallback ?? new Date();
}

function asOptionalDate(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
  if (typeof value === 'string' && value.trim()) {
    const d = new Date(value);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

function iso(d: Date | string | null | undefined): string {
  if (d instanceof Date) return d.toISOString();
  if (typeof d === 'string' && d.trim()) return d;
  return new Date().toISOString();
}

function isoOrNull(d: Date | string | null | undefined): string | null {
  if (!d) return null;
  if (d instanceof Date) return d.toISOString();
  if (typeof d === 'string' && d.trim()) return d;
  return null;
}

function stableStringify(val: unknown): string {
  return JSON.stringify(val);
}

// =========================================================================
// Mappers: Server* <-> Prisma models (lossless)
// =========================================================================

export function accountToPrismaData(acc: ServerAccount): Prisma.AccountUncheckedCreateInput {
  return {
    id: acc.id,
    email: acc.email.trim().toLowerCase(),
    phone: acc.phone ?? '',
    displayName: acc.displayName,
    passwordHash: acc.passwordHash,
    role: acc.role,
    enabled: Boolean(acc.enabled),
    provider: 'EMAIL',
    locale: 'en-ET',
    deviceId: acc.deviceId ?? null,
    ipHash: acc.ipHash ?? null,
    countryCode: acc.countryCode ?? null,
    regionCode: acc.regionCode ?? null,
    geoVerifiedAt: asOptionalDate(acc.geoVerifiedAt),
    geoMatchStatus: acc.geoMatchStatus ?? 'UNVERIFIED',
    refreshTokenVersion: Math.floor(acc.refreshTokenVersion ?? 0),
    banned: !acc.enabled,
    kycStatus: acc.kycStatus ?? 'NONE',
    kycFullName: acc.kycFullName ?? acc.displayName,
    kycVerifiedAt: asOptionalDate(acc.kycVerifiedAt),
    sanctionsCleared: Boolean(acc.sanctionsCleared ?? true),
    telegramChatId: acc.telegramChatId ?? null,
    telegramHandle: acc.telegramHandle ?? null,
    telegramLinkCode: acc.telegramLinkCode ?? null,
    telegramLinkedAt: asOptionalDate(acc.telegramLinkedAt),
    telegramOtpHash: acc.telegramOtpHash ?? null,
    telegramOtpExpiresAt: asOptionalDate(acc.telegramOtpExpiresAt),
    telegramOtpAttempts: Math.floor(acc.telegramOtpAttempts ?? 0),
    availableEtbCents: Math.round((acc.availableEtb ?? 0) * 100),
    bonusEtbCents: Math.round((acc.bonusEtb ?? 0) * 100),
    lockedEtbCents: Math.round((acc.lockedEtb ?? 0) * 100),
    dailyDepositLimitEtb: Math.round(acc.dailyDepositLimitEtb ?? 50000),
    dailyLossLimitEtb: Math.round(acc.dailyLossLimitEtb ?? 15000),
    selfExcludedUntil: asOptionalDate(acc.selfExcludedUntil),
    vipTier: acc.vipTier ?? 'BRONZE',
    defaultLoadout: toJson(acc.defaultLoadout ?? []),
    assignedBanks: toJson(acc.assignedBanks ?? []),
    rating: Number(acc.rating ?? 0),
    rd: Number(acc.rd ?? 200),
    volatility: Number(acc.volatility ?? 0.06),
    wins: Math.floor(acc.wins ?? 0),
    losses: Math.floor(acc.losses ?? 0),
    winStreak: Math.floor(acc.winStreak ?? 0),
    bestWinStreak: Math.floor(acc.bestWinStreak ?? 0),
    totalHomesClaimed: Math.floor(acc.totalHomesClaimed ?? 0),
    premiumHomesClaimed: Math.floor(acc.premiumHomesClaimed ?? 0),
    claimedMilestones: toJson(acc.claimedMilestones ?? []),
    coinBalance: Math.round(acc.coinBalance ?? 0),
    inventory: toJson(acc.inventory ?? { HAMMER: 0, SHIELD: 0, SWAP: 0, BOMB: 0 }),
    ownedCosmetics: toJson(acc.ownedCosmetics ?? []),
    equippedCosmetics: toJson(acc.equippedCosmetics ?? {}),
    activeClanId: acc.activeClanId ?? null,
    dailyDonatedCoins: Math.floor(acc.dailyDonatedCoins ?? 0),
    wageringRequiredEtb: Number(acc.wageringRequiredEtb ?? 0),
    wageringDoneEtb: Number(acc.wageringDoneEtb ?? 0),
    roundsSinceLastDeposit: Math.floor(acc.roundsSinceLastDeposit ?? 0),
    depositStrikes: Math.floor(acc.depositStrikes ?? 0),
    depositsFrozen: Boolean(acc.depositsFrozen ?? false),
    knownPayoutAccounts: toJson(acc.knownPayoutAccounts ?? []),
    turnTimingsMs: toJson(acc.turnTimingsMs ?? []),
    createdAt: asDate(acc.createdAt),
    lastSeenAt: asDate(acc.lastSeenAt),
  };
}

export function prismaToAccount(row: Record<string, unknown>): ServerAccount {
  const defaultInv: Record<PowerUpType, number> = { HAMMER: 0, SHIELD: 0, SWAP: 0, BOMB: 0 };
  const inv = (row.inventory && typeof row.inventory === 'object' ? row.inventory : defaultInv) as Record<PowerUpType, number>;
  return {
    id: String(row.id),
    email: String(row.email),
    phone: String(row.phone ?? ''),
    displayName: String(row.displayName),
    passwordHash: String(row.passwordHash),
    role: (row.role === 'SUPER_ADMIN' || row.role === 'ADMIN' ? row.role : 'PLAYER'),
    enabled: Boolean(row.enabled ?? true),
    assignedBanks: Array.isArray(row.assignedBanks) ? (row.assignedBanks as AdminBankAccount[]) : [],
    telegramChatId: row.telegramChatId ? String(row.telegramChatId) : null,
    telegramHandle: row.telegramHandle ? String(row.telegramHandle) : null,
    telegramLinkCode: String(row.telegramLinkCode ?? ''),
    telegramLinkedAt: isoOrNull(row.telegramLinkedAt as Date | null),
    telegramOtpHash: row.telegramOtpHash ? String(row.telegramOtpHash) : null,
    telegramOtpExpiresAt: isoOrNull(row.telegramOtpExpiresAt as Date | null),
    telegramOtpAttempts: Number(row.telegramOtpAttempts ?? 0),
    rating: Number(row.rating ?? 0),
    rd: Number(row.rd ?? 200),
    volatility: Number(row.volatility ?? 0.06),
    wins: Number(row.wins ?? 0),
    losses: Number(row.losses ?? 0),
    winStreak: Number(row.winStreak ?? 0),
    bestWinStreak: Number(row.bestWinStreak ?? 0),
    totalHomesClaimed: Number(row.totalHomesClaimed ?? 0),
    premiumHomesClaimed: Number(row.premiumHomesClaimed ?? 0),
    claimedMilestones: Array.isArray(row.claimedMilestones) ? (row.claimedMilestones as number[]) : [],
    coinBalance: Number(row.coinBalance ?? 0),
    inventory: {
      HAMMER: Number(inv.HAMMER ?? 0),
      SHIELD: Number(inv.SHIELD ?? 0),
      SWAP: Number(inv.SWAP ?? 0),
      BOMB: Number(inv.BOMB ?? 0),
    },
    defaultLoadout: Array.isArray(row.defaultLoadout)
      ? (row.defaultLoadout as PowerUpType[])
      : [],
    ownedCosmetics: Array.isArray(row.ownedCosmetics) ? (row.ownedCosmetics as string[]) : [],
    equippedCosmetics:
      row.equippedCosmetics && typeof row.equippedCosmetics === 'object'
        ? (row.equippedCosmetics as Partial<Record<CosmeticType, string>>)
        : {},
    activeClanId: row.activeClanId ? String(row.activeClanId) : null,
    dailyDonatedCoins: Number(row.dailyDonatedCoins ?? 0),
    availableEtb: Math.round(Number(row.availableEtbCents ?? 0)) / 100,
    bonusEtb: Math.round(Number(row.bonusEtbCents ?? 0)) / 100,
    lockedEtb: Math.round(Number(row.lockedEtbCents ?? 0)) / 100,
    wageringRequiredEtb: Number(row.wageringRequiredEtb ?? 0),
    wageringDoneEtb: Number(row.wageringDoneEtb ?? 0),
    roundsSinceLastDeposit: Number(row.roundsSinceLastDeposit ?? 0),
    depositStrikes: Number(row.depositStrikes ?? 0),
    depositsFrozen: Boolean(row.depositsFrozen ?? false),
    dailyDepositLimitEtb: Number(row.dailyDepositLimitEtb ?? 50000),
    dailyLossLimitEtb: Number(row.dailyLossLimitEtb ?? 15000),
    selfExcludedUntil: isoOrNull(row.selfExcludedUntil as Date | null),
    vipTier: (['BRONZE', 'SILVER', 'GOLD', 'PLATINUM'].includes(String(row.vipTier))
      ? String(row.vipTier)
      : 'BRONZE') as ServerAccount['vipTier'],
    knownPayoutAccounts: Array.isArray(row.knownPayoutAccounts)
      ? (row.knownPayoutAccounts as Array<{ bankCode: BankCode; accountNumber: string; addedAt: string }>)
      : [],
    kycStatus: (['NONE', 'PENDING', 'APPROVED', 'REJECTED', 'NEEDS_REVIEW'].includes(String(row.kycStatus))
      ? String(row.kycStatus)
      : 'NONE') as ServerAccount['kycStatus'],
    kycFullName: String(row.kycFullName ?? row.displayName ?? ''),
    kycVerifiedAt: isoOrNull(row.kycVerifiedAt as Date | null),
    sanctionsCleared: Boolean(row.sanctionsCleared ?? true),
    countryCode: row.countryCode ? String(row.countryCode) : null,
    regionCode: row.regionCode ? String(row.regionCode) : null,
    geoVerifiedAt: isoOrNull(row.geoVerifiedAt as Date | null),
    geoMatchStatus: (['VERIFIED', 'MISMATCH', 'UNVERIFIED'].includes(String(row.geoMatchStatus))
      ? String(row.geoMatchStatus)
      : 'UNVERIFIED') as ServerAccount['geoMatchStatus'],
    deviceId: row.deviceId ? String(row.deviceId) : null,
    ipHash: row.ipHash ? String(row.ipHash) : null,
    refreshTokenVersion: Number(row.refreshTokenVersion ?? 0),
    turnTimingsMs: Array.isArray(row.turnTimingsMs) ? (row.turnTimingsMs as number[]) : [],
    createdAt: iso(row.createdAt as Date | string),
    lastSeenAt: iso(row.lastSeenAt as Date | string),
  };
}

function receiptToPrismaData(r: ServerReceiptRecord): Prisma.DepositReceiptUncheckedCreateInput {
  return {
    id: r.id,
    accountId: r.accountId,
    bankCode: String(r.bankCode ?? ''),
    reference: String(r.referenceCode ?? ''),
    amountEtb: Number(r.adjustedAmountEtb ?? r.detectedAmountEtb ?? r.declaredAmountEtb ?? 0),
    status: String(r.status ?? 'PENDING'),
    storageKind: r.storageKind ?? 'local',
    storageKey: r.storageKey ?? '',
    uploadTimestamp: asDate(r.uploadTimestamp),
    payload: toJson(r),
    createdAt: asDate(r.createdAt ?? r.uploadTimestamp),
  };
}

function prismaToReceipt(row: { payload: Prisma.JsonValue; id: string; storageKind: string; storageKey: string; uploadTimestamp: Date }): ServerReceiptRecord {
  const payload = (row.payload && typeof row.payload === 'object' ? row.payload : {}) as Partial<DepositReceipt> & Partial<ServerReceiptRecord>;
  return {
    ...(payload as ServerReceiptRecord),
    id: row.id,
    storageKind: (row.storageKind === 'cloudinary' ? 'cloudinary' : 'local'),
    storageKey: row.storageKey,
    uploadTimestamp: iso(row.uploadTimestamp),
  };
}

function withdrawalToPrismaData(w: ServerWithdrawalRecord): Prisma.WithdrawalRequestUncheckedCreateInput {
  return {
    id: w.id,
    accountId: w.accountId,
    amountCents: Math.round(Number(w.amountEtb ?? 0) * 100),
    status: String(w.status ?? 'PENDING'),
    reviewNote: w.adminNote ?? null,
    reviewedBy: w.reviewedBy ?? null,
    reviewedAt: asOptionalDate(w.reviewedAt),
    escrowTxnId: w.payoutTxnId ?? null,
    meta: toJson(w),
    createdAt: asDate(w.createdAt),
  };
}

function prismaToWithdrawal(row: { meta: Prisma.JsonValue; id: string; accountId: string; status: string; amountCents: number; createdAt: Date }): ServerWithdrawalRecord {
  const meta = (row.meta && typeof row.meta === 'object' ? row.meta : {}) as Partial<ServerWithdrawalRecord>;
  return {
    ...(meta as ServerWithdrawalRecord),
    id: row.id,
    accountId: row.accountId,
    amountEtb: typeof meta.amountEtb === 'number' ? meta.amountEtb : row.amountCents / 100,
    status: (meta.status ?? row.status) as ServerWithdrawalRecord['status'],
    createdAt: meta.createdAt ?? iso(row.createdAt),
  };
}

function clanToPrismaData(c: ServerClan): Prisma.ClanUncheckedCreateInput {
  return {
    id: c.id,
    name: c.name,
    tag: c.tag,
    description: c.description ?? '',
    ownerId: c.ownerId,
    maxMembers: Math.floor(c.maxMembers ?? 50),
    weeklyHomes: Math.floor(c.weeklyHomes ?? 0),
    coinPool: Math.floor(c.coinPool ?? 0),
    weekKey: c.weekKey ?? '',
    membersJson: toJson(c.members ?? []),
    createdAt: asDate(c.createdAt),
  };
}

function prismaToClan(row: {
  id: string;
  name: string;
  tag: string;
  description: string | null;
  ownerId: string;
  maxMembers: number;
  weeklyHomes: number;
  coinPool: number;
  weekKey: string;
  membersJson: Prisma.JsonValue;
  createdAt: Date;
}): ServerClan {
  return {
    id: row.id,
    name: row.name,
    tag: row.tag,
    description: row.description ?? '',
    ownerId: row.ownerId,
    maxMembers: row.maxMembers,
    members: Array.isArray(row.membersJson) ? (row.membersJson as ServerClan['members']) : [],
    weeklyHomes: row.weeklyHomes,
    coinPool: row.coinPool,
    weekKey: row.weekKey,
    createdAt: iso(row.createdAt),
  };
}

function matchToPrismaData(m: MatchRecord): Prisma.MatchUncheckedCreateInput {
  const startedMs = Date.parse(m.startedAt);
  const endedMs = Date.parse(m.endedAt);
  const durationMs =
    Number.isFinite(startedMs) && Number.isFinite(endedMs) && endedMs >= startedMs ? Math.round(endedMs - startedMs) : null;
  return {
    id: m.matchId,
    roomId: m.matchId,
    gridSize: Math.floor(m.gridSize ?? 4),
    premiumRatio: typeof m.premiumRatio === 'number' ? m.premiumRatio : 0.15,
    seed: String(m.seed ?? m.matchId),
    premiumLayout: toJson([]),
    playerAId: 'P1',
    playerBId: 'P2',
    playerAScore: Math.round(m.p1Score ?? 0),
    playerBScore: Math.round(m.p2Score ?? 0),
    winnerId: m.winner ?? null,
    tiebreaker: m.tiebreaker ?? null,
    startedAt: asDate(m.startedAt ?? m.endedAt),
    endedAt: asOptionalDate(m.endedAt),
    durationMs,
    meta: toJson(m),
  };
}

function escrowToPrismaData(e: MatchEscrowRecord): Prisma.MatchEscrowUncheckedCreateInput {
  return {
    id: e.id,
    roomId: e.roomId,
    roomCode: e.roomCode,
    roomTitle: e.roomTitle,
    matchId: e.matchId ?? null,
    gridSize: Math.floor(e.gridSize),
    maxPlayers: Math.floor(e.maxPlayers),
    entryFeeEtb: Math.round(e.entryFeeEtb),
    platformFeePercent: Number(e.platformFeePercent),
    totalEscrowedEtb: Math.round(e.totalEscrowedEtb),
    platformFeeEtb: Math.round(e.platformFeeEtb),
    winnerPrizeEtb: Math.round(e.winnerPrizeEtb),
    status: e.status,
    participants: toJson(e.participants ?? []),
    winnerAccountId: e.winnerAccountId ?? null,
    winnerName: e.winnerName ?? null,
    winnerSeat: e.winnerSeat ?? null,
    finalScores: e.finalScores ? toJson(e.finalScores) : undefined,
    tiebreaker: e.tiebreaker ?? null,
    reviewedBy: e.reviewedBy ?? null,
    reviewedAt: asOptionalDate(e.reviewedAt),
    reviewNote: e.reviewNote ?? null,
    createdAt: asDate(e.createdAt),
    startedAt: asOptionalDate(e.startedAt),
    endedAt: asOptionalDate(e.endedAt),
  };
}

function jurisdictionKey(j: Pick<ServerJurisdictionConfig, 'countryCode' | 'regionCode'>): string {
  return `${j.countryCode}::${j.regionCode || 'ALL'}`;
}

function jurisdictionToPrismaData(j: ServerJurisdictionConfig): Prisma.JurisdictionConfigUncheckedCreateInput {
  return {
    countryCode: j.countryCode.toUpperCase(),
    regionCode: (j.regionCode || 'ALL').toUpperCase(),
    label: j.label,
    legalSignOff: Boolean(j.legalSignOff),
    legalDocRef: j.legalDocRef ?? null,
    realMoneyEnabled: Boolean(j.realMoneyEnabled),
    maxEntryEtb: Math.round(j.maxEntryEtb ?? 0),
    maxEntryCents: Math.round((j.maxEntryEtb ?? 0) * 100),
    requiresKyc: Boolean(j.requiresKyc ?? true),
    retentionYears: Math.round(j.retentionYears ?? 7),
    updatedBy: j.updatedBy ?? null,
    updatedAt: asDate(j.updatedAt),
  };
}

function geoToPrismaData(g: ServerGeoAttestation): Prisma.GeoAttestationUncheckedCreateInput {
  return {
    id: g.id,
    accountId: g.accountId,
    displayName: g.displayName ?? '',
    countryCode: g.countryCode,
    regionCode: g.regionCode || 'ALL',
    gpsCountryCode: g.gpsCountryCode ?? null,
    timezone: g.timezone ?? null,
    timezoneCountryCode: g.timezoneCountryCode ?? null,
    locale: g.locale ?? null,
    ipHash: g.ipHash,
    deviceId: g.deviceId ?? null,
    source: g.source,
    matchStatus: g.matchStatus,
    mismatchReason: g.mismatchReason ?? null,
    vpnSuspected: Boolean(g.vpnSuspected),
    attestedAt: asDate(g.attestedAt),
    expiresAt: asDate(g.expiresAt),
  };
}

function antiCheatToPrismaData(f: ServerAntiCheatFlag): Prisma.AntiCheatFlagUncheckedCreateInput {
  return {
    id: f.id,
    accountId: f.accountId,
    accountName: f.accountName ?? '',
    type: f.type,
    score: Number(f.score ?? 0),
    components: toJson(f.components ?? {}),
    status: f.status,
    reviewedBy: f.reviewedBy ?? null,
    reviewNote: f.reviewNote ?? null,
    reviewedAt: asOptionalDate(f.reviewedAt),
    createdAt: asDate(f.createdAt),
  };
}

function abandonmentToPrismaData(f: ServerAbandonmentFlag): Prisma.AbandonmentFlagUncheckedCreateInput {
  return {
    id: f.id,
    accountId: f.accountId,
    matchId: f.matchId,
    reason: f.reason,
    createdAt: asDate(f.createdAt),
  };
}

function warningToPrismaData(f: ServerWarningFlag): Prisma.WarningFlagUncheckedCreateInput {
  return {
    id: f.id,
    accountId: f.accountId,
    type: f.type,
    count: Math.floor(f.count ?? 1),
    updatedAt: asDate(f.updatedAt),
  };
}

function amlRuleToPrismaData(r: ServerAmlRule): Prisma.AmlRuleUncheckedCreateInput {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    type: r.type,
    config: toJson({ thresholdValue: r.thresholdValue }),
    isActive: Boolean(r.isActive),
    severity: r.severity,
  };
}

function sarToPrismaData(s: ServerSarReport): Prisma.SarReportUncheckedCreateInput {
  return {
    id: s.id,
    accountId: s.accountId,
    displayName: s.displayName ?? '',
    ruleId: s.ruleId,
    ruleName: s.ruleName ?? '',
    severity: s.severity ?? 'MEDIUM',
    triggerData: toJson(s.triggerData ?? {}),
    status: s.status,
    filedAt: asOptionalDate(s.filedAt),
    createdAt: asDate(s.createdAt),
  };
}

function tournamentTierToPrismaData(t: ServerTournamentTier): Prisma.TournamentTierUncheckedCreateInput {
  return {
    id: t.id,
    name: t.name,
    entryFeeEtb: Math.round(t.entryFeeEtb),
    maxPlayers: Math.floor(t.maxPlayers),
    minPlayers: Math.floor(t.minPlayers),
    rakePercent: Number(t.rakePercent),
    payoutStructure: toJson([
      { place: 1, percent: t.firstPercent },
      { place: 2, percent: t.secondPercent },
    ]),
    isActive: Boolean(t.isActive),
    minKycRequired: true,
  };
}

function tournamentToPrismaData(t: ServerTournament): Prisma.TournamentUncheckedCreateInput {
  return {
    id: t.id,
    tierId: t.tierId,
    tierName: t.tierName ?? '',
    entryFeeEtb: Math.round(t.entryFeeEtb),
    rakePercent: Number(t.rakePercent),
    status: t.status,
    prizePoolEtb: Math.round(t.prizePoolEtb),
    rakeEtb: Math.round(t.rakeEtb),
    entriesJson: toJson(t.entries ?? []),
    reviewedBy: t.reviewedBy ?? null,
    endedAt: asOptionalDate(t.endedAt),
    createdAt: asDate(t.createdAt),
  };
}

function regExportToPrismaData(e: ServerRegulatoryExport): Prisma.RegulatoryExportUncheckedCreateInput {
  return {
    id: e.id,
    jurisdiction: e.jurisdiction,
    periodStart: asDate(e.generatedAt),
    periodEnd: asDate(e.generatedAt),
    type: e.type,
    format: e.format,
    rowCount: Math.floor(e.rowCount ?? 0),
    filePath: `db://regulatory_exports/${e.id}.${e.format.toLowerCase()}`,
    content: e.content ?? '',
    generatedBy: e.generatedBy,
    generatedAt: asDate(e.generatedAt),
  };
}

function gauntletRunToPrismaData(g: ServerGauntletRun): Prisma.GauntletRunUncheckedCreateInput {
  return {
    id: g.id,
    accountId: g.accountId,
    displayName: g.displayName ?? '',
    templateId: null,
    kind: g.kind,
    dateKey: g.dateKey,
    score: Math.round(g.score ?? 0),
    durationMs: Math.round(g.durationMs ?? 0),
    rewardCoins: Math.round(g.rewardCoins ?? 0),
    currentBoard: 0,
    completed: Boolean(g.completed),
    startedAt: asDate(g.completedAt),
    completedAt: asOptionalDate(g.completedAt),
  };
}

function ledgerToPrismaData(e: ServerLedgerEntry, walletId: string): Prisma.LedgerEntryUncheckedCreateInput {
  return {
    id: e.id,
    walletId,
    accountId: e.accountId,
    currency: e.currency,
    bucket: e.bucket,
    delta: Number(e.delta),
    reason: e.reason,
    refId: e.externalId ?? null,
    externalId: e.externalId ?? null,
    note: e.note ?? null,
    balanceAfter: Number(e.balanceAfter),
    createdAt: asDate(e.createdAt),
  };
}

function auditToPrismaData(a: ServerAuditEvent): Prisma.AuditEventUncheckedCreateInput {
  return {
    id: a.id,
    matchId: a.matchId ?? null,
    accountId: a.accountId ?? null,
    type: a.type,
    payload: toJson(a.payload ?? {}),
    signature: a.signature,
    createdAt: asDate(a.createdAt),
  };
}

// =========================================================================
// Load entire runtime state from real Neon Postgres tables via Prisma
// =========================================================================

/**
 * Runs async thunks with bounded concurrency so we never exhaust the Prisma
 * connection pool (connection_limit=5 on Neon). Preserves the tuple shape of
 * the input, so the destructured results keep their exact types.
 */
async function runBatched<T extends readonly (() => Promise<unknown>)[]>(
  fns: T,
  limit = 3
): Promise<{ [K in keyof T]: T[K] extends () => Promise<infer R> ? R : never }> {
  const out: unknown[] = [];
  for (let i = 0; i < fns.length; i += limit) {
    const chunk = fns.slice(i, i + limit);
    const results = await Promise.all(chunk.map((f) => f()));
    out.push(...results);
  }
  return out as { [K in keyof T]: T[K] extends () => Promise<infer R> ? R : never };
}

export async function loadDatabaseFromPrisma(defaults: ServerDatabase): Promise<ServerDatabase> {
  const [
    configs,
    flagRows,
    accountRows,
    receiptRows,
    withdrawalRows,
    ledgerRows,
    notificationRows,
    matchRows,
    clanRows,
    auditRows,
    escrowRows,
    jurisdictionRows,
    geoRows,
    antiCheatRows,
    abandonmentRows,
    warningRows,
    amlRuleRows,
    sarRows,
    tierRows,
    tournamentRows,
    exportRows,
    gauntletRows,
    seasonRows,
    uploadAttemptRows,
  ] = await withPrismaRetry((prisma) =>
    runBatched(
      [
        () => prisma.appConfig.findMany(),
        () => prisma.featureFlag.findMany(),
        () => prisma.account.findMany({ orderBy: { createdAt: 'asc' } }),
        () => prisma.depositReceipt.findMany({ orderBy: { createdAt: 'desc' } }),
        () => prisma.withdrawalRequest.findMany({ orderBy: { createdAt: 'desc' } }),
        () => prisma.ledgerEntry.findMany({ orderBy: { createdAt: 'desc' }, take: 5000 }),
        () => prisma.telegramNotification.findMany({ orderBy: { createdAt: 'desc' }, take: 500 }),
        () => prisma.match.findMany({ orderBy: { startedAt: 'desc' }, take: 2000 }),
        () => prisma.clan.findMany({ orderBy: { createdAt: 'asc' } }),
        () => prisma.auditEvent.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 }),
        () => prisma.matchEscrow.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 }),
        () => prisma.jurisdictionConfig.findMany({ orderBy: [{ countryCode: 'asc' }, { regionCode: 'asc' }] }),
        () => prisma.geoAttestation.findMany({ orderBy: { attestedAt: 'desc' }, take: 1000 }),
        () => prisma.antiCheatFlag.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 }),
        () => prisma.abandonmentFlag.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 }),
        () => prisma.warningFlag.findMany(),
        () => prisma.amlRule.findMany({ orderBy: { id: 'asc' } }),
        () => prisma.sarReport.findMany({ orderBy: { createdAt: 'desc' }, take: 1000 }),
        () => prisma.tournamentTier.findMany({ orderBy: { entryFeeEtb: 'asc' } }),
        () => prisma.tournament.findMany({ orderBy: { createdAt: 'desc' }, take: 500 }),
        () => prisma.regulatoryExport.findMany({ orderBy: { generatedAt: 'desc' }, take: 200 }),
        () => prisma.gauntletRun.findMany({ orderBy: { startedAt: 'desc' }, take: 1000 }),
        () => prisma.season.findMany({ where: { isActive: true }, take: 1 }),
        () => prisma.uploadAttempt.findMany({ orderBy: { createdAt: 'desc' }, take: 2000 }),
      ],
      3
    )
  );

  const configMap = new Map<string, Prisma.JsonValue>();
  for (const c of configs) configMap.set(c.key, c.value);

  const flags: FeatureFlags = { ...defaults.flags };
  for (const f of flagRows) {
    if (f.key in flags) {
      flags[f.key as keyof FeatureFlags] = Boolean(f.enabled);
    }
  }

  const accounts = accountRows.map((r) => prismaToAccount(r as unknown as Record<string, unknown>));
  const accountIdSet = new Set(accounts.map((a) => a.id));

  const receipts = receiptRows.map(prismaToReceipt);
  const withdrawals = withdrawalRows.map(prismaToWithdrawal);

  const ledger: ServerLedgerEntry[] = ledgerRows.map((row) => ({
    id: row.id,
    accountId: row.accountId || '',
    currency: row.currency === 'ETB' ? 'ETB' : 'COINS',
    bucket: (row.bucket === 'bonus' || row.bucket === 'locked' ? row.bucket : 'available'),
    delta: Number(row.delta),
    reason: row.reason,
    externalId: row.externalId ?? row.refId ?? null,
    balanceAfter: Number(row.balanceAfter),
    note: row.note ?? null,
    createdAt: iso(row.createdAt),
  }));

  const telegramNotifications: TelegramNotification[] = notificationRows.map((n) => ({
    ...(n.payload && typeof n.payload === 'object' ? (n.payload as unknown as TelegramNotification) : ({} as TelegramNotification)),
    id: n.id,
  }));

  const matches: MatchRecord[] = matchRows
    .map((m) => (m.meta && typeof m.meta === 'object' ? (m.meta as unknown as MatchRecord) : null))
    .filter((m): m is MatchRecord => Boolean(m && m.matchId));

  const clans = clanRows.map(prismaToClan);

  const auditEvents: ServerAuditEvent[] = auditRows.map((a) => ({
    id: a.id,
    matchId: a.matchId ?? null,
    accountId: a.accountId ?? null,
    type: a.type,
    payload: a.payload && typeof a.payload === 'object' ? (a.payload as Record<string, unknown>) : {},
    signature: a.signature,
    createdAt: iso(a.createdAt),
  }));

  const matchEscrows: MatchEscrowRecord[] = escrowRows.map((e) => ({
    id: e.id,
    roomId: e.roomId,
    roomCode: e.roomCode,
    roomTitle: e.roomTitle,
    matchId: e.matchId ?? null,
    gridSize: e.gridSize,
    maxPlayers: Math.max(2, Math.min(12, Math.floor(e.maxPlayers || 2))),
    entryFeeEtb: e.entryFeeEtb,
    platformFeePercent: e.platformFeePercent,
    totalEscrowedEtb: e.totalEscrowedEtb,
    platformFeeEtb: e.platformFeeEtb,
    winnerPrizeEtb: e.winnerPrizeEtb,
    status: e.status as MatchEscrowRecord['status'],
    participants: Array.isArray(e.participants) ? (e.participants as unknown as MatchEscrowParticipant[]) : [],
    winnerAccountId: e.winnerAccountId ?? null,
    winnerName: e.winnerName ?? null,
    winnerSeat: (e.winnerSeat as MatchEscrowRecord['winnerSeat']) ?? null,
    finalScores: e.finalScores && typeof e.finalScores === 'object' ? (e.finalScores as Record<string, number>) : null,
    tiebreaker: e.tiebreaker ?? null,
    createdAt: iso(e.createdAt),
    startedAt: isoOrNull(e.startedAt),
    endedAt: isoOrNull(e.endedAt),
    reviewedBy: e.reviewedBy ?? null,
    reviewedAt: isoOrNull(e.reviewedAt),
    reviewNote: e.reviewNote ?? null,
  }));

  const jurisdictions: ServerJurisdictionConfig[] = jurisdictionRows.map((j) => ({
    countryCode: j.countryCode,
    regionCode: j.regionCode,
    label: j.label,
    legalSignOff: j.legalSignOff,
    legalDocRef: j.legalDocRef ?? null,
    realMoneyEnabled: j.realMoneyEnabled,
    maxEntryEtb: j.maxEntryEtb,
    requiresKyc: j.requiresKyc,
    retentionYears: j.retentionYears,
    updatedBy: j.updatedBy ?? null,
    updatedAt: iso(j.updatedAt),
  }));

  const geoAttestations: ServerGeoAttestation[] = geoRows.map((g) => ({
    id: g.id,
    accountId: g.accountId,
    displayName: g.displayName,
    countryCode: g.countryCode,
    regionCode: g.regionCode,
    gpsCountryCode: g.gpsCountryCode ?? null,
    timezone: g.timezone ?? null,
    timezoneCountryCode: g.timezoneCountryCode ?? null,
    locale: g.locale ?? null,
    ipHash: g.ipHash,
    deviceId: g.deviceId ?? null,
    source: g.source as ServerGeoAttestation['source'],
    matchStatus: g.matchStatus as ServerGeoAttestation['matchStatus'],
    mismatchReason: g.mismatchReason ?? null,
    vpnSuspected: g.vpnSuspected,
    attestedAt: iso(g.attestedAt),
    expiresAt: iso(g.expiresAt),
  }));

  const antiCheatFlags: ServerAntiCheatFlag[] = antiCheatRows.map((f) => ({
    id: f.id,
    accountId: f.accountId,
    accountName: f.accountName,
    type: f.type as ServerAntiCheatFlag['type'],
    score: f.score,
    components: f.components && typeof f.components === 'object' ? (f.components as ServerAntiCheatFlag['components']) : {},
    status: f.status as ServerAntiCheatFlag['status'],
    reviewedBy: f.reviewedBy ?? null,
    reviewNote: f.reviewNote ?? null,
    reviewedAt: isoOrNull(f.reviewedAt),
    createdAt: iso(f.createdAt),
  }));

  const abandonmentFlags: ServerAbandonmentFlag[] = abandonmentRows.map((f) => ({
    id: f.id,
    accountId: f.accountId,
    matchId: f.matchId,
    reason: f.reason as ServerAbandonmentFlag['reason'],
    createdAt: iso(f.createdAt),
  }));

  const warningFlags: ServerWarningFlag[] = warningRows.map((w) => ({
    id: w.id,
    accountId: w.accountId,
    type: w.type as ServerWarningFlag['type'],
    count: w.count,
    updatedAt: iso(w.updatedAt),
  }));

  const amlRules: ServerAmlRule[] = amlRuleRows.map((r) => {
    const cfg = (r.config && typeof r.config === 'object' ? r.config : {}) as { thresholdValue?: number };
    return {
      id: r.id,
      name: r.name,
      type: r.type as ServerAmlRule['type'],
      severity: r.severity as ServerAmlRule['severity'],
      description: r.description,
      thresholdValue: Number(cfg.thresholdValue ?? 0),
      isActive: r.isActive,
    };
  });

  const sarReports: ServerSarReport[] = sarRows.map((s) => ({
    id: s.id,
    accountId: s.accountId,
    displayName: s.displayName,
    ruleId: s.ruleId,
    ruleName: s.ruleName,
    severity: s.severity as ServerSarReport['severity'],
    triggerData: s.triggerData && typeof s.triggerData === 'object' ? (s.triggerData as Record<string, unknown>) : {},
    status: (s.status === 'SUBMITTED' || s.status === 'FILED' ? 'SUBMITTED' : 'DRAFT'),
    createdAt: iso(s.createdAt),
    filedAt: isoOrNull(s.filedAt),
  }));

  const tournamentTiers: ServerTournamentTier[] = tierRows.map((t) => {
    const payout = Array.isArray(t.payoutStructure) ? (t.payoutStructure as Array<{ place: number; percent: number }>) : [];
    const first = payout.find((p) => p.place === 1)?.percent ?? 0.7;
    const second = payout.find((p) => p.place === 2)?.percent ?? 0.3;
    return {
      id: t.id as ServerTournamentTier['id'],
      name: t.name,
      entryFeeEtb: t.entryFeeEtb,
      minPlayers: t.minPlayers,
      maxPlayers: t.maxPlayers,
      rakePercent: t.rakePercent,
      firstPercent: first,
      secondPercent: second,
      isActive: t.isActive,
    };
  });

  const tournaments: ServerTournament[] = tournamentRows.map((t) => ({
    id: t.id,
    tierId: t.tierId as ServerTournament['tierId'],
    tierName: t.tierName,
    entryFeeEtb: t.entryFeeEtb,
    rakePercent: t.rakePercent,
    status: t.status as ServerTournament['status'],
    prizePoolEtb: t.prizePoolEtb,
    rakeEtb: t.rakeEtb,
    entries: Array.isArray(t.entriesJson) ? (t.entriesJson as unknown as ServerTournamentEntry[]) : [],
    createdAt: iso(t.createdAt),
    endedAt: isoOrNull(t.endedAt),
    reviewedBy: t.reviewedBy ?? null,
  }));

  const regulatoryExports: ServerRegulatoryExport[] = exportRows.map((e) => ({
    id: e.id,
    jurisdiction: e.jurisdiction,
    type: e.type as ServerRegulatoryExport['type'],
    format: e.format === 'JSON' ? 'JSON' : 'CSV',
    rowCount: e.rowCount,
    content: e.content,
    generatedBy: e.generatedBy,
    generatedAt: iso(e.generatedAt),
  }));

  const gauntletRuns: ServerGauntletRun[] = gauntletRows.map((g) => ({
    id: g.id,
    accountId: g.accountId,
    displayName: g.displayName,
    kind: g.kind === 'WEEKLY' ? 'WEEKLY' : 'DAILY',
    dateKey: g.dateKey,
    score: g.score,
    durationMs: g.durationMs,
    completed: g.completed,
    rewardCoins: g.rewardCoins,
    completedAt: iso(g.completedAt ?? g.startedAt),
  }));

  const season = seasonRows[0]
    ? {
        id: seasonRows[0].id,
        name: seasonRows[0].name,
        startsAt: iso(seasonRows[0].startsAt),
        endsAt: iso(seasonRows[0].endsAt),
      }
    : defaults.season;

  const paymentConfigRaw = configMap.get('paymentConfig');
  const paymentConfig: PaymentConfig = {
    ...defaults.paymentConfig,
    ...(paymentConfigRaw && typeof paymentConfigRaw === 'object' ? (paymentConfigRaw as Partial<PaymentConfig>) : {}),
  };

  const superAdminClaimed =
    configMap.get('superAdminClaimed') === true || accounts.some((a) => a.role === 'SUPER_ADMIN');

  const platformFeeBalanceRaw = configMap.get('platformFeeBalanceEtb');
  const platformFeeBalanceEtb =
    typeof platformFeeBalanceRaw === 'number' ? platformFeeBalanceRaw : defaults.platformFeeBalanceEtb;

  // Keep only valid upload attempts referencing real accounts
  const uploadAttempts = uploadAttemptRows
    .filter((u) => accountIdSet.has(u.accountId))
    .map((u) => ({ accountId: u.accountId, createdAt: iso(u.createdAt) }));

  return {
    version: 1,
    superAdminClaimed,
    accounts,
    receipts,
    withdrawals,
    ledger,
    telegramNotifications,
    matches,
    clans,
    auditEvents,
    matchEscrows,
    platformFeeBalanceEtb,
    platformFeePercent: defaults.platformFeePercent,
    jurisdictions: jurisdictions.length > 0 ? jurisdictions : defaults.jurisdictions,
    geoAttestations,
    antiCheatFlags,
    abandonmentFlags,
    warningFlags,
    amlRules: amlRules.length > 0 ? amlRules : defaults.amlRules,
    sarReports,
    tournamentTiers: tournamentTiers.length > 0 ? tournamentTiers : defaults.tournamentTiers,
    tournaments,
    regulatoryExports,
    gauntletRuns,
    season,
    flags,
    paymentConfig,
    uploadAttempts,
  };
}

// =========================================================================
// Snapshot & Atomic Diff Persistence to real Neon Postgres via Prisma
// =========================================================================

export interface SyncSnapshot {
  superAdminClaimed: string;
  platformFeeBalanceEtb: string;
  platformFeePercent: string;
  paymentConfig: string;
  season: string;
  flags: string;
  accounts: Map<string, string>;
  receipts: Map<string, string>;
  withdrawals: Map<string, string>;
  ledgerIds: Set<string>;
  telegramNotificationIds: Set<string>;
  matches: Map<string, string>;
  clans: Map<string, string>;
  auditEventIds: Set<string>;
  matchEscrows: Map<string, string>;
  jurisdictions: Map<string, string>;
  geoAttestationIds: Set<string>;
  antiCheatFlags: Map<string, string>;
  abandonmentFlagIds: Set<string>;
  warningFlags: Map<string, string>;
  amlRules: Map<string, string>;
  sarReports: Map<string, string>;
  tournamentTiers: Map<string, string>;
  tournaments: Map<string, string>;
  regulatoryExportIds: Set<string>;
  gauntletRunIds: Set<string>;
  uploadAttemptKeys: Set<string>;
}

export function takeSnapshot(db: ServerDatabase): SyncSnapshot {
  const mapOf = <T>(arr: T[], keyFn: (x: T) => string): Map<string, string> => {
    const m = new Map<string, string>();
    for (const item of arr) m.set(keyFn(item), stableStringify(item));
    return m;
  };
  return {
    superAdminClaimed: stableStringify(db.superAdminClaimed),
    platformFeeBalanceEtb: stableStringify(db.platformFeeBalanceEtb),
    platformFeePercent: stableStringify(db.platformFeePercent),
    paymentConfig: stableStringify(db.paymentConfig),
    season: stableStringify(db.season),
    flags: stableStringify(db.flags),
    accounts: mapOf(db.accounts, (x) => x.id),
    receipts: mapOf(db.receipts, (x) => x.id),
    withdrawals: mapOf(db.withdrawals, (x) => x.id),
    ledgerIds: new Set(db.ledger.map((x) => x.id)),
    telegramNotificationIds: new Set(db.telegramNotifications.map((x) => x.id)),
    matches: mapOf(db.matches, (x) => x.matchId),
    clans: mapOf(db.clans, (x) => x.id),
    auditEventIds: new Set(db.auditEvents.map((x) => x.id)),
    matchEscrows: mapOf(db.matchEscrows, (x) => x.id),
    jurisdictions: mapOf(db.jurisdictions, jurisdictionKey),
    geoAttestationIds: new Set(db.geoAttestations.map((x) => x.id)),
    antiCheatFlags: mapOf(db.antiCheatFlags, (x) => x.id),
    abandonmentFlagIds: new Set(db.abandonmentFlags.map((x) => x.id)),
    warningFlags: mapOf(db.warningFlags, (x) => x.id),
    amlRules: mapOf(db.amlRules, (x) => x.id),
    sarReports: mapOf(db.sarReports, (x) => x.id),
    tournamentTiers: mapOf(db.tournamentTiers, (x) => x.id),
    tournaments: mapOf(db.tournaments, (x) => x.id),
    regulatoryExportIds: new Set(db.regulatoryExports.map((x) => x.id)),
    gauntletRunIds: new Set(db.gauntletRuns.map((x) => x.id)),
    uploadAttemptKeys: new Set(db.uploadAttempts.map((x) => `${x.accountId}::${x.createdAt}`)),
  };
}

/**
 * Persists every changed/inserted/deleted row inside an atomic Prisma $transaction
 * directly to Neon PostgreSQL. AuditEvent and LedgerEntry are strictly append-only.
 *
 * IMPORTANT: the interactive transaction here carries a LOT of sequential
 * upserts over the network. Prisma's default timeout (5s) is nowhere near
 * enough, and 30s is also often too tight for a first full sync. We pass an
 * explicit 120s budget here; the global default in `prisma.ts` is 60s so
 * short-lived transactions elsewhere stay snappy.
 */
export async function syncDatabaseDiffToPrisma(prev: SyncSnapshot, nextDb: ServerDatabase): Promise<SyncSnapshot> {
  const nextSnap = takeSnapshot(nextDb);

  const ops: Array<(tx: Prisma.TransactionClient) => Promise<unknown>> = [];

  // 1. AppConfig
  if (prev.superAdminClaimed !== nextSnap.superAdminClaimed) {
    ops.push((tx) =>
      tx.appConfig.upsert({
        where: { key: 'superAdminClaimed' },
        create: { key: 'superAdminClaimed', value: toJson(nextDb.superAdminClaimed) },
        update: { value: toJson(nextDb.superAdminClaimed) },
      })
    );
  }
  if (prev.platformFeeBalanceEtb !== nextSnap.platformFeeBalanceEtb) {
    ops.push((tx) =>
      tx.appConfig.upsert({
        where: { key: 'platformFeeBalanceEtb' },
        create: { key: 'platformFeeBalanceEtb', value: toJson(nextDb.platformFeeBalanceEtb) },
        update: { value: toJson(nextDb.platformFeeBalanceEtb) },
      })
    );
  }
  if (prev.platformFeePercent !== nextSnap.platformFeePercent) {
    ops.push((tx) =>
      tx.appConfig.upsert({
        where: { key: 'platformFeePercent' },
        create: { key: 'platformFeePercent', value: toJson(nextDb.platformFeePercent) },
        update: { value: toJson(nextDb.platformFeePercent) },
      })
    );
  }
  if (prev.paymentConfig !== nextSnap.paymentConfig) {
    ops.push((tx) =>
      tx.appConfig.upsert({
        where: { key: 'paymentConfig' },
        create: { key: 'paymentConfig', value: toJson(nextDb.paymentConfig) },
        update: { value: toJson(nextDb.paymentConfig) },
      })
    );
  }

  // 2. Season & FeatureFlags
  if (prev.season !== nextSnap.season) {
    const s = nextDb.season;
    ops.push((tx) =>
      tx.season.upsert({
        where: { id: s.id },
        create: {
          id: s.id,
          name: s.name,
          startsAt: asDate(s.startsAt),
          endsAt: asDate(s.endsAt),
          isActive: true,
        },
        update: {
          name: s.name,
          startsAt: asDate(s.startsAt),
          endsAt: asDate(s.endsAt),
          isActive: true,
        },
      })
    );
  }
  if (prev.flags !== nextSnap.flags) {
    for (const [key, enabled] of Object.entries(nextDb.flags)) {
      ops.push((tx) =>
        tx.featureFlag.upsert({
          where: { key },
          create: { key, enabled: Boolean(enabled) },
          update: { enabled: Boolean(enabled) },
        })
      );
    }
  }

  // 3. Accounts (+ relational Wallet sync so Prisma Studio stays consistent)
  for (const acc of nextDb.accounts) {
    const serialized = nextSnap.accounts.get(acc.id)!;
    if (prev.accounts.get(acc.id) !== serialized) {
      const data = accountToPrismaData(acc);
      ops.push(async (tx) => {
        await tx.account.upsert({
          where: { id: acc.id },
          create: data,
          update: data,
        });
        await tx.wallet.upsert({
          where: { accountId: acc.id },
          create: { accountId: acc.id, balance: Math.round(acc.coinBalance ?? 0) },
          update: { balance: Math.round(acc.coinBalance ?? 0) },
        });
      });
    }
  }
  for (const oldId of prev.accounts.keys()) {
    if (!nextSnap.accounts.has(oldId)) {
      ops.push((tx) => tx.account.deleteMany({ where: { id: oldId } }));
    }
  }

  // 4. DepositReceipts
  for (const r of nextDb.receipts) {
    if (prev.receipts.get(r.id) !== nextSnap.receipts.get(r.id)) {
      const data = receiptToPrismaData(r);
      ops.push((tx) =>
        tx.depositReceipt.upsert({
          where: { id: r.id },
          create: data,
          update: data,
        })
      );
    }
  }
  for (const oldId of prev.receipts.keys()) {
    if (!nextSnap.receipts.has(oldId)) {
      ops.push((tx) => tx.depositReceipt.deleteMany({ where: { id: oldId } }));
    }
  }

  // 5. Withdrawals
  for (const w of nextDb.withdrawals) {
    if (prev.withdrawals.get(w.id) !== nextSnap.withdrawals.get(w.id)) {
      const data = withdrawalToPrismaData(w);
      ops.push((tx) =>
        tx.withdrawalRequest.upsert({
          where: { id: w.id },
          create: data,
          update: data,
        })
      );
    }
  }

  // 6. LedgerEntries (append-only)
  const newLedger = nextDb.ledger.filter((e) => !prev.ledgerIds.has(e.id));
  if (newLedger.length > 0) {
    ops.push(async (tx) => {
      for (const e of newLedger) {
        const wallet = await tx.wallet.upsert({
          where: { accountId: e.accountId },
          create: { accountId: e.accountId, balance: Math.round(e.currency === 'COINS' ? e.balanceAfter : 0) },
          update: {},
        });
        await tx.ledgerEntry.upsert({
          where: { id: e.id },
          create: ledgerToPrismaData(e, wallet.id),
          update: {},
        });
      }
    });
  }

  // 7. TelegramNotifications
  const newNotifs = nextDb.telegramNotifications.filter((n) => !prev.telegramNotificationIds.has(n.id));
  if (newNotifs.length > 0) {
    ops.push((tx) =>
      tx.telegramNotification.createMany({
        data: newNotifs.map((n) => ({
          id: n.id,
          accountId: null,
          type: String(n.category ?? 'INFO'),
          message: String(n.message ?? ''),
          payload: toJson(n),
          createdAt: asDate(n.createdAt),
        })),
        skipDuplicates: true,
      })
    );
  }

  // 8. Matches
  for (const m of nextDb.matches) {
    if (prev.matches.get(m.matchId) !== nextSnap.matches.get(m.matchId)) {
      const data = matchToPrismaData(m);
      ops.push((tx) =>
        tx.match.upsert({
          where: { id: m.matchId },
          create: data,
          update: data,
        })
      );
    }
  }

  // 9. Clans
  for (const c of nextDb.clans) {
    if (prev.clans.get(c.id) !== nextSnap.clans.get(c.id)) {
      const data = clanToPrismaData(c);
      ops.push((tx) =>
        tx.clan.upsert({
          where: { id: c.id },
          create: data,
          update: data,
        })
      );
    }
  }
  for (const oldId of prev.clans.keys()) {
    if (!nextSnap.clans.has(oldId)) {
      ops.push((tx) => tx.clan.deleteMany({ where: { id: oldId } }));
    }
  }

  // 10. AuditEvents (strictly append-only — never update or delete!)
  const newAudits = nextDb.auditEvents.filter((a) => !prev.auditEventIds.has(a.id));
  if (newAudits.length > 0) {
    ops.push((tx) =>
      tx.auditEvent.createMany({
        data: newAudits.map(auditToPrismaData),
        skipDuplicates: true,
      })
    );
  }

  // 11. MatchEscrows
  for (const e of nextDb.matchEscrows) {
    if (prev.matchEscrows.get(e.id) !== nextSnap.matchEscrows.get(e.id)) {
      const data = escrowToPrismaData(e);
      ops.push((tx) =>
        tx.matchEscrow.upsert({
          where: { id: e.id },
          create: data,
          update: data,
        })
      );
    }
  }

  // 12. Jurisdictions
  for (const j of nextDb.jurisdictions) {
    const k = jurisdictionKey(j);
    if (prev.jurisdictions.get(k) !== nextSnap.jurisdictions.get(k)) {
      const data = jurisdictionToPrismaData(j);
      ops.push((tx) =>
        tx.jurisdictionConfig.upsert({
          where: { countryCode_regionCode: { countryCode: data.countryCode, regionCode: data.regionCode ?? 'ALL' } },
          create: data,
          update: data,
        })
      );
    }
  }

  // 13. GeoAttestations
  const newGeos = nextDb.geoAttestations.filter((g) => !prev.geoAttestationIds.has(g.id));
  if (newGeos.length > 0) {
    ops.push((tx) =>
      tx.geoAttestation.createMany({
        data: newGeos.map(geoToPrismaData),
        skipDuplicates: true,
      })
    );
  }

  // 14. AntiCheatFlags
  for (const f of nextDb.antiCheatFlags) {
    if (prev.antiCheatFlags.get(f.id) !== nextSnap.antiCheatFlags.get(f.id)) {
      const data = antiCheatToPrismaData(f);
      ops.push((tx) =>
        tx.antiCheatFlag.upsert({
          where: { id: f.id },
          create: data,
          update: data,
        })
      );
    }
  }

  // 15. AbandonmentFlags
  const newAbandons = nextDb.abandonmentFlags.filter((f) => !prev.abandonmentFlagIds.has(f.id));
  if (newAbandons.length > 0) {
    ops.push((tx) =>
      tx.abandonmentFlag.createMany({
        data: newAbandons.map(abandonmentToPrismaData),
        skipDuplicates: true,
      })
    );
  }

  // 16. WarningFlags
  for (const w of nextDb.warningFlags) {
    if (prev.warningFlags.get(w.id) !== nextSnap.warningFlags.get(w.id)) {
      const data = warningToPrismaData(w);
      ops.push((tx) =>
        tx.warningFlag.upsert({
          where: { id: w.id },
          create: data,
          update: data,
        })
      );
    }
  }

  // 17. AmlRules
  for (const r of nextDb.amlRules) {
    if (prev.amlRules.get(r.id) !== nextSnap.amlRules.get(r.id)) {
      const data = amlRuleToPrismaData(r);
      ops.push((tx) =>
        tx.amlRule.upsert({
          where: { id: r.id },
          create: data,
          update: data,
        })
      );
    }
  }

  // 18. SarReports
  for (const s of nextDb.sarReports) {
    if (prev.sarReports.get(s.id) !== nextSnap.sarReports.get(s.id)) {
      const data = sarToPrismaData(s);
      ops.push((tx) =>
        tx.sarReport.upsert({
          where: { id: s.id },
          create: data,
          update: data,
        })
      );
    }
  }

  // 19. TournamentTiers
  for (const t of nextDb.tournamentTiers) {
    if (prev.tournamentTiers.get(t.id) !== nextSnap.tournamentTiers.get(t.id)) {
      const data = tournamentTierToPrismaData(t);
      ops.push((tx) =>
        tx.tournamentTier.upsert({
          where: { id: t.id },
          create: data,
          update: data,
        })
      );
    }
  }

  // 20. Tournaments
  for (const t of nextDb.tournaments) {
    if (prev.tournaments.get(t.id) !== nextSnap.tournaments.get(t.id)) {
      const data = tournamentToPrismaData(t);
      ops.push((tx) =>
        tx.tournament.upsert({
          where: { id: t.id },
          create: data,
          update: data,
        })
      );
    }
  }

  // 21. RegulatoryExports
  const newExports = nextDb.regulatoryExports.filter((e) => !prev.regulatoryExportIds.has(e.id));
  if (newExports.length > 0) {
    ops.push((tx) =>
      tx.regulatoryExport.createMany({
        data: newExports.map(regExportToPrismaData),
        skipDuplicates: true,
      })
    );
  }

  // 22. GauntletRuns
  const newGauntlets = nextDb.gauntletRuns.filter((g) => !prev.gauntletRunIds.has(g.id));
  if (newGauntlets.length > 0) {
    ops.push((tx) =>
      tx.gauntletRun.createMany({
        data: newGauntlets.map(gauntletRunToPrismaData),
        skipDuplicates: true,
      })
    );
  }

  // 23. UploadAttempts
  const newAttempts = nextDb.uploadAttempts.filter(
    (u) => !prev.uploadAttemptKeys.has(`${u.accountId}::${u.createdAt}`) && nextSnap.accounts.has(u.accountId)
  );
  if (newAttempts.length > 0) {
    ops.push((tx) =>
      tx.uploadAttempt.createMany({
        data: newAttempts.map((u) => ({ accountId: u.accountId, createdAt: asDate(u.createdAt) })),
      })
    );
  }

  if (ops.length === 0) {
    return nextSnap;
  }

  await withPrismaRetry((prisma) =>
    prisma.$transaction(
      async (tx) => {
        for (const op of ops) {
          await op(tx);
        }
      },
      // The diff sync pushes dozens (or hundreds) of sequential upserts over
      // the network to Neon. 30s was getting killed mid-way, which manifests as
      // "Transaction API error: Transaction not found" on the next upsert in
      // the loop. Give it a generous 2-minute budget.
      { maxWait: 15_000, timeout: 120_000 }
    )
  );

  return nextSnap;
}