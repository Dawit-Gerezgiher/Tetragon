import type {
  AdminBankAccount,
  BankCode,
  CosmeticType,
  DepositReceipt,
  FeatureFlags,
  GameRoomState,
  GridSize,
  ManualWithdrawal,
  PaymentConfig,
  PlayerId,
  PowerUpMode,
  PowerUpType,
  TelegramNotification,
} from '../game/types';

// ---------------------------------------------------------------------------
// Token persistence
// ---------------------------------------------------------------------------
// Tokens are kept in memory for fast synchronous access, but are ALSO
// mirrored to localStorage so a browser refresh does not wipe the session.
// Without this, `inMemoryToken` reset to null on reload and every subsequent
// fetch() went out without an Authorization header — surfacing as 401s and
// "Not authenticated" errors even though the user had just signed in.
const TOKEN_STORAGE_KEY = 'tetragon_session_token';
const REFRESH_TOKEN_STORAGE_KEY = 'tetragon_refresh_token';

function readStoredToken(key: string): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(key) : null;
  } catch {
    return null;
  }
}

function writeStoredToken(key: string, value: string | null): void {
  try {
    if (typeof window === 'undefined') return;
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // ignore storage quota / private-mode errors
  }
}

let inMemoryToken: string | null = readStoredToken(TOKEN_STORAGE_KEY);
let inMemoryRefreshToken: string | null = readStoredToken(REFRESH_TOKEN_STORAGE_KEY);

export function setSessionToken(token: string | null): void {
  inMemoryToken = token;
  writeStoredToken(TOKEN_STORAGE_KEY, token);
}

export function getSessionToken(): string | null {
  if (!inMemoryToken) {
    inMemoryToken = readStoredToken(TOKEN_STORAGE_KEY);
  }
  return inMemoryToken;
}

export function setRefreshToken(token: string | null): void {
  inMemoryRefreshToken = token;
  writeStoredToken(REFRESH_TOKEN_STORAGE_KEY, token);
}

export function getRefreshToken(): string | null {
  if (!inMemoryRefreshToken) {
    inMemoryRefreshToken = readStoredToken(REFRESH_TOKEN_STORAGE_KEY);
  }
  return inMemoryRefreshToken;
}

export interface IntegrationStatus {
  cloudinaryConfigured: boolean;
  telegramBotConfigured: boolean;
  telegramAdminChatConfigured: boolean;
  telegramBotUsername: string | null;
  postgresConfigured: boolean;
  redisConfigured: boolean;
  oidcConfigured?: boolean;
  oidcProviders?: Array<{ id: string; displayName: string }>;
  superAdminEnvConfigured: boolean;
  storageMode: string;
}

export interface ServerSafeAccount {
  id: string;
  email: string;
  phone: string;
  displayName: string;
  role: 'GUEST' | 'PLAYER' | 'ADMIN' | 'SUPER_ADMIN';
  isGuest?: boolean;
  authProvider?: 'LOCAL' | 'GOOGLE' | 'OIDC' | 'GUEST';
  enabled: boolean;
  assignedBanks: AdminBankAccount[];
  telegramChatId: string | null;
  telegramHandle: string | null;
  telegramLinkCode: string;
  telegramLinkedAt: string | null;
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
  coinBalance: number;
  inventory: Record<PowerUpType, number>;
  defaultLoadout: PowerUpType[];
  ownedCosmetics: string[];
  equippedCosmetics: Partial<Record<CosmeticType, string>>;
  activeClanId: string | null;
  dailyDonatedCoins: number;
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
  kycStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_REVIEW';
  kycFullName: string;
  kycVerifiedAt: string | null;
  sanctionsCleared: boolean;
  countryCode?: string | null;
  regionCode?: string | null;
  geoVerifiedAt?: string | null;
  geoMatchStatus?: 'VERIFIED' | 'MISMATCH' | 'UNVERIFIED';
  refreshTokenVersion?: number;
  createdAt: string;
  lastSeenAt: string;
}

export interface ServerWalletSummary {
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
  ledger: Array<{
    id: string;
    deltaEtb: number;
    bucket: 'available' | 'bonus' | 'locked';
    reason: string;
    externalId?: string;
    balanceAfterAvailable: number;
    note?: string;
    createdAt: string;
  }>;
  reconciliation: {
    ok: boolean;
    combinedBalance: number;
    ledgerSum: number;
    drift: number;
  };
}

export interface PublicBankItem {
  code: BankCode;
  name: string;
  initials: string;
  badgeColor: string;
  enabled: boolean;
}

export interface LobbyRoomSummary {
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
}

export interface PublicRoomInfo {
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
}

export type EscrowStatus =
  | 'NONE'
  | 'OPEN'
  | 'IN_PLAY'
  | 'PENDING_ADMIN_APPROVAL'
  | 'DISTRIBUTED'
  | 'REFUNDED'
  | 'CANCELLED';

export interface LiveRoomSnapshot {
  roomId: string;
  code: string;
  title: string;
  isPublic: boolean;
  maxPlayers: number;
  gridSize: GridSize;
  powerUpMode: PowerUpMode;
  turnDurationSec: number;
  entryFeeEtb: number;
  platformFeePercent: number;
  escrowId: string | null;
  escrowStatus: EscrowStatus;
  totalEscrowedEtb: number;
  platformFeeEtb: number;
  winnerPrizeEtb: number;
  hostAccountId: string;
  players: Partial<Record<PlayerId, string>>;
  playerNames: Record<PlayerId, string>;
  playerCosmetics?: Partial<Record<PlayerId, Partial<Record<CosmeticType, string>>>>;
  playerRatings?: Partial<Record<PlayerId, number>>;
  playerPurchasedInventory?: Partial<Record<PlayerId, Record<PowerUpType, number>>>;
  state: GameRoomState | null;
  ended: boolean;
}

export interface MatchEscrowItem {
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
  participants: Array<{
    accountId: string;
    displayName: string;
    seat: PlayerId;
    stakeEtb: number;
    lockedAt: string;
    refundedAt?: string;
  }>;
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

export function resolveApiBase(): string {
  const raw = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/$/, '');
  if (!raw) return '';
  try {
    const u = new URL(raw);
    const isLoopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    const pageIsLoopback =
      typeof window !== 'undefined' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
    if (isLoopback && (!pageIsLoopback || u.port === '5000')) {
      return '';
    }
    return raw;
  } catch {
    return '';
  }
}

function resolveWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const fallback = `${proto}//${window.location.host}/ws`;
  const raw = (import.meta.env.VITE_WS_URL ?? '').trim();
  if (!raw) return fallback;
  try {
    const u = new URL(raw);
    const isLoopback = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
    const pageIsLoopback =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (isLoopback && (!pageIsLoopback || u.port === '5000')) {
      return fallback;
    }
    if (u.protocol === 'https:') u.protocol = 'wss:';
    if (u.protocol === 'http:') u.protocol = 'ws:';
    if (!u.pathname || u.pathname === '/') u.pathname = '/ws';
    return u.toString();
  } catch {
    return fallback;
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  // Read through getSessionToken() so a page refresh that cleared RAM but kept
  // localStorage still attaches the bearer header.
  const token = getSessionToken();
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!(init.body instanceof FormData) && init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const apiBase = resolveApiBase();
  const resp = await fetch(path.startsWith('http') ? path : `${apiBase}${path}`, { ...init, headers, credentials: 'include' });
  let data: unknown = null;
  const ct = resp.headers.get('content-type') ?? '';
  if (ct.includes('application/json')) {
    data = await resp.json();
  } else {
    data = await resp.text();
  }
  if (!resp.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: string }).error)
        : `Request failed (${resp.status})`;
    throw new Error(errMsg);
  }
  return data as T;
}

export const api = {
  // Auth
  authStatus: () =>
    request<{
      superAdminClaimed: boolean;
      accountCount: number;
      oidcConfigured?: boolean;
      oidcProviders?: Array<{ id: string; displayName: string }>;
      integrations: IntegrationStatus;
    }>('/api/auth/status'),
  bootstrapSuperAdmin: (body: { email: string; displayName: string; password: string; phone?: string }) =>
    request<{ token: string; account: ServerSafeAccount }>('/api/auth/bootstrap-super-admin', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  register: (body: { email: string; displayName: string; password: string; phone?: string }) =>
    request<{ token: string; account: ServerSafeAccount }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  login: (body: { email: string; password: string }) =>
    request<{ token: string; refreshToken?: string; account: ServerSafeAccount }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  refreshSession: (refreshToken: string) =>
    request<{ token: string; refreshToken: string; account: ServerSafeAccount }>('/api/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    }),
  guestLogin: (displayName: string) =>
    request<{ token: string; isGuest?: boolean; account: ServerSafeAccount }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ displayName }),
    }),
  roomPreview: (code: string) =>
    request<PublicRoomInfo>(`/api/rooms/${encodeURIComponent(code)}`),
  escrowConfig: () =>
    request<{ minStakeEtb: number; maxStakeEtb: number; platformFeePercent: number }>('/api/escrows/config'),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  me: () =>
    request<{
      isGuest?: boolean;
      account: ServerSafeAccount;
      wallet: ServerWalletSummary | null;
      flags: FeatureFlags;
      integrations: IntegrationStatus;
    }>('/api/auth/me'),
  updateMe: (body: { displayName?: string; phone?: string }) =>
    request<{ account: ServerSafeAccount }>('/api/auth/me', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // Public config
  receiptsConfig: () =>
    request<{
      paymentConfig: PaymentConfig;
      banks: PublicBankItem[];
      flags: FeatureFlags;
      integrations: IntegrationStatus;
    }>('/api/receipts/config'),
  listOpenRooms: () =>
    request<{ rooms: LobbyRoomSummary[]; queueDepth: number; queuedGrids: number[] }>('/api/rooms'),

  // Deposits
  prepareDeposit: (bankCode: BankCode) =>
    request<{
      bankCode: BankCode;
      referenceCode: string;
      assignedAdminName: string | null;
      accountNumber: string;
      accountName: string;
      label: string | null;
    }>('/api/receipts/prepare', {
      method: 'POST',
      body: JSON.stringify({ bankCode }),
    }),
  uploadReceipt: (formData: FormData) =>
    request<{ receipt: DepositReceipt; account: ServerSafeAccount }>('/api/receipts/upload', {
      method: 'POST',
      body: formData,
    }),
  myReceipts: () => request<{ receipts: DepositReceipt[] }>('/api/receipts/mine'),

  // ETB Wallet
  walletEtb: () => request<{ wallet: ServerWalletSummary }>('/api/wallet/etb'),
  updateLimits: (body: { dailyDepositLimitEtb?: number; dailyLossLimitEtb?: number; selfExcludeDays?: number }) =>
    request<{ wallet: ServerWalletSummary; account: ServerSafeAccount }>('/api/wallet/limits', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  downloadStatementCsv: async () => {
    const headers: Record<string, string> = {};
    const token = getSessionToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    const apiBase = resolveApiBase();
    const resp = await fetch(`${apiBase}/api/wallet/statement.csv`, { headers });
    if (!resp.ok) throw new Error('Could not export statement CSV.');
    return resp.text();
  },

  // Telegram
  telegramStatus: () =>
    request<{
      linked: boolean;
      handle: string;
      linkCode: string;
      linkedAt: string | null;
      botConfigured: boolean;
      botUsername: string | null;
      notifications: TelegramNotification[];
    }>('/api/telegram/status'),
  telegramStartLink: () =>
    request<{
      linkCode: string;
      botConfigured: boolean;
      botUsername: string | null;
      instruction: string;
    }>('/api/telegram/link/start', { method: 'POST' }),
  telegramUnlink: () => request<{ ok: boolean; account: ServerSafeAccount }>('/api/telegram/unlink', { method: 'POST' }),
  telegramRequestOtp: () => request<{ ok: boolean; expiresInSeconds: number }>('/api/telegram/otp/request', { method: 'POST' }),
  telegramNotifications: () => request<{ notifications: TelegramNotification[] }>('/api/telegram/notifications'),

  // Withdrawals
  requestWithdrawal: (body: {
    bankCode: BankCode;
    accountHolderName: string;
    accountNumber: string;
    amountEtb: number;
    otpCode: string;
  }) =>
    request<{ withdrawal: ManualWithdrawal; wallet: ServerWalletSummary }>('/api/withdrawals/request', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  myWithdrawals: () => request<{ withdrawals: ManualWithdrawal[] }>('/api/withdrawals/mine'),

  // KYC, Store, Clans
  submitKyc: (fullName: string) =>
    request<{ account: ServerSafeAccount }>('/api/kyc/submit', {
      method: 'POST',
      body: JSON.stringify({ fullName }),
    }),
  buyCosmetic: (id: string) =>
    request<{ account: ServerSafeAccount }>(`/api/store/cosmetics/${encodeURIComponent(id)}/buy`, { method: 'POST' }),
  equipCosmetic: (id: string) =>
    request<{ account: ServerSafeAccount }>(`/api/store/cosmetics/${encodeURIComponent(id)}/equip`, { method: 'POST' }),
  buyPowerUp: (type: PowerUpType) =>
    request<{ account: ServerSafeAccount }>(`/api/store/powerups/${encodeURIComponent(type)}/buy`, { method: 'POST' }),
  setLoadout: (loadout: PowerUpType[]) =>
    request<{ account: ServerSafeAccount }>('/api/store/loadout', {
      method: 'POST',
      body: JSON.stringify({ loadout }),
    }),
  clans: () =>
    request<{
      clans: Array<{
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
      }>;
    }>('/api/clans'),
  createClan: (body: { name: string; tag: string; description: string }) =>
    request<{ clan: unknown; account: ServerSafeAccount }>('/api/clans', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  joinClan: (id: string) =>
    request<{ clan: unknown; account: ServerSafeAccount }>(`/api/clans/${encodeURIComponent(id)}/join`, { method: 'POST' }),
  donateClan: (id: string, amount: number) =>
    request<{ clan: unknown; account: ServerSafeAccount }>(`/api/clans/${encodeURIComponent(id)}/donate`, {
      method: 'POST',
      body: JSON.stringify({ amount }),
    }),
  leaderboard: () =>
    request<{
      entries: Array<{
        rank: number;
        id: string;
        displayName: string;
        rating: number;
        wins: number;
        losses: number;
        totalHomesClaimed: number;
      }>;
    }>('/api/leaderboard'),

  // Admin
  adminOverview: () =>
    request<{
      pendingReceipts: number;
      approvedTodayCount: number;
      volumeTodayEtb: number;
      pendingWithdrawals: number;
      pendingEscrows: number;
      escrowedActiveEtb: number;
      platformFeeBalanceEtb: number;
      platformFeePercent: number;
      frozenPlayers: Array<{ id: string; displayName: string; email: string; depositStrikes: number }>;
      flags: FeatureFlags;
      paymentConfig: PaymentConfig;
      integrations: IntegrationStatus;
      players: Array<{
        id: string;
        displayName: string;
        email: string;
        kycStatus: string;
        kycFullName: string;
        availableEtb: number;
        depositsFrozen: boolean;
        depositStrikes: number;
      }>;
    }>('/api/admin/overview'),
  adminReceipts: (status = 'ALL') =>
    request<{ receipts: DepositReceipt[] }>(`/api/admin/receipts?status=${encodeURIComponent(status)}`),
  adminReceiptPreviewUrl: (id: string) =>
    request<{ url: string; expiresInSeconds: number; storageKind: string; magicType: string; fileName: string }>(
      `/api/admin/receipts/${encodeURIComponent(id)}/preview-url`
    ),
  adminApproveReceipt: (
    id: string,
    body: { statementVerified: boolean; adjustedAmountEtb?: number; adjustmentReason?: string; adminNote?: string }
  ) =>
    request<{ receipt: DepositReceipt; pendingSecond: boolean }>(`/api/admin/receipts/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adminRejectReceipt: (id: string, reason: string) =>
    request<{ receipt: DepositReceipt }>(`/api/admin/receipts/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  adminReconcileCsv: (csvText: string) =>
    request<{
      matched: Array<{ bankRef: string; bankAmount: number; receiptId: string; playerName: string; diff: number }>;
      unmatchedApproved: DepositReceipt[];
      unmatchedBankRows: Array<{ reference: string; amount: number; date: string; note: string }>;
    }>('/api/admin/reconcile-csv', {
      method: 'POST',
      body: JSON.stringify({ csvText }),
    }),
  adminWithdrawals: () => request<{ withdrawals: ManualWithdrawal[] }>('/api/admin/withdrawals'),
  adminApproveWithdrawal: (id: string) =>
    request<{ withdrawal: ManualWithdrawal; pendingSecond: boolean }>(`/api/admin/withdrawals/${encodeURIComponent(id)}/approve`, {
      method: 'POST',
    }),
  adminMarkWithdrawalPaid: (id: string, formData: FormData) =>
    request<{ withdrawal: ManualWithdrawal }>(`/api/admin/withdrawals/${encodeURIComponent(id)}/mark-paid`, {
      method: 'POST',
      body: formData,
    }),
  adminRejectWithdrawal: (id: string, reason: string) =>
    request<{ withdrawal: ManualWithdrawal }>(`/api/admin/withdrawals/${encodeURIComponent(id)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  adminEscrows: () =>
    request<{
      escrows: MatchEscrowItem[];
      pendingCount: number;
      totalEscrowedPendingEtb: number;
      platformFeeBalanceEtb: number;
      platformFeePercent: number;
    }>('/api/admin/escrows'),
  adminApproveEscrow: (id: string, note?: string) =>
    request<{ escrow: MatchEscrowItem; platformFeeBalanceEtb: number }>(
      `/api/admin/escrows/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({ note: note ?? '' }),
      }
    ),
  adminRefundEscrow: (id: string, reason: string) =>
    request<{ escrow: MatchEscrowItem }>(
      `/api/admin/escrows/${encodeURIComponent(id)}/refund`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      }
    ),
  adminUpdateEscrowFee: (platformFeePercent: number) =>
    request<{ platformFeePercent: number }>('/api/admin/escrows/config', {
      method: 'PATCH',
      body: JSON.stringify({ platformFeePercent }),
    }),
  adminUnfreezeAccount: (id: string) =>
    request<{ account: ServerSafeAccount }>(`/api/admin/accounts/${encodeURIComponent(id)}/unfreeze`, { method: 'POST' }),
  adminReviewKyc: (id: string, status: 'APPROVED' | 'REJECTED' | 'NEEDS_REVIEW') =>
    request<{ account: ServerSafeAccount }>(`/api/admin/accounts/${encodeURIComponent(id)}/kyc`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    }),
  adminAudit: () =>
    request<{
      events: Array<{
        id: string;
        matchId: string | null;
        accountId: string | null;
        type: string;
        payload: Record<string, unknown>;
        signature: string;
        createdAt: string;
      }>;
    }>('/api/admin/audit'),
  adminAuditVerify: () => request<{ ok: boolean; total: number; invalidIds: string[] }>('/api/admin/audit/verify'),
  adminSetFlag: (key: keyof FeatureFlags, value: boolean) =>
    request<{ flags: FeatureFlags }>(`/api/admin/flags/${encodeURIComponent(key)}`, {
      method: 'PATCH',
      body: JSON.stringify({ value }),
    }),

  // Super Admin CRUD
  adminListAdmins: () =>
    request<{
      admins: Array<{
        id: string;
        name: string;
        email: string;
        role: 'ADMIN' | 'SUPER_ADMIN';
        enabled: boolean;
        assignedBanks: AdminBankAccount[];
        createdAt: string;
      }>;
    }>('/api/admin/admins'),
  adminCreateAdmin: (body: { name: string; email: string; password: string }) =>
    request<{ admin: unknown }>('/api/admin/admins', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adminToggleAdmin: (id: string, enabled: boolean) =>
    request<{ ok: boolean; enabled: boolean }>(`/api/admin/admins/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ enabled }),
    }),
  adminAddBank: (adminId: string, body: { bankCode: BankCode; accountNumber: string; accountName: string; label?: string }) =>
    request<{ bank: AdminBankAccount }>(`/api/admin/admins/${encodeURIComponent(adminId)}/banks`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adminToggleBank: (adminId: string, bankId: string, enabled: boolean) =>
    request<{ bank: AdminBankAccount }>(
      `/api/admin/admins/${encodeURIComponent(adminId)}/banks/${encodeURIComponent(bankId)}`,
      { method: 'PATCH', body: JSON.stringify({ enabled }) }
    ),
  adminDeleteBank: (adminId: string, bankId: string) =>
    request<{ ok: boolean }>(
      `/api/admin/admins/${encodeURIComponent(adminId)}/banks/${encodeURIComponent(bankId)}`,
      { method: 'DELETE' }
    ),

  // =========================================================================
  // Phase 2–4: Geo-Verification, Super Admin Jurisdiction Control, AML, Tournaments, Reports
  // =========================================================================
  geoDetect: () =>
    request<{
      detected: {
        countryCode: string | null;
        regionCode: string;
        source: string;
        ipHash: string;
        isPrivateIp: boolean;
        vpnSuspected: boolean;
      };
      jurisdiction: JurisdictionConfigItem | null;
      globalRealMoneyEnabled: boolean;
      eligibleByCountry: boolean;
    }>('/api/geo/detect'),
  geoAttest: (body: {
    lat?: number;
    lng?: number;
    timezone?: string;
    locale?: string;
    deviceId?: string;
    countryCode?: string;
    regionCode?: string;
  }) =>
    request<{
      attestation: GeoAttestationItem;
      eligibility: ServerEligibilityItem;
      account: ServerSafeAccount;
    }>('/api/geo/attest', { method: 'POST', body: JSON.stringify(body) }),
  complianceEligibility: (stakeEtb = 0) =>
    request<ServerEligibilityItem>(`/api/compliance/eligibility?stakeEtb=${encodeURIComponent(String(stakeEtb))}`),
  complianceJurisdictions: () =>
    request<{ globalRealMoneyEnabled: boolean; jurisdictions: JurisdictionConfigItem[] }>('/api/compliance/jurisdictions'),
  territoryMap: () =>
    request<{
      season: { id: string; name: string; startsAt: string; endsAt: string };
      homesClaimed: number;
      premiumHomesClaimed: number;
      progressPercent: number;
      milestones: Array<{ at: number; coins: number; cosmeticId?: string; label: string; claimed: boolean }>;
      newlyClaimed: Array<{ at: number; coins: number }>;
      coinBalance: number;
    }>('/api/territory/map'),
  gauntletsActive: () =>
    request<{
      dateKey: string;
      dailySeed: number;
      leaderboard: Array<{ id: string; displayName: string; kind: string; score: number; durationMs: number; rewardCoins: number }>;
    }>('/api/gauntlets/active'),
  tournamentsList: () =>
    request<{
      tiers: Array<{
        id: 'MICRO' | 'STANDARD' | 'HIGH_STAKES';
        name: string;
        entryFeeEtb: number;
        minPlayers: number;
        maxPlayers: number;
        rakePercent: number;
        firstPercent: number;
        secondPercent: number;
        isActive: boolean;
      }>;
      tournaments: TournamentItem[];
    }>('/api/tournaments'),
  tournamentEnter: (tier: 'MICRO' | 'STANDARD' | 'HIGH_STAKES') =>
    request<{ tournament: TournamentItem; account: ServerSafeAccount }>(`/api/tournaments/${encodeURIComponent(tier)}/enter`, {
      method: 'POST',
    }),

  // Admin & Super Admin v3 Compliance
  adminJurisdictions: () =>
    request<{ globalRealMoneyEnabled: boolean; jurisdictions: JurisdictionConfigItem[] }>('/api/admin/jurisdictions'),
  adminCreateJurisdiction: (body: {
    countryCode: string;
    regionCode: string;
    label: string;
    maxEntryEtb: number;
    requiresKyc: boolean;
    retentionYears: number;
    legalSignOff: boolean;
    legalDocRef?: string;
    realMoneyEnabled?: boolean;
  }) =>
    request<{ jurisdiction: JurisdictionConfigItem }>('/api/admin/jurisdictions', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adminUpdateJurisdiction: (
    countryCode: string,
    regionCode: string,
    patch: Partial<{
      legalSignOff: boolean;
      legalDocRef: string;
      maxEntryEtb: number;
      requiresKyc: boolean;
      retentionYears: number;
      realMoneyEnabled: boolean;
    }>
  ) =>
    request<{ jurisdiction: JurisdictionConfigItem }>(
      `/api/admin/jurisdictions/${encodeURIComponent(countryCode)}/${encodeURIComponent(regionCode)}`,
      { method: 'PATCH', body: JSON.stringify(patch) }
    ),
  adminDeleteJurisdiction: (countryCode: string, regionCode: string) =>
    request<{ ok: boolean }>(
      `/api/admin/jurisdictions/${encodeURIComponent(countryCode)}/${encodeURIComponent(regionCode)}`,
      { method: 'DELETE' }
    ),
  adminGeoAttestations: () =>
    request<{ attestations: GeoAttestationItem[] }>('/api/admin/geo-attestations'),
  adminEmergencyRollback: (reason: string) =>
    request<{ globalRealMoneyEnabled: boolean; disabledCount: number }>('/api/admin/compliance/emergency-rollback', {
      method: 'POST',
      body: JSON.stringify({ reason }),
    }),
  adminAntiCheatFlags: () =>
    request<{
      flags: AntiCheatFlagItem[];
      abandonmentFlags: Array<{ id: string; accountId: string; matchId: string; reason: string; createdAt: string }>;
      warningFlags: Array<{ id: string; accountId: string; type: string; count: number; updatedAt: string }>;
    }>('/api/admin/anticheat/flags'),
  adminComputeAntiCheat: () =>
    request<{ newFlagsCount: number; flags: AntiCheatFlagItem[] }>('/api/admin/anticheat/compute', { method: 'POST' }),
  adminReviewAntiCheat: (flagId: string, decision: 'CONFIRMED' | 'CLEARED', note = '') =>
    request<{ flag: AntiCheatFlagItem }>(`/api/admin/anticheat/flags/${encodeURIComponent(flagId)}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    }),
  adminAmlRules: () =>
    request<{ rules: AmlRuleItem[] }>('/api/admin/aml/rules'),
  adminUpdateAmlRule: (id: string, patch: { isActive?: boolean; thresholdValue?: number }) =>
    request<{ rule: AmlRuleItem }>(`/api/admin/aml/rules/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  adminAmlSars: () => request<{ sars: SarReportItem[] }>('/api/admin/aml/sars'),
  adminSubmitSar: (id: string) =>
    request<{ sar: SarReportItem }>(`/api/admin/aml/sars/${encodeURIComponent(id)}/submit`, { method: 'POST' }),
  adminTournaments: () => request<{ tournaments: TournamentItem[] }>('/api/admin/tournaments'),
  adminSettleTournament: (id: string) =>
    request<{ tournament: TournamentItem }>(`/api/admin/tournaments/${encodeURIComponent(id)}/settle`, { method: 'POST' }),
  adminCancelTournament: (id: string) =>
    request<{ tournament: TournamentItem }>(`/api/admin/tournaments/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  adminReconcileEscrows: () =>
    request<{
      ok: boolean;
      playerLockedSumEtb: number;
      matchEscrowActiveEtb: number;
      tournamentActiveEtb: number;
      pendingWithdrawalsLockedEtb: number;
      expectedLockedEtb: number;
      driftEtb: number;
      platformFeeBalanceEtb: number;
      checkedAt: string;
    }>('/api/admin/escrows/reconcile'),
  adminReports: () =>
    request<{
      reports: Array<{ id: string; jurisdiction: string; type: string; format: 'CSV' | 'JSON'; rowCount: number; generatedBy: string; generatedAt: string }>;
    }>('/api/admin/reports'),
  adminGenerateReport: (type: 'TRANSACTIONS' | 'MATCHES' | 'KYC_SUMMARY' | 'SAR_SUMMARY' | 'GEO_COMPLIANCE', jurisdiction = 'ALL') =>
    request<{
      report: { id: string; jurisdiction: string; type: string; format: 'CSV' | 'JSON'; rowCount: number; content: string; generatedBy: string; generatedAt: string };
    }>('/api/admin/reports/generate', { method: 'POST', body: JSON.stringify({ type, jurisdiction }) }),
  adminReplayMatch: (matchId: string) =>
    request<{
      ok: boolean;
      replayedWinner: string | null;
      recordedWinner: string;
      replayedP1Score: number;
      recordedP1Score: number;
      replayedP2Score: number;
      recordedP2Score: number;
      eventsChecked: number;
      errors: string[];
    }>(`/api/admin/matches/${encodeURIComponent(matchId)}/replay`, { method: 'POST' }),
  adminSystemHealth: () =>
    request<{
      uptimeSec: number;
      neonPostgres: { configured: boolean; connected: boolean; latencyMs: number | null; driver: string; note: string };
      redisConfigured: boolean;
      ipGeoApiConfigured: boolean;
      realtime: { connectedClients: number; activeMatches: number; openRooms: number; queueDepth: number };
      counts: { accounts: number; matches: number; auditEvents: number; geoAttestations: number; sarReports: number; antiCheatFlags: number };
    }>('/api/admin/system/health'),
};

export interface JurisdictionConfigItem {
  countryCode: string;
  regionCode: string;
  label: string;
  legalSignOff: boolean;
  legalDocRef: string | null;
  realMoneyEnabled: boolean;
  maxEntryEtb: number;
  requiresKyc: boolean;
  retentionYears: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface GeoAttestationItem {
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
  source: string;
  matchStatus: 'VERIFIED' | 'MISMATCH' | 'UNVERIFIED';
  mismatchReason: string | null;
  vpnSuspected: boolean;
  attestedAt: string;
  expiresAt: string;
}

export interface ServerEligibilityItem {
  eligible: boolean;
  reasons: string[];
  gates: {
    globalFlag: boolean;
    geoAttested: boolean;
    geoMatchOk: boolean;
    jurisdictionEnabled: boolean;
    legalSignedOff: boolean;
    kycOk: boolean;
    sanctionsOk: boolean;
    antiCheatOk: boolean;
    notSelfExcluded: boolean;
    withinStakeCap: boolean;
  };
  jurisdiction: JurisdictionConfigItem | null;
  attestation: GeoAttestationItem | null;
}

export interface AntiCheatFlagItem {
  id: string;
  accountId: string;
  accountName: string;
  type: 'COLLUSION' | 'BOT' | 'MULTI_ACCOUNT';
  score: number;
  components: Record<string, unknown>;
  status: 'SHADOW' | 'REVIEW' | 'CONFIRMED' | 'CLEARED';
  reviewedBy: string | null;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

export interface AmlRuleItem {
  id: string;
  name: string;
  type: string;
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  description: string;
  thresholdValue: number;
  isActive: boolean;
}

export interface SarReportItem {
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

export interface TournamentItem {
  id: string;
  tierId: 'MICRO' | 'STANDARD' | 'HIGH_STAKES';
  tierName: string;
  entryFeeEtb: number;
  rakePercent: number;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  prizePoolEtb: number;
  rakeEtb: number;
  entries: Array<{ accountId: string; displayName: string; totalHomes: number; prizeEtb: number; status: string; enteredAt: string }>;
  createdAt: string;
  endedAt: string | null;
  reviewedBy: string | null;
}

export type WsListener = (type: string, payload: unknown) => void;

class RealtimeClient {
  private ws: WebSocket | null = null;
  private listeners = new Set<WsListener>();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private intentionallyClosed = false;
  private authenticated = false;
  private pendingQueue: Array<{ type: string; payload: Record<string, unknown> }> = [];

  connect(): void {
    // Read through getSessionToken() so a WebSocket opened after a page
    // refresh still finds the token that was persisted to localStorage.
    const token = getSessionToken();
    if (!token) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }
    this.intentionallyClosed = false;
    this.authenticated = false;
    const ws = new WebSocket(resolveWsUrl());
    this.ws = ws;

    ws.onopen = () => {
      const liveToken = getSessionToken();
      if (liveToken) {
        ws.send(JSON.stringify({ type: 'AUTH', token: liveToken }));
      }
    };

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as { type: string; payload: unknown };
        if (msg.type === 'AUTH_OK') {
          this.authenticated = true;
          const queued = [...this.pendingQueue];
          this.pendingQueue = [];
          for (const item of queued) {
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify(item));
            }
          }
        } else if (msg.type === 'AUTH_ERROR') {
          this.authenticated = false;
          this.pendingQueue = [];
        }
        this.listeners.forEach((fn) => fn(msg.type, msg.payload));
      } catch {
        // ignore invalid frame
      }
    };

    ws.onclose = () => {
      this.ws = null;
      this.authenticated = false;
      if (!this.intentionallyClosed && getSessionToken()) {
        this.reconnectTimer = setTimeout(() => this.connect(), 2000);
      }
    };
  }

  disconnect(): void {
    this.intentionallyClosed = true;
    this.authenticated = false;
    this.pendingQueue = [];
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }

  isConnected(): boolean {
    return this.ws !== null && this.ws.readyState === WebSocket.OPEN && this.authenticated;
  }

  send(type: string, payload: Record<string, unknown> = {}): boolean {
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.authenticated) {
      this.ws.send(JSON.stringify({ type, payload }));
      return true;
    }
    // Queue briefly while connecting/authenticating so user actions never drop silently
    if (getSessionToken() && type !== 'AUTH') {
      this.pendingQueue.push({ type, payload });
      if (this.pendingQueue.length > 25) this.pendingQueue.shift();
      this.connect();
    }
    return false;
  }

  subscribe(fn: WsListener): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }
}

export const realtime = new RealtimeClient();