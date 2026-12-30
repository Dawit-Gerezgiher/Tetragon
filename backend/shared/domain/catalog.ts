import type { AmlRule, CosmeticItem, JurisdictionConfig, TournamentTierConfig } from '../game/types.ts';

// 33 Cosmetics & Brand-Reflection Items (Line Skins, Home Effects, Emote Packs, Badge Frames, Titles, Board Themes, Victory Banners)
export const COSMETICS_CATALOG: CosmeticItem[] = [
  // 5 Line Skins (real distinct SVG stroke styles on board)
  { id: 'line_teal', type: 'LINE_SKIN', name: 'Drafting Teal', description: 'Crisp default tournament line.', priceCoins: 0, rarity: 'COMMON', colorHex: '#2DD4BF', style: 'solid' },
  { id: 'line_cobalt', type: 'LINE_SKIN', name: 'Blueprint Cobalt', description: 'High-contrast cyan line with core highlight.', priceCoins: 1200, rarity: 'COMMON', colorHex: '#38BDF8', secondaryHex: '#BAE6FD', style: 'double' },
  { id: 'line_emerald', type: 'LINE_SKIN', name: 'Emerald Signal', description: 'Vibrant emerald stroke with luminous outer glow.', priceCoins: 2200, rarity: 'RARE', colorHex: '#34D399', secondaryHex: '#A7F3D0', style: 'glow' },
  { id: 'line_violet', type: 'LINE_SKIN', name: 'Royal Indigo', description: 'Deep indigo competitive stroke with stitched seam.', priceCoins: 3800, rarity: 'EPIC', colorHex: '#818CF8', secondaryHex: '#E0E7FF', style: 'stitched' },
  { id: 'line_gold', type: 'LINE_SKIN', name: 'Gilded Brass', description: 'Champion burnished gold rail with bright sheen.', priceCoins: 7200, rarity: 'LEGENDARY', colorHex: '#F59E0B', secondaryHex: '#FEF3C7', style: 'champion' },

  // 5 Home Effects (real distinct SVG claim visuals on board)
  { id: 'home_standard', type: 'HOME_EFFECT', name: 'Clean Fill', description: 'Standard translucent home claim.', priceCoins: 0, rarity: 'COMMON', colorHex: '#2DD4BF', style: 'fill' },
  { id: 'home_aurora', type: 'HOME_EFFECT', name: 'Northern Tint', description: 'Cool cyan claim with glowing inner corner ticks.', priceCoins: 1350, rarity: 'COMMON', colorHex: '#22D3EE', secondaryHex: '#CFFAFE', style: 'corners' },
  { id: 'home_jade', type: 'HOME_EFFECT', name: 'Jade Courtyard', description: 'Rich jade inner frame with architectural inlay.', priceCoins: 2400, rarity: 'RARE', colorHex: '#10B981', secondaryHex: '#6EE7B7', style: 'inlay' },
  { id: 'home_prism', type: 'HOME_EFFECT', name: 'Prism Border', description: 'Luminous indigo claim with diagonal prism sheen.', priceCoins: 4200, rarity: 'EPIC', colorHex: '#A78BFA', secondaryHex: '#DDD6FE', style: 'diagonal' },
  { id: 'home_crown', type: 'HOME_EFFECT', name: 'Imperial Glow', description: 'Golden prestige aura with corner crown emblem.', priceCoins: 8200, rarity: 'LEGENDARY', colorHex: '#FBBF24', secondaryHex: '#FEF08A', style: 'crown' },

  // 5 Emote Packs (unlocked in Quick Say bar in offline & online games)
  { id: 'emote_classic', type: 'EMOTE_PACK', name: 'Sportsman Pack', description: 'Classic competitive greetings.', priceCoins: 0, rarity: 'COMMON', colorHex: '#94A3B8', emotes: ['Good luck', 'Well played', 'Nice chain', 'GG'] },
  { id: 'emote_tactician', type: 'EMOTE_PACK', name: 'Tactician Pack', description: 'Chain-strategy commentary.', priceCoins: 1100, rarity: 'COMMON', colorHex: '#38BDF8', emotes: ['Double-cross!', 'Calculating...', 'Parity shift', 'Smart block'] },
  { id: 'emote_bold', type: 'EMOTE_PACK', name: 'Bold Table Pack', description: 'Confident competitive calls.', priceCoins: 1950, rarity: 'RARE', colorHex: '#F59E0B', emotes: ['My turn now', 'Watch the 5×', 'Bold move', 'All in!'] },
  { id: 'emote_calm', type: 'EMOTE_PACK', name: 'Grandmaster Pack', description: 'Composed endgame poise.', priceCoins: 3400, rarity: 'EPIC', colorHex: '#818CF8', emotes: ['Endgame begins', 'Clean defense', 'Respect', 'Checkmate'] },
  { id: 'emote_legend', type: 'EMOTE_PACK', name: 'Crown Series Pack', description: 'Signature tournament pack.', priceCoins: 6500, rarity: 'LEGENDARY', colorHex: '#FBBF24', emotes: ['Victory lap', 'Sudden Death!', 'Rematch?', 'Crown time'] },

  // 5 Badge Frames (rendered around avatars in match HUD, online rooms & leaderboard)
  { id: 'frame_plain', type: 'BADGE_FRAME', name: 'Slate Frame', description: 'Clean neutral profile trim.', priceCoins: 0, rarity: 'COMMON', colorHex: '#64748B', style: 'single' },
  { id: 'frame_sky', type: 'BADGE_FRAME', name: 'Horizon Trim', description: 'Crisp sky-blue glowing border.', priceCoins: 1050, rarity: 'COMMON', colorHex: '#38BDF8', secondaryHex: '#7DD3FC', style: 'glow' },
  { id: 'frame_emerald', type: 'BADGE_FRAME', name: 'League Trim', description: 'Bold emerald double-rimmed border.', priceCoins: 2100, rarity: 'RARE', colorHex: '#34D399', secondaryHex: '#065F46', style: 'double' },
  { id: 'frame_amethyst', type: 'BADGE_FRAME', name: 'Master Trim', description: 'Radiant violet prestige border.', priceCoins: 4000, rarity: 'EPIC', colorHex: '#A78BFA', secondaryHex: '#4C1D95', style: 'gradient' },
  { id: 'frame_gold', type: 'BADGE_FRAME', name: 'Founders Gold', description: 'Double-rimmed gold honor frame.', priceCoins: 8500, rarity: 'LEGENDARY', colorHex: '#F59E0B', secondaryHex: '#FEF08A', style: 'crown' },

  // 5 Player Titles (brand reflection visible to all opponents)
  { id: 'title_rookie', type: 'TITLE', name: 'Contender', description: 'Default ranked player title.', priceCoins: 0, rarity: 'COMMON', colorHex: '#94A3B8', titleText: 'Contender', achievementTag: 'Starter' },
  { id: 'title_architect', type: 'TITLE', name: 'Chain Architect', description: 'Marks a master of long-chain setups.', priceCoins: 1850, rarity: 'RARE', colorHex: '#38BDF8', titleText: 'Chain Architect', achievementTag: 'Tactical' },
  { id: 'title_doublecross', type: 'TITLE', name: 'Double-Cross Pro', description: 'Feared by opponents who surrender parity.', priceCoins: 2800, rarity: 'RARE', colorHex: '#34D399', titleText: 'Double-Cross Pro', achievementTag: 'Precision' },
  { id: 'title_tactician', type: 'TITLE', name: 'Apex Tactician', description: 'Earned prestige for elite strategy players.', priceCoins: 4800, rarity: 'EPIC', colorHex: '#A78BFA', titleText: 'Apex Tactician', achievementTag: 'Elite' },
  { id: 'title_sovereign', type: 'TITLE', name: 'Line Sovereign', description: 'The highest mark of coin-earned authority.', priceCoins: 10000, rarity: 'LEGENDARY', colorHex: '#F59E0B', titleText: 'Line Sovereign', achievementTag: 'Prestige' },

  // 4 Board Themes (changes the live game board surface & framing)
  { id: 'theme_blueprint', type: 'BOARD_THEME', name: 'Midnight Blueprint', description: 'Signature deep navy tournament table.', priceCoins: 0, rarity: 'COMMON', colorHex: '#0F1829', secondaryHex: '#334155', style: 'default' },
  { id: 'theme_emerald', type: 'BOARD_THEME', name: 'Emerald Parlor', description: 'Classic casino-grade dark jade baize surface.', priceCoins: 2600, rarity: 'RARE', colorHex: '#0A221D', secondaryHex: '#10B981', style: 'velvet' },
  { id: 'theme_obsidian', type: 'BOARD_THEME', name: 'Obsidian Gold', description: 'Matte carbon surface accented with warm brass.', priceCoins: 5200, rarity: 'EPIC', colorHex: '#121216', secondaryHex: '#F59E0B', style: 'carbon' },
  { id: 'theme_crimson', type: 'BOARD_THEME', name: 'Crimson Vault', description: 'High-drama velvet burgundy board finish.', priceCoins: 8800, rarity: 'LEGENDARY', colorHex: '#1F1016', secondaryHex: '#FB7185', style: 'vault' },

  // 4 Victory Banners (shown on your lobby card, scoreboard & victory modal)
  { id: 'banner_slate', type: 'VICTORY_BANNER', name: 'Slate Standard', description: 'Clean tournament nameplate backdrop.', priceCoins: 0, rarity: 'COMMON', colorHex: '#1E293B', secondaryHex: '#334155', style: 'flat' },
  { id: 'banner_horizon', type: 'VICTORY_BANNER', name: 'Horizon Wave', description: 'Cyan-to-navy gradient prestige banner.', priceCoins: 2300, rarity: 'RARE', colorHex: '#0E7490', secondaryHex: '#0B1220', style: 'gradient' },
  { id: 'banner_amethyst', type: 'VICTORY_BANNER', name: 'Amethyst Prestige', description: 'Deep royal violet banner with subtle shimmer.', priceCoins: 4400, rarity: 'EPIC', colorHex: '#6D28D9', secondaryHex: '#1E1B4B', style: 'shimmer' },
  { id: 'banner_crown', type: 'VICTORY_BANNER', name: 'Crown Obsidian', description: 'Gold-trimmed legend banner reflecting peak status.', priceCoins: 9500, rarity: 'LEGENDARY', colorHex: '#B45309', secondaryHex: '#171717', style: 'legend' },
];

export const TERRITORY_MILESTONES: Array<{ at: number; coins: number; cosmeticId?: string; label: string }> = [
  { at: 10, coins: 50, label: 'First Foothold' },
  { at: 25, coins: 75, label: 'Quarter District' },
  { at: 50, coins: 120, label: 'Halfway Sovereign' },
  { at: 100, coins: 200, cosmeticId: 'line_emerald', label: 'Century Cartographer' },
  { at: 200, coins: 350, cosmeticId: 'frame_gold', label: 'Grand Territory' },
];

export const TOURNAMENT_TIERS: TournamentTierConfig[] = [
  { id: 'MICRO', name: 'Micro Contest', entryFeeCents: 100, maxPlayers: 10, rakePercent: 0.15, firstPercent: 0.70, secondPercent: 0.30 },
  { id: 'STANDARD', name: 'Standard Contest', entryFeeCents: 500, maxPlayers: 10, rakePercent: 0.15, firstPercent: 0.70, secondPercent: 0.30 },
  { id: 'HIGH_STAKES', name: 'High-Stakes Contest', entryFeeCents: 2000, maxPlayers: 10, rakePercent: 0.10, firstPercent: 0.70, secondPercent: 0.30 },
];

export const DEFAULT_JURISDICTIONS: JurisdictionConfig[] = [
  { countryCode: 'US', regionCode: 'NY', label: 'United States — New York', legalSignOff: true, legalDocRef: 'docs/legal/jurisdiction-US-NY.md', realMoneyEnabled: true, maxEntryCents: 2000, requiresKyc: true },
  { countryCode: 'GB', regionCode: 'ALL', label: 'United Kingdom', legalSignOff: true, legalDocRef: 'docs/legal/jurisdiction-GB.md', realMoneyEnabled: true, maxEntryCents: 2000, requiresKyc: true },
  { countryCode: 'CW', regionCode: 'ALL', label: 'Curaçao (Licensed)', legalSignOff: false, realMoneyEnabled: false, maxEntryCents: 2000, requiresKyc: true },
  { countryCode: 'IN', regionCode: 'ALL', label: 'India (PROGA 2025 Blocked)', legalSignOff: false, realMoneyEnabled: false, maxEntryCents: 0, requiresKyc: true },
  { countryCode: 'DE', regionCode: 'ALL', label: 'Germany (Pending Review)', legalSignOff: false, realMoneyEnabled: false, maxEntryCents: 1000, requiresKyc: true },
];

export const DEFAULT_AML_RULES: AmlRule[] = [
  { id: 'aml_velocity', name: 'Withdrawal Velocity', type: 'VELOCITY', severity: 'MEDIUM', description: 'Flags withdrawals exceeding $500/day or $2,000/week.', isActive: true },
  { id: 'aml_structuring', name: 'Deposit Structuring', type: 'STRUCTURING', severity: 'HIGH', description: 'Flags 3+ deposits near reporting thresholds ($9,000+) in 24h.', isActive: true },
  { id: 'aml_sanctions', name: 'Sanctions Hit', type: 'SANCTIONS', severity: 'CRITICAL', description: 'Immediate account freeze & SAR draft on OFAC/EU/UN match.', isActive: true },
  { id: 'aml_behavioral', name: 'Behavioral Shift', type: 'BEHAVIORAL', severity: 'MEDIUM', description: 'Flags sudden jump in win rate, buy-in size, or withdrawal pattern.', isActive: true },
  { id: 'aml_round', name: 'Round-Number Pattern', type: 'ROUND_NUMBER', severity: 'LOW', description: 'Flags 5+ exact round-number deposits (e.g., $100) within 1 hour.', isActive: true },
];

export const ADR_RECORDS = [
  { id: 'ADR 0001', title: 'Monorepo Without Docker or CI (v3)', status: 'Accepted', summary: 'Uses pnpm workspace, Neon Postgres via Prisma, local Redis via apt, Zed tasks, and local pre-commit/pre-push hooks instead of Docker Compose or GitHub Actions.' },
  { id: 'ADR 0002', title: 'Protocol Mirror Codegen', status: 'Accepted', summary: 'Single frozen protocol schema generates TypeScript, C#, and Kotlin models; pre-push check fails if generated client models drift.' },
  { id: 'ADR 0003', title: 'Shared Offline Referee Engine', status: 'Accepted', summary: 'Pure deterministic rules engine runs identically offline and server-side, verified by 1,000-game replay conformance checks.' },
  { id: 'ADR 0004', title: 'Commission-Based Escrow Model (PROGA 2025 Pivot)', status: 'Accepted', summary: 'Free-to-play global tier is always default. Real-money skill contests require legal sign-off per jurisdiction, licensed escrow custody, and 10–15% rake.' },
];

export interface IncrementSpec {
  id: string;
  phase: 'Phase 0' | 'Phase 1' | 'Phase 2' | 'Phase 3' | 'Phase 4' | 'Cross-Cutting';
  title: string;
  goal: string;
  complexity: 'S' | 'M' | 'L';
}

export const ALL_INCREMENTS: IncrementSpec[] = [
  { id: '0.1', phase: 'Phase 0', title: 'Repo & Dev Environment (v3)', goal: 'Modular workspace scaffold, health check, Prisma/Neon + Redis layout, no Docker/CI.', complexity: 'S' },
  { id: '0.2', phase: 'Phase 0', title: 'Protocol & Contracts', goal: 'Frozen GameRoomState, client intents, server events, and ERR_* error codes.', complexity: 'S' },
  { id: '0.3', phase: 'Phase 0', title: 'Auth & Session Skeleton (v3)', goal: 'Account model, JWT/session store, /me endpoint, and env-driven feature flags.', complexity: 'S' },

  { id: '1.1', phase: 'Phase 1', title: 'Rules Engine', goal: 'Deterministic seeded Dots & Boxes with premium homes, chain analysis, and replay events.', complexity: 'L' },
  { id: '1.2', phase: 'Phase 1', title: 'Game Server Room + Validation', goal: '5-step authoritative move validation pipeline with MOVE_REJECTED feedback.', complexity: 'M' },
  { id: '1.3', phase: 'Phase 1', title: 'Client Shell & Renderer', goal: 'Interactive board renderer, input handler, scoreboard, timer, and disconnect state.', complexity: 'M' },
  { id: '1.4', phase: 'Phase 1', title: 'Local Prediction & Reconciliation', goal: 'Simulated RTT visual prediction with confirmation and rejection rollback flash.', complexity: 'M' },
  { id: '1.5', phase: 'Phase 1', title: 'Match Lifecycle', goal: 'Server turn timer, TIMEOUT_AUTO_PLAY, match end, and snapshots.', complexity: 'M' },
  { id: '1.6', phase: 'Phase 1', title: 'Offline Modes & Audio', goal: 'Pass-and-play, vs AI, scoreboard, end-of-match modal, and synthesized SFX.', complexity: 'M' },
  { id: '1.7', phase: 'Phase 1', title: 'Rookie AI', goal: 'Depth 2–3 minimax with intentional suboptimality (~30% win-rate target).', complexity: 'M' },
  { id: '1.8', phase: 'Phase 1', title: 'Phase 1 Hardening', goal: 'Deterministic replay verifier, local quality gate checks, and metrics.', complexity: 'S' },

  { id: '2.1', phase: 'Phase 2', title: 'Accounts & Auth Full', goal: 'Profile editor, OAuth/Email OTP sandbox flow, refresh token rotation.', complexity: 'M' },
  { id: '2.2', phase: 'Phase 2', title: 'Matchmaking v1', goal: 'Tier queues, widening rating window (±100→±200→±400→bot), rate limiting.', complexity: 'M' },
  { id: '2.3', phase: 'Phase 2', title: 'Real-Time PvP & Rematch', goal: 'End-to-end match recording and 30-second rematch handshake.', complexity: 'M' },
  { id: '2.4', phase: 'Phase 2', title: 'Persistence & Crash Recovery', goal: 'Match + MatchEvent storage, 30s snapshots, and state recovery.', complexity: 'M' },
  { id: '2.5', phase: 'Phase 2', title: 'Glicko-2 + Rank Ladder', goal: 'Validated Glicko-2 updates, Bronze→Master badges, streak multipliers, leaderboard.', complexity: 'M' },
  { id: '2.6', phase: 'Phase 2', title: 'Home Streaks', goal: '3 consecutive home claims trigger Streak Fire, +50% rank points, random power-up.', complexity: 'S' },
  { id: '2.7', phase: 'Phase 2', title: 'Daily & Weekly Gauntlets', goal: '3 Daily + 5 Weekly boards with modifiers (NO_POWERUPS, ALL_PREMIUM_2X, SHORT_TIMER_15S, NO_EXTRA_TURN).', complexity: 'M' },
  { id: '2.8', phase: 'Phase 2', title: 'Pro / Master AI', goal: 'Chain-aware Alpha-Beta + Nimstring endgame parity + calibration runner.', complexity: 'L' },
  { id: '2.9', phase: 'Phase 2', title: 'Disconnect & Abandonment', goal: '60s grace window, auto-play on expiry, AbandonmentFlag & low-priority queue.', complexity: 'M' },
  { id: '2.10', phase: 'Phase 2', title: 'Clans Basic', goal: 'Create/join/leave clans (max 50), unique tags, weekly collective-home leaderboard.', complexity: 'M' },
  { id: '2.11', phase: 'Phase 2', title: 'Phase 2 Hardening', goal: 'Bot-vs-bot load benchmark measuring p50/p90 latency, rejection, and completion rates.', complexity: 'M' },

  { id: '3.1', phase: 'Phase 3', title: 'Line Coins & Wallet Ledger', goal: 'Double-entry LedgerEntry wallet with reconciliation check.', complexity: 'M' },
  { id: '3.2', phase: 'Phase 3', title: 'Cosmetics System', goal: '20 starter items across 4 categories; atomic purchase & live equip on board.', complexity: 'M' },
  { id: '3.3', phase: 'Phase 3', title: 'Power-Up System', goal: '5-check pipeline, max-2 loadout, buy for 1,050–1,500 coins, Hammer/Shield/Swap/Bomb rules.', complexity: 'L' },
  { id: '3.4', phase: 'Phase 3', title: 'Territory Map', goal: 'Season progress map with automatic rewards at 10, 25, 50, 100, and 200 homes.', complexity: 'M' },
  { id: '3.5', phase: 'Phase 3', title: 'Sudden Death', goal: 'Tie at board-full triggers 60s Lightning Round with 3 single-line tiebreak homes.', complexity: 'S' },
  { id: '3.6', phase: 'Phase 3', title: 'Clans Full', goal: 'Shared ClanCoinPool, 500/day & 10k/wk donation caps, weekly rollover badges & bonus.', complexity: 'M' },
  { id: '3.7', phase: 'Phase 3', title: 'Audit Logging Hardening', goal: 'Append-only AuditEvent log with HMAC-SHA256 signatures, verifier & tamper test.', complexity: 'M' },
  { id: '3.8', phase: 'Phase 3', title: 'Anti-Collusion Engine', goal: 'BCS/CBI/ARI scoring, synthetic collusion dataset, SHADOW/REVIEW/CONFIRMED workflow.', complexity: 'L' },
  { id: '3.9', phase: 'Phase 3', title: 'Behavioral Anti-Cheat', goal: 'Turn-timing analysis, variance collapse, device/IP correlation, EMOTE rate limit.', complexity: 'M' },
  { id: '3.10', phase: 'Phase 3', title: 'Phase 3 Hardening', goal: 'Security review checklist, replay verification, and Phase 4 readiness.', complexity: 'M' },

  { id: '4.1', phase: 'Phase 4', title: 'Compliance Foundation', goal: 'KYC sandbox, Geo-Attestation (30d), JurisdictionConfig, Sanctions screening.', complexity: 'L' },
  { id: '4.2', phase: 'Phase 4', title: 'Escrow Integration', goal: 'EscrowAccount & append-only EscrowTransaction ledger with reconciliation.', complexity: 'L' },
  { id: '4.3', phase: 'Phase 4', title: 'Tournament Tiers & Rake', goal: 'MICRO/STANDARD/HIGH_STAKES 10-player round-robin, 10–15% rake, 70/30 payout.', complexity: 'M' },
  { id: '4.4', phase: 'Phase 4', title: 'Payout Pipeline', goal: '5-check payout gate, velocity limits ($500/d, $2k/w, $100/d new), admin held queue.', complexity: 'L' },
  { id: '4.5', phase: 'Phase 4', title: 'AML Controls', goal: '5 automated rules generating DRAFT/SUBMITTED SAR reports.', complexity: 'M' },
  { id: '4.6', phase: 'Phase 4', title: 'Regulatory Reporting', goal: 'CSV/JSON exports (TRANSACTIONS, MATCHES, KYC_SUMMARY, SAR_SUMMARY) & dispute replay.', complexity: 'M' },
  { id: '4.7', phase: 'Phase 4', title: 'Phase 4 Hardening', goal: 'Legal sign-off gatekeeper, 30-day escrow reconciliation, and rollback switch.', complexity: 'L' },

  { id: 'X.1', phase: 'Cross-Cutting', title: 'Local Quality Gate', goal: 'Live executable verification suite for rules, Glicko-2, wallet, audit, and anti-cheat.', complexity: 'S' },
  { id: 'X.2', phase: 'Cross-Cutting', title: 'Observability', goal: 'Live room/latency/rejection/audit/SAR/escrow metrics panel.', complexity: 'S' },
  { id: 'X.3', phase: 'Cross-Cutting', title: 'Feature Flag Service', goal: 'Runtime flags actively gating power-ups, clans, cosmetics, Sudden Death, and real money.', complexity: 'S' },
  { id: 'X.4', phase: 'Cross-Cutting', title: 'ADR Log', goal: 'Auditable Architecture Decision Records (0001–0004).', complexity: 'S' },
];
