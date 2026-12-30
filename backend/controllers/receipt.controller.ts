import crypto from 'crypto';
import path from 'path';
import type { Response, Router } from 'express';
import { hammingDistanceHex } from '../shared/domain/payments.ts';
import type { BankCode } from '../shared/game/types.ts';
import { requireAuth, type AuthedRequest } from '../middleware/authMiddleware.ts';
import { handleReceiptSingleUpload } from '../middleware/uploadReceipt.ts';
import { pushToAccount, pushToAdmins } from '../socket/socket.ts';
import { assignBankAccountFromServer, isKnownBankCode } from '../utils/bankAccounts.ts';
import { evaluateAmlForAccountEvent } from '../utils/compliance.ts';
import { stripReceiptForClient } from '../utils/helpers.ts';
import {
  checkUploadRateLimit,
  computeBufferDigest16,
  detectFileType,
  generateRefCode,
  sha256Hex,
} from '../utils/receiptSecurity.ts';
import { notifyAdminsAndLog, notifyPlayerAndLog } from '../utils/telegramService.ts';
import { appendAudit, getDb, sanitizeAccount, withTransaction } from '../utils/store.ts';
import type { ServerReceiptRecord } from '../utils/types.ts';
import { runReceiptVerificationWorker } from '../workers/verification.worker.ts';

// Re-export ocr & storage helpers indirectly via verification worker
import { processReceiptOcr, verifyAmount } from '../utils/ocrExtractor.ts';
import { evaluateReceiptRisk, storeReceiptBinary } from '../utils/receiptSecurity.ts';
void runReceiptVerificationWorker;

export function registerReceiptHandlers(router: Router): void {
router.post('/api/receipts/prepare', requireAuth, (req: AuthedRequest, res) => {
  const bankCode = req.body?.bankCode;
  if (!isKnownBankCode(bankCode)) {
    res.status(400).json({ error: 'Unknown bank code.' });
    return;
  }
  const db = getDb();
  const assigned = assignBankAccountFromServer(db, bankCode);
  if (!assigned) {
    res.status(404).json({
      error: 'No enabled receiving account is configured for this bank yet. Ask Super Admin to assign one.',
    });
    return;
  }
  res.json({
    bankCode,
    referenceCode: generateRefCode(),
    assignedAdminName: assigned.adminName,
    accountNumber: assigned.bankAccount.accountNumber,
    accountName: assigned.bankAccount.accountName,
    label: assigned.bankAccount.label ?? null,
  });
});

router.post(
  '/api/receipts/upload',
  requireAuth,
  handleReceiptSingleUpload,
  async (req: AuthedRequest, res: Response) => {
    const acc = req.account!;
    const db = getDb();
    const cfg = db.paymentConfig;

    if (acc.depositsFrozen) {
      res.status(403).json({ error: 'Your deposits are temporarily frozen pending admin review (3-strike safeguard).' });
      return;
    }

    const file = req.file;
    if (!file || !file.buffer || file.buffer.length === 0) {
      res.status(400).json({ error: 'Please attach a JPG, PNG, or PDF receipt file.' });
      return;
    }

    const bankCodeRaw = req.body?.paymentMethod;
    if (!isKnownBankCode(bankCodeRaw)) {
      res.status(400).json({ error: 'Please choose a supported bank.' });
      return;
    }
    const bankCode: BankCode = bankCodeRaw;

    const declaredAmountEtb = Number(req.body?.declaredAmountEtb);
    if (!Number.isFinite(declaredAmountEtb) || declaredAmountEtb < cfg.minDepositEtb || declaredAmountEtb > cfg.maxDepositEtb) {
      res.status(400).json({
        error: `Deposit amount must be between ${cfg.minDepositEtb.toLocaleString()} and ${cfg.maxDepositEtb.toLocaleString()} ETB.`,
      });
      return;
    }

    // Belt-and-suspenders file size check
    const maxBytes = cfg.maxReceiptSizeMb * 1024 * 1024;
    if (file.buffer.length > maxBytes) {
      res.status(400).json({ error: `File size exceeds ${cfg.maxReceiptSizeMb} MB.` });
      return;
    }

    // Real magic-byte check (never trust extension or Content-Type)
    const magicType = detectFileType(file.buffer);
    if (magicType === 'unknown') {
      res.status(400).json({
        error: 'File content rejected: only authentic JPG, PNG, or PDF receipts are accepted (magic-byte check failed).',
      });
      return;
    }

    // Assigned bank account verification
    const assigned = assignBankAccountFromServer(db, bankCode);
    if (!assigned) {
      res.status(400).json({ error: 'No enabled receiving account is configured for this bank.' });
      return;
    }

    // Per-user hourly & daily rate limit
    const userTimestamps = db.uploadAttempts
      .filter((u) => u.accountId === acc.id)
      .map((u) => u.createdAt);
    const rate = checkUploadRateLimit(userTimestamps, cfg);
    if (!rate.ok) {
      res.setHeader('Retry-After', String(rate.retryAfterSeconds));
      res.status(429).json({
        error: `Upload rate limit reached (${rate.hourlyCount}/hr, ${rate.dailyCount}/day). Try again later.`,
        retryAfterSeconds: rate.retryAfterSeconds,
      });
      return;
    }

    // SHA-256 exact duplicate check
    const fileHashSha256 = sha256Hex(file.buffer);
    const exactDup = db.receipts.find((r) => r.fileHashSha256 === fileHashSha256);
    if (exactDup) {
      const msg =
        exactDup.status === 'APPROVED'
          ? 'This receipt file has already been approved and credited.'
          : 'This exact receipt file was already submitted.';
      res.status(409).json({ error: msg });
      return;
    }

    const pHash = computeBufferDigest16(file.buffer);
    const nearDup = db.receipts.some(
      (r) => r.magicType !== 'pdf' && magicType !== 'pdf' && r.pHash && hammingDistanceHex(r.pHash, pHash) <= 2
    );

    // Real server-side OCR (pdf-parse or tesseract.js)
    const ocr = await processReceiptOcr(file.buffer, magicType, bankCode, declaredAmountEtb, cfg);

    // Manual reference fallback ONLY when OCR could not find reference or OCR failed
    const manualRefRaw = String(req.body?.manualReference ?? '').trim().toUpperCase();
    let extractedReference = ocr.extractedReference;
    let manualReferenceUsed = false;
    if (
      (ocr.ocrStatus === 'REF_NOT_FOUND' || ocr.ocrStatus === 'OCR_FAILED' || ocr.ocrStatus === 'PDF_NO_TEXT') &&
      manualRefRaw.length > 4
    ) {
      extractedReference = manualRefRaw;
      manualReferenceUsed = true;
    }

    // Store binary in private disk (or Cloudinary authenticated storage when configured)
    const stored = await storeReceiptBinary(file.buffer, 'receipts', `rcpt_${acc.id}`, magicType);

    const amountStatus = verifyAmount(declaredAmountEtb, ocr.detectedAmountEtb, cfg.amountToleranceEtb);
    const referenceCode = String(req.body?.referenceCode ?? '').trim().toUpperCase() || generateRefCode();
    const clientIp = (req.headers['x-forwarded-for']?.toString().split(',')[0] ?? req.socket.remoteAddress ?? '').trim();
    const userAgent = String(req.headers['user-agent'] ?? '').slice(0, 180);

    try {
      const outcome = await withTransaction(async (txDb) => {
        txDb.uploadAttempts.push({ accountId: acc.id, createdAt: new Date().toISOString() });

        const dupRef = extractedReference
          ? txDb.receipts.some(
              (r) =>
                r.extractedReference?.toUpperCase() === extractedReference!.toUpperCase() &&
                (r.status === 'PENDING' || r.status === 'APPROVED' || r.status === 'AUTO_FLAGGED')
            )
          : false;

        const hasPriorRejected = txDb.receipts.some(
          (r) => r.accountId === acc.id && r.status === 'REJECTED'
        );
        const isNewAccount = Date.now() - new Date(acc.createdAt).getTime() < 7 * 86400000;

        const risk = evaluateReceiptRisk({
          declaredAmountEtb,
          amountStatus,
          extractedReference,
          manualReferenceUsed,
          pdfNoTextLayer: ocr.pdfNoTextLayer,
          freshnessStatus: ocr.freshnessStatus,
          ipAddress: clientIp,
          ageHours: 0,
          pHashNearDuplicate: nearDup,
          duplicateRefFound: dupRef,
          hasPriorRejected,
          isNewAccount,
          dualApprovalThresholdEtb: cfg.dualApprovalDepositEtb,
        });

        const now = new Date();
        const expiresAt = new Date(now.getTime() + cfg.expiryHours * 3600000).toISOString();
        const status: ServerReceiptRecord['status'] = risk.autoFlag ? 'AUTO_FLAGGED' : 'PENDING';

        const receipt: ServerReceiptRecord = {
          id: `rcp_${crypto.randomBytes(6).toString('hex')}`,
          accountId: acc.id,
          playerName: acc.displayName,
          playerPhone: acc.phone,
          bankCode,
          referenceCode,
          declaredAmountEtb,
          detectedAmountEtb: ocr.detectedAmountEtb,
          adjustedAmountEtb: null,
          amountStatus,
          extractedReference,
          manualReferenceUsed,
          ocrStatus: ocr.ocrStatus,
          pdfNoTextLayer: ocr.pdfNoTextLayer,
          receiptDateIso: ocr.receiptDateIso,
          freshnessStatus: ocr.freshnessStatus,
          fileName: path.basename(file.originalname || `receipt.${magicType}`),
          fileSizeBytes: file.buffer.length,
          magicType,
          fileHashSha256,
          pHash,
          cloudinaryPublicId: stored.publicId,
          storageKind: stored.storageKind,
          storageKey: stored.storageKey,
          uploadTimestamp: now.toISOString(),
          status,
          riskFlags: risk.riskFlags,
          riskLevel: risk.riskLevel,
          assignedAdminId: assigned.adminId,
          assignedAdminName: assigned.adminName,
          assignedBankAccount: {
            bankCode,
            accountNumber: assigned.bankAccount.accountNumber,
            accountName: assigned.bankAccount.accountName,
          },
          ipAddress: clientIp,
          userAgent,
          createdAt: now.toISOString(),
          expiresAt,
        };

        txDb.receipts.unshift(receipt);

        // 3-strike safeguard on duplicate/stale/future auto-flags
        if (risk.autoFlag) {
          acc.depositStrikes += 1;
          if (acc.depositStrikes >= 3) acc.depositsFrozen = true;
        }

        appendAudit(
          txDb,
          risk.autoFlag ? 'RECEIPT_AUTO_FLAGGED' : 'RECEIPT_UPLOADED',
          {
            receiptId: receipt.id,
            bankCode,
            declaredAmountEtb,
            detectedAmountEtb: ocr.detectedAmountEtb,
            ocrStatus: ocr.ocrStatus,
            manualReferenceUsed,
            riskFlags: risk.riskFlags,
          },
          { accountId: acc.id }
        );

        await notifyPlayerAndLog(
          txDb,
          acc,
          risk.autoFlag ? 'DEPOSIT_FLAGGED' : 'RECEIPT_UPLOADED',
          risk.autoFlag
            ? `Deposit ${referenceCode} (${declaredAmountEtb} ETB) was flagged for manual admin review.`
            : `Receipt received for ${declaredAmountEtb} ETB (${referenceCode}). Usually verified under 5 minutes.`
        );
        await notifyAdminsAndLog(
          txDb,
          'ADMIN_ALERT',
          `[${status}] ${acc.displayName} submitted ${declaredAmountEtb} ETB via ${bankCode} (${extractedReference ?? 'NO_REF'}).`
        );

        evaluateAmlForAccountEvent(txDb, acc, 'DEPOSIT', declaredAmountEtb, { receiptId: receipt.id, referenceCode });

        return { receipt };
      });

      const safeReceipt = stripReceiptForClient(outcome.receipt);
      pushToAccount(acc.id, 'receipt:updated', safeReceipt);
      pushToAdmins('admin:receipt_updated', safeReceipt);

      res.status(201).json({
        receipt: safeReceipt,
        account: sanitizeAccount(acc),
      });
    } catch (err) {
      console.error('[receipts] upload transaction failed:', err);
      res.status(500).json({ error: 'Could not save deposit receipt.' });
    }
  }
);

router.get('/api/receipts/mine', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const mine = db.receipts
    .filter((r) => r.accountId === req.account!.id)
    .map(stripReceiptForClient);
  res.json({ receipts: mine });
});
}
