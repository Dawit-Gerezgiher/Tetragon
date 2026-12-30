import crypto from 'crypto';
import type { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../middleware/authMiddleware.ts';
import { pushToAccount, pushToAdmins } from '../socket/socket.ts';
import { isKnownBankCode } from '../utils/bankAccounts.ts';
import { evaluateAmlForAccountEvent } from '../utils/compliance.ts';
import { buildWalletSummary, stripWithdrawalForClient } from '../utils/helpers.ts';
import { evaluateServerWithdrawalEligibility } from '../utils/receiptSecurity.ts';
import { appendAudit, appendLedger, getDb, sanitizeAccount, withTransaction } from '../utils/store.ts';
import { notifyAdminsAndLog, notifyPlayerAndLog, verifyOtpHash } from '../utils/telegramService.ts';
import type { ServerWithdrawalRecord } from '../utils/types.ts';

export function registerWithdrawalHandlers(router: Router): void {
router.post('/api/withdrawals/request', requireAuth, async (req: AuthedRequest, res) => {
  const acc = req.account!;
  const bankCodeRaw = req.body?.bankCode;
  const accountHolderName = String(req.body?.accountHolderName ?? '').trim();
  const accountNumber = String(req.body?.accountNumber ?? '').trim();
  const amountEtb = Number(req.body?.amountEtb);
  const otpCode = String(req.body?.otpCode ?? '').trim();

  if (!isKnownBankCode(bankCodeRaw)) {
    res.status(400).json({ error: 'Select a valid bank.' });
    return;
  }
  if (!accountHolderName || !accountNumber || !Number.isFinite(amountEtb) || amountEtb < 10) {
    res.status(400).json({ error: 'Enter valid payout details and amount (>= 10 ETB).' });
    return;
  }

  // Verify Telegram OTP hash (if active)
  if (!acc.telegramOtpHash || !acc.telegramOtpExpiresAt || new Date(acc.telegramOtpExpiresAt).getTime() < Date.now()) {
    res.status(400).json({ error: 'Request a fresh Telegram OTP before submitting a withdrawal.' });
    return;
  }
  if (acc.telegramOtpAttempts >= 5) {
    res.status(429).json({ error: 'Too many OTP attempts. Request a new OTP.' });
    return;
  }
  if (!verifyOtpHash(otpCode, acc.telegramOtpHash)) {
    await withTransaction(() => {
      acc.telegramOtpAttempts += 1;
    });
    res.status(400).json({ error: 'Invalid Telegram OTP code.' });
    return;
  }

  try {
    const result = await withTransaction(async (db) => {
      const check = evaluateServerWithdrawalEligibility(db, acc, accountHolderName, amountEtb, bankCodeRaw, accountNumber);
      if (!check.eligible) {
        const failed = check.checks.filter((c) => !c.ok).map((c) => c.label).join(', ');
        return { error: `Withdrawal blocked: ${failed}.` as const };
      }

      // Lock funds atomically
      acc.availableEtb = Math.round((acc.availableEtb - amountEtb) * 100) / 100;
      acc.lockedEtb = Math.round((acc.lockedEtb + amountEtb) * 100) / 100;
      acc.telegramOtpHash = null;
      acc.telegramOtpExpiresAt = null;
      acc.telegramOtpAttempts = 0;

      const withdrawal: ServerWithdrawalRecord = {
        id: `wd_${crypto.randomBytes(6).toString('hex')}`,
        accountId: acc.id,
        playerName: acc.displayName,
        bankCode: bankCodeRaw,
        accountHolderName,
        accountNumber,
        amountEtb,
        status: 'PENDING',
        telegramOtpVerified: true,
        isNewAccount: check.isNewAccount,
        newAccountHoldUntil: check.isNewAccount ? new Date(Date.now() + 24 * 3600000).toISOString() : undefined,
        createdAt: new Date().toISOString(),
      };
      db.withdrawals.unshift(withdrawal);

      appendLedger(db, {
        accountId: acc.id,
        currency: 'ETB',
        bucket: 'available',
        delta: -amountEtb,
        reason: 'WITHDRAWAL_LOCK',
        externalId: withdrawal.id,
        balanceAfter: acc.availableEtb,
        note: `Locked for ${bankCodeRaw} payout`,
      });
      appendLedger(db, {
        accountId: acc.id,
        currency: 'ETB',
        bucket: 'locked',
        delta: amountEtb,
        reason: 'WITHDRAWAL_LOCK',
        externalId: `${withdrawal.id}_lock`,
        balanceAfter: acc.availableEtb,
        note: 'Moved to locked balance',
      });

      appendAudit(db, 'WITHDRAWAL_REQUESTED', { withdrawalId: withdrawal.id, amountEtb, bankCode: bankCodeRaw, isNewAccount: check.isNewAccount }, { accountId: acc.id });
      await notifyPlayerAndLog(db, acc, 'WITHDRAWAL_UPDATE', `Withdrawal request of ${amountEtb} ETB submitted and locked for review.`);
      await notifyAdminsAndLog(db, 'ADMIN_ALERT', `Withdrawal request: ${acc.displayName} requested ${amountEtb} ETB to ${bankCodeRaw}.`);

      evaluateAmlForAccountEvent(db, acc, 'WITHDRAWAL', amountEtb, { withdrawalId: withdrawal.id, bankCode: bankCodeRaw });

      return { withdrawal };
    });

    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }

    const safe = stripWithdrawalForClient(result.withdrawal);
    pushToAccount(acc.id, 'withdrawal:updated', safe);
    pushToAccount(acc.id, 'account:updated', sanitizeAccount(acc));
    pushToAdmins('admin:withdrawal_updated', safe);

    res.status(201).json({
      withdrawal: safe,
      wallet: buildWalletSummary(getDb(), acc),
    });
  } catch (err) {
    console.error('[withdrawals] request error:', err);
    res.status(500).json({ error: 'Could not submit withdrawal request.' });
  }
});

router.get('/api/withdrawals/mine', requireAuth, (req: AuthedRequest, res) => {
  const mine = getDb()
    .withdrawals.filter((w) => w.accountId === req.account!.id)
    .map(stripWithdrawalForClient);
  res.json({ withdrawals: mine });
});
}
