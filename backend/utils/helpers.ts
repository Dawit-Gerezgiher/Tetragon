import type { getDb } from './store.ts';
import type { ServerAccount, ServerReceiptRecord, ServerWithdrawalRecord } from './types.ts';

export function parsePositiveInt(raw: string | undefined, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
}

export function stripReceiptForClient(r: ServerReceiptRecord) {
  const { storageKey: _k, storageKind: _s, uploadTimestamp: _u, ...safe } = r;
  return safe;
}

export function stripWithdrawalForClient(w: ServerWithdrawalRecord) {
  const { payoutProofStorageKey: _k, payoutProofStorageKind: _s, ...safe } = w;
  return safe;
}

export function buildWalletSummary(db: ReturnType<typeof getDb>, acc: ServerAccount) {
  const ledger = db.ledger
    .filter((e) => e.accountId === acc.id && e.currency === 'ETB')
    .slice(0, 100)
    .map((e) => ({
      id: e.id,
      deltaEtb: e.delta,
      bucket: e.bucket,
      reason: e.reason,
      externalId: e.externalId ?? undefined,
      balanceAfterAvailable: e.balanceAfter,
      note: e.note ?? undefined,
      createdAt: e.createdAt,
    }));

  const combined = Math.round((acc.availableEtb + acc.lockedEtb) * 100) / 100;
  const ledgerSum =
    Math.round(
      db.ledger
        .filter((e) => e.accountId === acc.id && e.currency === 'ETB' && e.bucket !== 'bonus')
        .reduce((s, e) => s + e.delta, 0) * 100
    ) / 100;

  return {
    availableEtb: acc.availableEtb,
    bonusEtb: acc.bonusEtb,
    lockedEtb: acc.lockedEtb,
    wageringRequiredEtb: acc.wageringRequiredEtb,
    wageringDoneEtb: acc.wageringDoneEtb,
    roundsSinceLastDeposit: acc.roundsSinceLastDeposit,
    depositStrikes: acc.depositStrikes,
    depositsFrozen: acc.depositsFrozen,
    dailyDepositLimitEtb: acc.dailyDepositLimitEtb,
    dailyLossLimitEtb: acc.dailyLossLimitEtb,
    selfExcludedUntil: acc.selfExcludedUntil,
    vipTier: acc.vipTier,
    knownPayoutAccounts: acc.knownPayoutAccounts,
    ledger,
    reconciliation: {
      ok: Math.abs(combined - ledgerSum) < 0.01,
      combinedBalance: combined,
      ledgerSum,
      drift: Math.round((combined - ledgerSum) * 100) / 100,
    },
  };
}
