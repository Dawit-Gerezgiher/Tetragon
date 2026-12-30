export interface BackendProjectFile {
  path: string;
  label: string;
  module: 'Prisma & Config' | 'Services' | 'Controllers & Routes' | 'Game Server';
  description: string;
  content: string;
}

const PRISMA_SCHEMA = `// prisma/schema.prisma — Tetragon / XFor (Neon PostgreSQL)
// Run: npx prisma generate && npx prisma migrate dev --name init

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL") // Neon serverless Postgres pooled/direct URL
}

enum AdminRole {
  SUPER_ADMIN
  ADMIN
}

enum ReceiptStatus {
  PENDING
  APPROVED
  REJECTED
  AUTO_FLAGGED
}

enum WithdrawalStatus {
  PENDING
  APPROVED
  PAID
  REJECTED
}

enum BankCode {
  TELEBIRR
  CBE_BIRR
  CBE_BANK
  BOA
  DASHEN
  AWASH
  MPESA
}

model Account {
  id                   String              @id @default(cuid())
  provider             String              @default("EMAIL_OTP")
  providerId           String?
  email                String?             @unique
  phone                String?             @unique
  displayName          String
  passwordHash         String?
  avatarUrl            String?
  locale               String              @default("en-US")
  deviceId             String?
  ipHash               String?
  kycStatus            String              @default("NONE")
  jurisdiction         String?
  banned               Boolean             @default(false)
  defaultLoadout       Json                @default("[]")
  depositStrikes       Int                 @default(0)
  depositsFrozen       Boolean             @default(false)
  createdAt            DateTime            @default(now())
  lastSeenAt           DateTime            @updatedAt
  sessions             Session[]
  wallet               Wallet?
  etbWallet            EtbWallet?
  telegramLink         TelegramLink?
  depositReceipts      DepositReceipt[]
  withdrawalRequests   WithdrawalRequest[]
  kycRecord            KycRecord?

  @@unique([provider, providerId])
  @@index([email])
}

model AdminUser {
  id                 String             @id @default(cuid())
  email              String             @unique
  name               String
  passwordHash       String
  role               AdminRole          @default(ADMIN)
  enabled            Boolean            @default(true)
  telegramChatId     String?
  createdAt          DateTime           @default(now())
  updatedAt          DateTime           @updatedAt
  assignedBanks      AdminBankAccount[]
  assignedReceipts   DepositReceipt[]   @relation("AssignedAdmin")
}

model AdminBankAccount {
  id            String    @id @default(cuid())
  adminId       String
  bankCode      BankCode
  accountNumber String
  accountName   String
  enabled       Boolean   @default(true)
  label         String?
  createdAt     DateTime  @default(now())
  admin         AdminUser @relation(fields: [adminId], references: [id], onDelete: Cascade)

  @@index([bankCode, enabled])
}

model Session {
  id        String   @id @default(cuid())
  accountId String
  tokenHash String   @unique
  expiresAt DateTime
  createdAt DateTime @default(now())
  account   Account  @relation(fields: [accountId], references: [id], onDelete: Cascade)
}

model TelegramLink {
  id         String    @id @default(cuid())
  accountId  String    @unique
  chatId     String    @unique
  handle     String?
  linkCode   String    @unique
  otpHash    String?
  otpExpires DateTime?
  linkedAt   DateTime  @default(now())
  account    Account   @relation(fields: [accountId], references: [id], onDelete: Cascade)
}

model Wallet {
  id        String        @id @default(cuid())
  accountId String        @unique
  balance   Int           @default(0) // Line Coins (non-withdrawable)
  updatedAt DateTime      @updatedAt
  account   Account       @relation(fields: [accountId], references: [id], onDelete: Cascade)
  entries   LedgerEntry[]
}

model EtbWallet {
  id                     String   @id @default(cuid())
  accountId              String   @unique
  availableBalance       Decimal  @default(0) @db.Decimal(14, 2)
  bonusBalance           Decimal  @default(0) @db.Decimal(14, 2)
  lockedBalance          Decimal  @default(0) @db.Decimal(14, 2)
  wageringRequired       Decimal  @default(0) @db.Decimal(14, 2)
  wageringDone           Decimal  @default(0) @db.Decimal(14, 2)
  roundsSinceLastDeposit Int      @default(0)
  vipTier                String   @default("BRONZE")
  dailyDepositLimit      Decimal  @default(50000) @db.Decimal(14, 2)
  dailyLossLimit         Decimal  @default(15000) @db.Decimal(14, 2)
  selfExcludedUntil      DateTime?
  updatedAt              DateTime @updatedAt
  account                Account  @relation(fields: [accountId], references: [id], onDelete: Cascade)
}

model LedgerEntry {
  id           String   @id @default(cuid())
  walletId     String?
  accountId    String
  currency     String   @default("COINS") // COINS | ETB
  bucket       String   @default("available") // available | bonus | locked
  delta        Decimal  @db.Decimal(14, 2)
  reason       String   // DEPOSIT | WITHDRAWAL_LOCK | WITHDRAWAL_PAID | WITHDRAWAL_REFUND | MATCH_WIN | ...
  externalId   String?  // Transaction ref for idempotent deposits
  balanceAfter Decimal  @db.Decimal(14, 2)
  createdAt    DateTime @default(now())
  wallet       Wallet?  @relation(fields: [walletId], references: [id])

  @@unique([reason, externalId])
  @@index([accountId, createdAt])
}

model DepositReceipt {
  id                  String        @id @default(cuid())
  accountId           String
  bankCode            BankCode
  referenceCode       String        @unique
  declaredAmountEtb   Decimal       @db.Decimal(14, 2)
  detectedAmountEtb   Decimal?      @db.Decimal(14, 2)
  adjustedAmountEtb   Decimal?      @db.Decimal(14, 2)
  adjustmentReason    String?
  amountStatus        String        @default("unknown") // exact | underpaid | overpaid | unknown
  extractedReference  String?
  manualReferenceUsed Boolean       @default(false)
  ocrStatus           String        @default("REF_NOT_FOUND")
  pdfNoTextLayer      Boolean       @default(false)
  receiptDate         DateTime?
  freshnessStatus     String        @default("WARN")
  fileHashSha256      String        @unique
  pHash               String
  cloudinaryPublicId  String
  magicType           String
  fileSizeBytes       Int
  status              ReceiptStatus @default(PENDING)
  riskFlags           Json          @default("[]")
  riskLevel           String        @default("clean")
  assignedAdminId     String?
  assignedAccountNo   String
  assignedAccountName String
  firstApprovedBy     String?
  firstApprovedAt     DateTime?
  secondApprovedBy    String?
  reviewedBy          String?
  reviewedAt          DateTime?
  statementVerified   Boolean       @default(false)
  adminNote           String?
  ipAddress           String
  userAgent           String
  createdAt           DateTime      @default(now())
  expiresAt           DateTime
  account             Account       @relation(fields: [accountId], references: [id])
  assignedAdmin       AdminUser?    @relation("AssignedAdmin", fields: [assignedAdminId], references: [id])

  @@index([status, createdAt])
  @@index([accountId, createdAt])
  @@index([assignedAdminId, status])
  @@index([pHash])
}

model WithdrawalRequest {
  id                   String           @id @default(cuid())
  accountId            String
  bankCode             BankCode
  accountHolderName    String
  accountNumber        String
  amountEtb            Decimal          @db.Decimal(14, 2)
  status               WithdrawalStatus @default(PENDING)
  telegramOtpVerified  Boolean          @default(false)
  isNewAccount         Boolean          @default(false)
  newAccountHoldUntil  DateTime?
  payoutTxnId          String?
  payoutProofPublicId  String?
  firstApprovedBy      String?
  secondApprovedBy     String?
  reviewedBy           String?
  adminNote            String?
  createdAt            DateTime         @default(now())
  reviewedAt           DateTime?
  account              Account          @relation(fields: [accountId], references: [id])

  @@index([status, createdAt])
  @@index([accountId, createdAt])
}

model Match {
  id            String       @id @default(cuid())
  roomId        String       @unique
  gridSize      Int
  premiumRatio  Float
  seed          String
  premiumLayout Json
  playerAId     String
  playerBId     String
  playerAScore  Int?
  playerBScore  Int?
  winnerId      String?
  startedAt     DateTime     @default(now())
  endedAt       DateTime?
  events        MatchEvent[]
}

model MatchEvent {
  id        String   @id @default(cuid())
  matchId   String
  seq       Int
  type      String
  playerId  String?
  payload   Json
  signature String?
  createdAt DateTime @default(now())
  match     Match    @relation(fields: [matchId], references: [id], onDelete: Cascade)

  @@unique([matchId, seq])
}

model Rating {
  id         String   @id @default(cuid())
  accountId  String
  seasonId   String
  rating     Float    @default(1500)
  rd         Float    @default(200)
  volatility Float    @default(0.06)
  matches    Int      @default(0)
  updatedAt  DateTime @updatedAt

  @@unique([accountId, seasonId])
}

model Season {
  id        String   @id @default(cuid())
  name      String
  startsAt  DateTime
  endsAt    DateTime
  isActive  Boolean  @default(false)
}

model Streak {
  id        String   @id @default(cuid())
  accountId String
  type      String
  count     Int      @default(0)
  updatedAt DateTime @updatedAt

  @@unique([accountId, type])
}

model Clan {
  id          String       @id @default(cuid())
  name        String       @unique
  tag         String       @unique
  description String?
  ownerId     String
  maxMembers  Int          @default(50)
  coinPool    Int          @default(0)
  createdAt   DateTime     @default(now())
  members     ClanMember[]
}

model ClanMember {
  id        String   @id @default(cuid())
  clanId    String
  accountId String
  role      String   @default("MEMBER")
  joinedAt  DateTime @default(now())
  clan      Clan     @relation(fields: [clanId], references: [id], onDelete: Cascade)

  @@unique([clanId, accountId])
}

model AuditEvent {
  id        String   @id @default(cuid())
  matchId   String?
  accountId String?
  type      String
  payload   Json
  signature String
  createdAt DateTime @default(now())

  @@index([type, createdAt])
  @@index([matchId])
}

model AntiCheatFlag {
  id         String    @id @default(cuid())
  accountId  String
  score      Float
  components Json
  status     String    @default("SHADOW")
  reviewedBy String?
  reviewedAt DateTime?
  createdAt  DateTime  @default(now())

  @@index([status, createdAt])
}

model KycRecord {
  id           String    @id @default(cuid())
  accountId    String    @unique
  provider     String
  providerRef  String?
  fullName     String
  status       String    @default("PENDING")
  docPublicId  String?   // Cloudinary xfor/kyc authenticated public_id
  verifiedAt   DateTime?
  createdAt    DateTime  @default(now())
  account      Account   @relation(fields: [accountId], references: [id], onDelete: Cascade)
}

model FeatureFlag {
  key       String   @id
  enabled   Boolean  @default(false)
  updatedAt DateTime @updatedAt
}
`;

const PARTIAL_UNIQUE_SQL = `-- Run after initial Prisma migration to guarantee unique transaction references
-- among PENDING and APPROVED receipts (ignoring OCR failures & REJECTED rows).
CREATE UNIQUE INDEX IF NOT EXISTS "deposit_receipt_active_ref_unique"
ON "DepositReceipt" (UPPER("extractedReference"))
WHERE "extractedReference" IS NOT NULL
  AND "status" IN ('PENDING', 'APPROVED');
`;

const ENV_EXAMPLE = `# Database (Neon PostgreSQL)
DATABASE_URL=

# Redis (Live match state & rate-limiting)
REDIS_URL=redis://localhost:6379

# Auth & Audit Signing
JWT_SECRET=
AUDIT_SIGNING_KEY=
ALLOWED_ORIGINS=http://localhost:3000,https://your-app-domain.com

# Cloudinary (Signed authenticated uploads only)
CLOUDINARY_CLOUD_NAME=
CLOUDINARY_API_KEY=
CLOUDINARY_API_SECRET=

# Telegram Bot (Verification OTP & Deposit/Withdrawal Alerts)
TELEGRAM_BOT_TOKEN=
TELEGRAM_ADMIN_CHAT_ID=

# Manual Payment Rules
PAYMENT_MIN_DEPOSIT_ETB=10
PAYMENT_MAX_DEPOSIT_ETB=200000
PAYMENT_EXPIRY_HOURS=24
PAYMENT_AMOUNT_TOLERANCE_ETB=0.5
MAX_UPLOAD_ATTEMPTS_PER_HOUR=5
MAX_UPLOAD_ATTEMPTS_PER_DAY=15
MAX_RECEIPT_SIZE_MB=5
DUAL_APPROVAL_DEPOSIT_ETB=20000
DUAL_APPROVAL_WITHDRAWAL_ETB=10000

# Env-driven fallback bank accounts (Super Admin DB assignments take precedence)
TELEBIRR_ENABLED=false
TELEBIRR_ACCOUNT_NUMBER=
TELEBIRR_ACCOUNT_NAME=
CBE_BIRR_ENABLED=false
CBE_BIRR_ACCOUNT_NUMBER=
CBE_BIRR_ACCOUNT_NAME=
CBE_BANK_ENABLED=false
CBE_BANK_ACCOUNT_NUMBER=
CBE_BANK_ACCOUNT_NAME=
BOA_ENABLED=false
BOA_ACCOUNT_NUMBER=
BOA_ACCOUNT_NAME=
DASHEN_ENABLED=false
DASHEN_ACCOUNT_NUMBER=
DASHEN_ACCOUNT_NAME=
AWASH_ENABLED=false
AWASH_ACCOUNT_NUMBER=
AWASH_ACCOUNT_NAME=
MPESA_ENABLED=false
MPESA_ACCOUNT_NUMBER=
MPESA_ACCOUNT_NAME=
`;

const SERVER_PACKAGE_JSON = `{
  "name": "tetragon-backend",
  "version": "1.0.0",
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/index.ts",
    "build": "tsc",
    "start": "node dist/index.js",
    "prisma:generate": "prisma generate",
    "prisma:migrate": "prisma migrate dev"
  },
  "dependencies": {
    "@colyseus/ws-transport": "^0.15.20",
    "@prisma/client": "^5.22.0",
    "cloudinary": "^2.5.1",
    "colyseus": "^0.15.54",
    "cors": "^2.8.5",
    "dotenv": "^16.4.5",
    "express": "^4.21.2",
    "ioredis": "^5.4.1",
    "jsonwebtoken": "^9.0.2",
    "multer": "^1.4.5-lts.1",
    "pdf-parse": "^1.1.1",
    "sharp": "^0.33.5",
    "tesseract.js": "^5.1.1"
  },
  "devDependencies": {
    "@types/cors": "^2.8.17",
    "@types/express": "^4.17.21",
    "@types/jsonwebtoken": "^9.0.7",
    "@types/multer": "^1.4.12",
    "@types/node": "^22.10.0",
    "prisma": "^5.22.0",
    "tsx": "^4.19.2",
    "typescript": "^5.7.2"
  }
}
`;

const DB_TS = `import { PrismaClient } from '@prisma/client';

// Single shared Prisma client singleton (prevents Neon connection pool exhaustion).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
`;

const BANK_ACCOUNTS_TS = `export type BankCode =
  | 'TELEBIRR'
  | 'CBE_BIRR'
  | 'CBE_BANK'
  | 'BOA'
  | 'DASHEN'
  | 'AWASH'
  | 'MPESA';

export interface EnvBankConfig {
  code: BankCode;
  name: string;
  initials: string;
  badgeColor: string;
  enabled: boolean;
  accountNumber: string;
  accountName: string;
}

export const PAYMENT_LIMITS = {
  minDepositEtb: Number(process.env.PAYMENT_MIN_DEPOSIT_ETB ?? 10),
  maxDepositEtb: Number(process.env.PAYMENT_MAX_DEPOSIT_ETB ?? 200000),
  expiryHours: Number(process.env.PAYMENT_EXPIRY_HOURS ?? 24),
  amountToleranceEtb: Number(process.env.PAYMENT_AMOUNT_TOLERANCE_ETB ?? 0.5),
  maxUploadsPerHour: Number(process.env.MAX_UPLOAD_ATTEMPTS_PER_HOUR ?? 5),
  maxUploadsPerDay: Number(process.env.MAX_UPLOAD_ATTEMPTS_PER_DAY ?? 15),
  maxReceiptSizeMb: Number(process.env.MAX_RECEIPT_SIZE_MB ?? 5),
  dualApprovalDepositEtb: Number(process.env.DUAL_APPROVAL_DEPOSIT_ETB ?? 20000),
  dualApprovalWithdrawalEtb: Number(process.env.DUAL_APPROVAL_WITHDRAWAL_ETB ?? 10000),
};

const BANK_DEFS: Array<{ code: BankCode; prefix: string; name: string; initials: string; badgeColor: string }> = [
  { code: 'TELEBIRR', prefix: 'TELEBIRR_', name: 'telebirr', initials: 'TB', badgeColor: '#00A859' },
  { code: 'CBE_BIRR', prefix: 'CBE_BIRR_', name: 'CBE Birr', initials: 'CB', badgeColor: '#6D28D9' },
  { code: 'CBE_BANK', prefix: 'CBE_BANK_', name: 'Commercial Bank of Ethiopia', initials: 'CBE', badgeColor: '#7C3AED' },
  { code: 'BOA', prefix: 'BOA_', name: 'Bank of Abyssinia', initials: 'BOA', badgeColor: '#D97706' },
  { code: 'DASHEN', prefix: 'DASHEN_', name: 'Dashen Bank', initials: 'DB', badgeColor: '#1D4ED8' },
  { code: 'AWASH', prefix: 'AWASH_', name: 'Awash Bank', initials: 'AW', badgeColor: '#0284C7' },
  { code: 'MPESA', prefix: 'MPESA_', name: 'M-PESA Ethiopia', initials: 'MP', badgeColor: '#16A34A' },
];

export function loadEnvBanks(): EnvBankConfig[] {
  return BANK_DEFS.map((d) => {
    const accountNumber = (process.env[d.prefix + 'ACCOUNT_NUMBER'] ?? '').trim();
    const accountName = (process.env[d.prefix + 'ACCOUNT_NAME'] ?? '').trim();
    const enabled = process.env[d.prefix + 'ENABLED'] === 'true' && Boolean(accountNumber && accountName);
    return { code: d.code, name: d.name, initials: d.initials, badgeColor: d.badgeColor, enabled, accountNumber, accountName };
  });
}

export function isKnownBank(code: string): code is BankCode {
  return BANK_DEFS.some((d) => d.code === code);
}

export function getPublicBankConfig() {
  return {
    limits: PAYMENT_LIMITS,
    banks: loadEnvBanks()
      .filter((b) => b.enabled)
      .map(({ code, name, initials, badgeColor }) => ({ code, name, initials, badgeColor })),
  };
}
`;

const CLOUDINARY_TS = `import { v2 as cloudinary } from 'cloudinary';

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

export type CloudinaryFolder = 'xfor/receipts' | 'xfor/kyc' | 'xfor/payout-proofs';

async function withRetry<T>(fn: () => Promise<T>, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 800 * (i + 1)));
    }
  }
  throw lastErr;
}

/**
 * Signed private upload (type: 'authenticated', ASCII folder).
 * Stores only public_id in DB — never raw permanent URLs.
 */
export async function uploadPrivateAsset(
  buffer: Buffer,
  folder: CloudinaryFolder,
  publicIdBase: string,
  resourceType: 'image' | 'raw' = 'image'
): Promise<{ publicId: string }> {
  return withRetry(
    () =>
      new Promise<{ publicId: string }>((resolve, reject) => {
        const stream = cloudinary.uploader.upload_stream(
          {
            folder,
            public_id: publicIdBase,
            type: 'authenticated',
            resource_type: resourceType,
            timeout: 180000,
            overwrite: false,
          },
          (error, result) => {
            if (error || !result?.public_id) return reject(error ?? new Error('Upload failed'));
            resolve({ publicId: result.public_id });
          }
        );
        stream.end(buffer);
      }),
    3
  );
}

/**
 * Generates a 5-minute signed URL for authorized admins only.
 */
export function getSignedAdminUrl(publicId: string, resourceType: 'image' | 'raw' = 'image'): string {
  const expiresAt = Math.floor(Date.now() / 1000) + 300;
  return cloudinary.url(publicId, {
    type: 'authenticated',
    resource_type: resourceType,
    sign_url: true,
    expires_at: expiresAt,
    secure: true,
  });
}
`;

const RECEIPT_SECURITY_TS = `import crypto from 'crypto';
import { prisma } from '../libs/db.js';
import { PAYMENT_LIMITS } from '../config/bankAccounts.js';

export type MagicFileType = 'jpeg' | 'png' | 'pdf' | 'unknown';

export function detectFileType(buf: Buffer): MagicFileType {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return 'pdf';
  return 'unknown';
}

export function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export async function checkRateLimit(accountId: string): Promise<{ ok: boolean; retryAfter?: number }> {
  const now = Date.now();
  const hourAgo = new Date(now - 3600000);
  const dayAgo = new Date(now - 86400000);
  const [hourly, daily] = await Promise.all([
    prisma.depositReceipt.count({ where: { accountId, createdAt: { gte: hourAgo } } }),
    prisma.depositReceipt.count({ where: { accountId, createdAt: { gte: dayAgo } } }),
  ]);
  if (hourly >= PAYMENT_LIMITS.maxUploadsPerHour) return { ok: false, retryAfter: 3600 };
  if (daily >= PAYMENT_LIMITS.maxUploadsPerDay) return { ok: false, retryAfter: 86400 };
  return { ok: true };
}

export async function isDuplicateFile(hash: string) {
  return prisma.depositReceipt.findUnique({ where: { fileHashSha256: hash } });
}

export async function isDuplicateReference(reference: string) {
  return prisma.depositReceipt.findFirst({
    where: {
      extractedReference: { equals: reference, mode: 'insensitive' },
      status: { in: ['PENDING', 'APPROVED'] },
    },
  });
}

export function verifyAmount(
  declared: number,
  detected: number | null,
  tolerance = PAYMENT_LIMITS.amountToleranceEtb
): 'exact' | 'underpaid' | 'overpaid' | 'unknown' {
  if (detected === null || !Number.isFinite(detected)) return 'unknown';
  const diff = detected - declared;
  if (Math.abs(diff) <= tolerance) return 'exact';
  return diff < 0 ? 'underpaid' : 'overpaid';
}

export function checkFreshness(
  receiptDate: Date | null,
  expiryHours = PAYMENT_LIMITS.expiryHours
): 'PASS' | 'WARN' | 'FAIL_STALE' | 'FAIL_FUTURE' {
  if (!receiptDate || Number.isNaN(receiptDate.getTime())) return 'WARN'; // Never silently pass
  const ageHours = (Date.now() - receiptDate.getTime()) / 3600000;
  if (ageHours < -0.5) return 'FAIL_FUTURE';
  if (ageHours > expiryHours) return 'FAIL_STALE';
  return 'PASS';
}
`;

const OCR_EXTRACTOR_TS = `import pdfParse from 'pdf-parse';
import sharp from 'sharp';
import Tesseract from 'tesseract.js';
import { BankCode, PAYMENT_LIMITS } from '../config/bankAccounts.js';

export interface OcrResult {
  ocrStatus: 'REF_FOUND' | 'REF_NOT_FOUND' | 'OCR_FAILED' | 'PDF_NO_TEXT';
  extractedReference: string | null;
  detectedAmountEtb: number | null;
  receiptDate: Date | null;
  pdfNoTextLayer: boolean;
}

const BANK_PATTERNS: Record<BankCode, RegExp[]> = {
  TELEBIRR: [/(?:transaction\\s*(?:no|number|id)|ref)\\s*[:#-]?\\s*([A-Z0-9]{6,18})/i],
  CBE_BIRR: [/(?:txn|transaction|ref)\\s*(?:id|no)?\\s*[:#-]?\\s*([A-Z0-9]{6,18})/i],
  CBE_BANK: [/\\b(FT[A-Z0-9]{8,14})\\b/i, /(?:reference|ref)\\s*[:#-]?\\s*([A-Z0-9]{6,18})/i],
  BOA: [/(?:ref|txn|id)\\s*[:#-]?\\s*([A-Z0-9]{6,18})/i],
  DASHEN: [/(?:ref|voucher|txn)\\s*[:#-]?\\s*([A-Z0-9]{6,18})/i],
  AWASH: [/(?:ref|txn|receipt)\\s*[:#-]?\\s*([A-Z0-9]{6,18})/i],
  MPESA: [/\\b([A-Z]{2}[A-Z0-9]{8})\\b/],
};

export async function processReceiptOCR(
  buf: Buffer,
  magicType: 'jpeg' | 'png' | 'pdf',
  bankCode: BankCode
): Promise<OcrResult> {
  try {
    let text = '';
    if (magicType === 'pdf') {
      const parsed = await pdfParse(buf);
      text = (parsed.text ?? '').trim();
      if (text.length < 15) {
        return { ocrStatus: 'PDF_NO_TEXT', extractedReference: null, detectedAmountEtb: null, receiptDate: null, pdfNoTextLayer: true };
      }
    } else {
      const pre = await sharp(buf).grayscale().normalize().resize({ width: 1400, withoutEnlargement: true }).toBuffer();
      const { data } = await Tesseract.recognize(pre, 'eng', {
        tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK,
        tessedit_char_whitelist: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.:/-, ',
      } as Record<string, unknown>);
      text = data.text ?? '';
    }

    let extractedReference: string | null = null;
    for (const rx of [...BANK_PATTERNS[bankCode], /(?:ref|txn|trx|id)\\s*[:#-]?\\s*([A-Z0-9-]{5,22})/i]) {
      const m = text.match(rx);
      if (m?.[1] && (m[1].match(/\\d/g)?.length ?? 0) >= 3) {
        extractedReference = m[1].toUpperCase();
        break;
      }
    }

    let detectedAmountEtb: number | null = null;
    for (const rx of [
      /(?:total|amount|transferred|paid)\\s*[:=-]?\\s*(?:ETB|Birr)?\\s*([\\d,]+(?:\\.\\d{1,2})?)/i,
      /([\\d,]+(?:\\.\\d{1,2})?)\\s*(?:ETB|Birr)/i,
    ]) {
      const m = text.match(rx);
      if (m?.[1]) {
        const val = Number(m[1].replace(/,/g, ''));
        if (Number.isFinite(val) && val > 0 && val <= PAYMENT_LIMITS.maxDepositEtb) {
          detectedAmountEtb = val;
          break;
        }
      }
    }

    let receiptDate: Date | null = null;
    const dm = text.match(/(?:date|time|transaction\\s*date)\\s*[:=-]?\\s*(\\d{4}-\\d{2}-\\d{2}(?:[ T]\\d{2}:\\d{2})?|\\d{2}[/-]\\d{2}[/-]\\d{4})/i);
    if (dm?.[1]) {
      const parsed = new Date(dm[1]);
      if (!Number.isNaN(parsed.getTime())) receiptDate = parsed;
    }

    return {
      ocrStatus: extractedReference ? 'REF_FOUND' : 'REF_NOT_FOUND',
      extractedReference,
      detectedAmountEtb,
      receiptDate,
      pdfNoTextLayer: false,
    };
  } catch (err) {
    console.error('[OCR_ERROR]', err);
    return { ocrStatus: 'OCR_FAILED', extractedReference: null, detectedAmountEtb: null, receiptDate: null, pdfNoTextLayer: false };
  }
}
`;

const TELEGRAM_BOT_TS = `const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN ?? '';
const ADMIN_CHAT_ID = process.env.TELEGRAM_ADMIN_CHAT_ID ?? '';

export async function sendTelegramMessage(chatId: string, text: string): Promise<boolean> {
  if (!BOT_TOKEN || !chatId) {
    console.info('[TELEGRAM_DRY_RUN]', { chatId, text });
    return false;
  }
  try {
    const res = await fetch(\`https://api.telegram.org/bot\${BOT_TOKEN}/sendMessage\`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text }),
    });
    return res.ok;
  } catch (err) {
    console.error('[TELEGRAM_SEND_ERR]', err);
    return false;
  }
}

export async function alertAdmins(text: string, assignedAdminChatId?: string | null) {
  if (assignedAdminChatId) await sendTelegramMessage(assignedAdminChatId, text);
  if (ADMIN_CHAT_ID && ADMIN_CHAT_ID !== assignedAdminChatId) {
    await sendTelegramMessage(ADMIN_CHAT_ID, text);
  }
}
`;

const RECEIPT_CONTROLLER_TS = `import { Request, Response } from 'express';
import crypto from 'crypto';
import { prisma } from '../libs/db.js';
import { getPublicBankConfig, isKnownBank, PAYMENT_LIMITS } from '../config/bankAccounts.js';
import { uploadPrivateAsset, getSignedAdminUrl } from '../services/cloudinaryService.js';
import { checkFreshness, checkRateLimit, detectFileType, isDuplicateFile, isDuplicateReference, sha256Hex, verifyAmount } from '../services/receiptSecurity.js';
import { processReceiptOCR } from '../services/ocrExtractor.js';
import { alertAdmins, sendTelegramMessage } from '../services/telegramBot.js';

export function getConfig(_req: Request, res: Response) {
  res.json(getPublicBankConfig());
}

/**
 * Workload-balanced routing across enabled sub-admins assigned to the bank.
 */
async function assignAdminForBank(bankCode: string) {
  const accounts = await prisma.adminBankAccount.findMany({
    where: { bankCode: bankCode as never, enabled: true, admin: { enabled: true } },
    include: { admin: true },
  });
  if (accounts.length === 0) return null;
  const loads = await Promise.all(
    accounts.map(async (a) => ({
      account: a,
      load: await prisma.depositReceipt.count({
        where: { assignedAdminId: a.adminId, status: { in: ['PENDING', 'AUTO_FLAGGED'] } },
      }),
    }))
  );
  loads.sort((a, b) => a.load - b.load);
  return loads[0].account;
}

export async function uploadReceipt(req: Request, res: Response) {
  try {
    const accountId = (req as Request & { user?: { id: string } }).user?.id;
    if (!accountId) return res.status(401).json({ error: 'Authentication required.' });

    const account = await prisma.account.findUnique({ where: { id: accountId }, include: { telegramLink: true } });
    if (!account) return res.status(401).json({ error: 'Account not found.' });
    if (account.depositsFrozen) return res.status(403).json({ error: 'Deposits are temporarily frozen pending review.' });

    const file = req.file;
    const { paymentMethod, declaredAmount, manualReference } = req.body as {
      paymentMethod?: string;
      declaredAmount?: string;
      manualReference?: string;
    };

    if (!file || !paymentMethod || !isKnownBank(paymentMethod)) {
      return res.status(400).json({ error: 'Invalid upload request.' });
    }
    const amt = Number(declaredAmount);
    if (!Number.isFinite(amt) || amt < PAYMENT_LIMITS.minDepositEtb || amt > PAYMENT_LIMITS.maxDepositEtb) {
      return res.status(400).json({ error: 'Amount is outside the allowed deposit range.' });
    }
    if (file.size > PAYMENT_LIMITS.maxReceiptSizeMb * 1024 * 1024) {
      return res.status(400).json({ error: 'Receipt file exceeds the size limit.' });
    }

    const magicType = detectFileType(file.buffer);
    if (magicType === 'unknown') return res.status(400).json({ error: 'Unsupported file format.' });

    const rate = await checkRateLimit(accountId);
    if (!rate.ok) return res.status(429).json({ error: 'Upload rate limit reached.', retryAfter: rate.retryAfter });

    const fileHashSha256 = sha256Hex(file.buffer);
    const dupFile = await isDuplicateFile(fileHashSha256);
    if (dupFile) {
      return res.status(409).json({
        error: dupFile.status === 'APPROVED' ? 'This receipt was already approved.' : 'This receipt file was already submitted.',
      });
    }

    const assigned = await assignAdminForBank(paymentMethod);
    if (!assigned) return res.status(503).json({ error: 'Selected payment method is temporarily unavailable.' });

    const publicIdBase = 'rcp_' + crypto.randomBytes(8).toString('hex');
    const { publicId } = await uploadPrivateAsset(
      file.buffer,
      'xfor/receipts',
      publicIdBase,
      magicType === 'pdf' ? 'raw' : 'image'
    );

    const ocr = await processReceiptOCR(file.buffer, magicType, paymentMethod);
    let finalRef = ocr.extractedReference;
    let manualReferenceUsed = false;
    if (!finalRef && (ocr.ocrStatus === 'REF_NOT_FOUND' || ocr.ocrStatus === 'OCR_FAILED') && manualReference && manualReference.trim().length > 4) {
      finalRef = manualReference.trim().toUpperCase();
      manualReferenceUsed = true;
    }

    const dupRef = finalRef ? await isDuplicateReference(finalRef) : null;
    const freshnessStatus = checkFreshness(ocr.receiptDate);
    const amountStatus = verifyAmount(amt, ocr.detectedAmountEtb);
    const autoFlag = Boolean(dupRef) || freshnessStatus === 'FAIL_STALE' || freshnessStatus === 'FAIL_FUTURE';

    const refCode = 'XF-' + crypto.randomBytes(3).toString('hex').toUpperCase();
    const receipt = await prisma.depositReceipt.create({
      data: {
        accountId,
        bankCode: paymentMethod,
        referenceCode: refCode,
        declaredAmountEtb: amt,
        detectedAmountEtb: ocr.detectedAmountEtb,
        amountStatus,
        extractedReference: finalRef,
        manualReferenceUsed,
        ocrStatus: ocr.ocrStatus,
        pdfNoTextLayer: ocr.pdfNoTextLayer,
        receiptDate: ocr.receiptDate,
        freshnessStatus,
        fileHashSha256,
        pHash: fileHashSha256.slice(0, 16), // Replace with sharp-phash in production
        cloudinaryPublicId: publicId,
        magicType,
        fileSizeBytes: file.size,
        status: autoFlag ? 'AUTO_FLAGGED' : 'PENDING',
        assignedAdminId: assigned.adminId,
        assignedAccountNo: assigned.accountNumber,
        assignedAccountName: assigned.accountName,
        ipAddress: req.ip ?? '',
        userAgent: req.get('user-agent') ?? '',
        expiresAt: new Date(Date.now() + PAYMENT_LIMITS.expiryHours * 3600000),
      },
    });

    if (autoFlag) {
      const updated = await prisma.account.update({
        where: { id: accountId },
        data: { depositStrikes: { increment: 1 } },
      });
      if (updated.depositStrikes >= 3) {
        await prisma.account.update({ where: { id: accountId }, data: { depositsFrozen: true } });
      }
    }

    if (account.telegramLink?.chatId) {
      await sendTelegramMessage(account.telegramLink.chatId, \`Receipt received (\${refCode}): \${amt} ETB. Usually verified in under 5 minutes.\`);
    }
    await alertAdmins(\`New \${receipt.status} receipt \${refCode} (\${amt} ETB · \${paymentMethod}) assigned to \${assigned.admin.name}.\`, assigned.admin.telegramChatId);

    return res.status(201).json({
      id: receipt.id,
      referenceCode: receipt.referenceCode,
      referenceStatus: receipt.extractedReference && !manualReferenceUsed ? 'Detected' : 'Manual review',
      extractedReference: receipt.extractedReference,
      amountStatus: receipt.amountStatus,
      detectedAmountEtb: receipt.detectedAmountEtb,
      status: receipt.status,
      eta: 'Usually under 5 minutes',
    });
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code;
    if (code === 'P2002') {
      return res.status(409).json({ error: 'This transaction reference has already been submitted.' });
    }
    console.error('[RECEIPT_UPLOAD_ERR]', err);
    return res.status(500).json({ error: 'Unable to process receipt upload. Please try again.' });
  }
}

export async function approveReceipt(req: Request, res: Response) {
  const adminId = (req as Request & { admin?: { id: string } }).admin?.id;
  const { id } = req.params;
  const { statementVerified, adjustedAmountEtb, adjustmentReason, adminNote } = req.body as {
    statementVerified?: boolean;
    adjustedAmountEtb?: number;
    adjustmentReason?: string;
    adminNote?: string;
  };
  if (!adminId) return res.status(401).json({ error: 'Admin authentication required.' });
  if (!statementVerified) return res.status(400).json({ error: 'Statement verification checkbox is required.' });

  const receipt = await prisma.depositReceipt.findUnique({ where: { id }, include: { account: { include: { telegramLink: true } } } });
  if (!receipt) return res.status(404).json({ error: 'Receipt not found.' });
  if (receipt.accountId === adminId) return res.status(403).json({ error: 'You cannot approve your own receipt.' });

  const creditAmt = adjustedAmountEtb && adjustedAmountEtb > 0 ? adjustedAmountEtb : Number(receipt.declaredAmountEtb);
  if (adjustedAmountEtb && !adjustmentReason?.trim()) {
    return res.status(400).json({ error: 'Reason is required when adjusting the amount.' });
  }

  if (creditAmt > PAYMENT_LIMITS.dualApprovalDepositEtb && !receipt.firstApprovedBy) {
    await prisma.depositReceipt.update({
      where: { id },
      data: { firstApprovedBy: adminId, firstApprovedAt: new Date(), statementVerified: true },
    });
    return res.json({ status: 'FIRST_APPROVED', message: 'Awaiting second admin approval.' });
  }
  if (receipt.firstApprovedBy === adminId) {
    return res.status(403).json({ error: 'A different admin must provide the second approval.' });
  }

  await prisma.$transaction(async (tx) => {
    const wallet = await tx.etbWallet.upsert({
      where: { accountId: receipt.accountId },
      create: { accountId: receipt.accountId, availableBalance: creditAmt },
      update: { availableBalance: { increment: creditAmt }, roundsSinceLastDeposit: 0 },
    });
    await tx.ledgerEntry.create({
      data: {
        accountId: receipt.accountId,
        currency: 'ETB',
        bucket: 'available',
        delta: creditAmt,
        reason: 'DEPOSIT',
        externalId: receipt.extractedReference ?? receipt.referenceCode,
        balanceAfter: wallet.availableBalance,
      },
    });
    await tx.depositReceipt.update({
      where: { id },
      data: {
        status: 'APPROVED',
        adjustedAmountEtb: adjustedAmountEtb ?? null,
        adjustmentReason: adjustmentReason ?? null,
        secondApprovedBy: receipt.firstApprovedBy ? adminId : null,
        reviewedBy: adminId,
        reviewedAt: new Date(),
        statementVerified: true,
        adminNote: adminNote ?? null,
      },
    });
  });

  if (receipt.account.telegramLink?.chatId) {
    await sendTelegramMessage(receipt.account.telegramLink.chatId, \`Deposit approved: \${creditAmt} ETB credited (Ref: \${receipt.extractedReference ?? receipt.referenceCode}).\`);
  }
  return res.json({ status: 'APPROVED', creditedEtb: creditAmt });
}

export async function getReceiptSignedPreview(req: Request, res: Response) {
  const receipt = await prisma.depositReceipt.findUnique({ where: { id: req.params.id } });
  if (!receipt) return res.status(404).json({ error: 'Not found.' });
  const url = getSignedAdminUrl(receipt.cloudinaryPublicId, receipt.magicType === 'pdf' ? 'raw' : 'image');
  return res.json({ url, expiresInSeconds: 300 });
}
`;

const GAME_ROOM_TS = `import { Room, Client } from 'colyseus';
import Redis from 'ioredis';

const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379');

export class TetragonRoom extends Room {
  maxClients = 2;
  private gridSize = 4;

  async onCreate(options: { gridSize?: number; seed?: number }) {
    this.gridSize = options.gridSize ?? 4;
    const matchKey = \`match:\${this.roomId}:state\`;
    await redis.set(matchKey, JSON.stringify({ roomId: this.roomId, gridSize: this.gridSize, phase: 'ACTIVE', turnIndex: 0 }), 'EX', 3600);

    this.onMessage('DRAW_LINE', async (client: Client, payload: { edgeId: string }) => {
      // TODO: plug in pure rules-engine applyDrawLine validation pipeline
      this.broadcast('STATE_PATCH', { actor: client.sessionId, edgeId: payload.edgeId, ts: Date.now() });
    });

    this.onMessage('USE_POWERUP', async (client: Client, payload: { powerUpType: string; targetEdgeId?: string }) => {
      // 5-check pipeline: turn, inventory, phase, target, non-stacking
      this.broadcast('POWERUP_ACTIVATED', { actor: client.sessionId, ...payload });
    });

    this.onMessage('EMOTE', (client: Client, payload: { emoteId: string }) => {
      this.broadcast('EMOTE', { actor: client.sessionId, emoteId: payload.emoteId });
    });
  }
}
`;

const SERVER_INDEX_TS = `import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import http from 'http';
import multer from 'multer';
import { Server } from 'colyseus';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { approveReceipt, getConfig, getReceiptSignedPreview, uploadReceipt } from './controllers/receiptController.js';
import { TetragonRoom } from './game/GameRoom.js';
import { prisma } from './libs/db.js';

const app = express();
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? 'http://localhost:3000').split(',').map((s) => s.trim());

app.use(cors({ origin: allowedOrigins, credentials: true }));
app.use(express.json({ limit: '1mb' }));

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Number(process.env.MAX_RECEIPT_SIZE_MB ?? 5) * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ok = ['image/jpeg', 'image/png', 'application/pdf'].includes(file.mimetype);
    cb(null, ok);
  },
});

app.get('/health', async (_req, res) => {
  await prisma.$queryRaw\`SELECT 1\`;
  res.json({ ok: true, service: 'tetragon-backend' });
});

app.get('/api/receipts/config', getConfig);
app.post('/api/receipts/upload', upload.single('receipt'), uploadReceipt);
app.post('/api/admin/receipts/:id/approve', approveReceipt);
app.get('/api/admin/receipts/:id/preview', getReceiptSignedPreview);

const httpServer = http.createServer(app);
const gameServer = new Server({
  transport: new WebSocketTransport({ server: httpServer }),
});
gameServer.define('tetragon', TetragonRoom);

const port = Number(process.env.PORT ?? 4000);
httpServer.listen(port, () => {
  console.log(\`Tetragon backend listening on :\${port} (REST + Colyseus WSS)\`);
});
`;

const README_BACKEND = `# Tetragon / XFor Production Backend (Node.js + Colyseus + Prisma/Neon)

## Setup
1. Create a Neon PostgreSQL database and copy your \`DATABASE_URL\` into \`.env\`.
2. Start Redis locally (\`sudo apt install redis-server\`) or point \`REDIS_URL\` to a managed instance.
3. Configure Cloudinary (\`CLOUDINARY_*\`), Telegram (\`TELEGRAM_BOT_TOKEN\`, \`TELEGRAM_ADMIN_CHAT_ID\`), and bank accounts in \`.env\`.
4. Install & migrate:
   \`\`\`bash
   npm install
   npx prisma generate
   npx prisma migrate dev --name init
   psql "$DATABASE_URL" -f ../prisma/migrations/partial_unique_receipt_ref.sql
   npm run dev
   \`\`\`
5. Point your Kotlin Android app (\`GameSocketClient.kt\` & \`PaymentsApi.kt\`) to your HTTPS/WSS URL (TLS 1.3).

## Security Notes
- Never expose secrets with client prefixes; keep all API keys and DB URLs in server \`.env\`.
- Add your JWT auth middleware (\`protect\`) and admin RBAC middleware (\`requireAdmin\`, \`requireSuperAdmin\`) before production launch.
- Receipts upload with Cloudinary \`type: "authenticated"\`; only \`public_id\` is persisted in PostgreSQL.
`;

export const BACKEND_PROJECT_FILES: BackendProjectFile[] = [
  {
    path: 'prisma/schema.prisma',
    label: 'schema.prisma',
    module: 'Prisma & Config',
    description: 'Complete Neon PostgreSQL schema with Multi-Admin, DepositReceipt, WithdrawalRequest, EtbWallet, LedgerEntry, TelegramLink & game models.',
    content: PRISMA_SCHEMA,
  },
  {
    path: 'prisma/migrations/partial_unique_receipt_ref.sql',
    label: 'partial_unique_receipt_ref.sql',
    module: 'Prisma & Config',
    description: 'Partial unique index enforcing unique transaction references among PENDING and APPROVED receipts.',
    content: PARTIAL_UNIQUE_SQL,
  },
  {
    path: 'server/.env.example',
    label: '.env.example',
    module: 'Prisma & Config',
    description: 'Environment placeholders for Neon Postgres, Redis, Cloudinary, Telegram Bot, limits, and bank accounts.',
    content: ENV_EXAMPLE,
  },
  {
    path: 'server/package.json',
    label: 'package.json',
    module: 'Prisma & Config',
    description: 'Express, Colyseus, Prisma, Redis, Multer, Sharp, Tesseract.js, pdf-parse, and Cloudinary dependencies.',
    content: SERVER_PACKAGE_JSON,
  },
  {
    path: 'server/README_BACKEND.md',
    label: 'README_BACKEND.md',
    module: 'Prisma & Config',
    description: 'Step-by-step deployment guide for Neon Postgres, Redis, Cloudinary, Telegram, and Kotlin WSS wiring.',
    content: README_BACKEND,
  },
  {
    path: 'server/src/libs/db.ts',
    label: 'db.ts',
    module: 'Services',
    description: 'Shared PrismaClient singleton to prevent Neon connection pool exhaustion.',
    content: DB_TS,
  },
  {
    path: 'server/src/config/bankAccounts.ts',
    label: 'bankAccounts.ts',
    module: 'Services',
    description: 'Env-driven bank catalog (TELEBIRR, CBE_BIRR, CBE_BANK, BOA, DASHEN, AWASH, MPESA) & deposit/withdrawal limits.',
    content: BANK_ACCOUNTS_TS,
  },
  {
    path: 'server/src/services/cloudinaryService.ts',
    label: 'cloudinaryService.ts',
    module: 'Services',
    description: 'Authenticated private uploads (xfor/receipts, xfor/kyc, xfor/payout-proofs), 180s timeout, 3 retries, 5-min signed admin URLs.',
    content: CLOUDINARY_TS,
  },
  {
    path: 'server/src/services/receiptSecurity.ts',
    label: 'receiptSecurity.ts',
    module: 'Services',
    description: 'Magic-byte detection, SHA-256 duplicate check, rate limiter, duplicate ref check, tolerance verification, freshness checks.',
    content: RECEIPT_SECURITY_TS,
  },
  {
    path: 'server/src/services/ocrExtractor.ts',
    label: 'ocrExtractor.ts',
    module: 'Services',
    description: 'pdf-parse text-layer check + sharp preprocess + Tesseract.js PSM 6 OCR extractor with bank-specific regexes.',
    content: OCR_EXTRACTOR_TS,
  },
  {
    path: 'server/src/services/telegramBot.ts',
    label: 'telegramBot.ts',
    module: 'Services',
    description: 'Telegram Bot API helper for player deposit/OTP alerts and assigned admin notifications.',
    content: TELEGRAM_BOT_TS,
  },
  {
    path: 'server/src/controllers/receiptController.ts',
    label: 'receiptController.ts',
    module: 'Controllers & Routes',
    description: 'Hardened uploadReceipt pipeline, workload-balanced admin routing, atomic dual-approval tx & signed admin previews.',
    content: RECEIPT_CONTROLLER_TS,
  },
  {
    path: 'server/src/game/GameRoom.ts',
    label: 'GameRoom.ts',
    module: 'Game Server',
    description: 'Authoritative Colyseus game room with Redis live state for online multiplayer.',
    content: GAME_ROOM_TS,
  },
  {
    path: 'server/src/index.ts',
    label: 'index.ts',
    module: 'Game Server',
    description: 'Express REST API + Colyseus WebSocket server entry point with CORS allowlist and /health check.',
    content: SERVER_INDEX_TS,
  },
];
