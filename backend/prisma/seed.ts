import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { disconnectPrisma, getPrisma } from '../utils/prisma.ts';
import { syncDatabaseDiffToPrisma, takeSnapshot } from '../utils/prismaSync.ts';
import { buildDefaultDatabase } from '../utils/store.ts';
import type { ServerDatabase } from '../utils/types.ts';

async function main() {
  const prisma = getPrisma();
  const defaults = buildDefaultDatabase();

  const existingAccounts = await prisma.account.count();
  const existingJurisdictions = await prisma.jurisdictionConfig.count();

  // Optional one-time import from legacy local JSON store if Neon Account table is empty
  const legacyFile = path.resolve(process.cwd(), 'data', 'tetragon.db.json');
  let target: ServerDatabase = { ...defaults };
  let importedFromLegacy = false;

  if (existingAccounts === 0 && fs.existsSync(legacyFile)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(legacyFile, 'utf8')) as Partial<ServerDatabase>;
      target = {
        ...defaults,
        ...parsed,
        platformFeePercent: defaults.platformFeePercent,
        jurisdictions:
          Array.isArray(parsed.jurisdictions) && parsed.jurisdictions.length > 0
            ? parsed.jurisdictions
            : defaults.jurisdictions,
        amlRules:
          Array.isArray(parsed.amlRules) && parsed.amlRules.length > 0
            ? parsed.amlRules
            : defaults.amlRules,
        tournamentTiers:
          Array.isArray(parsed.tournamentTiers) && parsed.tournamentTiers.length > 0
            ? parsed.tournamentTiers
            : defaults.tournamentTiers,
        clans:
          Array.isArray(parsed.clans) && parsed.clans.length > 0 ? parsed.clans : defaults.clans,
        paymentConfig: { ...defaults.paymentConfig, ...(parsed.paymentConfig ?? {}) },
        flags: { ...defaults.flags, ...(parsed.flags ?? {}) },
        season: parsed.season ?? defaults.season,
      };
      importedFromLegacy = true;
    } catch (err) {
      console.warn('[seed] could not parse legacy json, seeding defaults only:', err instanceof Error ? err.message : err);
    }
  }

  // Build an empty snapshot so every row in `target` is upserted idempotently into Neon Postgres
  const emptySnap = takeSnapshot({
    ...defaults,
    superAdminClaimed: !target.superAdminClaimed,
    platformFeeBalanceEtb: -1,
    platformFeePercent: -1,
    paymentConfig: { ...defaults.paymentConfig, minDepositEtb: -1 },
    season: { ...defaults.season, id: '__none__' },
    flags: {
      FEATURE_POWERUPS: !target.flags.FEATURE_POWERUPS,
      FEATURE_CLANS: !target.flags.FEATURE_CLANS,
      FEATURE_COSMETICS: !target.flags.FEATURE_COSMETICS,
      FEATURE_REAL_MONEY: !target.flags.FEATURE_REAL_MONEY,
      FEATURE_SUDDEN_DEATH: !target.flags.FEATURE_SUDDEN_DEATH,
      FEATURE_ANTI_CHEAT: !target.flags.FEATURE_ANTI_CHEAT,
    },
    accounts: [],
    receipts: [],
    withdrawals: [],
    ledger: [],
    telegramNotifications: [],
    matches: [],
    clans: [],
    auditEvents: [],
    matchEscrows: [],
    jurisdictions: [],
    geoAttestations: [],
    antiCheatFlags: [],
    abandonmentFlags: [],
    warningFlags: [],
    amlRules: [],
    sarReports: [],
    tournamentTiers: [],
    tournaments: [],
    regulatoryExports: [],
    gauntletRuns: [],
    uploadAttempts: [],
  });

  if (existingAccounts === 0 || existingJurisdictions === 0 || importedFromLegacy) {
    await syncDatabaseDiffToPrisma(emptySnap, target);
  } else {
    // Ensure default configs/rules/jurisdictions/flags exist without overwriting live accounts
    const liveDefaults: ServerDatabase = {
      ...defaults,
      accounts: [],
      receipts: [],
      withdrawals: [],
      ledger: [],
      telegramNotifications: [],
      matches: [],
      auditEvents: [],
      matchEscrows: [],
      geoAttestations: [],
      antiCheatFlags: [],
      abandonmentFlags: [],
      warningFlags: [],
      sarReports: [],
      tournaments: [],
      regulatoryExports: [],
      gauntletRuns: [],
      uploadAttempts: [],
    };
    await syncDatabaseDiffToPrisma(emptySnap, liveDefaults);
  }

  const finalAccounts = await prisma.account.count();
  const finalJurisdictions = await prisma.jurisdictionConfig.count();
  const finalAmlRules = await prisma.amlRule.count();
  const finalTiers = await prisma.tournamentTier.count();
  const finalClans = await prisma.clan.count();

  console.log(
    `[seed] Neon Postgres ready — importedLegacy=${importedFromLegacy} accounts=${finalAccounts} jurisdictions=${finalJurisdictions} amlRules=${finalAmlRules} tiers=${finalTiers} clans=${finalClans}`
  );
  await disconnectPrisma();
}

main().catch(async (err) => {
  console.error('[seed] failed:', err);
  await disconnectPrisma();
  process.exit(1);
});
