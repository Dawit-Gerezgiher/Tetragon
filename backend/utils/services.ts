import crypto from 'crypto';
import { createRequire } from 'module';
import { v2 as cloudinary } from 'cloudinary';
import Tesseract from 'tesseract.js';
import {
  BANK_CATALOG,
  VIP_DAILY_WITHDRAWAL_LIMIT_ETB,
  checkUploadRateLimit,
  evaluateReceiptRisk,
  extractReceiptOcr,
  reconcileBankCsv,
  verifyAmount,
} from '../shared/domain/payments.ts';
import type {
  AdminBankAccount,
  BankCode,
  DepositReceipt,
  PaymentConfig,
  TelegramNotification,
} from '../shared/game/types.ts';
import { getConfiguredOidcProviders } from './oidc.ts';
import { savePrivateUpload, signFileAccessToken } from './store.ts';
import type { ServerAccount, ServerDatabase, ServerReceiptRecord } from './types.ts';

const require = createRequire(import.meta.url);

export { checkUploadRateLimit, evaluateReceiptRisk, extractReceiptOcr, reconcileBankCsv, verifyAmount };

function cleanEnv(val: string | undefined): string {
  return (val ?? '').trim().replace(/^['"]|['"]$/g, '');
}

function isMeaningfulEnv(val: string | undefined, minLen = 8): boolean {
  return cleanEnv(val).length >= minLen;
}

export function getEnvIntegrationStatus() {
  const oidcProviders = getConfiguredOidcProviders();
  const cloudinaryConfigured =
    isMeaningfulEnv(process.env.CLOUDINARY_CLOUD_NAME, 4) &&
    isMeaningfulEnv(process.env.CLOUDINARY_API_KEY, 8) &&
    isMeaningfulEnv(process.env.CLOUDINARY_API_SECRET, 8);
  const telegramBotConfigured =
    isMeaningfulEnv(process.env.TELEGRAM_BOT_TOKEN, 20) &&
    cleanEnv(process.env.TELEGRAM_BOT_TOKEN).includes(':');
  const redisUrl = cleanEnv(process.env.REDIS_URL);
  const redisConfigured =
    redisUrl.length >= 10 &&
    (redisUrl.startsWith('redis://') || redisUrl.startsWith('rediss://'));

  return {
    cloudinaryConfigured,
    telegramBotConfigured,
    telegramAdminChatConfigured: isMeaningfulEnv(process.env.TELEGRAM_ADMIN_CHAT_ID, 4),
    telegramBotUsername: isMeaningfulEnv(process.env.TELEGRAM_BOT_USERNAME, 3)
      ? cleanEnv(process.env.TELEGRAM_BOT_USERNAME)
      : null,
    postgresConfigured: Boolean(cleanEnv(process.env.DATABASE_URL) || cleanEnv(process.env.DIRECT_URL)),
    redisConfigured,
    oidcConfigured: oidcProviders.length > 0,
    oidcProviders: oidcProviders.map((p) => ({ id: p.id, displayName: p.displayName })),
    superAdminEnvConfigured: Boolean(
      cleanEnv(process.env.SUPER_ADMIN_EMAIL) && cleanEnv(process.env.SUPER_ADMIN_PASSWORD)
    ),
    storageMode: cloudinaryConfigured ? 'cloudinary' : 'local-private-disk',
  };
}

export function detectFileType(buffer: Buffer): 'jpeg' | 'png' | 'pdf' | 'unknown' {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'jpeg';
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'png';
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x25 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x44 &&
    buffer[3] === 0x46
  ) {
    return 'pdf';
  }
  return 'unknown';
}

export function sha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

export function computeBufferDigest16(buffer: Buffer): string {
  // Deterministic 16-hex-char bucket digest for coarse duplicate detection
  if (buffer.length < 64) return sha256Hex(buffer).slice(0, 16);
  const buckets: number[] = [];
  const step = Math.floor(buffer.length / 64);
  for (let i = 0; i < 64; i++) {
    let sum = 0;
    const start = i * step;
    for (let j = 0; j < Math.min(16, step); j++) sum += buffer[start + j];
    buckets.push(sum);
  }
  const avg = buckets.reduce((a, b) => a + b, 0) / 64;
  let bits = '';
  for (const val of buckets) bits += val >= avg ? '1' : '0';
  let hex = '';
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}

export function getEnvFallbackBanks(): AdminBankAccount[] {
  const result: AdminBankAccount[] = [];
  for (const meta of Object.values(BANK_CATALOG)) {
    const enabled = cleanEnv(process.env[`${meta.envPrefix}ENABLED`]).toLowerCase() === 'true';
    const accountNumber =
      cleanEnv(process.env[`${meta.envPrefix}ACCOUNT_NUMBER`]) ||
      cleanEnv(process.env[`${meta.envPrefix}NUMBER`]);
    const accountName =
      cleanEnv(process.env[`${meta.envPrefix}ACCOUNT_NAME`]) ||
      cleanEnv(process.env[`${meta.envPrefix}NAME`]);
    if (enabled && accountNumber && accountName) {
      result.push({
        id: `env_${meta.code}`,
        bankCode: meta.code,
        accountNumber,
        accountName,
        enabled: true,
        label: 'Default env account',
      });
    }
  }
  return result;
}

export function getEnabledBankCatalog(db: ServerDatabase): Array<{
  code: BankCode;
  name: string;
  initials: string;
  badgeColor: string;
  enabled: boolean;
}> {
  const activeCodes = new Set<BankCode>();
  for (const acc of db.accounts) {
    if ((acc.role === 'ADMIN' || acc.role === 'SUPER_ADMIN') && acc.enabled) {
      for (const b of acc.assignedBanks) {
        if (b.enabled && b.accountNumber.trim() && b.accountName.trim()) {
          activeCodes.add(b.bankCode);
        }
      }
    }
  }
  for (const b of getEnvFallbackBanks()) {
    activeCodes.add(b.bankCode);
  }
  return Object.values(BANK_CATALOG).map((m) => ({
    code: m.code,
    name: m.name,
    initials: m.initials,
    badgeColor: m.badgeColor,
    enabled: activeCodes.has(m.code),
  }));
}

export function assignBankAccountFromServer(
  db: ServerDatabase,
  bankCode: BankCode
): { adminId: string | null; adminName: string | null; bankAccount: AdminBankAccount } | null {
  const candidates: Array<{
    adminId: string | null;
    adminName: string | null;
    bankAccount: AdminBankAccount;
    load: number;
  }> = [];

  for (const acc of db.accounts) {
    if ((acc.role !== 'ADMIN' && acc.role !== 'SUPER_ADMIN') || !acc.enabled) continue;
    for (const bank of acc.assignedBanks) {
      if (
        !bank.enabled ||
        bank.bankCode !== bankCode ||
        !bank.accountNumber.trim() ||
        !bank.accountName.trim()
      ) {
        continue;
      }
      const load = db.receipts.filter(
        (r) =>
          (r.status === 'PENDING' || r.status === 'AUTO_FLAGGED') && r.assignedAdminId === acc.id
      ).length;
      candidates.push({ adminId: acc.id, adminName: acc.displayName, bankAccount: bank, load });
    }
  }

  if (candidates.length > 0) {
    candidates.sort((a, b) => a.load - b.load);
    const chosen = candidates[0];
    return {
      adminId: chosen.adminId,
      adminName: chosen.adminName,
      bankAccount: chosen.bankAccount,
    };
  }

  const envMatch = getEnvFallbackBanks().find((b) => b.bankCode === bankCode);
  if (envMatch) {
    return { adminId: null, adminName: 'Env Default', bankAccount: envMatch };
  }
  return null;
}

export function isKnownBankCode(value: unknown): value is BankCode {
  return typeof value === 'string' && value in BANK_CATALOG;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label}_TIMEOUT`)), ms);
    promise
      .then((val) => {
        clearTimeout(timer);
        resolve(val);
      })
      .catch((err) => {
        clearTimeout(timer);
        reject(err);
      });
  });
}

/**
 * Real server-side OCR pipeline:
 *  - PDF: parses text layer via pdf-parse; flags empty text layer as PDF_NO_TEXT
 *  - JPEG/PNG: runs Tesseract.js recognition with 25s timeout; returns OCR_FAILED cleanly on failure
 */
export async function processReceiptOcr(
  buffer: Buffer,
  magicType: 'jpeg' | 'png' | 'pdf',
  bankCode: BankCode,
  declaredAmountEtb: number,
  config: PaymentConfig
): Promise<{
  rawText: string;
  ocrStatus: DepositReceipt['ocrStatus'];
  pdfNoTextLayer: boolean;
  extractedReference: string | null;
  detectedAmountEtb: number | null;
  receiptDateIso: string | null;
  freshnessStatus: DepositReceipt['freshnessStatus'];
}> {
  if (magicType === 'pdf') {
    try {
      // Load inner parser directly to avoid pdf-parse's ESM test-file bug
      const pdfParse = require('pdf-parse/lib/pdf-parse.js') as (
        dataBuffer: Buffer
      ) => Promise<{ text: string }>;
      const parsed = await withTimeout(pdfParse(buffer), 15000, 'PDF_PARSE');
      const rawText = (parsed?.text ?? '').trim();
      const noText = rawText.length < 12;
      const out = extractReceiptOcr(
        rawText,
        bankCode,
        declaredAmountEtb,
        config.maxDepositEtb,
        config.expiryHours,
        noText
      );
      return { rawText, pdfNoTextLayer: noText, ...out };
    } catch (err) {
      console.error('[ocr] pdf-parse failed:', err instanceof Error ? err.message : err);
      return {
        rawText: '',
        ocrStatus: 'OCR_FAILED',
        pdfNoTextLayer: true,
        extractedReference: null,
        detectedAmountEtb: null,
        receiptDateIso: null,
        freshnessStatus: 'WARN',
      };
    }
  }

  try {
    const result = await withTimeout(
      Tesseract.recognize(buffer, 'eng', {
        logger: () => undefined,
      }),
      25000,
      'TESSERACT'
    );
    const rawText = (result?.data?.text ?? '').trim();
    if (!rawText) {
      return {
        rawText: '',
        ocrStatus: 'REF_NOT_FOUND',
        pdfNoTextLayer: false,
        extractedReference: null,
        detectedAmountEtb: null,
        receiptDateIso: null,
        freshnessStatus: 'WARN',
      };
    }
    const out = extractReceiptOcr(
      rawText,
      bankCode,
      declaredAmountEtb,
      config.maxDepositEtb,
      config.expiryHours,
      false
    );
    return { rawText, pdfNoTextLayer: false, ...out };
  } catch (err) {
    console.error('[ocr] tesseract failed:', err instanceof Error ? err.message : err);
    return {
      rawText: '',
      ocrStatus: 'OCR_FAILED',
      pdfNoTextLayer: false,
      extractedReference: null,
      detectedAmountEtb: null,
      receiptDateIso: null,
      freshnessStatus: 'WARN',
    };
  }
}

function configureCloudinaryIfPresent(): boolean {
  const cloudName = cleanEnv(process.env.CLOUDINARY_CLOUD_NAME);
  const apiKey = cleanEnv(process.env.CLOUDINARY_API_KEY);
  const apiSecret = cleanEnv(process.env.CLOUDINARY_API_SECRET);
  if (cloudName.length < 4 || apiKey.length < 8 || apiSecret.length < 8) return false;
  cloudinary.config({ cloud_name: cloudName, api_key: apiKey, api_secret: apiSecret, secure: true });
  return true;
}

export async function storeReceiptBinary(
  buffer: Buffer,
  folder: 'receipts' | 'payout_proofs',
  idPrefix: string,
  magicType: 'jpeg' | 'png' | 'pdf'
): Promise<{ storageKind: 'local' | 'cloudinary'; storageKey: string; publicId: string }> {
  const ext = magicType === 'jpeg' ? 'jpg' : magicType;
  const keyBase = `${idPrefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

  if (configureCloudinaryIfPresent()) {
    const resourceType = magicType === 'pdf' ? 'raw' : 'image';
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const uploaded = await new Promise<{ public_id: string }>((resolve, reject) => {
          const stream = cloudinary.uploader.upload_stream(
            {
              folder: `tetragon/${folder}`,
              public_id: keyBase,
              type: 'authenticated',
              resource_type: resourceType,
              timeout: 180000,
            },
            (err, res) => {
              if (err || !res) reject(err ?? new Error('Cloudinary upload empty response'));
              else resolve(res);
            }
          );
          stream.end(buffer);
        });
        return {
          storageKind: 'cloudinary',
          storageKey: uploaded.public_id,
          publicId: uploaded.public_id,
        };
      } catch (err) {
        if (attempt === 3) throw err;
        await new Promise((r) => setTimeout(r, attempt * 600));
      }
    }
  }

  const savedName = savePrivateUpload(`${keyBase}.${ext}`, buffer);
  return {
    storageKind: 'local',
    storageKey: savedName,
    publicId: `private://${folder}/${savedName}`,
  };
}

export function buildSignedReceiptPreviewUrl(
  receipt: Pick<ServerReceiptRecord, 'id' | 'storageKind' | 'storageKey' | 'magicType'>
): { url: string; expiresInSeconds: number; storageKind: 'local' | 'cloudinary' } {
  const ttlSeconds = 300;
  if (receipt.storageKind === 'cloudinary' && configureCloudinaryIfPresent()) {
    const url = cloudinary.url(receipt.storageKey, {
      type: 'authenticated',
      resource_type: receipt.magicType === 'pdf' ? 'raw' : 'image',
      sign_url: true,
      secure: true,
      expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
    });
    return { url, expiresInSeconds: ttlSeconds, storageKind: 'cloudinary' };
  }
  const token = signFileAccessToken(receipt.storageKey, ttlSeconds);
  return {
    url: `/api/admin/receipts/${encodeURIComponent(receipt.id)}/file?token=${encodeURIComponent(token)}`,
    expiresInSeconds: ttlSeconds,
    storageKind: 'local',
  };
}

export function buildSignedProofPreviewUrl(
  withdrawalId: string,
  storageKind: 'local' | 'cloudinary',
  storageKey: string,
  isPdf = false
): { url: string; expiresInSeconds: number } {
  const ttlSeconds = 300;
  if (storageKind === 'cloudinary' && configureCloudinaryIfPresent()) {
    const url = cloudinary.url(storageKey, {
      type: 'authenticated',
      resource_type: isPdf ? 'raw' : 'image',
      sign_url: true,
      secure: true,
      expires_at: Math.floor(Date.now() / 1000) + ttlSeconds,
    });
    return { url, expiresInSeconds: ttlSeconds };
  }
  const token = signFileAccessToken(storageKey, ttlSeconds);
  return {
    url: `/api/admin/withdrawals/${encodeURIComponent(withdrawalId)}/proof?token=${encodeURIComponent(token)}`,
    expiresInSeconds: ttlSeconds,
  };
}

export async function sendTelegramBotMessage(
  chatId: string | null | undefined,
  text: string
): Promise<{ delivered: boolean; reason?: string }> {
  const token = cleanEnv(process.env.TELEGRAM_BOT_TOKEN);
  if (token.length < 20 || !token.includes(':')) {
    return { delivered: false, reason: 'TELEGRAM_BOT_TOKEN not configured' };
  }
  if (!chatId) {
    return { delivered: false, reason: 'No chat_id linked' };
  }
  try {
    const resp = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        disable_web_page_preview: true,
      }),
    });
    if (!resp.ok) {
      return { delivered: false, reason: `HTTP_${resp.status}` };
    }
    return { delivered: true };
  } catch (err) {
    console.error('[telegram] sendMessage error:', err instanceof Error ? err.message : err);
    return { delivered: false, reason: 'NETWORK_ERROR' };
  }
}

export async function notifyPlayerAndLog(
  db: ServerDatabase,
  account: ServerAccount,
  category: TelegramNotification['category'],
  message: string
): Promise<TelegramNotification> {
  const delivery = await sendTelegramBotMessage(account.telegramChatId, message);
  const entry: TelegramNotification = {
    id: `tg_${crypto.randomBytes(5).toString('hex')}`,
    recipient: 'PLAYER',
    recipientLabel: account.telegramHandle || account.displayName,
    category,
    message: delivery.delivered ? message : `${message} (pending bot delivery: ${delivery.reason})`,
    createdAt: new Date().toISOString(),
  };
  db.telegramNotifications.unshift(entry);
  if (db.telegramNotifications.length > 200) db.telegramNotifications.length = 200;
  return entry;
}

export async function notifyAdminsAndLog(
  db: ServerDatabase,
  category: TelegramNotification['category'],
  message: string
): Promise<TelegramNotification> {
  const adminChat = cleanEnv(process.env.TELEGRAM_ADMIN_CHAT_ID) || null;
  const delivery = await sendTelegramBotMessage(adminChat, message);
  const entry: TelegramNotification = {
    id: `tg_${crypto.randomBytes(5).toString('hex')}`,
    recipient: 'ADMIN',
    recipientLabel: 'Admin Desk',
    category,
    message: delivery.delivered ? message : `${message} (pending bot delivery: ${delivery.reason})`,
    createdAt: new Date().toISOString(),
  };
  db.telegramNotifications.unshift(entry);
  if (db.telegramNotifications.length > 200) db.telegramNotifications.length = 200;
  return entry;
}

export function evaluateServerWithdrawalEligibility(
  db: ServerDatabase,
  account: ServerAccount,
  accountHolderName: string,
  amountEtb: number,
  bankCode: BankCode,
  accountNumber: string
) {
  const selfExcluded = account.selfExcludedUntil
    ? new Date(account.selfExcludedUntil).getTime() > Date.now()
    : false;
  const vipLimit = VIP_DAILY_WITHDRAWAL_LIMIT_ETB[account.vipTier];
  const todayWithdrawn = db.withdrawals
    .filter(
      (mw) =>
        mw.accountId === account.id &&
        mw.status !== 'REJECTED' &&
        Date.now() - new Date(mw.createdAt).getTime() < 86400000
    )
    .reduce((acc, mw) => acc + mw.amountEtb, 0);

  const kycNorm = (account.kycFullName || account.displayName).trim().toLowerCase();
  const holderNorm = accountHolderName.trim().toLowerCase();
  const nameMatches =
    Boolean(holderNorm) &&
    Boolean(kycNorm) &&
    (holderNorm === kycNorm || holderNorm.includes(kycNorm) || kycNorm.includes(holderNorm));

  const isNewAccount = !account.knownPayoutAccounts.some(
    (k) => k.bankCode === bankCode && k.accountNumber.trim() === accountNumber.trim()
  );

  const checks = [
    {
      label: 'Account not self-excluded',
      ok: !selfExcluded,
      detail: selfExcluded
        ? `Self-excluded until ${new Date(account.selfExcludedUntil!).toLocaleDateString()}`
        : 'Active',
    },
    {
      label: 'Telegram linked',
      ok: Boolean(account.telegramChatId),
      detail: account.telegramChatId ? account.telegramHandle || 'Linked' : 'Link Telegram first',
    },
    {
      label: 'KYC approved',
      ok: account.kycStatus === 'APPROVED',
      detail: account.kycStatus,
    },
    {
      label: 'Holder name matches KYC',
      ok: nameMatches,
      detail: nameMatches ? account.kycFullName : `Must match "${account.kycFullName}"`,
    },
    {
      label: 'Wagering requirement met',
      ok: account.wageringDoneEtb >= account.wageringRequiredEtb,
      detail: `${account.wageringDoneEtb.toLocaleString()} / ${account.wageringRequiredEtb.toLocaleString()} ETB`,
    },
    {
      label: '≥1 round played since deposit',
      ok: account.roundsSinceLastDeposit >= 1,
      detail: `${account.roundsSinceLastDeposit} round(s)`,
    },
    {
      label: 'Sufficient available ETB',
      ok: amountEtb >= 10 && amountEtb <= account.availableEtb,
      detail: `${account.availableEtb.toLocaleString()} ETB available`,
    },
    {
      label: `Within ${account.vipTier} daily limit`,
      ok: todayWithdrawn + amountEtb <= vipLimit,
      detail: `${(todayWithdrawn + amountEtb).toLocaleString()} / ${vipLimit.toLocaleString()} ETB`,
    },
  ];

  return {
    checks,
    eligible: checks.every((c) => c.ok),
    isNewAccount,
    needsDualApproval: amountEtb >= db.paymentConfig.dualApprovalWithdrawalEtb,
  };
}

export function hashOtp(code: string): string {
  return crypto.createHash('sha256').update(`otp:${code}`).digest('hex');
}

export function verifyOtpHash(code: string, storedHash: string | null): boolean {
  if (!storedHash) return false;
  const candidate = Buffer.from(hashOtp(code), 'hex');
  const expected = Buffer.from(storedHash, 'hex');
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

export function generateServerOtp(): string {
  return String(crypto.randomInt(100000, 999999));
}

export function generateRefCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) out += alphabet[crypto.randomInt(0, alphabet.length)];
  return `XF-${out}`;
}
