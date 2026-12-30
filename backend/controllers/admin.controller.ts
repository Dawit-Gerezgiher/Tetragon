import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Router } from 'express';
import type { AdminBankAccount, FeatureFlags } from '../shared/game/types.ts';
import { type AuthedRequest } from '../middleware/authMiddleware.ts';
import { requireAdmin, requireSuperAdmin } from '../middleware/roleMiddleware.ts';
import { upload } from '../middleware/uploadReceipt.ts';
import { pushToAccount, pushToAdmins } from '../socket/socket.ts';
import { isKnownBankCode, reconcileBankCsv } from '../utils/bankAccounts.ts';
import { stripReceiptForClient, stripWithdrawalForClient } from '../utils/helpers.ts';
import {
  buildSignedProofPreviewUrl,
  buildSignedReceiptPreviewUrl,
  detectFileType,
  storeReceiptBinary,
} from '../utils/receiptSecurity.ts';
import { getEnvIntegrationStatus } from '../utils/services.ts';
import {
  appendAudit,
  appendLedger,
  createAccountObject,
  getDb,
  hashPassword,
  resolvePrivateUpload,
  sanitizeAccount,
  verifyAuditRecord,
  verifyFileAccessToken,
  withTransaction,
} from '../utils/store.ts';
import { notifyPlayerAndLog } from '../utils/telegramService.ts';
import type { ServerAccount } from '../utils/types.ts';

export function registerAdminHandlers(router: Router): void {
router.get('/api/admin/overview', requireAdmin, (req: AuthedRequest, res) => {
  const db = getDb();
  const visibleReceipts =
    req.account!.role === 'ADMIN'
      ? db.receipts.filter(
          (r) =>
            r.assignedAdminId === req.account!.id ||
            r.assignedAdminId === null ||
            Boolean(r.firstApprovedBy && r.firstApprovedBy !== req.account!.id)
        )
      : db.receipts;
  const pendingReceipts = visibleReceipts.filter((r) => r.status === 'PENDING' || r.status === 'AUTO_FLAGGED').length;
  const approvedToday = visibleReceipts.filter(
    (r) => r.status === 'APPROVED' && r.reviewedAt && Date.now() - new Date(r.reviewedAt).getTime() < 86400000
  );
  const volumeTodayEtb = approvedToday.reduce((s, r) => s + (r.adjustedAmountEtb ?? r.declaredAmountEtb), 0);
  const pendingWithdrawals = db.withdrawals.filter((w) => w.status === 'PENDING' || w.status === 'APPROVED').length;
  const pendingEscrows = db.matchEscrows.filter((e) => e.status === 'PENDING_ADMIN_APPROVAL').length;
  const escrowedActiveEtb = Math.round(
    db.matchEscrows
      .filter((e) => e.status === 'OPEN' || e.status === 'IN_PLAY' || e.status === 'PENDING_ADMIN_APPROVAL')
      .reduce((s, e) => s + e.totalEscrowedEtb, 0) * 100
  ) / 100;
  const frozenPlayers = db.accounts
    .filter((a) => a.depositsFrozen)
    .map((a) => ({ id: a.id, displayName: a.displayName, email: a.email, depositStrikes: a.depositStrikes }));

  res.json({
    pendingReceipts,
    approvedTodayCount: approvedToday.length,
    volumeTodayEtb,
    pendingWithdrawals,
    pendingEscrows,
    escrowedActiveEtb,
    platformFeeBalanceEtb: db.platformFeeBalanceEtb,
    platformFeePercent: db.platformFeePercent,
    frozenPlayers,
    flags: req.account!.role === 'SUPER_ADMIN' ? db.flags : {},
    paymentConfig: db.paymentConfig,
    integrations: getEnvIntegrationStatus(),
    players: db.accounts
      .filter((a) => a.role === 'PLAYER')
      .map((a) => ({
        id: a.id,
        displayName: a.displayName,
        email: a.email,
        kycStatus: a.kycStatus,
        kycFullName: a.kycFullName,
        availableEtb: a.availableEtb,
        depositsFrozen: a.depositsFrozen,
        depositStrikes: a.depositStrikes,
      })),
  });
});

router.get('/api/admin/receipts', requireAdmin, (req: AuthedRequest, res) => {
  const db = getDb();
  const statusFilter = req.query.status ? String(req.query.status) : null;
  let items = db.receipts;
  if (req.account!.role === 'ADMIN') {
    // Sub-admins see their assigned deposits plus high-value items awaiting second approval
    items = items.filter(
      (r) =>
        r.assignedAdminId === req.account!.id ||
        r.assignedAdminId === null ||
        Boolean(r.firstApprovedBy && r.firstApprovedBy !== req.account!.id)
    );
  }
  if (statusFilter && statusFilter !== 'ALL') {
    items = items.filter((r) => r.status === statusFilter);
  }
  res.json({ receipts: items.map(stripReceiptForClient) });
});

router.get('/api/admin/receipts/:id/preview-url', requireAdmin, (req: AuthedRequest, res) => {
  const receipt = getDb().receipts.find((r) => r.id === req.params.id);
  if (!receipt) {
    res.status(404).json({ error: 'Receipt not found.' });
    return;
  }
  const signed = buildSignedReceiptPreviewUrl(receipt);
  res.json({ ...signed, magicType: receipt.magicType, fileName: receipt.fileName });
});

router.get('/api/admin/receipts/:id/file', (req, res) => {
  const token = String(req.query.token ?? '');
  const storageKey = verifyFileAccessToken(token);
  if (!storageKey) {
    res.status(403).json({ error: 'Signed URL expired or invalid.' });
    return;
  }
  const receipt = getDb().receipts.find((r) => r.id === req.params.id && r.storageKey === storageKey);
  if (!receipt) {
    res.status(404).json({ error: 'Receipt file not found.' });
    return;
  }
  const filePath = resolvePrivateUpload(storageKey);
  if (!filePath) {
    res.status(404).json({ error: 'Stored file missing.' });
    return;
  }
  const mime =
    receipt.magicType === 'pdf'
      ? 'application/pdf'
      : receipt.magicType === 'png'
      ? 'image/png'
      : 'image/jpeg';
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'private, max-age=300');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(filePath).pipe(res);
});

router.post('/api/admin/receipts/:id/approve', requireAdmin, async (req: AuthedRequest, res) => {
  const admin = req.account!;
  const statementVerified = Boolean(req.body?.statementVerified);
  const adjustedAmountEtb =
    req.body?.adjustedAmountEtb !== undefined && req.body?.adjustedAmountEtb !== ''
      ? Number(req.body.adjustedAmountEtb)
      : undefined;
  const adjustmentReason = String(req.body?.adjustmentReason ?? '').trim();
  const adminNote = String(req.body?.adminNote ?? '').trim();

  if (!statementVerified) {
    res.status(400).json({ error: 'Confirm you verified this transaction on the real bank statement first.' });
    return;
  }

  try {
    const out = await withTransaction(async (db) => {
      const receipt = db.receipts.find((r) => r.id === req.params.id);
      if (!receipt) return { error: 'Receipt not found.' as const, code: 404 };
      if (receipt.status === 'APPROVED' || receipt.status === 'REJECTED') {
        return { error: `Receipt is already ${receipt.status}.` as const, code: 409 };
      }
      if (receipt.accountId === admin.id) {
        return { error: 'Admins cannot approve their own deposit receipts.' as const, code: 403 };
      }

      const creditAmount =
        adjustedAmountEtb !== undefined && Number.isFinite(adjustedAmountEtb) && adjustedAmountEtb > 0
          ? adjustedAmountEtb
          : receipt.declaredAmountEtb;

      if (Math.abs(creditAmount - receipt.declaredAmountEtb) > 0.01 && !adjustmentReason) {
        return { error: 'Provide an adjustment reason when crediting a different amount.' as const, code: 400 };
      }

      const needsDual = creditAmount > db.paymentConfig.dualApprovalDepositEtb;
      if (needsDual && !receipt.firstApprovedBy) {
        receipt.firstApprovedBy = admin.id;
        receipt.firstApprovedAt = new Date().toISOString();
        receipt.statementVerified = true;
        receipt.adjustedAmountEtb = creditAmount;
        receipt.adjustmentReason = adjustmentReason || undefined;
        receipt.adminNote = adminNote || 'First approval recorded; awaiting second admin.';
        appendAudit(db, 'RECEIPT_FIRST_APPROVAL', { receiptId: receipt.id, creditAmount, by: admin.email }, { accountId: receipt.accountId });
        return { receipt, pendingSecond: true, player: null as ServerAccount | null };
      }
      if (needsDual && receipt.firstApprovedBy === admin.id) {
        return { error: 'Dual approval requires a different second administrator.' as const, code: 403 };
      }

      const player = db.accounts.find((a) => a.id === receipt.accountId);
      if (!player) return { error: 'Player account missing.' as const, code: 404 };

      // Credit atomically + enforce idempotency on (DEPOSIT, receipt.id)
      const nextAvail = Math.round((player.availableEtb + creditAmount) * 100) / 100;
      appendLedger(db, {
        accountId: player.id,
        currency: 'ETB',
        bucket: 'available',
        delta: creditAmount,
        reason: 'DEPOSIT',
        externalId: receipt.id,
        balanceAfter: nextAvail,
        note: `${receipt.bankCode} ${receipt.extractedReference ?? receipt.referenceCode}`,
      });
      player.availableEtb = nextAvail;
      player.wageringRequiredEtb = Math.round((player.wageringRequiredEtb + creditAmount) * 100) / 100;
      player.roundsSinceLastDeposit = 0;

      receipt.status = 'APPROVED';
      receipt.statementVerified = true;
      receipt.adjustedAmountEtb = creditAmount;
      receipt.adjustmentReason = adjustmentReason || undefined;
      receipt.adminNote = adminNote || 'Verified and credited';
      receipt.reviewedBy = admin.displayName;
      receipt.reviewedAt = new Date().toISOString();
      if (needsDual) receipt.secondApprovedBy = admin.id;

      appendAudit(
        db,
        'DEPOSIT_APPROVED',
        { receiptId: receipt.id, creditAmount, ref: receipt.extractedReference ?? receipt.referenceCode, approvedBy: admin.email },
        { accountId: player.id }
      );
      await notifyPlayerAndLog(
        db,
        player,
        'DEPOSIT_APPROVED',
        `Approved! ${creditAmount.toLocaleString()} ETB has been credited to your wallet (Ref: ${receipt.extractedReference ?? receipt.referenceCode}).`
      );
      return { receipt, pendingSecond: false, player };
    });

    if ('error' in out) {
      res.status(out.code ?? 400).json({ error: out.error });
      return;
    }

    const safeReceipt = stripReceiptForClient(out.receipt);
    pushToAccount(out.receipt.accountId, 'receipt:updated', safeReceipt);
    if (out.player) pushToAccount(out.player.id, 'account:updated', sanitizeAccount(out.player));
    pushToAdmins('admin:receipt_updated', safeReceipt);

    res.json({ receipt: safeReceipt, pendingSecond: out.pendingSecond });
  } catch (err) {
    console.error('[admin] approve receipt error:', err);
    res.status(500).json({ error: 'Could not approve receipt.' });
  }
});

router.post('/api/admin/receipts/:id/reject', requireAdmin, async (req: AuthedRequest, res) => {
  const admin = req.account!;
  const reason = String(req.body?.reason ?? '').trim();
  if (!reason) {
    res.status(400).json({ error: 'Provide a rejection reason.' });
    return;
  }

  const out = await withTransaction(async (db) => {
    const receipt = db.receipts.find((r) => r.id === req.params.id);
    if (!receipt) return { error: 'Receipt not found.' as const, code: 404 };
    if (receipt.status === 'APPROVED' || receipt.status === 'REJECTED') {
      return { error: `Receipt is already ${receipt.status}.` as const, code: 409 };
    }
    receipt.status = 'REJECTED';
    receipt.adminNote = reason;
    receipt.reviewedBy = admin.displayName;
    receipt.reviewedAt = new Date().toISOString();

    const player = db.accounts.find((a) => a.id === receipt.accountId);
    appendAudit(db, 'DEPOSIT_REJECTED', { receiptId: receipt.id, reason, by: admin.email }, { accountId: receipt.accountId });
    if (player) {
      await notifyPlayerAndLog(db, player, 'DEPOSIT_REJECTED', `Deposit ${receipt.referenceCode} was rejected: ${reason}`);
    }
    return { receipt };
  });

  if ('error' in out) {
    res.status(out.code ?? 400).json({ error: out.error });
    return;
  }

  const safeReceipt = stripReceiptForClient(out.receipt);
  pushToAccount(out.receipt.accountId, 'receipt:updated', safeReceipt);
  pushToAdmins('admin:receipt_updated', safeReceipt);
  res.json({ receipt: safeReceipt });
});

router.post('/api/admin/reconcile-csv', requireAdmin, (req: AuthedRequest, res) => {
  const csvText = String(req.body?.csvText ?? '');
  if (!csvText.trim()) {
    res.status(400).json({ error: 'Paste bank statement CSV content first.' });
    return;
  }
  const db = getDb();
  const approved = db.receipts
    .filter(
      (r) =>
        r.status === 'APPROVED' &&
        (req.account!.role === 'SUPER_ADMIN' ||
          r.assignedAdminId === req.account!.id ||
          r.assignedAdminId === null)
    )
    .map(stripReceiptForClient);
  const result = reconcileBankCsv(csvText, approved, db.paymentConfig.amountToleranceEtb);
  res.json(result);
});

router.get('/api/admin/withdrawals', requireAdmin, (_req: AuthedRequest, res) => {
  res.json({ withdrawals: getDb().withdrawals.map(stripWithdrawalForClient) });
});

router.post('/api/admin/withdrawals/:id/approve', requireAdmin, async (req: AuthedRequest, res) => {
  const admin = req.account!;
  const out = await withTransaction(async (db) => {
    const wd = db.withdrawals.find((w) => w.id === req.params.id);
    if (!wd) return { error: 'Withdrawal not found.' as const, code: 404 };
    if (wd.status !== 'PENDING') return { error: `Withdrawal is already ${wd.status}.` as const, code: 409 };
    const needsDual = wd.amountEtb >= db.paymentConfig.dualApprovalWithdrawalEtb;
    if (needsDual && !wd.firstApprovedBy) {
      wd.firstApprovedBy = admin.id;
      wd.adminNote = 'First approval recorded; awaiting second admin.';
      appendAudit(db, 'WITHDRAWAL_FIRST_APPROVAL', { withdrawalId: wd.id, by: admin.email }, { accountId: wd.accountId });
      return { wd, pendingSecond: true };
    }
    if (needsDual && wd.firstApprovedBy === admin.id) {
      return { error: 'Dual approval requires a different second administrator.' as const, code: 403 };
    }
    wd.status = 'APPROVED';
    wd.reviewedBy = admin.displayName;
    wd.reviewedAt = new Date().toISOString();
    if (needsDual) wd.secondApprovedBy = admin.id;
    appendAudit(db, 'WITHDRAWAL_APPROVED', { withdrawalId: wd.id, by: admin.email }, { accountId: wd.accountId });
    return { wd, pendingSecond: false };
  });
  if ('error' in out) {
    res.status(out.code ?? 400).json({ error: out.error });
    return;
  }
  const safe = stripWithdrawalForClient(out.wd);
  pushToAccount(out.wd.accountId, 'withdrawal:updated', safe);
  res.json({ withdrawal: safe, pendingSecond: out.pendingSecond });
});

router.post('/api/admin/withdrawals/:id/mark-paid', requireAdmin, upload.single('proof'), async (req: AuthedRequest, res) => {
  const admin = req.account!;
  const payoutTxnId = String(req.body?.payoutTxnId ?? '').trim();
  const file = req.file;

  if (!payoutTxnId) {
    res.status(400).json({ error: 'Bank payout transaction ID is required.' });
    return;
  }
  if (!file || !file.buffer) {
    res.status(400).json({ error: 'Upload the bank payout proof screenshot/PDF.' });
    return;
  }
  const magicType = detectFileType(file.buffer);
  if (magicType === 'unknown') {
    res.status(400).json({ error: 'Payout proof must be a genuine JPG, PNG, or PDF.' });
    return;
  }

  const stored = await storeReceiptBinary(file.buffer, 'payout_proofs', `wd_${req.params.id}`, magicType);

  const out = await withTransaction(async (db) => {
    const wd = db.withdrawals.find((w) => w.id === req.params.id);
    if (!wd) return { error: 'Withdrawal not found.' as const, code: 404 };
    if (wd.status !== 'APPROVED') return { error: 'Withdrawal must be approved before marking paid.' as const, code: 409 };
    const player = db.accounts.find((a) => a.id === wd.accountId);
    if (!player) return { error: 'Player not found.' as const, code: 404 };

    player.lockedEtb = Math.max(0, Math.round((player.lockedEtb - wd.amountEtb) * 100) / 100);
    if (!player.knownPayoutAccounts.some((k) => k.bankCode === wd.bankCode && k.accountNumber === wd.accountNumber)) {
      player.knownPayoutAccounts.push({ bankCode: wd.bankCode, accountNumber: wd.accountNumber, addedAt: new Date().toISOString() });
    }

    wd.status = 'PAID';
    wd.payoutTxnId = payoutTxnId;
    wd.payoutProofPublicId = stored.publicId;
    wd.payoutProofStorageKind = stored.storageKind;
    wd.payoutProofStorageKey = stored.storageKey;
    wd.payoutProofFileName = path.basename(file.originalname || `proof.${magicType}`);
    wd.reviewedBy = admin.displayName;
    wd.reviewedAt = new Date().toISOString();

    appendLedger(db, {
      accountId: player.id,
      currency: 'ETB',
      bucket: 'locked',
      delta: -wd.amountEtb,
      reason: 'WITHDRAWAL_PAID',
      externalId: wd.id,
      balanceAfter: player.availableEtb,
      note: `Paid via ${wd.bankCode} (${payoutTxnId})`,
    });
    appendAudit(db, 'WITHDRAWAL_PAID', { withdrawalId: wd.id, payoutTxnId, by: admin.email }, { accountId: player.id });
    await notifyPlayerAndLog(db, player, 'WITHDRAWAL_UPDATE', `Your withdrawal of ${wd.amountEtb} ETB has been paid (Ref: ${payoutTxnId}).`);
    return { wd, player };
  });

  if ('error' in out) {
    res.status(out.code ?? 400).json({ error: out.error });
    return;
  }
  const safe = stripWithdrawalForClient(out.wd);
  pushToAccount(out.player.id, 'withdrawal:updated', safe);
  pushToAccount(out.player.id, 'account:updated', sanitizeAccount(out.player));
  res.json({ withdrawal: safe });
});

router.get('/api/admin/withdrawals/:id/proof-url', requireAdmin, (req: AuthedRequest, res) => {
  const wd = getDb().withdrawals.find((w) => w.id === req.params.id);
  if (!wd || !wd.payoutProofStorageKey || !wd.payoutProofStorageKind) {
    res.status(404).json({ error: 'Proof not found.' });
    return;
  }
  const isPdf = (wd.payoutProofFileName ?? '').toLowerCase().endsWith('.pdf');
  res.json(buildSignedProofPreviewUrl(wd.id, wd.payoutProofStorageKind, wd.payoutProofStorageKey, isPdf));
});

router.get('/api/admin/withdrawals/:id/proof', (req, res) => {
  const token = String(req.query.token ?? '');
  const storageKey = verifyFileAccessToken(token);
  if (!storageKey) {
    res.status(403).json({ error: 'Signed URL expired or invalid.' });
    return;
  }
  const wd = getDb().withdrawals.find((w) => w.id === req.params.id && w.payoutProofStorageKey === storageKey);
  if (!wd) {
    res.status(404).json({ error: 'Proof not found.' });
    return;
  }
  const filePath = resolvePrivateUpload(storageKey);
  if (!filePath) {
    res.status(404).json({ error: 'Proof file missing.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  fs.createReadStream(filePath).pipe(res);
});

router.post('/api/admin/withdrawals/:id/reject', requireAdmin, async (req: AuthedRequest, res) => {
  const admin = req.account!;
  const reason = String(req.body?.reason ?? '').trim() || 'Rejected by admin';

  const out = await withTransaction(async (db) => {
    const wd = db.withdrawals.find((w) => w.id === req.params.id);
    if (!wd) return { error: 'Withdrawal not found.' as const, code: 404 };
    if (wd.status === 'PAID' || wd.status === 'REJECTED') {
      return { error: `Withdrawal is already ${wd.status}.` as const, code: 409 };
    }
    const player = db.accounts.find((a) => a.id === wd.accountId);
    if (!player) return { error: 'Player not found.' as const, code: 404 };

    player.lockedEtb = Math.max(0, Math.round((player.lockedEtb - wd.amountEtb) * 100) / 100);
    player.availableEtb = Math.round((player.availableEtb + wd.amountEtb) * 100) / 100;
    wd.status = 'REJECTED';
    wd.adminNote = reason;
    wd.reviewedBy = admin.displayName;
    wd.reviewedAt = new Date().toISOString();

    appendLedger(db, {
      accountId: player.id,
      currency: 'ETB',
      bucket: 'available',
      delta: wd.amountEtb,
      reason: 'WITHDRAWAL_REFUND',
      externalId: `${wd.id}_refund`,
      balanceAfter: player.availableEtb,
      note: reason,
    });
    appendAudit(db, 'WITHDRAWAL_REJECTED', { withdrawalId: wd.id, reason, by: admin.email }, { accountId: player.id });
    await notifyPlayerAndLog(db, player, 'WITHDRAWAL_UPDATE', `Withdrawal of ${wd.amountEtb} ETB was rejected and refunded: ${reason}`);
    return { wd, player };
  });

  if ('error' in out) {
    res.status(out.code ?? 400).json({ error: out.error });
    return;
  }
  const safe = stripWithdrawalForClient(out.wd);
  pushToAccount(out.player.id, 'withdrawal:updated', safe);
  pushToAccount(out.player.id, 'account:updated', sanitizeAccount(out.player));
  res.json({ withdrawal: safe });
});

// =========================================================================
// Match Escrow Distribution & Refunds (Admin & Super Admin)
// =========================================================================

router.get('/api/admin/escrows', requireAdmin, (_req: AuthedRequest, res) => {
  const db = getDb();
  const escrows = [...db.matchEscrows].sort((a, b) => {
    const rank = (s: string) =>
      s === 'PENDING_ADMIN_APPROVAL' ? 0 : s === 'IN_PLAY' ? 1 : s === 'OPEN' ? 2 : 3;
    return rank(a.status) - rank(b.status) || b.createdAt.localeCompare(a.createdAt);
  });
  const pendingCount = escrows.filter((e) => e.status === 'PENDING_ADMIN_APPROVAL').length;
  const totalEscrowedPendingEtb = Math.round(
    escrows
      .filter((e) => e.status === 'PENDING_ADMIN_APPROVAL' || e.status === 'IN_PLAY' || e.status === 'OPEN')
      .reduce((s, e) => s + e.totalEscrowedEtb, 0) * 100
  ) / 100;
  res.json({
    escrows,
    pendingCount,
    totalEscrowedPendingEtb,
    platformFeeBalanceEtb: db.platformFeeBalanceEtb,
    platformFeePercent: db.platformFeePercent,
  });
});

router.patch('/api/admin/escrows/config', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const pct = Number(req.body?.platformFeePercent);
  if (!Number.isFinite(pct) || pct < 0 || pct > 30) {
    res.status(400).json({ error: 'Platform fee must be between 0% and 30%.' });
    return;
  }
  const rounded = Math.round(pct * 100) / 100;
  await withTransaction((db) => {
    db.platformFeePercent = rounded;
    appendAudit(db, 'ESCROW_FEE_UPDATED', { platformFeePercent: rounded, by: req.account!.email });
  });
  pushToAdmins('admin:escrow_updated', { platformFeePercent: rounded });
  res.json({ platformFeePercent: rounded });
});

router.post('/api/admin/escrows/:id/approve', requireAdmin, async (req: AuthedRequest, res) => {
  const admin = req.account!;
  const reviewNote = String(req.body?.note ?? '').trim();

  const out = await withTransaction(async (db) => {
    const escrow = db.matchEscrows.find((e) => e.id === req.params.id);
    if (!escrow) return { error: 'Escrow match record not found.' as const, code: 404 };
    if (escrow.status !== 'PENDING_ADMIN_APPROVAL') {
      return { error: `Escrow cannot be distributed while status is ${escrow.status}.` as const, code: 409 };
    }
    if (!escrow.winnerAccountId) {
      return { error: 'No winner recorded for this match. Use Refund All instead.' as const, code: 400 };
    }
    const activeParticipants = escrow.participants.filter((p) => !p.refundedAt);
    if (activeParticipants.length === 0) {
      return { error: 'No active escrowed stakes remain in this match.' as const, code: 400 };
    }
    if (
      admin.role !== 'SUPER_ADMIN' &&
      activeParticipants.some((p) => p.accountId === admin.id)
    ) {
      return { error: 'Admins cannot approve payout for a match they played in.' as const, code: 403 };
    }

    const winner = db.accounts.find((a) => a.id === escrow.winnerAccountId);
    if (!winner) return { error: 'Winner account not found.' as const, code: 404 };

    // Exact recomputation from active escrowed stakes guarantees conservation: sum(stakes) == winnerPrize + fee
    const totalActive = Math.round(activeParticipants.reduce((s, p) => s + p.stakeEtb, 0) * 100) / 100;
    const platformFeeEtb = Math.round(totalActive * (escrow.platformFeePercent / 100) * 100) / 100;
    const winnerPrizeEtb = Math.round((totalActive - platformFeeEtb) * 100) / 100;

    const touchedAccounts: ServerAccount[] = [];
    for (const part of activeParticipants) {
      const acc = db.accounts.find((a) => a.id === part.accountId);
      if (!acc) continue;
      if (acc.lockedEtb + 0.001 < part.stakeEtb) {
        return {
          error: `Locked balance mismatch for ${acc.displayName} (locked ${acc.lockedEtb} < stake ${part.stakeEtb}).` as const,
          code: 409,
        };
      }
      acc.lockedEtb = Math.max(0, Math.round((acc.lockedEtb - part.stakeEtb) * 100) / 100);
      appendLedger(db, {
        accountId: acc.id,
        currency: 'ETB',
        bucket: 'locked',
        delta: -part.stakeEtb,
        reason: 'MATCH_ESCROW_RELEASE',
        externalId: `${escrow.id}:${acc.id}:release`,
        balanceAfter: acc.availableEtb,
        note: `Escrow released after Room ${escrow.roomCode} verification`,
      });
      touchedAccounts.push(acc);
    }

    winner.availableEtb = Math.round((winner.availableEtb + winnerPrizeEtb) * 100) / 100;
    appendLedger(db, {
      accountId: winner.id,
      currency: 'ETB',
      bucket: 'available',
      delta: winnerPrizeEtb,
      reason: 'MATCH_ESCROW_WIN_PAYOUT',
      externalId: `${escrow.id}:${winner.id}:win`,
      balanceAfter: winner.availableEtb,
      note: `Winner payout for Room ${escrow.roomCode} (${totalActive} ETB pot less ${platformFeeEtb} ETB fee)`,
    });
    if (!touchedAccounts.some((a) => a.id === winner.id)) {
      touchedAccounts.push(winner);
    }

    db.platformFeeBalanceEtb = Math.round((db.platformFeeBalanceEtb + platformFeeEtb) * 100) / 100;
    escrow.totalEscrowedEtb = totalActive;
    escrow.platformFeeEtb = platformFeeEtb;
    escrow.winnerPrizeEtb = winnerPrizeEtb;
    escrow.status = 'DISTRIBUTED';
    escrow.reviewedBy = admin.displayName;
    escrow.reviewedAt = new Date().toISOString();
    escrow.reviewNote = reviewNote || 'Verified match result and distributed escrowed pool.';

    appendAudit(
      db,
      'ESCROW_DISTRIBUTED',
      {
        escrowId: escrow.id,
        roomCode: escrow.roomCode,
        totalActive,
        winnerAccountId: winner.id,
        winnerPrizeEtb,
        platformFeeEtb,
        by: admin.email,
      },
      { matchId: escrow.matchId ?? undefined, accountId: winner.id }
    );

    await notifyPlayerAndLog(
      db,
      winner,
      'WITHDRAWAL_UPDATE',
      `Victory payout! ${winnerPrizeEtb.toLocaleString()} ETB from Room ${escrow.roomCode} (${totalActive.toLocaleString()} ETB pot, ${platformFeeEtb.toLocaleString()} ETB fee) has been credited to your wallet.`
    );
    for (const part of activeParticipants) {
      if (part.accountId === winner.id) continue;
      const loser = db.accounts.find((a) => a.id === part.accountId);
      if (loser) {
        await notifyPlayerAndLog(
          db,
          loser,
          'WITHDRAWAL_UPDATE',
          `Room ${escrow.roomCode} escrow settled by Admin. Winner: ${winner.displayName} (${winnerPrizeEtb.toLocaleString()} ETB).`
        );
      }
    }

    return { escrow: { ...escrow }, touchedAccounts, platformFeeBalanceEtb: db.platformFeeBalanceEtb };
  });

  if ('error' in out) {
    res.status(out.code ?? 400).json({ error: out.error });
    return;
  }

  for (const acc of out.touchedAccounts) {
    pushToAccount(acc.id, 'account:updated', sanitizeAccount(acc));
  }
  pushToAdmins('admin:escrow_updated', out.escrow);
  res.json({ escrow: out.escrow, platformFeeBalanceEtb: out.platformFeeBalanceEtb });
});

router.post('/api/admin/escrows/:id/refund', requireAdmin, async (req: AuthedRequest, res) => {
  const admin = req.account!;
  const reason = String(req.body?.reason ?? '').trim();
  if (reason.length < 3) {
    res.status(400).json({ error: 'Provide a refund reason (minimum 3 characters).' });
    return;
  }

  const out = await withTransaction(async (db) => {
    const escrow = db.matchEscrows.find((e) => e.id === req.params.id);
    if (!escrow) return { error: 'Escrow match record not found.' as const, code: 404 };
    if (!['PENDING_ADMIN_APPROVAL', 'OPEN', 'IN_PLAY'].includes(escrow.status)) {
      return { error: `Escrow cannot be refunded while status is ${escrow.status}.` as const, code: 409 };
    }

    const now = new Date().toISOString();
    const touchedAccounts: ServerAccount[] = [];
    let refundedTotal = 0;

    for (const part of escrow.participants) {
      if (part.refundedAt) continue;
      const acc = db.accounts.find((a) => a.id === part.accountId);
      if (!acc) continue;
      acc.lockedEtb = Math.max(0, Math.round((acc.lockedEtb - part.stakeEtb) * 100) / 100);
      acc.availableEtb = Math.round((acc.availableEtb + part.stakeEtb) * 100) / 100;
      appendLedger(db, {
        accountId: acc.id,
        currency: 'ETB',
        bucket: 'locked',
        delta: -part.stakeEtb,
        reason: 'MATCH_ESCROW_REFUND',
        externalId: `${escrow.id}:${acc.id}:unlock_admin`,
        balanceAfter: acc.availableEtb,
        note: `Admin refund unlock for Room ${escrow.roomCode}: ${reason}`,
      });
      appendLedger(db, {
        accountId: acc.id,
        currency: 'ETB',
        bucket: 'available',
        delta: part.stakeEtb,
        reason: 'MATCH_ESCROW_REFUND',
        externalId: `${escrow.id}:${acc.id}:refund_admin`,
        balanceAfter: acc.availableEtb,
        note: `Admin refund for Room ${escrow.roomCode}: ${reason}`,
      });
      part.refundedAt = now;
      refundedTotal = Math.round((refundedTotal + part.stakeEtb) * 100) / 100;
      touchedAccounts.push(acc);
      await notifyPlayerAndLog(
        db,
        acc,
        'WITHDRAWAL_UPDATE',
        `Room ${escrow.roomCode} stake of ${part.stakeEtb.toLocaleString()} ETB was refunded by Admin. Reason: ${reason}`
      );
    }

    escrow.totalEscrowedEtb = 0;
    escrow.platformFeeEtb = 0;
    escrow.winnerPrizeEtb = 0;
    escrow.status = 'REFUNDED';
    escrow.reviewedBy = admin.displayName;
    escrow.reviewedAt = now;
    escrow.reviewNote = reason;

    appendAudit(
      db,
      'ESCROW_REFUNDED',
      { escrowId: escrow.id, roomCode: escrow.roomCode, refundedTotal, reason, by: admin.email },
      { matchId: escrow.matchId ?? undefined }
    );

    return { escrow: { ...escrow }, touchedAccounts };
  });

  if ('error' in out) {
    res.status(out.code ?? 400).json({ error: out.error });
    return;
  }

  for (const acc of out.touchedAccounts) {
    pushToAccount(acc.id, 'account:updated', sanitizeAccount(acc));
  }
  pushToAdmins('admin:escrow_updated', out.escrow);
  res.json({ escrow: out.escrow });
});

router.post('/api/admin/accounts/:id/unfreeze', requireAdmin, async (req: AuthedRequest, res) => {
  const out = await withTransaction((db) => {
    const target = db.accounts.find((a) => a.id === req.params.id);
    if (!target) return null;
    target.depositsFrozen = false;
    target.depositStrikes = 0;
    appendAudit(db, 'DEPOSITS_UNFROZEN', { by: req.account!.email }, { accountId: target.id });
    return target;
  });
  if (!out) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  res.json({ account: sanitizeAccount(out) });
});

router.post('/api/admin/accounts/:id/kyc', requireAdmin, async (req: AuthedRequest, res) => {
  const status = String(req.body?.status ?? '');
  if (!['APPROVED', 'REJECTED', 'NEEDS_REVIEW'].includes(status)) {
    res.status(400).json({ error: 'Invalid KYC status.' });
    return;
  }
  const out = await withTransaction((db) => {
    const target = db.accounts.find((a) => a.id === req.params.id);
    if (!target) return null;
    target.kycStatus = status as ServerAccount['kycStatus'];
    if (status === 'APPROVED') target.kycVerifiedAt = new Date().toISOString();
    appendAudit(db, 'KYC_REVIEWED', { status, by: req.account!.email }, { accountId: target.id });
    return target;
  });
  if (!out) {
    res.status(404).json({ error: 'Account not found.' });
    return;
  }
  pushToAccount(out.id, 'account:updated', sanitizeAccount(out));
  res.json({ account: sanitizeAccount(out) });
});

// =========================================================================
// Super Admin Only: Admin Accounts & Bank Assignment CRUD
// =========================================================================

router.get('/api/admin/admins', requireSuperAdmin, (_req, res) => {
  const admins = getDb()
    .accounts.filter((a) => a.role === 'ADMIN' || a.role === 'SUPER_ADMIN')
    .map((a) => ({
      id: a.id,
      name: a.displayName,
      email: a.email,
      role: a.role,
      enabled: a.enabled,
      assignedBanks: a.assignedBanks,
      createdAt: a.createdAt,
    }));
  res.json({ admins });
});

router.post('/api/admin/admins', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const name = String(req.body?.name ?? '').trim();
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');
  if (name.length < 2 || !email.includes('@') || password.length < 8) {
    res.status(400).json({ error: 'Name, valid email, and password (>=8 chars) are required.' });
    return;
  }
  const out = await withTransaction((db) => {
    if (db.accounts.some((a) => a.email === email)) return { error: 'Email already exists.' as const };
    const acc = createAccountObject({
      email,
      phone: '',
      displayName: name,
      passwordHash: hashPassword(password),
      role: 'ADMIN',
    });
    db.accounts.push(acc);
    appendAudit(db, 'ADMIN_CREATED', { email, by: req.account!.email }, { accountId: acc.id });
    return { acc };
  });
  if ('error' in out) {
    res.status(409).json({ error: out.error });
    return;
  }
  res.status(201).json({
    admin: {
      id: out.acc.id,
      name: out.acc.displayName,
      email: out.acc.email,
      role: out.acc.role,
      enabled: out.acc.enabled,
      assignedBanks: out.acc.assignedBanks,
      createdAt: out.acc.createdAt,
    },
  });
});

router.patch('/api/admin/admins/:id', requireSuperAdmin, async (req, res) => {
  const out = await withTransaction((db) => {
    const target = db.accounts.find((a) => a.id === req.params.id && (a.role === 'ADMIN' || a.role === 'SUPER_ADMIN'));
    if (!target) return null;
    if (typeof req.body?.enabled === 'boolean') target.enabled = req.body.enabled;
    return target;
  });
  if (!out) {
    res.status(404).json({ error: 'Admin not found.' });
    return;
  }
  res.json({ ok: true, enabled: out.enabled });
});

router.post('/api/admin/admins/:id/banks', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const bankCode = req.body?.bankCode;
  const accountNumber = String(req.body?.accountNumber ?? '').trim();
  const accountName = String(req.body?.accountName ?? '').trim();
  const label = String(req.body?.label ?? '').trim();
  if (!isKnownBankCode(bankCode) || !accountNumber || !accountName) {
    res.status(400).json({ error: 'Bank, account number, and account holder name are required.' });
    return;
  }
  const out = await withTransaction((db) => {
    const target = db.accounts.find((a) => a.id === req.params.id && (a.role === 'ADMIN' || a.role === 'SUPER_ADMIN'));
    if (!target) return null;
    const bank: AdminBankAccount = {
      id: `bnk_${crypto.randomBytes(4).toString('hex')}`,
      bankCode,
      accountNumber,
      accountName,
      enabled: true,
      label: label || undefined,
    };
    target.assignedBanks.push(bank);
    appendAudit(db, 'ADMIN_BANK_ADDED', { bankCode, adminEmail: target.email, by: req.account!.email }, { accountId: target.id });
    return bank;
  });
  if (!out) {
    res.status(404).json({ error: 'Admin not found.' });
    return;
  }
  res.status(201).json({ bank: out });
});

router.patch('/api/admin/admins/:id/banks/:bankId', requireSuperAdmin, async (req, res) => {
  const out = await withTransaction((db) => {
    const target = db.accounts.find((a) => a.id === req.params.id);
    const bank = target?.assignedBanks.find((b) => b.id === req.params.bankId);
    if (!bank) return null;
    if (typeof req.body?.enabled === 'boolean') bank.enabled = req.body.enabled;
    return bank;
  });
  if (!out) {
    res.status(404).json({ error: 'Bank account not found.' });
    return;
  }
  res.json({ bank: out });
});

router.delete('/api/admin/admins/:id/banks/:bankId', requireSuperAdmin, async (req, res) => {
  const out = await withTransaction((db) => {
    const target = db.accounts.find((a) => a.id === req.params.id);
    if (!target) return false;
    const before = target.assignedBanks.length;
    target.assignedBanks = target.assignedBanks.filter((b) => b.id !== req.params.bankId);
    return target.assignedBanks.length !== before;
  });
  if (!out) {
    res.status(404).json({ error: 'Bank account not found.' });
    return;
  }
  res.json({ ok: true });
});

// =========================================================================
// Audit Log & Feature Flags
// =========================================================================

router.get('/api/admin/audit', requireSuperAdmin, (_req, res) => {
  res.json({ events: getDb().auditEvents.slice(0, 150) });
});

router.get('/api/admin/audit/verify', requireSuperAdmin, (_req, res) => {
  const events = getDb().auditEvents;
  const invalidIds = events.filter((e) => !verifyAuditRecord(e)).map((e) => e.id);
  res.json({ ok: invalidIds.length === 0, total: events.length, invalidIds });
});

router.patch('/api/admin/flags/:key', requireSuperAdmin, async (req: AuthedRequest, res) => {
  const key = req.params.key as keyof FeatureFlags;
  const allowed: Array<keyof FeatureFlags> = [
    'FEATURE_POWERUPS',
    'FEATURE_CLANS',
    'FEATURE_COSMETICS',
    'FEATURE_REAL_MONEY',
    'FEATURE_SUDDEN_DEATH',
    'FEATURE_ANTI_CHEAT',
  ];
  if (!allowed.includes(key)) {
    res.status(400).json({ error: 'Unknown feature flag.' });
    return;
  }
  await withTransaction((db) => {
    db.flags[key] = Boolean(req.body?.value);
    appendAudit(db, 'FEATURE_FLAG_CHANGED', { key, value: db.flags[key], by: req.account!.email });
  });
  res.json({ flags: getDb().flags });
});
}
