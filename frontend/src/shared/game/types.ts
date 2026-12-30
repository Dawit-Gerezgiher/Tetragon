export type PlayerId =
  | 'P1'
  | 'P2'
  | 'P3'
  | 'P4'
  | 'P5'
  | 'P6'
  | 'P7'
  | 'P8'
  | 'P9'
  | 'P10'
  | 'P11'
  | 'P12';
export const MAX_ONLINE_PLAYERS = 12;
export const ALL_PLAYER_IDS: PlayerId[] = [
  'P1',
  'P2',
  'P3',
  'P4',
  'P5',
  'P6',
  'P7',
  'P8',
  'P9',
  'P10',
  'P11',
  'P12',
];
export type GameMode = 'AI' | 'LOCAL' | 'PVP_SIM';
export type AiDifficulty = 'ROOKIE' | 'PRO' | 'MASTER';
export type MatchPhase = 'ACTIVE' | 'SUDDEN_DEATH' | 'ENDED';
export type GridSize = number; // Supports 3x3 through 20x20
export const MIN_GRID_SIZE = 3;
export const MAX_GRID_SIZE = 20;
export const GRID_SIZE_OPTIONS: number[] = Array.from(
  { length: MAX_GRID_SIZE - MIN_GRID_SIZE + 1 },
  (_, i) => MIN_GRID_SIZE + i
);
export type MatchTier = 'FREE' | 'MICRO' | 'STANDARD' | 'HIGH_STAKES';

export type PowerUpType = 'HAMMER' | 'BOMB' | 'SHIELD' | 'SWAP';
export const ALL_POWERUPS: PowerUpType[] = ['HAMMER', 'BOMB', 'SHIELD', 'SWAP'];
export type PowerUpMode = 'ALL_4' | 'CLASSIC_2' | 'NONE';

export const PLAYER_PALETTE: Record<
  PlayerId,
  {
    colorHex: string;
    hex: string;
    lightHex: string;
    softBg: string;
    borderClass: string;
    textClass: string;
    badge: string;
    label: string;
    defaultName: string;
  }
> = {
  P1: {
    colorHex: '#2DD4BF',
    hex: '#2DD4BF',
    lightHex: '#99F6E4',
    softBg: 'rgba(45, 212, 191, 0.22)',
    borderClass: 'border-teal-400',
    textClass: 'text-teal-300',
    badge: '1',
    label: 'Player 1',
    defaultName: 'Player 1',
  },
  P2: {
    colorHex: '#FB7185',
    hex: '#FB7185',
    lightHex: '#FECDD3',
    softBg: 'rgba(251, 113, 133, 0.22)',
    borderClass: 'border-rose-400',
    textClass: 'text-rose-300',
    badge: '2',
    label: 'Player 2',
    defaultName: 'Player 2',
  },
  P3: {
    colorHex: '#F59E0B',
    hex: '#F59E0B',
    lightHex: '#FDE68A',
    softBg: 'rgba(245, 158, 11, 0.22)',
    borderClass: 'border-amber-400',
    textClass: 'text-amber-300',
    badge: '3',
    label: 'Player 3',
    defaultName: 'Player 3',
  },
  P4: {
    colorHex: '#818CF8',
    hex: '#818CF8',
    lightHex: '#C7D2FE',
    softBg: 'rgba(129, 140, 248, 0.22)',
    borderClass: 'border-indigo-400',
    textClass: 'text-indigo-300',
    badge: '4',
    label: 'Player 4',
    defaultName: 'Player 4',
  },
  P5: {
    colorHex: '#34D399',
    hex: '#34D399',
    lightHex: '#A7F3D0',
    softBg: 'rgba(52, 211, 153, 0.22)',
    borderClass: 'border-emerald-400',
    textClass: 'text-emerald-300',
    badge: '5',
    label: 'Player 5',
    defaultName: 'Player 5',
  },
  P6: {
    colorHex: '#E879F9',
    hex: '#E879F9',
    lightHex: '#F5D0FE',
    softBg: 'rgba(232, 121, 249, 0.22)',
    borderClass: 'border-fuchsia-400',
    textClass: 'text-fuchsia-300',
    badge: '6',
    label: 'Player 6',
    defaultName: 'Player 6',
  },
  P7: {
    colorHex: '#38BDF8',
    hex: '#38BDF8',
    lightHex: '#BAE6FD',
    softBg: 'rgba(56, 189, 248, 0.22)',
    borderClass: 'border-sky-400',
    textClass: 'text-sky-300',
    badge: '7',
    label: 'Player 7',
    defaultName: 'Player 7',
  },
  P8: {
    colorHex: '#A3E635',
    hex: '#A3E635',
    lightHex: '#D9F99D',
    softBg: 'rgba(163, 230, 53, 0.22)',
    borderClass: 'border-lime-400',
    textClass: 'text-lime-300',
    badge: '8',
    label: 'Player 8',
    defaultName: 'Player 8',
  },
  P9: {
    colorHex: '#FB923C',
    hex: '#FB923C',
    lightHex: '#FED7AA',
    softBg: 'rgba(251, 146, 60, 0.22)',
    borderClass: 'border-orange-400',
    textClass: 'text-orange-300',
    badge: '9',
    label: 'Player 9',
    defaultName: 'Player 9',
  },
  P10: {
    colorHex: '#F472B6',
    hex: '#F472B6',
    lightHex: '#FBCFE8',
    softBg: 'rgba(244, 114, 182, 0.22)',
    borderClass: 'border-pink-400',
    textClass: 'text-pink-300',
    badge: '10',
    label: 'Player 10',
    defaultName: 'Player 10',
  },
  P11: {
    colorHex: '#22D3EE',
    hex: '#22D3EE',
    lightHex: '#A5F3FC',
    softBg: 'rgba(34, 211, 238, 0.22)',
    borderClass: 'border-cyan-400',
    textClass: 'text-cyan-300',
    badge: '11',
    label: 'Player 11',
    defaultName: 'Player 11',
  },
  P12: {
    colorHex: '#FACC15',
    hex: '#FACC15',
    lightHex: '#FEF08A',
    softBg: 'rgba(250, 204, 21, 0.22)',
    borderClass: 'border-yellow-400',
    textClass: 'text-yellow-300',
    badge: '12',
    label: 'Player 12',
    defaultName: 'Player 12',
  },
};

export type ErrorCode =
  | 'ERR_MOVE_NOT_YOUR_TURN'
  | 'ERR_MOVE_EDGE_INVALID'
  | 'ERR_MOVE_EDGE_OCCUPIED'
  | 'ERR_MOVE_MATCH_ENDED'
  | 'ERR_POWERUP_NOT_OWNED'
  | 'ERR_POWERUP_PHASE_INVALID'
  | 'ERR_POWERUP_TARGET_INVALID'
  | 'ERR_POWERUP_ALREADY_USED_TURN'
  | 'ERR_POWERUP_REAL_MONEY_BLOCKED'
  | 'ERR_LOADOUT_TOO_MANY'
  | 'ERR_WALLET_INSUFFICIENT'
  | 'ERR_COSMETIC_OWNED'
  | 'ERR_CLAN_FULL'
  | 'ERR_CLAN_NAME_TAKEN'
  | 'ERR_CLAN_TAG_TAKEN'
  | 'ERR_CLAN_DONATION_CAP'
  | 'ERR_RATE_LIMITED'
  | 'ERR_AUTH_OTP_EXPIRED'
  | 'ERR_AUTH_OTP_ATTEMPTS'
  | 'ERR_AUTH_REFRESH_REUSED'
  | 'ERR_JURISDICTION_NOT_ENABLED'
  | 'ERR_KYC_NOT_APPROVED'
  | 'ERR_SANCTIONS_HIT'
  | 'ERR_VELOCITY_LIMIT'
  | 'ERR_ANTICHEAT_HELD';

export interface PowerUpMeta {
  type: PowerUpType;
  label: string;
  shortDesc: string;
  rule: string;
  priceCoins: number;
  targetKind: 'EDGE_EMPTY' | 'HOME_PREMIUM_UNCLAIMED' | 'HOME_SWAP_PAIR' | 'EDGE_REMOVABLE';
}

export const POWERUP_CATALOG: Record<PowerUpType, PowerUpMeta> = {
  HAMMER: {
    type: 'HAMMER',
    label: 'Hammer',
    shortDesc: 'Place one extra line',
    rule: 'Applies one legal edge without granting an extra turn, even if it completes a home. One power-up per turn.',
    priceCoins: 1050,
    targetKind: 'EDGE_EMPTY',
  },
  SHIELD: {
    type: 'SHIELD',
    label: 'Shield',
    shortDesc: 'Protect a premium home (3 turns)',
    rule: 'Locks an unclaimed premium home so your opponent cannot claim it for 3 turns.',
    priceCoins: 1150,
    targetKind: 'HOME_PREMIUM_UNCLAIMED',
  },
  SWAP: {
    type: 'SWAP',
    label: 'Swap',
    shortDesc: 'Upgrade a claimed home',
    rule: 'Beneficial swap per v3 §3.3: trades one of your lower-value claimed homes for an opponent higher-value claimed home (ownValue < opponentValue).',
    priceCoins: 1350,
    targetKind: 'HOME_SWAP_PAIR',
  },
  BOMB: {
    type: 'BOMB',
    label: 'Bomb',
    shortDesc: 'Remove an unclaimed line',
    rule: 'Removes a placed line whose adjacent homes are both unclaimed, reopening a chain. Disabled in SUDDEN_DEATH.',
    priceCoins: 1500,
    targetKind: 'EDGE_REMOVABLE',
  },
};

export interface HomeCell {
  id: string; // "r,c"
  row: number;
  col: number;
  ownerId: PlayerId | null;
  value: number; // 1, 2, 3, or 5
  isPremium: boolean;
  shieldedBy: PlayerId | null;
  shieldedUntilTurn: number | null;
}

export interface PlayerScore {
  homes: number;
  premiumHomes: number;
  totalPoints: number;
}

export interface StreakState {
  count: number; // consecutive turns claiming >=1 home
  misses: number; // consecutive empty turns (resets at 3)
  fireActive: boolean; // triggered at count >= 3
  lastClaimTurn: number | null;
}

export interface ChainInfo {
  id: number;
  homeIds: string[];
  length: number;
  isCapturableNow: boolean;
}

export interface GameRoomState {
  matchId: string;
  mode: GameMode;
  aiDifficulty: AiDifficulty;
  gridSize: GridSize;
  seed: number;
  phase: MatchPhase;
  turnNumber: number;
  activePlayer: PlayerId;
  playerOrder: PlayerId[];
  playerNames: Record<PlayerId, string>;
  powerUpMode: PowerUpMode;
  turnTimer: number;
  turnDuration: number;
  lines: Record<string, PlayerId | null>;
  homes: Record<string, HomeCell>;
  scores: Record<PlayerId, PlayerScore>;
  loadouts: Record<PlayerId, PowerUpType[]>;
  powerUpUsedThisTurn: boolean;
  streaks: Record<PlayerId, StreakState>;
  winner: PlayerId | null;
  tiebreaker?: 'SUDDEN_DEATH' | 'SUDDEN_DEATH_TIMEOUT';
  lastEdgeId: string | null;
  lastClaimedHomeIds: string[];
  stats: {
    doubleCrosses: number;
    chainsForced: number;
    movesCount: number;
    rejections: number;
  };
  modifier?: string;
  noExtraTurnModifier?: boolean;
  gauntletId?: string;
  suddenDeathTriggered: boolean;
  presence: Record<PlayerId, { connected: boolean; graceRemaining: number }>;
  p1TurnTimingsMs: number[];
  lastTurnStartedAt: number;
}

export type ProtocolDirection = 'C->S' | 'S->C';

export type ProtocolMessageType =
  | 'DRAW_LINE'
  | 'USE_POWERUP'
  | 'EMOTE'
  | 'STATE_PATCH'
  | 'MOVE_ACCEPTED'
  | 'MOVE_REJECTED'
  | 'TURN_CHANGED'
  | 'POWERUP_ACTIVATED'
  | 'SUDDEN_DEATH_START'
  | 'MATCH_ENDED';

export interface ProtocolLogEntry {
  id: string;
  timestamp: string;
  direction: ProtocolDirection;
  type: ProtocolMessageType;
  summary: string;
  errorCode?: ErrorCode;
  payload: Record<string, unknown>;
}

export type RankTier = 'Bronze' | 'Silver' | 'Gold' | 'Diamond' | 'Master';

export interface GauntletStage {
  id: string;
  kind: 'DAILY' | 'WEEKLY';
  index: number;
  title: string;
  gridSize: GridSize;
  premiumRatio: number;
  aiDifficulty: AiDifficulty;
  modifier: string;
  rewardCoins: number;
  rewardPowerUp?: PowerUpType;
  rewardCosmeticId?: string;
  allowPowerUps: boolean;
  allPremium2x?: boolean;
  shortTimer15s?: boolean;
  noExtraTurn?: boolean;
}

// --- Phase 2: Accounts, Match History, Clans, Abandonment ---
export interface AccountInfo {
  id: string;
  displayName: string;
  email: string;
  provider: 'DEV' | 'GOOGLE' | 'APPLE' | 'EMAIL_OTP';
  locale: string;
  deviceId: string;
  ipHash: string;
  sessionToken: string;
  refreshTokenVersion: number;
  lastSeenAt: string;
}

export interface RecordedMoveEvent {
  seq: number;
  type: 'DRAW_LINE' | 'USE_POWERUP' | 'TIMEOUT_AUTO_PLAY';
  player: PlayerId;
  edgeId?: string;
  homeId?: string;
  ownHomeId?: string;
  oppHomeId?: string;
  powerUpType?: PowerUpType;
  timestamp: string;
  timingMs?: number;
}

export interface MatchRecord {
  matchId: string;
  gridSize: GridSize;
  seed: number;
  premiumRatio?: number;
  allPremium2x?: boolean;
  mode: GameMode;
  aiDifficulty: AiDifficulty;
  p1Score: number;
  p2Score: number;
  p1Homes: number;
  winner: PlayerId;
  tiebreaker?: 'SUDDEN_DEATH' | 'SUDDEN_DEATH_TIMEOUT';
  startedAt: string;
  endedAt: string;
  events: RecordedMoveEvent[];
  p1InitialLoadout: PowerUpType[];
  p2InitialLoadout: PowerUpType[];
  signature?: string;
}

export interface AbandonmentFlag {
  id: string;
  accountId: string;
  matchId: string;
  reason: 'GRACE_EXPIRED' | 'REPEATED_TIMEOUT';
  createdAt: string;
}

export interface ClanMember {
  accountId: string;
  name: string;
  role: 'OWNER' | 'OFFICER' | 'MEMBER';
  homesContributed: number;
  coinsDonated: number;
  joinedAt: string;
}

export interface ClanLedgerEntry {
  id: string;
  clanId: string;
  delta: number;
  reason: 'MEMBER_CONTRIBUTION' | 'CLAN_REWARD' | 'DISBAND_REFUND';
  accountId?: string;
  balanceAfter: number;
  createdAt: string;
}

export interface Clan {
  id: string;
  name: string;
  tag: string;
  description: string;
  ownerId: string;
  maxMembers: number;
  members: ClanMember[];
  weeklyHomes: number;
  coinPool: number;
  ledger: ClanLedgerEntry[];
  weekKey: string;
}

// --- Phase 3: Wallet Ledger, Cosmetics, Power-Ups, Territory, Audit, Anti-Cheat ---
export interface LedgerEntry {
  id: string;
  delta: number;
  reason:
    | 'INITIAL_GRANT'
    | 'MATCH_WIN'
    | 'MATCH_LOSS'
    | 'GAUNTLET_REWARD'
    | 'TERRITORY_MILESTONE'
    | 'COSMETIC_PURCHASE'
    | 'POWERUP_PURCHASE'
    | 'CLAN_DONATION'
    | 'CLAN_REWARD';
  refId?: string;
  balanceAfter: number;
  createdAt: string;
}

export type CosmeticType =
  | 'LINE_SKIN'
  | 'HOME_EFFECT'
  | 'EMOTE_PACK'
  | 'BADGE_FRAME'
  | 'TITLE'
  | 'BOARD_THEME'
  | 'VICTORY_BANNER'
  | 'CLAN_BADGE';
export type CosmeticRarity = 'COMMON' | 'RARE' | 'EPIC' | 'LEGENDARY';

export interface CosmeticItem {
  id: string;
  type: CosmeticType;
  name: string;
  description: string;
  priceCoins: number;
  rarity: CosmeticRarity;
  colorHex: string;
  secondaryHex?: string;
  style?: string;
  titleText?: string;
  achievementTag?: string;
  emotes?: string[];
}

export interface PowerUpUsageRecord {
  id: string;
  matchId: string;
  type: PowerUpType;
  turnIndex: number;
  target?: string;
  createdAt: string;
}

export interface AuditEvent {
  id: string;
  matchId?: string;
  accountId?: string;
  type: string;
  payload: Record<string, unknown>;
  signature: string; // HMAC-SHA256 hex digest
  createdAt: string;
}

export interface AntiCheatFlag {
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
  };
  status: 'SHADOW' | 'REVIEW' | 'CONFIRMED' | 'CLEARED';
  reviewNote?: string;
  reviewedAt?: string;
  createdAt: string;
}

// --- Phase 4: Compliance, Escrow, Tournaments, Payouts, AML, Reporting ---
export interface JurisdictionConfig {
  countryCode: string;
  regionCode: string;
  label: string;
  legalSignOff: boolean;
  legalDocRef?: string;
  realMoneyEnabled: boolean;
  maxEntryCents: number;
  requiresKyc: boolean;
}

export interface KycRecord {
  accountId: string;
  provider: 'STRIPE_IDENTITY' | 'ONFIDO' | 'JUMIO';
  status: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_REVIEW';
  fullName: string;
  verifiedAt?: string;
  sanctionsCleared: boolean;
}

export interface GeoAttestation {
  attestationId: string;
  countryCode: string;
  regionCode: string;
  ipHash: string;
  attestedAt: string;
  expiresAt: string;
}

export interface EscrowTransaction {
  id: string;
  accountId: string;
  type: 'ENTRY_DEPOSIT' | 'PRIZE_PAYOUT' | 'REFUND' | 'WITHDRAWAL' | 'RAKE';
  amountCents: number;
  status: 'PENDING' | 'SUCCEEDED' | 'FAILED' | 'REVERSED';
  tournamentId?: string;
  note?: string;
  createdAt: string;
}

export interface TournamentTierConfig {
  id: 'MICRO' | 'STANDARD' | 'HIGH_STAKES';
  name: string;
  entryFeeCents: number;
  maxPlayers: number;
  rakePercent: number;
  firstPercent: number;
  secondPercent: number;
}

export interface TournamentRecord {
  id: string;
  tierId: 'MICRO' | 'STANDARD' | 'HIGH_STAKES';
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  entrants: string[];
  prizePoolCents: number;
  rakeCents: number;
  leaderboard: Array<{ rank: number; accountId: string; totalHomes: number; prizeCents: number }>;
  createdAt: string;
  endedAt?: string;
}

export interface WithdrawalRequest {
  id: string;
  accountId: string;
  amountCents: number;
  status: 'PENDING' | 'APPROVED' | 'PAID' | 'REJECTED';
  holdReason?: string;
  reviewNote?: string;
  createdAt: string;
}

export interface AmlRule {
  id: string;
  name: string;
  type: 'VELOCITY' | 'STRUCTURING' | 'SANCTIONS' | 'BEHAVIORAL' | 'ROUND_NUMBER';
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  isActive: boolean;
}

export interface SarReport {
  id: string;
  accountId: string;
  ruleId: string;
  ruleName: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  triggerData: Record<string, unknown>;
  status: 'DRAFT' | 'SUBMITTED';
  createdAt: string;
  filedAt?: string;
}

export interface RegulatoryExport {
  id: string;
  jurisdiction: string;
  type: 'TRANSACTIONS' | 'MATCHES' | 'KYC_SUMMARY' | 'SAR_SUMMARY';
  format: 'CSV' | 'JSON';
  rowCount: number;
  content: string;
  generatedAt: string;
}

// --- Cross-Cutting: Feature Flags ---
export interface FeatureFlags {
  FEATURE_POWERUPS: boolean;
  FEATURE_CLANS: boolean;
  FEATURE_COSMETICS: boolean;
  FEATURE_REAL_MONEY: boolean;
  FEATURE_SUDDEN_DEATH: boolean;
  FEATURE_ANTI_CHEAT: boolean;
}

export interface MatchRewardSummary {
  won: boolean;
  ratingBefore: number;
  ratingAfter: number;
  ratingDelta: number;
  streakMultiplier: number;
  streakFireBonus: boolean;
  coinsEarned: number;
  earnedPowerUp: PowerUpType | null;
  gauntletCompletedTitle: string | null;
  milestonesClaimed: number[];
  rankBefore: RankTier;
  rankAfter: RankTier;
}

// --- Manual Payments, Multi-Admin, ETB Wallet, Withdrawals & Telegram ---
export type BankCode =
  | 'TELEBIRR'
  | 'CBE_BIRR'
  | 'CBE_BANK'
  | 'BOA'
  | 'DASHEN'
  | 'AWASH'
  | 'MPESA';

export interface BankMeta {
  code: BankCode;
  envPrefix: string;
  name: string;
  initials: string;
  badgeColor: string;
  instructions: (amountEtb: number, accountNumber: string, accountName: string, refCode: string) => string[];
}

export interface PaymentConfig {
  minDepositEtb: number;
  maxDepositEtb: number;
  expiryHours: number;
  amountToleranceEtb: number;
  maxUploadsPerHour: number;
  maxUploadsPerDay: number;
  maxReceiptSizeMb: number;
  dualApprovalDepositEtb: number;
  dualApprovalWithdrawalEtb: number;
}

export interface AdminBankAccount {
  id: string;
  bankCode: BankCode;
  accountNumber: string;
  accountName: string;
  enabled: boolean;
  label?: string;
}

export interface AdminUser {
  id: string;
  name: string;
  email: string;
  role: 'SUPER_ADMIN' | 'ADMIN';
  enabled: boolean;
  assignedBanks: AdminBankAccount[];
  createdAt: string;
}

export type DepositReceiptStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'AUTO_FLAGGED';
export type AmountVerificationStatus = 'exact' | 'underpaid' | 'overpaid' | 'unknown';
export type ReceiptRiskLevel = 'clean' | 'low' | 'medium' | 'high';

export interface DepositReceipt {
  id: string;
  accountId: string;
  playerName: string;
  playerPhone: string;
  bankCode: BankCode;
  referenceCode: string; // e.g. XF-7Q4K9M
  declaredAmountEtb: number;
  detectedAmountEtb: number | null;
  adjustedAmountEtb: number | null;
  adjustmentReason?: string;
  amountStatus: AmountVerificationStatus;
  extractedReference: string | null;
  manualReferenceUsed: boolean;
  ocrStatus: 'REF_FOUND' | 'REF_NOT_FOUND' | 'OCR_FAILED' | 'PDF_NO_TEXT';
  pdfNoTextLayer: boolean;
  receiptDateIso: string | null;
  freshnessStatus: 'PASS' | 'WARN' | 'FAIL_STALE' | 'FAIL_FUTURE';
  fileName: string;
  fileSizeBytes: number;
  magicType: 'jpeg' | 'png' | 'pdf';
  fileHashSha256: string;
  pHash: string;
  cloudinaryPublicId: string;
  previewDataUrl?: string; // local sandbox preview only (validated data:image/*)
  status: DepositReceiptStatus;
  riskFlags: string[];
  riskLevel: ReceiptRiskLevel;
  assignedAdminId: string | null;
  assignedAdminName: string | null;
  assignedBankAccount: {
    bankCode: BankCode;
    accountNumber: string;
    accountName: string;
  };
  firstApprovedBy?: string;
  firstApprovedAt?: string;
  secondApprovedBy?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  statementVerified?: boolean;
  adminNote?: string;
  ipAddress: string;
  userAgent: string;
  createdAt: string;
  expiresAt: string;
}

export interface ManualWithdrawal {
  id: string;
  accountId: string;
  playerName: string;
  bankCode: BankCode;
  accountHolderName: string;
  accountNumber: string;
  amountEtb: number;
  status: 'PENDING' | 'APPROVED' | 'PAID' | 'REJECTED';
  telegramOtpVerified: boolean;
  isNewAccount: boolean;
  newAccountHoldUntil?: string;
  payoutTxnId?: string;
  payoutProofPublicId?: string;
  payoutProofFileName?: string;
  firstApprovedBy?: string;
  secondApprovedBy?: string;
  reviewedBy?: string;
  adminNote?: string;
  createdAt: string;
  reviewedAt?: string;
}

export interface EtbLedgerEntry {
  id: string;
  deltaEtb: number;
  bucket: 'available' | 'bonus' | 'locked';
  reason:
    | 'INITIAL_SEED'
    | 'DEPOSIT'
    | 'WITHDRAWAL_LOCK'
    | 'WITHDRAWAL_PAID'
    | 'WITHDRAWAL_REFUND'
    | 'BONUS_CREDIT'
    | 'CONTEST_WIN'
    | 'ADJUSTMENT';
  externalId?: string;
  balanceAfterAvailable: number;
  note?: string;
  createdAt: string;
}

export interface EtbWalletState {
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
  ledger: EtbLedgerEntry[];
}

export interface TelegramLink {
  linked: boolean;
  handle: string;
  chatId: string;
  linkCode: string;
  linkedAt?: string;
  pendingOtpCode?: string;
  pendingOtpExpiresAt?: string;
}

export interface TelegramNotification {
  id: string;
  recipient: 'PLAYER' | 'ADMIN';
  recipientLabel: string;
  category: 'LINK' | 'RECEIPT_UPLOADED' | 'DEPOSIT_APPROVED' | 'DEPOSIT_REJECTED' | 'DEPOSIT_FLAGGED' | 'WITHDRAWAL_OTP' | 'WITHDRAWAL_UPDATE' | 'ADMIN_ALERT';
  message: string;
  createdAt: string;
}

export interface AppState {
  account: AccountInfo;
  rating: number;
  rd: number;
  volatility: number;
  wins: number;
  losses: number;
  winStreak: number;
  bestWinStreak: number;
  walletBalance: number;
  ledger: LedgerEntry[];
  inventory: Record<PowerUpType, number>;
  defaultLoadout: PowerUpType[];
  ownedCosmetics: string[];
  equippedCosmetics: Partial<Record<CosmeticType, string>>;
  totalHomesClaimed: number;
  premiumHomesClaimed: number;
  claimedMilestones: number[];
  doubleCrosses: number;
  chainsForced: number;
  suddenDeathWins: number;
  completedGauntlets: string[];
  matchHistory: MatchRecord[];
  powerUpUsage: PowerUpUsageRecord[];
  abandonmentFlags: AbandonmentFlag[];
  turnTimingsMs: number[];
  clans: Clan[];
  activeClanId: string | null;
  dailyDonatedCoins: number;
  auditEvents: AuditEvent[];
  antiCheatFlags: AntiCheatFlag[];
  // Phase 4
  kyc: KycRecord;
  geoAttestation: GeoAttestation | null;
  jurisdictions: JurisdictionConfig[];
  escrowBalanceCents: number;
  escrowProviderBalanceCents: number;
  escrowTransactions: EscrowTransaction[];
  tournaments: TournamentRecord[];
  withdrawals: WithdrawalRequest[];
  amlRules: AmlRule[];
  sarReports: SarReport[];
  regulatoryExports: RegulatoryExport[];
  // Manual Payments, Multi-Admin & Telegram
  paymentConfig: PaymentConfig;
  adminUsers: AdminUser[];
  activeAdminId: string;
  depositReceipts: DepositReceipt[];
  manualWithdrawals: ManualWithdrawal[];
  etbWallet: EtbWalletState;
  telegram: TelegramLink;
  telegramNotifications: TelegramNotification[];
  uploadTimestamps: string[];
  // Cross-cutting
  flags: FeatureFlags;
  completedIncrements: string[];
}
