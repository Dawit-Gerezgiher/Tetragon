import type { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../middleware/authMiddleware.ts';
import { buildWalletSummary } from '../utils/helpers.ts';
import { appendAudit, getDb, sanitizeAccount, withTransaction } from '../utils/store.ts';

export function registerWalletHandlers(router: Router): void {
router.get('/api/wallet/etb', requireAuth, (req: AuthedRequest, res) => {
  res.json({ wallet: buildWalletSummary(getDb(), req.account!) });
});

router.patch('/api/wallet/limits', requireAuth, async (req: AuthedRequest, res) => {
  const dailyDepositLimitEtb = req.body?.dailyDepositLimitEtb !== undefined ? Number(req.body.dailyDepositLimitEtb) : undefined;
  const dailyLossLimitEtb = req.body?.dailyLossLimitEtb !== undefined ? Number(req.body.dailyLossLimitEtb) : undefined;
  const selfExcludeDays = req.body?.selfExcludeDays !== undefined ? Number(req.body.selfExcludeDays) : undefined;

  await withTransaction((db) => {
    const acc = req.account!;
    if (dailyDepositLimitEtb !== undefined && Number.isFinite(dailyDepositLimitEtb) && dailyDepositLimitEtb >= 100) {
      acc.dailyDepositLimitEtb = Math.min(500000, dailyDepositLimitEtb);
    }
    if (dailyLossLimitEtb !== undefined && Number.isFinite(dailyLossLimitEtb) && dailyLossLimitEtb >= 100) {
      acc.dailyLossLimitEtb = Math.min(500000, dailyLossLimitEtb);
    }
    if (selfExcludeDays !== undefined && Number.isFinite(selfExcludeDays) && selfExcludeDays > 0) {
      acc.selfExcludedUntil = new Date(Date.now() + selfExcludeDays * 86400000).toISOString();
    }
    appendAudit(db, 'RESPONSIBLE_LIMITS_UPDATED', { dailyDepositLimitEtb: acc.dailyDepositLimitEtb, dailyLossLimitEtb: acc.dailyLossLimitEtb, selfExcludedUntil: acc.selfExcludedUntil }, { accountId: acc.id });
  });

  res.json({ wallet: buildWalletSummary(getDb(), req.account!), account: sanitizeAccount(req.account!) });
});

router.get('/api/wallet/statement.csv', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const acc = req.account!;
  const rows: string[] = ['Timestamp,Reason,Bucket,DeltaETB,ExternalRef,BalanceAfter,Note'];
  for (const e of db.ledger.filter((l) => l.accountId === acc.id && l.currency === 'ETB')) {
    rows.push(
      [
        e.createdAt,
        e.reason,
        e.bucket,
        e.delta.toFixed(2),
        e.externalId ?? '',
        e.balanceAfter.toFixed(2),
        (e.note ?? '').replace(/,/g, ';'),
      ].join(',')
    );
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="tetragon-etb-statement.csv"');
  res.send(rows.join('\n'));
});
}
