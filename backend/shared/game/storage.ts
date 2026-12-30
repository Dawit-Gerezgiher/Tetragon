import { DEFAULT_AML_RULES, DEFAULT_JURISDICTIONS } from '../domain/catalog.ts';
import { DEFAULT_PAYMENT_CONFIG } from '../domain/payments.ts';
import type { AdminUser, AppState, Clan, DepositReceipt, EtbWalletState, LedgerEntry, PowerUpType, TelegramNotification } from '../game/types.ts';

const STORAGE_KEY = 'tetragon_v3_state';

function currentIsoWeek(): string {
  const now = new Date();
  const start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  const diff = Math.floor((now.getTime() - start.getTime()) / 86400000);
  const week = Math.ceil((diff + start.getUTCDay() + 1) / 7);
  return `${now.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function createSeededClans(): Clan[] {
  const weekKey = currentIsoWeek();
  const now = new Date().toISOString();
  return [
    {
      id: 'clan_meridian',
      name: 'Meridian Tactics',
      tag: 'MRD',
      description: 'Focused on high-value double-cross setups and 5× home control.',
      ownerId: 'npc_owner_1',
      maxMembers: 50,
      weeklyHomes: 184,
      coinPool: 1450,
      weekKey,
      members: [
        { accountId: 'npc_owner_1', name: 'Kira_V', role: 'OWNER', homesContributed: 76, coinsDonated: 650, joinedAt: now },
        { accountId: 'npc_m_2', name: 'AtlasGrid', role: 'OFFICER', homesContributed: 61, coinsDonated: 450, joinedAt: now },
        { accountId: 'npc_m_3', name: 'ParityFan', role: 'MEMBER', homesContributed: 47, coinsDonated: 350, joinedAt: now },
      ],
      ledger: [
        { id: 'cl_1', clanId: 'clan_meridian', delta: 1450, reason: 'MEMBER_CONTRIBUTION', accountId: 'npc_owner_1', balanceAfter: 1450, createdAt: now },
      ],
    },
    {
      id: 'clan_vertex',
      name: 'Vertex Guild',
      tag: 'VTX',
      description: 'Open clan practicing daily gauntlets and endgame Nimstring parity.',
      ownerId: 'npc_owner_2',
      maxMembers: 50,
      weeklyHomes: 132,
      coinPool: 820,
      weekKey,
      members: [
        { accountId: 'npc_owner_2', name: 'Rami_D', role: 'OWNER', homesContributed: 72, coinsDonated: 500, joinedAt: now },
        { accountId: 'npc_m_4', name: 'BlueLine', role: 'MEMBER', homesContributed: 60, coinsDonated: 320, joinedAt: now },
      ],
      ledger: [
        { id: 'cl_2', clanId: 'clan_vertex', delta: 820, reason: 'MEMBER_CONTRIBUTION', accountId: 'npc_owner_2', balanceAfter: 820, createdAt: now },
      ],
    },
  ];
}

export function createInitialAppState(): AppState {
  const now = new Date().toISOString();
  const initialLedger: LedgerEntry[] = [];

  return {
    account: {
      id: 'acc_local_p1',
      displayName: 'Player',
      email: '',
      provider: 'DEV',
      locale: 'en-US',
      deviceId: `dev_${Math.random().toString(36).slice(2, 10)}`,
      ipHash: '',
      sessionToken: '',
      refreshTokenVersion: 0,
      lastSeenAt: now,
    },
    rating: 0,
    rd: 200,
    volatility: 0.06,
    wins: 0,
    losses: 0,
    winStreak: 0,
    bestWinStreak: 0,
    walletBalance: 0,
    ledger: initialLedger,
    inventory: {
      HAMMER: 0,
      SHIELD: 0,
      SWAP: 0,
      BOMB: 0,
    },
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
    totalHomesClaimed: 0,
    premiumHomesClaimed: 0,
    claimedMilestones: [],
    doubleCrosses: 0,
    chainsForced: 0,
    suddenDeathWins: 0,
    completedGauntlets: [],
    matchHistory: [],
    powerUpUsage: [],
    abandonmentFlags: [],
    turnTimingsMs: [],
    clans: createSeededClans(),
    activeClanId: null,
    dailyDonatedCoins: 0,
    auditEvents: [],
    antiCheatFlags: [],
    kyc: {
      accountId: 'acc_local_p1',
      provider: 'STRIPE_IDENTITY',
      status: 'NONE',
      fullName: 'Commander',
      sanctionsCleared: true,
    },
    geoAttestation: null,
    jurisdictions: DEFAULT_JURISDICTIONS.map((j) => ({ ...j })),
    escrowBalanceCents: 0,
    escrowProviderBalanceCents: 0,
    escrowTransactions: [],
    tournaments: [],
    withdrawals: [],
    amlRules: DEFAULT_AML_RULES.map((r) => ({ ...r })),
    sarReports: [],
    regulatoryExports: [],
    // Manual Payments, Multi-Admin & Telegram (sandbox local state)
    paymentConfig: { ...DEFAULT_PAYMENT_CONFIG },
    adminUsers: createSeededAdmins(),
    activeAdminId: 'super_admin_1',
    depositReceipts: createSeededReceipts(),
    manualWithdrawals: [],
    etbWallet: createSeededEtbWallet(),
    telegram: {
      linked: false,
      handle: '@commander_ll',
      chatId: '',
      linkCode: 'LL-TG-8492',
    },
    telegramNotifications: createSeededTelegramAlerts(),
    uploadTimestamps: [],
    flags: {
      FEATURE_POWERUPS: true,
      FEATURE_CLANS: true,
      FEATURE_COSMETICS: true,
      FEATURE_REAL_MONEY: false, // Hard-gated default off per blueprint §9 & v3 Phase 4
      FEATURE_SUDDEN_DEATH: true,
      FEATURE_ANTI_CHEAT: true,
    },
    completedIncrements: [
      '0.1', '0.2', '0.3',
      '1.1', '1.2', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8',
      '2.1', '2.2', '2.3', '2.4', '2.5', '2.6', '2.7', '2.8', '2.9', '2.10', '2.11',
      '3.1', '3.2', '3.3', '3.4', '3.5', '3.6', '3.7', '3.8', '3.9', '3.10',
      '4.1', '4.2', '4.3', '4.4', '4.5', '4.6', '4.7',
      'X.1', 'X.2', 'X.3', 'X.4',
    ],
  };
}

export function createSeededAdmins(): AdminUser[] {
  const now = new Date().toISOString();
  return [
    {
      id: 'super_admin_1',
      name: 'Super Admin (Root)',
      email: 'superadmin@tetragon.local',
      role: 'SUPER_ADMIN',
      enabled: true,
      createdAt: now,
      assignedBanks: [
        { id: 'bank_sa_tb', bankCode: 'TELEBIRR', accountNumber: '0911001001', accountName: 'Tetragon Ops A', enabled: true, label: 'Main telebirr' },
        { id: 'bank_sa_cbe', bankCode: 'CBE_BANK', accountNumber: '1000245811923', accountName: 'Tetragon Escrow PLC', enabled: true, label: 'Main CBE' },
      ],
    },
    {
      id: 'admin_desk_1',
      name: 'Selam T. (Desk A)',
      email: 'selam.ops@tetragon.local',
      role: 'ADMIN',
      enabled: true,
      createdAt: now,
      assignedBanks: [
        { id: 'bank_a1_tb', bankCode: 'TELEBIRR', accountNumber: '0912345601', accountName: 'Selam Tesfaye', enabled: true, label: 'Desk A telebirr' },
        { id: 'bank_a1_cbeb', bankCode: 'CBE_BIRR', accountNumber: '0912345601', accountName: 'Selam Tesfaye', enabled: true, label: 'Desk A CBE Birr' },
        { id: 'bank_a1_boa', bankCode: 'BOA', accountNumber: '14890231', accountName: 'Selam Tesfaye', enabled: true, label: 'Desk A BOA' },
        { id: 'bank_a1_mp', bankCode: 'MPESA', accountNumber: '0712003401', accountName: 'Selam Tesfaye', enabled: true, label: 'Desk A M-PESA' },
      ],
    },
    {
      id: 'admin_desk_2',
      name: 'Dawit M. (Desk B)',
      email: 'dawit.ops@tetragon.local',
      role: 'ADMIN',
      enabled: true,
      createdAt: now,
      assignedBanks: [
        { id: 'bank_a2_cbe', bankCode: 'CBE_BANK', accountNumber: '1000519283746', accountName: 'Dawit Mengistu', enabled: true, label: 'Desk B CBE' },
        { id: 'bank_a2_db', bankCode: 'DASHEN', accountNumber: '5209118273', accountName: 'Dawit Mengistu', enabled: true, label: 'Desk B Dashen' },
        { id: 'bank_a2_aw', bankCode: 'AWASH', accountNumber: '01320987654300', accountName: 'Dawit Mengistu', enabled: true, label: 'Desk B Awash' },
        { id: 'bank_a2_tb', bankCode: 'TELEBIRR', accountNumber: '0911887702', accountName: 'Dawit Mengistu', enabled: true, label: 'Desk B telebirr' },
      ],
    },
  ];
}

export function createSeededEtbWallet(): EtbWalletState {
  return {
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
    ledger: [],
  };
}

export function createSeededReceipts(): DepositReceipt[] {
  return [];
}

export function createSeededTelegramAlerts(): TelegramNotification[] {
  return [];
}

export function loadAppState(): AppState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem('line_league_v3_state');
    if (!raw) return createInitialAppState();
    const parsed = JSON.parse(raw) as Partial<AppState>;
    const base = createInitialAppState();
    const parsedLedger = Array.isArray(parsed.etbWallet?.ledger) ? parsed.etbWallet.ledger : [];
    const hasLegacySeed = parsedLedger.some((e) => e?.id === 'etb_ldg_seed');
    const cleanEtbWallet = hasLegacySeed
      ? base.etbWallet
      : { ...base.etbWallet, ...(parsed.etbWallet ?? {}) };
    const cleanReceipts = Array.isArray(parsed.depositReceipts)
      ? parsed.depositReceipts.filter((r) => !r.id.startsWith('rcp_seed_'))
      : base.depositReceipts;
    const cleanAlerts = Array.isArray(parsed.telegramNotifications)
      ? parsed.telegramNotifications.filter((n) => !n.id.startsWith('tg_seed_'))
      : base.telegramNotifications;
    return {
      ...base,
      ...parsed,
      account: { ...base.account, ...(parsed.account ?? {}) },
      inventory: { ...base.inventory, ...(parsed.inventory ?? {}) },
      equippedCosmetics: { ...base.equippedCosmetics, ...(parsed.equippedCosmetics ?? {}) },
      kyc: { ...base.kyc, ...(parsed.kyc ?? {}) },
      flags: { ...base.flags, ...(parsed.flags ?? {}) },
      paymentConfig: { ...base.paymentConfig, ...(parsed.paymentConfig ?? {}) },
      telegram: { ...base.telegram, ...(parsed.telegram ?? {}) },
      etbWallet: cleanEtbWallet,
      adminUsers: Array.isArray(parsed.adminUsers) && parsed.adminUsers.length > 0 ? parsed.adminUsers : base.adminUsers,
      depositReceipts: cleanReceipts,
      manualWithdrawals: Array.isArray(parsed.manualWithdrawals) ? parsed.manualWithdrawals : base.manualWithdrawals,
      telegramNotifications: cleanAlerts,
      uploadTimestamps: Array.isArray(parsed.uploadTimestamps) ? parsed.uploadTimestamps : base.uploadTimestamps,
      ledger: Array.isArray(parsed.ledger) && parsed.ledger.length > 0 ? parsed.ledger : base.ledger,
      clans: Array.isArray(parsed.clans) && parsed.clans.length > 0 ? parsed.clans : base.clans,
      jurisdictions: Array.isArray(parsed.jurisdictions) && parsed.jurisdictions.length > 0 ? parsed.jurisdictions : base.jurisdictions,
      amlRules: Array.isArray(parsed.amlRules) && parsed.amlRules.length > 0 ? parsed.amlRules : base.amlRules,
    };
  } catch {
    return createInitialAppState();
  }
}

export function saveAppState(state: AppState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

/**
 * Double-entry wallet helper (Increment 3.1):
 * Always appends a LedgerEntry and updates walletBalance atomically.
 */
export function applyWalletLedger(
  state: AppState,
  delta: number,
  reason: LedgerEntry['reason'],
  refId?: string
): { ok: boolean; walletBalance: number; ledger: LedgerEntry[]; error?: string } {
  const nextBalance = state.walletBalance + delta;
  if (nextBalance < 0) {
    return { ok: false, walletBalance: state.walletBalance, ledger: state.ledger, error: 'ERR_WALLET_INSUFFICIENT' };
  }
  const entry: LedgerEntry = {
    id: `ldg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    delta,
    reason,
    refId,
    balanceAfter: nextBalance,
    createdAt: new Date().toISOString(),
  };
  return {
    ok: true,
    walletBalance: nextBalance,
    ledger: [entry, ...state.ledger].slice(0, 150),
  };
}

export function reconcileWallet(state: AppState): { ok: boolean; ledgerSum: number; walletBalance: number; drift: number } {
  const ledgerSum = state.ledger.reduce((acc, e) => acc + e.delta, 0);
  return {
    ok: ledgerSum === state.walletBalance,
    ledgerSum,
    walletBalance: state.walletBalance,
    drift: state.walletBalance - ledgerSum,
  };
}

export function randomPowerUp(): PowerUpType {
  const pool: PowerUpType[] = ['HAMMER', 'SHIELD', 'SWAP', 'BOMB'];
  return pool[Math.floor(Math.random() * pool.length)];
}
