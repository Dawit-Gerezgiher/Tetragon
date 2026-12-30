import type {
  AdminBankAccount,
  AdminUser,
  AmountVerificationStatus,
  AppState,
  BankCode,
  BankMeta,
  DepositReceipt,
  EtbWalletState,
  ManualWithdrawal,
  PaymentConfig,
  ReceiptRiskLevel,
} from '../game/types.ts';

export const DEFAULT_PAYMENT_CONFIG: PaymentConfig = {
  minDepositEtb: 10,
  maxDepositEtb: 200000,
  expiryHours: 24,
  amountToleranceEtb: 0.5,
  maxUploadsPerHour: 5,
  maxUploadsPerDay: 15,
  maxReceiptSizeMb: 5,
  dualApprovalDepositEtb: 20000,
  dualApprovalWithdrawalEtb: 10000,
};

export const BANK_CATALOG: Record<BankCode, BankMeta> = {
  TELEBIRR: {
    code: 'TELEBIRR',
    envPrefix: 'TELEBIRR_',
    name: 'telebirr',
    initials: 'TB',
    badgeColor: '#00A859',
    instructions: (amt, num, name, ref) => [
      `Open the telebirr app and select Send Money.`,
      `Enter recipient mobile number ${num} (${name}).`,
      `Enter exact amount ${amt.toLocaleString()} ETB.`,
      `Add transfer note ${ref} if supported, then confirm with your PIN.`,
      `Save the SMS or in-app receipt screenshot and upload it in Step 3.`,
    ],
  },
  CBE_BIRR: {
    code: 'CBE_BIRR',
    envPrefix: 'CBE_BIRR_',
    name: 'CBE Birr',
    initials: 'CB',
    badgeColor: '#6D28D9',
    instructions: (amt, num, name, ref) => [
      `Dial *847# or open the CBE Birr app.`,
      `Choose Send Money → Registered Customer: ${num} (${name}).`,
      `Transfer ${amt.toLocaleString()} ETB and include reference ${ref} where possible.`,
      `Screenshot the confirmation message or download the receipt PDF.`,
    ],
  },
  CBE_BANK: {
    code: 'CBE_BANK',
    envPrefix: 'CBE_BANK_',
    name: 'Commercial Bank of Ethiopia',
    initials: 'CBE',
    badgeColor: '#7C3AED',
    instructions: (amt, num, name, ref) => [
      `Open CBE Mobile Banking or Internet Banking.`,
      `Select Transfer to CBE Account → enter ${num}.`,
      `Verify account holder name shows "${name}".`,
      `Enter ${amt.toLocaleString()} ETB with reason "${ref}".`,
      `Upload the receipt image or downloaded PDF (text-layer PDF verifies fastest).`,
    ],
  },
  BOA: {
    code: 'BOA',
    envPrefix: 'BOA_',
    name: 'Bank of Abyssinia',
    initials: 'BOA',
    badgeColor: '#D97706',
    instructions: (amt, num, name, ref) => [
      `Open Apollo / Bank of Abyssinia mobile banking.`,
      `Choose Transfer → BOA Account ${num} (${name}).`,
      `Send exactly ${amt.toLocaleString()} ETB with remark ${ref}.`,
      `Upload a clear screenshot or PDF of the transaction slip.`,
    ],
  },
  DASHEN: {
    code: 'DASHEN',
    envPrefix: 'DASHEN_',
    name: 'Dashen Bank / Amole',
    initials: 'DB',
    badgeColor: '#1D4ED8',
    instructions: (amt, num, name, ref) => [
      `Open Dashen Mobile or Amole Wallet.`,
      `Transfer to ${num} (${name}) for ${amt.toLocaleString()} ETB.`,
      `Include ${ref} in the narrative/reference field.`,
      `Upload the confirmation receipt in Step 3.`,
    ],
  },
  AWASH: {
    code: 'AWASH',
    envPrefix: 'AWASH_',
    name: 'Awash Bank',
    initials: 'AW',
    badgeColor: '#0284C7',
    instructions: (amt, num, name, ref) => [
      `Open AwashBirr Pro or Awash Mobile Banking.`,
      `Select Transfer to Account → ${num} (${name}).`,
      `Enter ${amt.toLocaleString()} ETB and note ${ref}.`,
      `Upload the receipt screenshot or PDF file.`,
    ],
  },
  MPESA: {
    code: 'MPESA',
    envPrefix: 'MPESA_',
    name: 'M-PESA Ethiopia',
    initials: 'MP',
    badgeColor: '#16A34A',
    instructions: (amt, num, name, ref) => [
      `Open the M-PESA Ethiopia app or dial *733#.`,
      `Select Send Money → ${num} (${name}).`,
      `Send ${amt.toLocaleString()} ETB and note ${ref}.`,
      `Upload the confirmation SMS screenshot showing the M-PESA transaction ID.`,
    ],
  },
};

export const BANK_LIST: BankMeta[] = Object.values(BANK_CATALOG);

export const VIP_DAILY_WITHDRAWAL_LIMIT_ETB: Record<EtbWalletState['vipTier'], number> = {
  BRONZE: 15000,
  SILVER: 50000,
  GOLD: 150000,
  PLATINUM: 500000,
};

export const QUICK_REJECT_REASONS = [
  'Transaction not found in bank statement',
  'Amount transferred does not match receipt',
  'Receipt is blurry, cropped, or unreadable',
  'Receipt appears expired (> 24 hours old)',
  'Duplicate transaction reference already credited',
  'Payment sent to wrong account number',
];

export function generateReferenceCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return `XF-${out}`;
}

export function generateTelegramOtp(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

/**
 * Workload-balanced admin bank account routing:
 * Distributes incoming deposit requests across enabled admins who have
 * an active bank account for the selected bankCode (least pending count first).
 */
export function assignAdminBankAccount(
  admins: AdminUser[],
  receipts: DepositReceipt[],
  bankCode: BankCode
): { admin: AdminUser; bankAccount: AdminBankAccount } | null {
  const candidates: Array<{ admin: AdminUser; bankAccount: AdminBankAccount; load: number }> = [];
  for (const admin of admins) {
    if (!admin.enabled) continue;
    for (const bank of admin.assignedBanks) {
      if (!bank.enabled || bank.bankCode !== bankCode || !bank.accountNumber.trim() || !bank.accountName.trim()) {
        continue;
      }
      const load = receipts.filter(
        (r) =>
          (r.status === 'PENDING' || r.status === 'AUTO_FLAGGED') &&
          r.assignedAdminId === admin.id
      ).length;
      candidates.push({ admin, bankAccount: bank, load });
    }
  }
  if (candidates.length === 0) return null;
  candidates.sort((a, b) => a.load - b.load);
  return { admin: candidates[0].admin, bankAccount: candidates[0].bankAccount };
}

export function getEnabledBankCodes(admins: AdminUser[]): BankCode[] {
  const set = new Set<BankCode>();
  for (const a of admins) {
    if (!a.enabled) continue;
    for (const b of a.assignedBanks) {
      if (b.enabled && b.accountNumber.trim() && b.accountName.trim()) {
        set.add(b.bankCode);
      }
    }
  }
  return Array.from(set);
}

/**
 * Magic-byte file type verification (never trust extension or Content-Type).
 * JPEG: FF D8 FF | PNG: 89 50 4E 47 | PDF: 25 50 44 46 (%PDF)
 */
export function detectMagicBytes(bytes: Uint8Array): 'jpeg' | 'png' | 'pdf' | 'unknown' {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'jpeg';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return 'png';
  }
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  ) {
    return 'pdf';
  }
  return 'unknown';
}

export async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Deterministic fallback for non-secure test contexts
  const bytes = new Uint8Array(buffer);
  let h = 2166136261;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i];
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(64, '0');
}

/**
 * Browser canvas 8x8 grayscale average perceptual hash (pHash)
 * Detects re-compressed / cropped-slightly / re-screenshotted copies.
 */
export async function computePerceptualHash(
  file: File,
  magicType: 'jpeg' | 'png' | 'pdf'
): Promise<string> {
  if (magicType === 'pdf' || typeof document === 'undefined') {
    const buf = await file.arrayBuffer();
    const full = await computeSha256Hex(buf);
    return full.slice(0, 16);
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 8;
        canvas.height = 8;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve('0000000000000000');
          return;
        }
        ctx.drawImage(img, 0, 0, 8, 8);
        const data = ctx.getImageData(0, 0, 8, 8).data;
        const grays: number[] = [];
        let sum = 0;
        for (let i = 0; i < 64; i++) {
          const g = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
          grays.push(g);
          sum += g;
        }
        const avg = sum / 64;
        let bits = '';
        for (const g of grays) bits += g >= avg ? '1' : '0';
        let hex = '';
        for (let i = 0; i < 64; i += 4) {
          hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
        }
        URL.revokeObjectURL(url);
        resolve(hex);
      } catch {
        URL.revokeObjectURL(url);
        resolve('0000000000000000');
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve('0000000000000000');
    };
    img.src = url;
  });
}

export function hammingDistanceHex(a: string, b: string): number {
  const len = Math.min(a.length, b.length);
  let dist = 0;
  for (let i = 0; i < len; i++) {
    let x = parseInt(a[i], 16) ^ parseInt(b[i], 16);
    while (x > 0) {
      dist += x & 1;
      x >>= 1;
    }
  }
  return dist;
}

const BANK_REF_PATTERNS: Record<BankCode, RegExp[]> = {
  TELEBIRR: [/(?:transaction\s*(?:no|number|id)|ref(?:erence)?)\s*[:#-]?\s*([A-Z0-9]{6,18})/i, /\b(B[A-Z0-9]{8,14})\b/],
  CBE_BIRR: [/(?:txn|transaction|ref(?:erence)?)\s*(?:id|no)?\s*[:#-]?\s*([A-Z0-9]{6,18})/i],
  CBE_BANK: [/\b(FT[A-Z0-9]{8,14})\b/i, /(?:reference|ref)\s*[:#-]?\s*([A-Z0-9]{6,18})/i],
  BOA: [/(?:ref(?:erence)?|txn|id)\s*[:#-]?\s*([A-Z0-9]{6,18})/i],
  DASHEN: [/(?:ref(?:erence)?|voucher|txn)\s*[:#-]?\s*([A-Z0-9]{6,18})/i],
  AWASH: [/(?:ref(?:erence)?|txn|receipt)\s*[:#-]?\s*([A-Z0-9]{6,18})/i],
  MPESA: [/\b([A-Z]{2}[A-Z0-9]{8})\b/, /(?:transaction|receipt)\s*[:#-]?\s*([A-Z0-9]{6,18})/i],
};

function hasAtLeast3Digits(value: string): boolean {
  const digits = value.match(/\d/g);
  return (digits?.length ?? 0) >= 3;
}

/**
 * Extracts transaction reference, amount (up to maxDepositEtb), and keyword-scoped date.
 * Missing date => WARN (never silently passed). Future date => FAIL_FUTURE.
 */
export function extractReceiptOcr(
  rawText: string,
  bankCode: BankCode,
  declaredAmountEtb: number,
  maxDepositEtb: number,
  expiryHours: number,
  isPdfNoTextLayer = false
): {
  ocrStatus: DepositReceipt['ocrStatus'];
  extractedReference: string | null;
  detectedAmountEtb: number | null;
  receiptDateIso: string | null;
  freshnessStatus: DepositReceipt['freshnessStatus'];
} {
  if (isPdfNoTextLayer) {
    return {
      ocrStatus: 'PDF_NO_TEXT',
      extractedReference: null,
      detectedAmountEtb: null,
      receiptDateIso: null,
      freshnessStatus: 'WARN',
    };
  }

  const text = rawText.trim();
  if (!text) {
    return {
      ocrStatus: 'REF_NOT_FOUND',
      extractedReference: null,
      detectedAmountEtb: null,
      receiptDateIso: null,
      freshnessStatus: 'WARN',
    };
  }

  // Reference extraction: bank-specific first, then general fallback
  let extractedReference: string | null = null;
  const patterns = [
    ...(BANK_REF_PATTERNS[bankCode] ?? []),
    /(?:ref(?:erence)?|txn|trx|trans(?:action)?\s*(?:id|no)?)\s*[:#-]?\s*([A-Z0-9-]{5,22})/i,
  ];
  for (const rx of patterns) {
    const m = text.match(rx);
    if (m?.[1] && hasAtLeast3Digits(m[1])) {
      extractedReference = m[1].toUpperCase();
      break;
    }
  }

  // Amount extraction up to configured maxDepositEtb
  let detectedAmountEtb: number | null = null;
  const amountPatterns = [
    /(?:total|amount|transferred|paid)\s*[:=-]?\s*(?:ETB|Birr)?\s*([\d,]+(?:\.\d{1,2})?)/i,
    /([\d,]+(?:\.\d{1,2})?)\s*(?:ETB|Birr)/i,
    /(?:ETB|Birr)\s*([\d,]+(?:\.\d{1,2})?)/i,
  ];
  for (const rx of amountPatterns) {
    const m = text.match(rx);
    if (m?.[1]) {
      const parsed = Number(m[1].replace(/,/g, ''));
      if (Number.isFinite(parsed) && parsed > 0 && parsed <= maxDepositEtb) {
        detectedAmountEtb = parsed;
        break;
      }
    }
  }

  // Keyword-scoped date extraction
  let receiptDateIso: string | null = null;
  let freshnessStatus: DepositReceipt['freshnessStatus'] = 'WARN';
  const dateRx = /(?:date|time|transaction\s*date|on)\s*[:=-]?\s*(\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?|\d{2}[/-]\d{2}[/-]\d{4})/i;
  const dm = text.match(dateRx);
  if (dm?.[1]) {
    let normalized = dm[1];
    const slash = normalized.match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
    if (slash) {
      normalized = `${slash[3]}-${slash[2]}-${slash[1]}T12:00:00Z`;
    } else if (!normalized.includes('T')) {
      normalized = normalized.replace(' ', 'T') + (normalized.length === 10 ? 'T12:00:00Z' : 'Z');
    }
    const parsedDate = new Date(normalized);
    if (!Number.isNaN(parsedDate.getTime())) {
      receiptDateIso = parsedDate.toISOString();
      const diffHours = (Date.now() - parsedDate.getTime()) / 3600000;
      if (diffHours < -0.5) {
        freshnessStatus = 'FAIL_FUTURE';
      } else if (diffHours > expiryHours) {
        freshnessStatus = 'FAIL_STALE';
      } else {
        freshnessStatus = 'PASS';
      }
    }
  }

  // Note: if declared amount is provided and OCR text had no explicit number, keep null
  void declaredAmountEtb;

  return {
    ocrStatus: extractedReference ? 'REF_FOUND' : 'REF_NOT_FOUND',
    extractedReference,
    detectedAmountEtb,
    receiptDateIso,
    freshnessStatus,
  };
}

export function verifyAmount(
  declaredAmountEtb: number,
  detectedAmountEtb: number | null,
  toleranceEtb: number
): AmountVerificationStatus {
  if (detectedAmountEtb === null || !Number.isFinite(detectedAmountEtb)) return 'unknown';
  const diff = detectedAmountEtb - declaredAmountEtb;
  if (Math.abs(diff) <= toleranceEtb) return 'exact';
  return diff < 0 ? 'underpaid' : 'overpaid';
}

export function checkUploadRateLimit(
  uploadTimestamps: string[],
  config: PaymentConfig
): { ok: boolean; hourlyCount: number; dailyCount: number; retryAfterSeconds: number } {
  const now = Date.now();
  const hourAgo = now - 3600000;
  const dayAgo = now - 86400000;
  const times = uploadTimestamps.map((t) => new Date(t).getTime()).filter((t) => !Number.isNaN(t));
  const hourly = times.filter((t) => t >= hourAgo).sort((a, b) => a - b);
  const daily = times.filter((t) => t >= dayAgo).sort((a, b) => a - b);

  if (hourly.length >= config.maxUploadsPerHour) {
    const oldest = hourly[0];
    return {
      ok: false,
      hourlyCount: hourly.length,
      dailyCount: daily.length,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + 3600000 - now) / 1000)),
    };
  }
  if (daily.length >= config.maxUploadsPerDay) {
    const oldest = daily[0];
    return {
      ok: false,
      hourlyCount: hourly.length,
      dailyCount: daily.length,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + 86400000 - now) / 1000)),
    };
  }
  return { ok: true, hourlyCount: hourly.length, dailyCount: daily.length, retryAfterSeconds: 0 };
}

export function evaluateReceiptRisk(params: {
  declaredAmountEtb: number;
  amountStatus: AmountVerificationStatus;
  extractedReference: string | null;
  manualReferenceUsed: boolean;
  pdfNoTextLayer: boolean;
  freshnessStatus: DepositReceipt['freshnessStatus'];
  ipAddress: string;
  ageHours: number;
  pHashNearDuplicate: boolean;
  duplicateRefFound: boolean;
  hasPriorRejected: boolean;
  isNewAccount: boolean;
  dualApprovalThresholdEtb: number;
}): { riskFlags: string[]; riskLevel: ReceiptRiskLevel; autoFlag: boolean } {
  const flags: string[] = [];
  let autoFlag = false;

  if (params.duplicateRefFound) {
    flags.push('Duplicate reference');
    autoFlag = true;
  }
  if (params.freshnessStatus === 'FAIL_STALE') {
    flags.push('Stale receipt date (>24h)');
    autoFlag = true;
  }
  if (params.freshnessStatus === 'FAIL_FUTURE') {
    flags.push('Future receipt date');
    autoFlag = true;
  }
  if (params.freshnessStatus === 'WARN') {
    flags.push('No receipt date detected');
  }
  if (params.amountStatus === 'underpaid') flags.push('Underpaid');
  if (params.amountStatus === 'overpaid') flags.push('Overpaid');
  if (params.amountStatus === 'unknown') flags.push('Amount not detected');
  if (!params.extractedReference) flags.push('No reference');
  if (params.manualReferenceUsed) flags.push('Manual reference review');
  if (params.pdfNoTextLayer) flags.push('PDF has no text layer');
  if (params.ageHours >= 20) flags.push('Expiring soon (≥20h)');
  if (!params.ipAddress.trim()) flags.push('No IP recorded');
  if (params.pHashNearDuplicate) flags.push('Near-duplicate image (pHash)');
  if (params.hasPriorRejected) flags.push('Previous rejected receipt');
  if (params.isNewAccount) flags.push('New account');
  if (params.declaredAmountEtb > params.dualApprovalThresholdEtb) {
    flags.push(`Dual approval required (> ${params.dualApprovalThresholdEtb.toLocaleString()} ETB)`);
  }

  const highTriggers = [
    'Duplicate reference',
    'Stale receipt date (>24h)',
    'Future receipt date',
    'Near-duplicate image (pHash)',
    'Underpaid',
  ];
  const medTriggers = ['No reference', 'Manual reference review', 'Overpaid', 'Previous rejected receipt', 'PDF has no text layer'];

  let riskLevel: ReceiptRiskLevel = 'clean';
  if (flags.some((f) => highTriggers.includes(f))) riskLevel = 'high';
  else if (flags.some((f) => medTriggers.includes(f))) riskLevel = 'medium';
  else if (flags.length > 0) riskLevel = 'low';

  return { riskFlags: flags, riskLevel, autoFlag };
}

export function reconcileEtbWallet(wallet: EtbWalletState): {
  ok: boolean;
  combinedBalance: number;
  ledgerSum: number;
  drift: number;
} {
  const combinedBalance = Math.round((wallet.availableEtb + wallet.lockedEtb) * 100) / 100;
  const ledgerSum =
    Math.round(
      wallet.ledger
        .filter((e) => e.bucket !== 'bonus')
        .reduce((acc, e) => acc + e.deltaEtb, 0) * 100
    ) / 100;
  const drift = Math.round((combinedBalance - ledgerSum) * 100) / 100;
  return { ok: Math.abs(drift) < 0.01, combinedBalance, ledgerSum, drift };
}

export interface CsvReconciliationResult {
  matched: Array<{ bankRef: string; bankAmount: number; receiptId: string; playerName: string; diff: number }>;
  unmatchedApproved: DepositReceipt[];
  unmatchedBankRows: Array<{ reference: string; amount: number; date: string; note: string }>;
}

export function reconcileBankCsv(
  csvText: string,
  approvedReceipts: DepositReceipt[],
  toleranceEtb = 0.5
): CsvReconciliationResult {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const bankRows: Array<{ reference: string; amount: number; date: string; note: string }> = [];

  for (const line of lines) {
    const parts = line.split(',').map((p) => p.trim().replace(/^"|"$/g, ''));
    if (parts.length < 2) continue;
    const refCandidate = parts[0];
    const amt = Number(parts[1]);
    if (!Number.isFinite(amt) || amt <= 0) continue; // skips header line
    bankRows.push({
      reference: refCandidate.toUpperCase(),
      amount: amt,
      date: parts[2] ?? '',
      note: parts[3] ?? '',
    });
  }

  const matchedReceiptIds = new Set<string>();
  const matched: CsvReconciliationResult['matched'] = [];
  const unmatchedBankRows: CsvReconciliationResult['unmatchedBankRows'] = [];

  for (const row of bankRows) {
    const hit = approvedReceipts.find((r) => {
      if (matchedReceiptIds.has(r.id)) return false;
      const rRef = (r.extractedReference ?? r.referenceCode).toUpperCase();
      const expected = r.adjustedAmountEtb ?? r.declaredAmountEtb;
      return (
        (rRef === row.reference || r.referenceCode.toUpperCase() === row.reference) &&
        Math.abs(expected - row.amount) <= toleranceEtb
      );
    });
    if (hit) {
      matchedReceiptIds.add(hit.id);
      matched.push({
        bankRef: row.reference,
        bankAmount: row.amount,
        receiptId: hit.id,
        playerName: hit.playerName,
        diff: Math.round((row.amount - (hit.adjustedAmountEtb ?? hit.declaredAmountEtb)) * 100) / 100,
      });
    } else {
      unmatchedBankRows.push(row);
    }
  }

  const unmatchedApproved = approvedReceipts.filter((r) => !matchedReceiptIds.has(r.id));
  return { matched, unmatchedApproved, unmatchedBankRows };
}

export function evaluateWithdrawalEligibility(
  state: AppState,
  accountHolderName: string,
  amountEtb: number,
  bankCode: BankCode,
  accountNumber: string
): {
  checks: Array<{ label: string; ok: boolean; detail: string }>;
  eligible: boolean;
  isNewAccount: boolean;
  needsDualApproval: boolean;
} {
  const w = state.etbWallet;
  const selfExcluded = w.selfExcludedUntil ? new Date(w.selfExcludedUntil).getTime() > Date.now() : false;
  const vipLimit = VIP_DAILY_WITHDRAWAL_LIMIT_ETB[w.vipTier];
  const todayWithdrawn = state.manualWithdrawals
    .filter((mw) => mw.status !== 'REJECTED' && Date.now() - new Date(mw.createdAt).getTime() < 86400000)
    .reduce((acc, mw) => acc + mw.amountEtb, 0);
  const kycNorm = state.kyc.fullName.trim().toLowerCase();
  const holderNorm = accountHolderName.trim().toLowerCase();
  const nameMatches = Boolean(holderNorm) && (holderNorm === kycNorm || holderNorm.includes(kycNorm) || kycNorm.includes(holderNorm));
  const isNewAccount = !w.knownPayoutAccounts.some(
    (k) => k.bankCode === bankCode && k.accountNumber.trim() === accountNumber.trim()
  );

  const checks = [
    {
      label: 'Account not self-excluded',
      ok: !selfExcluded,
      detail: selfExcluded ? `Self-excluded until ${new Date(w.selfExcludedUntil!).toLocaleDateString()}` : 'Active',
    },
    {
      label: 'Telegram linked',
      ok: state.telegram.linked,
      detail: state.telegram.linked ? state.telegram.handle : 'Link Telegram in Telegram tab',
    },
    {
      label: 'KYC approved',
      ok: state.kyc.status === 'APPROVED',
      detail: state.kyc.status,
    },
    {
      label: 'Account holder matches KYC name',
      ok: nameMatches,
      detail: nameMatches ? state.kyc.fullName : `Must match "${state.kyc.fullName}"`,
    },
    {
      label: 'Wagering requirement met',
      ok: w.wageringDoneEtb >= w.wageringRequiredEtb,
      detail: `${w.wageringDoneEtb.toLocaleString()} / ${w.wageringRequiredEtb.toLocaleString()} ETB`,
    },
    {
      label: '≥1 round played since last deposit',
      ok: w.roundsSinceLastDeposit >= 1,
      detail: `${w.roundsSinceLastDeposit} round(s)`,
    },
    {
      label: 'Sufficient available balance',
      ok: amountEtb >= 10 && amountEtb <= w.availableEtb,
      detail: `${w.availableEtb.toLocaleString()} ETB available`,
    },
    {
      label: `Within ${w.vipTier} VIP daily limit`,
      ok: todayWithdrawn + amountEtb <= vipLimit,
      detail: `${(todayWithdrawn + amountEtb).toLocaleString()} / ${vipLimit.toLocaleString()} ETB`,
    },
  ];

  return {
    checks,
    eligible: checks.every((c) => c.ok),
    isNewAccount,
    needsDualApproval: amountEtb >= state.paymentConfig.dualApprovalWithdrawalEtb,
  };
}

export function exportEtbStatementCsv(
  wallet: EtbWalletState,
  receipts: DepositReceipt[],
  withdrawals: ManualWithdrawal[]
): string {
  const rows: string[] = ['Timestamp,Type,Bucket,DeltaETB,ExternalRef,BalanceAfterAvailable,Note'];
  for (const e of wallet.ledger) {
    rows.push(
      [
        e.createdAt,
        e.reason,
        e.bucket,
        e.deltaEtb.toFixed(2),
        e.externalId ?? '',
        e.balanceAfterAvailable.toFixed(2),
        (e.note ?? '').replace(/,/g, ';'),
      ].join(',')
    );
  }
  rows.push('');
  rows.push('DepositReceiptsSummary,Bank,DeclaredETB,DetectedETB,Reference,Status,CreatedAt');
  for (const r of receipts) {
    rows.push(
      [r.id, r.bankCode, r.declaredAmountEtb, r.detectedAmountEtb ?? '', r.extractedReference ?? r.referenceCode, r.status, r.createdAt].join(',')
    );
  }
  rows.push('');
  rows.push('WithdrawalsSummary,Bank,AmountETB,AccountHolder,Status,PayoutTxnId,CreatedAt');
  for (const w of withdrawals) {
    rows.push([w.id, w.bankCode, w.amountEtb, w.accountHolderName.replace(/,/g, ' '), w.status, w.payoutTxnId ?? '', w.createdAt].join(','));
  }
  return rows.join('\n');
}
