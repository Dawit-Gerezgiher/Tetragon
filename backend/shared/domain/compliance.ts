import type {
  AntiCheatFlag,
  AppState,
  EscrowTransaction,
  JurisdictionConfig,
  MatchRecord,
  RegulatoryExport,
  SarReport,
  TournamentRecord,
  TournamentTierConfig,
} from '../game/types.ts';
import { isAccountHeld } from './auditAndSecurity.ts';

// Synthetic OFAC/EU/UN sample names for Increment 4.1 sandbox screening
const SANCTIONS_SAMPLE_LIST = ['viktor volkov', 'elena krov', 'sanctioned test', 'blocked entity'];

export function screenSanctions(fullName: string): { cleared: boolean; matched?: string } {
  const norm = fullName.trim().toLowerCase();
  const match = SANCTIONS_SAMPLE_LIST.find((entry) => norm.includes(entry));
  return match ? { cleared: false, matched: match } : { cleared: true };
}

export function evaluateEligibility(state: AppState): {
  eligible: boolean;
  reasons: string[];
  jurisdiction: JurisdictionConfig | undefined;
} {
  const reasons: string[] = [];
  if (!state.flags.FEATURE_REAL_MONEY) {
    reasons.push('FEATURE_REAL_MONEY flag is turned off.');
  }
  if (!state.geoAttestation) {
    reasons.push('No active geo-attestation on file.');
  }
  const j = state.geoAttestation
    ? state.jurisdictions.find(
        (x) => x.countryCode === state.geoAttestation?.countryCode && x.regionCode === state.geoAttestation?.regionCode
      )
    : undefined;
  if (!j || !j.legalSignOff) {
    reasons.push('ERR_JURISDICTION_NOT_ENABLED: Legal sign-off required.');
  } else if (!j.realMoneyEnabled) {
    reasons.push('ERR_JURISDICTION_NOT_ENABLED: Real-money tier disabled for this region.');
  }
  if (state.geoAttestation && new Date(state.geoAttestation.expiresAt).getTime() < Date.now()) {
    reasons.push('Geo-attestation expired (30-day limit).');
  }
  if (state.kyc.status !== 'APPROVED') {
    reasons.push('ERR_KYC_NOT_APPROVED: Complete KYC verification first.');
  }
  if (!state.kyc.sanctionsCleared) {
    reasons.push('ERR_SANCTIONS_HIT: Account blocked by sanctions screening.');
  }
  if (isAccountHeld(state.antiCheatFlags, state.account.id)) {
    reasons.push('ERR_ANTICHEAT_HELD: Account has an active REVIEW/CONFIRMED anti-cheat flag.');
  }
  return { eligible: reasons.length === 0, reasons, jurisdiction: j };
}

export function computeEscrowLedgerBalance(txns: EscrowTransaction[]): number {
  let bal = 0;
  for (const t of txns) {
    if (t.status !== 'SUCCEEDED') continue;
    if (t.type === 'ENTRY_DEPOSIT') bal += t.amountCents;
    if (t.type === 'PRIZE_PAYOUT' || t.type === 'REFUND' || t.type === 'WITHDRAWAL' || t.type === 'RAKE') {
      bal -= t.amountCents;
    }
  }
  return bal;
}

/**
 * Increment 4.3: Simulates a 10-player round-robin tournament (9 matches per player = 45 matches)
 * with fixed entry fee, 10–15% rake, and 70%/30% prize payout split.
 */
export function simulateTournament(
  tier: TournamentTierConfig,
  playerAccountId: string,
  playerDisplayName: string
): { tournament: TournamentRecord; txns: EscrowTransaction[] } {
  const now = new Date().toISOString();
  const tid = `trn_${tier.id.toLowerCase()}_${Date.now().toString(36)}`;
  const totalCollected = tier.entryFeeCents * tier.maxPlayers;
  const rakeCents = Math.round(totalCollected * tier.rakePercent);
  const prizePoolCents = totalCollected - rakeCents;
  const firstPrize = Math.round(prizePoolCents * tier.firstPercent);
  const secondPrize = prizePoolCents - firstPrize;

  const entrants = [
    playerDisplayName,
    'Astra_9',
    'GridPilot',
    'ChainCraft',
    'ParityPro',
    'VertexX',
    'LineHawk',
    'CornerLock',
    'DoubleX',
    'TempoK',
  ];

  const scored = entrants.map((name, idx) => ({
    accountId: idx === 0 ? playerAccountId : `bot_${idx}`,
    name,
    totalHomes: 18 + Math.floor(Math.random() * 44),
  }));
  scored.sort((a, b) => b.totalHomes - a.totalHomes);

  const leaderboard = scored.map((entry, idx) => ({
    rank: idx + 1,
    accountId: entry.accountId === playerAccountId ? playerDisplayName : entry.name,
    totalHomes: entry.totalHomes,
    prizeCents: idx === 0 ? firstPrize : idx === 1 ? secondPrize : 0,
  }));

  const txns: EscrowTransaction[] = [
    {
      id: `esc_dep_${tid}`,
      accountId: playerAccountId,
      type: 'ENTRY_DEPOSIT',
      amountCents: totalCollected,
      status: 'SUCCEEDED',
      tournamentId: tid,
      note: `${tier.maxPlayers} × $${(tier.entryFeeCents / 100).toFixed(2)} entrant deposits`,
      createdAt: now,
    },
    {
      id: `esc_p1_${tid}`,
      accountId: scored[0].accountId,
      type: 'PRIZE_PAYOUT',
      amountCents: firstPrize,
      status: 'SUCCEEDED',
      tournamentId: tid,
      note: `1st place (70% of $${(prizePoolCents / 100).toFixed(2)})`,
      createdAt: now,
    },
    {
      id: `esc_p2_${tid}`,
      accountId: scored[1].accountId,
      type: 'PRIZE_PAYOUT',
      amountCents: secondPrize,
      status: 'SUCCEEDED',
      tournamentId: tid,
      note: `2nd place (30% of $${(prizePoolCents / 100).toFixed(2)})`,
      createdAt: now,
    },
    {
      id: `esc_rake_${tid}`,
      accountId: 'operator_rake',
      type: 'RAKE',
      amountCents: rakeCents,
      status: 'SUCCEEDED',
      tournamentId: tid,
      note: `${Math.round(tier.rakePercent * 100)}% operator commission`,
      createdAt: now,
    },
  ];

  return {
    tournament: {
      id: tid,
      tierId: tier.id,
      status: 'COMPLETED',
      entrants,
      prizePoolCents,
      rakeCents,
      leaderboard,
      createdAt: now,
      endedAt: now,
    },
    txns,
  };
}

export function checkVelocityLimits(
  amountCents: number,
  existingTodayCents: number,
  kycVerifiedAt?: string
): { ok: boolean; reason?: string } {
  const isNewKyc = kycVerifiedAt
    ? Date.now() - new Date(kycVerifiedAt).getTime() < 30 * 24 * 60 * 60 * 1000
    : true;
  const dailyCap = isNewKyc ? 10000 : 50000; // $100/day new KYC, $500/day standard
  if (existingTodayCents + amountCents > dailyCap) {
    return {
      ok: false,
      reason: `ERR_VELOCITY_LIMIT: Exceeds $${(dailyCap / 100).toFixed(0)}/day limit${isNewKyc ? ' (new KYC <30 days)' : ''}.`,
    };
  }
  return { ok: true };
}

export function buildRegulatoryExport(
  type: RegulatoryExport['type'],
  jurisdiction: string,
  state: AppState
): RegulatoryExport {
  const now = new Date().toISOString();
  const id = `exp_${type.toLowerCase()}_${Date.now().toString(36)}`;

  if (type === 'TRANSACTIONS') {
    const header = 'id,accountId,type,amountCents,status,tournamentId,createdAt';
    const rows = state.escrowTransactions.map(
      (t) => `${t.id},${t.accountId},${t.type},${t.amountCents},${t.status},${t.tournamentId ?? ''},${t.createdAt}`
    );
    return {
      id,
      jurisdiction,
      type,
      format: 'CSV',
      rowCount: rows.length,
      content: [header, ...rows].join('\n'),
      generatedAt: now,
    };
  }

  if (type === 'MATCHES') {
    const header = 'matchId,gridSize,seed,mode,p1Score,p2Score,winner,tiebreaker,endedAt';
    const rows = state.matchHistory.map(
      (m: MatchRecord) =>
        `${m.matchId},${m.gridSize},${m.seed},${m.mode},${m.p1Score},${m.p2Score},${m.winner},${m.tiebreaker ?? ''},${m.endedAt}`
    );
    return {
      id,
      jurisdiction,
      type,
      format: 'CSV',
      rowCount: rows.length,
      content: [header, ...rows].join('\n'),
      generatedAt: now,
    };
  }

  if (type === 'KYC_SUMMARY') {
    const payload = {
      jurisdiction,
      generatedAt: now,
      records: [state.kyc],
      geoAttestation: state.geoAttestation,
    };
    return {
      id,
      jurisdiction,
      type,
      format: 'JSON',
      rowCount: 1,
      content: JSON.stringify(payload, null, 2),
      generatedAt: now,
    };
  }

  const payload = {
    jurisdiction,
    generatedAt: now,
    reports: state.sarReports,
  };
  return {
    id,
    jurisdiction,
    type,
    format: 'JSON',
    rowCount: state.sarReports.length,
    content: JSON.stringify(payload, null, 2),
    generatedAt: now,
  };
}

export function triggerSyntheticSar(
  ruleType: 'VELOCITY' | 'STRUCTURING' | 'SANCTIONS' | 'BEHAVIORAL' | 'ROUND_NUMBER',
  accountId: string,
  state: AppState
): SarReport {
  const rule = state.amlRules.find((r) => r.type === ruleType) ?? state.amlRules[0];
  const triggerMap: Record<typeof ruleType, Record<string, unknown>> = {
    VELOCITY: { withdrawals24hUsd: 600, thresholdUsd: 500, txCount: 6 },
    STRUCTURING: { deposits24hUsd: [9200, 9400, 9100], thresholdUsd: 10000 },
    SANCTIONS: { matchedName: 'Sanctioned Test', list: 'OFAC_SDN' },
    BEHAVIORAL: { prevAvgBuyInUsd: 1, newAvgBuyInUsd: 20, winRateJumpPct: 38 },
    ROUND_NUMBER: { countIn1h: 5, exactAmountUsd: 100 },
  };
  return {
    id: `sar_${ruleType.toLowerCase()}_${Date.now().toString(36)}`,
    accountId,
    ruleId: rule.id,
    ruleName: rule.name,
    severity: rule.severity,
    triggerData: triggerMap[ruleType],
    status: 'DRAFT',
    createdAt: new Date().toISOString(),
  };
}
