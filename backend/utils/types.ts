import type {
  AdminBankAccount,
  BankCode,
  CosmeticType,
  DepositReceipt,
  FeatureFlags,
  ManualWithdrawal,
  MatchRecord,
  PaymentConfig,
  PlayerId,
  PowerUpType,
  TelegramNotification,
} from '../shared/game/types.ts';

export interface ServerAccount {
  id: string;
  email: string;
  phone: string;
  displayName: string;
  passwordHash: string; // scrypt: salt:hash
  role: 'GUEST' | 'PLAYER' | 'ADMIN' | 'SUPER_ADMIN';
  isGuest?: boolean;
  authProvider?: 'LOCAL' | 'GOOGLE' | 'OIDC' | 'GUEST';
  authProviderSubject?: string | null;
  enabled: boolean;
  assignedBanks: AdminBankAccount[];
  telegramChatId: string | null;
  telegramHandle: string | null;
  telegramLinkCode: string;
  telegramLinkedAt: string | null;
  telegramOtpHash: string | null;
  telegramOtpExpiresAt: string | null;
  telegramOtpAttempts: number;
  // Game progression
  rating: number;
  rd: number;
  volatility: number;
  wins: number;
  losses: number;
  winStreak: number;
  bestWinStreak: number;
  totalHomesClaimed: number;
  premiumHomesClaimed: number;
  claimedMilestones: number[];
  // Line Coins wallet (non-withdrawable virtual currency)
  coinBalance: number;
  inventory: Record<PowerUpType, number>;
  defaultLoadout: PowerUpType[];
  ownedCosmetics: string[];
  equippedCosmetics: Partial<Record<CosmeticType, string>>;
  activeClanId: string | null;
  dailyDonatedCoins: number;
  // Real ETB Wallet
  availableEtb: number;
  bonusEtb: number;
  lockedEtb: number;
  wageringRequiredEtb: number;
  wageringDoneEtb: number;
  roundsSinceLastDeposit: number;
  depositStrikes: number;
  depositsFrozen: boolean;
  dailyDepositLimitEtb: number;
  dailyLossLimitEtb: number;
  selfExcludedUntil: string | null;
  vipTier: 'BRONZE' | 'SILVER' | 'GOLD' | 'PLATINUM';
  knownPayoutAccounts: Array<{ bankCode: BankCode; accountNumber: string; addedAt: string }>;
  // Compliance & Geolocation
  kycStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_REVIEW';
  kycFullName: string;
  kycVerifiedAt: string | null;
  sanctionsCleared: boolean;
  countryCode: string | null;
  regionCode: string | null;
  geoVerifiedAt: string | null;
  geoMatchStatus: 'VERIFIED' | 'MISMATCH' | 'UNVERIFIED';
  deviceId: string | null;
  ipHash: string | null;
  refreshTokenVersion: number;
  turnTimingsMs: number[];
  createdAt: string;
  lastSeenAt: string;
}

export interface ServerLedgerEntry {
  id: string;
  accountId: string;
  currency: 'COINS' | 'ETB';
  bucket: 'available' | 'bonus' | 'locked';
  delta: number;
  reason: string;
  externalId: string | null;
  balanceAfter: number;
  note: string | null;
  createdAt: string;
}

export interface ServerReceiptRecord extends DepositReceipt {
  storageKind: 'local' | 'cloudinary';
  storageKey: string; // local relative filename or cloudinary public_id
  uploadTimestamp: string;
}

export interface ServerWithdrawalRecord extends ManualWithdrawal {
  payoutProofStorageKind?: 'local' | 'cloudinary';
  payoutProofStorageKey?: string;
}

export interface ServerAuditEvent {
  id: string;
  matchId: string | null;
  accountId: string | null;
  type: string;
  payload: Record<string, unknown>;
  signature: string; // server HMAC-SHA256
  createdAt: string;
}

export interface ServerClan {
  id: string;
  name: string;
  tag: string;
  description: string;
  ownerId: string;
  maxMembers: number;
  members: Array<{ accountId: string; name: string; role: 'OWNER' | 'OFFICER' | 'MEMBER'; homesContributed: number; coinsDonated: number; joinedAt: string }>;
  weeklyHomes: number;
  coinPool: number;
  weekKey: string;
  createdAt: string;
}

export interface MatchEscrowParticipant {
  accountId: string;
  displayName: string;
  seat: PlayerId;
  stakeEtb: number;
  lockedAt: string;
  refundedAt?: string;
}

export interface MatchEscrowRecord {
  id: string;
  roomId: string;
  roomCode: string;
  roomTitle: string;
  matchId: string | null;
  gridSize: number;
  maxPlayers: number;
  entryFeeEtb: number;
  platformFeePercent: number;
  totalEscrowedEtb: number;
  platformFeeEtb: number;
  winnerPrizeEtb: number;
  status: 'OPEN' | 'IN_PLAY' | 'PENDING_ADMIN_APPROVAL' | 'DISTRIBUTED' | 'REFUNDED' | 'CANCELLED';
  participants: MatchEscrowParticipant[];
  winnerAccountId: string | null;
  winnerName: string | null;
  winnerSeat: PlayerId | null;
  finalScores: Record<string, number> | null;
  tiebreaker: string | null;
  createdAt: string;
  startedAt: string | null;
  endedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

export interface ServerJurisdictionConfig {
  countryCode: string; // ISO 3166-1 alpha-2
  regionCode: string;  // 'ALL' or ISO 3166-2 region
  label: string;
  legalSignOff: boolean;
  legalDocRef: string | null;
  realMoneyEnabled: boolean; // Controlled strictly by SUPER_ADMIN
  maxEntryEtb: number;
  requiresKyc: boolean;
  retentionYears: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface ServerGeoAttestation {
  id: string;
  accountId: string;
  displayName: string;
  countryCode: string;
  regionCode: string;
  gpsCountryCode: string | null;
  timezone: string | null;
  timezoneCountryCode: string | null;
  locale: string | null;
  ipHash: string;
  deviceId: string | null;
  source: 'HEADER' | 'IPGEO_API' | 'GPS_CROSS_CHECK' | 'SELF_DECLARED_DEV';
  matchStatus: 'VERIFIED' | 'MISMATCH' | 'UNVERIFIED';
  mismatchReason: string | null;
  vpnSuspected: boolean;
  attestedAt: string;
  expiresAt: string;
}

export interface ServerAntiCheatFlag {
  id: string;
  accountId: string;
  accountName: string;
  type: 'COLLUSION' | 'BOT' | 'MULTI_ACCOUNT';
  score: number;
  components: {
    bcs?: number;
    cbi?: number;
    ari?: number;
    ariPeer?: string;
    medianMs?: number;
    varianceRatio?: number;
    sharedDevice?: boolean;
    sharedIp?: boolean;
  };
  status: 'SHADOW' | 'REVIEW' | 'CONFIRMED' | 'CLEARED';
  reviewedBy: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface ServerAbandonmentFlag {
  id: string;
  accountId: string;
  matchId: string;
  reason: 'GRACE_EXPIRED' | 'REPEATED_TIMEOUT';
  createdAt: string;
}

export interface ServerWarningFlag {
  id: string;
  accountId: string;
  type: 'TIMEOUT_REPEATED' | 'ABANDONMENT_REPEATED';
  count: number;
  updatedAt: string;
}

export interface ServerAmlRule {
  id: string;
  name: string;
  type: 'VELOCITY' | 'STRUCTURING' | 'SANCTIONS' | 'BEHAVIORAL' | 'ROUND_NUMBER';
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  thresholdValue: number;
  isActive: boolean;
}

export interface ServerSarReport {
  id: string;
  accountId: string;
  displayName: string;
  ruleId: string;
  ruleName: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  triggerData: Record<string, unknown>;
  status: 'DRAFT' | 'SUBMITTED';
  createdAt: string;
  filedAt: string | null;
}

export interface ServerTournamentTier {
  id: 'MICRO' | 'STANDARD' | 'HIGH_STAKES';
  name: string;
  entryFeeEtb: number;
  minPlayers: number;
  maxPlayers: number;
  rakePercent: number;
  firstPercent: number;
  secondPercent: number;
  isActive: boolean;
}

export interface ServerTournamentEntry {
  accountId: string;
  displayName: string;
  escrowTxnId: string;
  totalHomes: number;
  prizeEtb: number;
  status: 'PAID' | 'REFUNDED' | 'WINNER';
  enteredAt: string;
}

export interface ServerTournament {
  id: string;
  tierId: 'MICRO' | 'STANDARD' | 'HIGH_STAKES';
  tierName: string;
  entryFeeEtb: number;
  rakePercent: number;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  prizePoolEtb: number;
  rakeEtb: number;
  entries: ServerTournamentEntry[];
  createdAt: string;
  endedAt: string | null;
  reviewedBy: string | null;
}

export interface ServerRegulatoryExport {
  id: string;
  jurisdiction: string;
  type: 'TRANSACTIONS' | 'MATCHES' | 'KYC_SUMMARY' | 'SAR_SUMMARY' | 'GEO_COMPLIANCE';
  format: 'CSV' | 'JSON';
  rowCount: number;
  content: string;
  generatedBy: string;
  generatedAt: string;
}

export interface ServerGauntletRun {
  id: string;
  accountId: string;
  displayName: string;
  kind: 'DAILY' | 'WEEKLY';
  dateKey: string;
  score: number;
  durationMs: number;
  completed: boolean;
  rewardCoins: number;
  completedAt: string;
}

export interface ServerDatabase {
  version: number;
  superAdminClaimed: boolean;
  accounts: ServerAccount[];
  receipts: ServerReceiptRecord[];
  withdrawals: ServerWithdrawalRecord[];
  ledger: ServerLedgerEntry[];
  telegramNotifications: TelegramNotification[];
  matches: MatchRecord[];
  clans: ServerClan[];
  auditEvents: ServerAuditEvent[];
  matchEscrows: MatchEscrowRecord[];
  platformFeeBalanceEtb: number;
  platformFeePercent: number;
  jurisdictions: ServerJurisdictionConfig[];
  geoAttestations: ServerGeoAttestation[];
  antiCheatFlags: ServerAntiCheatFlag[];
  abandonmentFlags: ServerAbandonmentFlag[];
  warningFlags: ServerWarningFlag[];
  amlRules: ServerAmlRule[];
  sarReports: ServerSarReport[];
  tournamentTiers: ServerTournamentTier[];
  tournaments: ServerTournament[];
  regulatoryExports: ServerRegulatoryExport[];
  gauntletRuns: ServerGauntletRun[];
  season: { id: string; name: string; startsAt: string; endsAt: string };
  flags: FeatureFlags;
  paymentConfig: PaymentConfig;
  uploadAttempts: Array<{ accountId: string; createdAt: string }>;
}
