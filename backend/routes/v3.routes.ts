import crypto from 'crypto';
import type { Express, NextFunction, Request, Response } from 'express';
import { TERRITORY_MILESTONES } from '../shared/domain/catalog.ts';
import { DAILY_GAUNTLET, getDateSeed, WEEKLY_GAUNTLET } from '../shared/game/gauntlets.ts';
import {
  buildServerRegulatoryExport,
  createRateLimiter,
  detectServerGeo,
  evaluateServerRealMoneyEligibility,
  extractClientIp,
  findJurisdiction,
  hashIpAddress,
  matchCountryFromCoords,
  matchCountryFromTimezone,
  runServerAntiCheatScan,
  verifyServerMatchReplay,
} from '../utils/compliance.ts';
import { getRealtimeStats, pushToAccount, pushToAdmins } from '../socket/socket.ts';
import { checkNeonPostgresHealth } from '../utils/neonAdapter.ts';
import { getEnvIntegrationStatus } from '../utils/services.ts';
import {
  appendAudit,
  appendLedger,
  getDb,
  issueRefreshToken,
  issueSessionToken,
  sanitizeAccount,
  verifySessionToken,
  withTransaction,
} from '../utils/store.ts';
import type { ServerAccount, ServerGeoAttestation, ServerJurisdictionConfig, ServerRegulatoryExport } from '../utils/types.ts';

interface AuthedRequest extends Request {
  account?: ServerAccount;
}

interface MountDeps {
  requireAuth: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireAdmin: (req: AuthedRequest, res: Response, next: NextFunction) => void;
  requireSuperAdmin: (req: AuthedRequest, res: Response, next: NextFunction) => void;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

const geoRateLimit = createRateLimiter({ windowMs: 60_000, max: 20, keyPrefix: 'geo' });
const mutationRateLimit = createRateLimiter({ windowMs: 60_000, max: 60, keyPrefix: 'mut' });

export function mountV3Routes(app: Express, { requireAuth, requireAdmin, requireSuperAdmin }: MountDeps): void {
  // =========================================================================
  // Observability Metrics (Increment X.2 — Prometheus text format)
  // =========================================================================
  app.get('/api/metrics', (_req, res) => {
    const db = getDb();
    const rt = getRealtimeStats();
    const enabledJurisdictions = db.jurisdictions.filter((j) => j.realMoneyEnabled && j.legalSignOff).length;
    const pendingEscrows = db.matchEscrows.filter((e) => e.status === 'PENDING_ADMIN_APPROVAL').length;
    const draftSars = db.sarReports.filter((s) => s.status === 'DRAFT').length;
    const openAcFlags = db.antiCheatFlags.filter((f) => f.status === 'REVIEW').length;
    const lines = [
      '# HELP tetragon_ws_clients Connected WebSocket clients',
      '# TYPE tetragon_ws_clients gauge',
      `tetragon_ws_clients ${rt.connectedClients}`,
      '# HELP tetragon_active_matches Active live matches',
      '# TYPE tetragon_active_matches gauge',
      `tetragon_active_matches ${rt.activeMatches}`,
      '# HELP tetragon_open_rooms Open waiting rooms',
      '# TYPE tetragon_open_rooms gauge',
      `tetragon_open_rooms ${rt.openRooms}`,
      '# HELP tetragon_accounts_total Registered accounts',
      '# TYPE tetragon_accounts_total gauge',
      `tetragon_accounts_total ${db.accounts.length}`,
      '# HELP tetragon_matches_total Recorded completed matches',
      '# TYPE tetragon_matches_total counter',
      `tetragon_matches_total ${db.matches.length}`,
      '# HELP tetragon_enabled_jurisdictions Jurisdictions enabled for real money by Super Admin',
      '# TYPE tetragon_enabled_jurisdictions gauge',
      `tetragon_enabled_jurisdictions ${enabledJurisdictions}`,
      '# HELP tetragon_pending_escrows Match escrows awaiting admin approval',
      '# TYPE tetragon_pending_escrows gauge',
      `tetragon_pending_escrows ${pendingEscrows}`,
      '# HELP tetragon_sar_drafts Open AML SAR draft reports',
      '# TYPE tetragon_sar_drafts gauge',
      `tetragon_sar_drafts ${draftSars}`,
      '# HELP tetragon_anticheat_review_flags Anti-cheat flags awaiting review',
      '# TYPE tetragon_anticheat_review_flags gauge',
      `tetragon_anticheat_review_flags ${openAcFlags}`,
      '# HELP tetragon_audit_events_total Signed audit log events',
      '# TYPE tetragon_audit_events_total counter',
      `tetragon_audit_events_total ${db.auditEvents.length}`,
    ];
    res.setHeader('Content-Type', 'text/plain; version=0.0.4; charset=utf-8');
    res.send(lines.join('\n') + '\n');
  });

  // =========================================================================
  // Increment 2.1: Refresh Token Rotation with Reuse Detection
  // =========================================================================
  app.post('/api/auth/refresh', mutationRateLimit, async (req, res) => {
    const refreshToken = String(req.body?.refreshToken ?? '').trim();
    if (!refreshToken) {
      res.status(400).json({ error: 'Refresh token required.' });
      return;
    }
    const payload = verifySessionToken(refreshToken);
    if (!payload || payload.typ !== 'refresh') {
      res.status(401).json({ error: 'Invalid or expired refresh token.' });
      return;
    }
    const result = await withTransaction((db) => {
      const acc = db.accounts.find((a) => a.id === payload.sub && a.enabled);
      if (!acc) return { error: 'Account unavailable.' as const, code: 403 };
      if (typeof payload.ver === 'number' && payload.ver !== (acc.refreshTokenVersion ?? 0)) {
        appendAudit(db, 'AUTH_REFRESH_REUSED', { expectedVer: acc.refreshTokenVersion, receivedVer: payload.ver }, { accountId: acc.id });
        return { error: 'ERR_AUTH_REFRESH_REUSED: Refresh token was already rotated or revoked.' as const, code: 401 };
      }
      acc.refreshTokenVersion = (acc.refreshTokenVersion ?? 0) + 1;
      acc.lastSeenAt = new Date().toISOString();
      return {
        token: issueSessionToken(acc),
        refreshToken: issueRefreshToken(acc),
        account: sanitizeAccount(acc),
      };
    });
    if ('error' in result) {
      res.status(result.code ?? 401).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // =========================================================================
  // Increment 4.1: Geolocation Detection, Cross-Verification & Eligibility
  // =========================================================================
  app.get('/api/geo/detect', geoRateLimit, async (req, res) => {
    const detected = await detectServerGeo(req);
    const db = getDb();
    const jurisdiction = findJurisdiction(db, detected.countryCode, detected.regionCode);
    res.json({
      detected,
      jurisdiction,
      globalRealMoneyEnabled: Boolean(db.flags.FEATURE_REAL_MONEY),
      eligibleByCountry: Boolean(
        db.flags.FEATURE_REAL_MONEY && jurisdiction?.legalSignOff && jurisdiction?.realMoneyEnabled && !detected.vpnSuspected
      ),
    });
  });

  app.post('/api/geo/attest', requireAuth, geoRateLimit, async (req: AuthedRequest, res) => {
    const detected = await detectServerGeo(req);
    const lat = req.body?.lat !== undefined ? Number(req.body.lat) : NaN;
    const lng = req.body?.lng !== undefined ? Number(req.body.lng) : NaN;
    const timezone = typeof req.body?.timezone === 'string' ? req.body.timezone.trim().slice(0, 64) : null;
    const locale = typeof req.body?.locale === 'string' ? req.body.locale.trim().slice(0, 32) : null;
    const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim().slice(0, 80) : null;
    const declaredCountry = typeof req.body?.countryCode === 'string' ? req.body.countryCode.trim().toUpperCase().slice(0, 2) : null;
    const declaredRegion = typeof req.body?.regionCode === 'string' ? req.body.regionCode.trim().toUpperCase().slice(0, 8) : null;

    const gpsCountryCode = Number.isFinite(lat) && Number.isFinite(lng) ? matchCountryFromCoords(lat, lng) : null;
    const timezoneCountryCode = matchCountryFromTimezone(timezone);

    // Resolve authoritative country: server IP header/API takes precedence over GPS, which takes precedence over dev fallback
    let resolvedCountry = detected.countryCode;
    let resolvedRegion = detected.regionCode || 'ALL';
    let source: ServerGeoAttestation['source'] =
      detected.source === 'HEADER' ? 'HEADER' : detected.source === 'IPGEO_API' ? 'IPGEO_API' : 'SELF_DECLARED_DEV';

    if (!resolvedCountry) {
      if (gpsCountryCode) {
        resolvedCountry = gpsCountryCode;
        source = 'GPS_CROSS_CHECK';
      } else if (detected.isPrivateIp && declaredCountry && /^[A-Z]{2}$/.test(declaredCountry)) {
        // Only allowed on local/private development IPs without edge geo headers
        resolvedCountry = declaredCountry;
        resolvedRegion = declaredRegion || 'ALL';
        source = 'SELF_DECLARED_DEV';
      } else if (timezoneCountryCode) {
        resolvedCountry = timezoneCountryCode;
        source = 'SELF_DECLARED_DEV';
      }
    }

    if (!resolvedCountry) {
      res.status(400).json({
        error: 'Could not determine your country. Enable location permission (GPS) or verify from a public network.',
      });
      return;
    }

    // Cross-match signals to catch spoofing / VPN country mismatch
    let matchStatus: ServerGeoAttestation['matchStatus'] = 'VERIFIED';
    let mismatchReason: string | null = null;
    let vpnSuspected = detected.vpnSuspected;

    if (detected.countryCode && gpsCountryCode && detected.countryCode !== gpsCountryCode) {
      matchStatus = 'MISMATCH';
      vpnSuspected = true;
      mismatchReason = `IP country (${detected.countryCode}) conflicts with device GPS (${gpsCountryCode}).`;
    } else if (detected.countryCode && timezoneCountryCode && detected.countryCode !== timezoneCountryCode) {
      // Soft mismatch check for cross-border VPN usage
      if (declaredCountry && declaredCountry !== detected.countryCode) {
        matchStatus = 'MISMATCH';
        vpnSuspected = true;
        mismatchReason = `Declared country (${declaredCountry}) conflicts with server IP (${detected.countryCode}) & timezone (${timezoneCountryCode}).`;
      }
    } else if (gpsCountryCode && declaredCountry && gpsCountryCode !== declaredCountry) {
      matchStatus = 'MISMATCH';
      mismatchReason = `Selected country (${declaredCountry}) conflicts with GPS coordinates (${gpsCountryCode}).`;
    }

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000); // 30 days per PDF §4.1
    const ipHash = detected.ipHash || hashIpAddress(extractClientIp(req));

    const result = await withTransaction((db) => {
      const acc = db.accounts.find((a) => a.id === req.account!.id)!;
      const att: ServerGeoAttestation = {
        id: `geo_${crypto.randomBytes(5).toString('hex')}`,
        accountId: acc.id,
        displayName: acc.displayName,
        countryCode: resolvedCountry!,
        regionCode: resolvedRegion,
        gpsCountryCode,
        timezone,
        timezoneCountryCode,
        locale,
        ipHash,
        deviceId: deviceId || acc.deviceId,
        source,
        matchStatus,
        mismatchReason,
        vpnSuspected,
        attestedAt: now.toISOString(),
        expiresAt: expiresAt.toISOString(),
      };
      db.geoAttestations.unshift(att);
      if (db.geoAttestations.length > 1000) db.geoAttestations.length = 1000;

      acc.countryCode = att.countryCode;
      acc.regionCode = att.regionCode;
      acc.geoVerifiedAt = att.attestedAt;
      acc.geoMatchStatus = att.matchStatus;
      acc.ipHash = ipHash;
      if (deviceId) acc.deviceId = deviceId;

      appendAudit(
        db,
        matchStatus === 'MISMATCH' ? 'GEO_ATTEST_MISMATCH' : 'GEO_ATTESTED',
        { countryCode: att.countryCode, regionCode: att.regionCode, source, matchStatus, vpnSuspected, gpsCountryCode, timezone },
        { accountId: acc.id }
      );

      const eligibility = evaluateServerRealMoneyEligibility(db, acc, 0);
      return { attestation: att, eligibility, account: sanitizeAccount(acc) };
    });

    pushToAccount(req.account!.id, 'account:updated', result.account);
    res.json(result);
  });

  app.get('/api/compliance/eligibility', requireAuth, (req: AuthedRequest, res) => {
    const db = getDb();
    const stakeEtb = Number(req.query.stakeEtb ?? 0);
    const eligibility = evaluateServerRealMoneyEligibility(
      db,
      req.account!,
      Number.isFinite(stakeEtb) && stakeEtb > 0 ? stakeEtb : 0
    );
    res.json(eligibility);
  });

  app.get('/api/compliance/jurisdictions', (_req, res) => {
    const db = getDb();
    res.json({
      globalRealMoneyEnabled: Boolean(db.flags.FEATURE_REAL_MONEY),
      jurisdictions: db.jurisdictions,
    });
  });

  // =========================================================================
  // Phase 2 & 3: Seasons, Territory Map & Daily/Weekly Gauntlets
  // =========================================================================
  app.get('/api/seasons/current', (_req, res) => {
    res.json({ season: getDb().season });
  });

  app.get('/api/territory/map', requireAuth, async (req: AuthedRequest, res) => {
    const result = await withTransaction((db) => {
      const acc = db.accounts.find((a) => a.id === req.account!.id)!;
      const newlyClaimed: Array<{ at: number; coins: number; cosmeticId?: string }> = [];

      for (const m of TERRITORY_MILESTONES) {
        if (acc.totalHomesClaimed >= m.at && !acc.claimedMilestones.includes(m.at)) {
          acc.claimedMilestones.push(m.at);
          acc.coinBalance += m.coins;
          appendLedger(db, {
            accountId: acc.id,
            currency: 'COINS',
            bucket: 'available',
            delta: m.coins,
            reason: 'TERRITORY_MILESTONE',
            externalId: `${db.season.id}:m${m.at}`,
            balanceAfter: acc.coinBalance,
            note: `Territory milestone: ${m.label} (${m.at} homes)`,
          });
          if (m.cosmeticId && !acc.ownedCosmetics.includes(m.cosmeticId)) {
            acc.ownedCosmetics.push(m.cosmeticId);
          }
          newlyClaimed.push({ at: m.at, coins: m.coins, cosmeticId: m.cosmeticId });
        }
      }

      const maxAt = TERRITORY_MILESTONES[TERRITORY_MILESTONES.length - 1]?.at ?? 200;
      return {
        season: db.season,
        homesClaimed: acc.totalHomesClaimed,
        premiumHomesClaimed: acc.premiumHomesClaimed,
        progressPercent: Math.min(100, Math.round((acc.totalHomesClaimed / maxAt) * 100)),
        milestones: TERRITORY_MILESTONES.map((m) => ({
          ...m,
          claimed: acc.claimedMilestones.includes(m.at),
        })),
        newlyClaimed,
        coinBalance: acc.coinBalance,
      };
    });
    res.json(result);
  });

  app.get('/api/gauntlets/active', (_req, res) => {
    const db = getDb();
    const dateKey = new Date().toISOString().slice(0, 10);
    const seed = getDateSeed(dateKey);
    const runs = db.gauntletRuns
      .filter((r) => r.dateKey === dateKey)
      .slice(0, 20);
    res.json({
      dateKey,
      dailySeed: seed,
      daily: DAILY_GAUNTLET,
      weekly: WEEKLY_GAUNTLET,
      leaderboard: runs.sort((a, b) => a.durationMs - b.durationMs),
    });
  });

  app.post('/api/gauntlets/:kind/submit', requireAuth, mutationRateLimit, async (req: AuthedRequest, res) => {
    const kind = String(req.params.kind).toUpperCase();
    if (kind !== 'DAILY' && kind !== 'WEEKLY') {
      res.status(400).json({ error: 'Gauntlet kind must be DAILY or WEEKLY.' });
      return;
    }
    const score = Math.max(0, Math.floor(Number(req.body?.score ?? 0)));
    const durationMs = Math.max(1000, Math.floor(Number(req.body?.durationMs ?? 30000)));
    const dateKey = new Date().toISOString().slice(0, 10);
    const rewardCoins = kind === 'DAILY' ? 50 : 200;

    const result = await withTransaction((db) => {
      const acc = db.accounts.find((a) => a.id === req.account!.id)!;
      const already = db.gauntletRuns.find(
        (r) => r.accountId === acc.id && r.kind === kind && r.dateKey === dateKey
      );
      if (already) {
        return { error: `You already completed today's ${kind} gauntlet.` as const };
      }
      const run = {
        id: `gnt_${crypto.randomBytes(4).toString('hex')}`,
        accountId: acc.id,
        displayName: acc.displayName,
        kind: kind as 'DAILY' | 'WEEKLY',
        dateKey,
        score,
        durationMs,
        completed: true,
        rewardCoins,
        completedAt: new Date().toISOString(),
      };
      db.gauntletRuns.unshift(run);
      acc.coinBalance += rewardCoins;
      appendLedger(db, {
        accountId: acc.id,
        currency: 'COINS',
        bucket: 'available',
        delta: rewardCoins,
        reason: 'GAUNTLET_REWARD',
        externalId: `${kind}:${dateKey}:${acc.id}`,
        balanceAfter: acc.coinBalance,
        note: `${kind} Gauntlet completed (${dateKey})`,
      });
      return { run, account: sanitizeAccount(acc) };
    });

    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    pushToAccount(req.account!.id, 'account:updated', result.account);
    res.json(result);
  });

  // =========================================================================
  // Increment 4.3: Real-Money Tournaments (Geo-Locked & Escrowed!)
  // =========================================================================
  app.get('/api/tournaments', (_req, res) => {
    const db = getDb();
    res.json({
      tiers: db.tournamentTiers,
      tournaments: db.tournaments.slice(0, 30),
    });
  });

  app.post('/api/tournaments/:tier/enter', requireAuth, mutationRateLimit, async (req: AuthedRequest, res) => {
    const tierId = String(req.params.tier).toUpperCase();
    const result = await withTransaction((db) => {
      const tier = db.tournamentTiers.find((t) => t.id === tierId && t.isActive);
      if (!tier) return { error: 'Tournament tier not found.', code: 404 };
      const acc = db.accounts.find((a) => a.id === req.account!.id && a.enabled);
      if (!acc) return { error: 'Account unavailable.', code: 403 };

      // Strict Super Admin Geo & Legal Eligibility Gate
      const elig = evaluateServerRealMoneyEligibility(db, acc, tier.entryFeeEtb);
      if (!elig.eligible) {
        return { error: elig.reasons[0] || 'Not eligible for real-money tournaments.', code: 403 };
      }
      if (acc.availableEtb < tier.entryFeeEtb) {
        return { error: `Insufficient ETB. Entry is ${tier.entryFeeEtb.toLocaleString()} ETB.`, code: 400 };
      }

      let t = db.tournaments.find(
        (x) => x.tierId === tier.id && x.status === 'OPEN' && x.entries.length < tier.maxPlayers
      );
      if (!t) {
        t = {
          id: `trn_${tier.id.toLowerCase()}_${crypto.randomBytes(4).toString('hex')}`,
          tierId: tier.id,
          tierName: tier.name,
          entryFeeEtb: tier.entryFeeEtb,
          rakePercent: tier.rakePercent,
          status: 'OPEN',
          prizePoolEtb: 0,
          rakeEtb: 0,
          entries: [],
          createdAt: new Date().toISOString(),
          endedAt: null,
          reviewedBy: null,
        };
        db.tournaments.unshift(t);
      }

      if (t.entries.some((e) => e.accountId === acc.id && e.status === 'PAID')) {
        return { error: 'You are already entered in this open tournament.', code: 409 };
      }

      const txnId = `tesc_${t.id}_${acc.id}`;
      acc.availableEtb = round2(acc.availableEtb - tier.entryFeeEtb);
      acc.lockedEtb = round2(acc.lockedEtb + tier.entryFeeEtb);

      appendLedger(db, {
        accountId: acc.id,
        currency: 'ETB',
        bucket: 'available',
        delta: -tier.entryFeeEtb,
        reason: 'TOURNAMENT_ENTRY_LOCK',
        externalId: `${txnId}:lock`,
        balanceAfter: acc.availableEtb,
        note: `Entry fee locked for ${tier.name}`,
      });
      appendLedger(db, {
        accountId: acc.id,
        currency: 'ETB',
        bucket: 'locked',
        delta: tier.entryFeeEtb,
        reason: 'TOURNAMENT_ENTRY_LOCK',
        externalId: `${txnId}:hold`,
        balanceAfter: acc.availableEtb,
        note: `Escrow hold for ${t.id}`,
      });

      t.entries.push({
        accountId: acc.id,
        displayName: acc.displayName,
        escrowTxnId: txnId,
        totalHomes: 0,
        prizeEtb: 0,
        status: 'PAID',
        enteredAt: new Date().toISOString(),
      });

      const activeTotal = t.entries.filter((e) => e.status === 'PAID').length * t.entryFeeEtb;
      t.rakeEtb = round2(activeTotal * t.rakePercent);
      t.prizePoolEtb = round2(activeTotal - t.rakeEtb);

      appendAudit(
        db,
        'TOURNAMENT_ENTRY_PAID',
        { tournamentId: t.id, tierId: tier.id, entryFeeEtb: tier.entryFeeEtb, prizePoolEtb: t.prizePoolEtb },
        { accountId: acc.id }
      );
      return { tournament: t, account: sanitizeAccount(acc) };
    });

    if ('error' in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }
    pushToAccount(req.account!.id, 'account:updated', result.account);
    pushToAdmins('admin:escrow_updated', { tournamentId: result.tournament.id });
    res.json(result);
  });

  // =========================================================================
  // Increment 2.10 & 3.6: Clan Leave + Weekly Rollover
  // =========================================================================
  app.post('/api/clans/:id/leave', requireAuth, async (req: AuthedRequest, res) => {
    const clanId = req.params.id;
    const result = await withTransaction((db) => {
      const acc = db.accounts.find((a) => a.id === req.account!.id)!;
      const clan = db.clans.find((c) => c.id === clanId);
      if (!clan) return { error: 'Clan not found.', code: 404 };
      const idx = clan.members.findIndex((m) => m.accountId === acc.id);
      if (idx === -1) return { error: 'You are not a member of this clan.', code: 400 };
      if (clan.ownerId === acc.id && clan.members.length > 1) {
        return { error: 'Transfer ownership or disband before leaving a clan with other members.', code: 400 };
      }
      clan.members.splice(idx, 1);
      acc.activeClanId = null;
      return { ok: true, account: sanitizeAccount(acc) };
    });
    if ('error' in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/admin/clans/rollover', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const result = await withTransaction((db) => {
      const sorted = [...db.clans].sort((a, b) => b.weeklyHomes - a.weeklyHomes);
      const rewarded: Array<{ clanId: string; name: string; bonusCoins: number }> = [];
      for (const clan of sorted.slice(0, 3)) {
        if (clan.members.length === 0) continue;
        const poolBonus = Math.max(25, Math.round(clan.coinPool * 0.1));
        const perMember = Math.max(10, Math.floor(poolBonus / clan.members.length));
        for (const m of clan.members) {
          const acc = db.accounts.find((a) => a.id === m.accountId);
          if (acc) {
            acc.coinBalance += perMember;
            appendLedger(db, {
              accountId: acc.id,
              currency: 'COINS',
              bucket: 'available',
              delta: perMember,
              reason: 'CLAN_REWARD',
              externalId: `${clan.weekKey}:${clan.id}:${acc.id}`,
              balanceAfter: acc.coinBalance,
              note: `Top-3 clan weekly reward (${clan.name})`,
            });
          }
        }
        rewarded.push({ clanId: clan.id, name: clan.name, bonusCoins: perMember * clan.members.length });
      }
      for (const c of db.clans) c.weeklyHomes = 0;
      appendAudit(db, 'CLAN_WEEKLY_ROLLOVER', { rewarded, by: req.account!.email });
      return { rewarded };
    });
    res.json(result);
  });

  // =========================================================================
  // SUPER ADMIN: Geo & Jurisdiction Real-Money Controls (Increment 4.1 & 4.7)
  // =========================================================================
  app.get('/api/admin/jurisdictions', requireAdmin, (_req, res) => {
    const db = getDb();
    res.json({
      globalRealMoneyEnabled: Boolean(db.flags.FEATURE_REAL_MONEY),
      jurisdictions: db.jurisdictions,
    });
  });

  app.post('/api/admin/jurisdictions', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const countryCode = String(req.body?.countryCode ?? '').trim().toUpperCase();
    const regionCode = String(req.body?.regionCode ?? 'ALL').trim().toUpperCase() || 'ALL';
    const label = String(req.body?.label ?? '').trim();
    if (!/^[A-Z]{2}$/.test(countryCode) || label.length < 2) {
      res.status(400).json({ error: 'Valid 2-letter ISO country code and label are required.' });
      return;
    }
    const maxEntryEtb = Math.max(0, Math.floor(Number(req.body?.maxEntryEtb ?? 2500)));
    const requiresKyc = req.body?.requiresKyc !== false;
    const retentionYears = Math.max(1, Math.min(15, Math.floor(Number(req.body?.retentionYears ?? 7))));
    const legalSignOff = Boolean(req.body?.legalSignOff);
    const legalDocRef = typeof req.body?.legalDocRef === 'string' && req.body.legalDocRef.trim() ? req.body.legalDocRef.trim() : null;
    const realMoneyEnabled = legalSignOff && Boolean(req.body?.realMoneyEnabled);

    const saved = await withTransaction((db) => {
      if (db.jurisdictions.some((j) => j.countryCode === countryCode && j.regionCode === regionCode)) {
        return { error: 'Jurisdiction already exists.' as const };
      }
      const row: ServerJurisdictionConfig = {
        countryCode,
        regionCode,
        label,
        legalSignOff,
        legalDocRef,
        realMoneyEnabled,
        maxEntryEtb,
        requiresKyc,
        retentionYears,
        updatedBy: req.account!.email,
        updatedAt: new Date().toISOString(),
      };
      db.jurisdictions.push(row);
      appendAudit(db, 'JURISDICTION_CREATED', { ...row }, { accountId: req.account!.id });
      return { row };
    });

    if ('error' in saved) {
      res.status(409).json({ error: saved.error });
      return;
    }
    res.status(201).json({ jurisdiction: saved.row });
  });

  app.patch('/api/admin/jurisdictions/:code/:region', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const code = String(req.params.code).toUpperCase();
    const region = String(req.params.region).toUpperCase();

    const result = await withTransaction((db) => {
      const j = db.jurisdictions.find((x) => x.countryCode === code && x.regionCode === region);
      if (!j) return { error: 'Jurisdiction not found.' as const, code: 404 };

      if (req.body?.legalSignOff !== undefined) j.legalSignOff = Boolean(req.body.legalSignOff);
      if (req.body?.legalDocRef !== undefined) j.legalDocRef = String(req.body.legalDocRef || '').trim() || null;
      if (req.body?.maxEntryEtb !== undefined) j.maxEntryEtb = Math.max(0, Math.floor(Number(req.body.maxEntryEtb)));
      if (req.body?.requiresKyc !== undefined) j.requiresKyc = Boolean(req.body.requiresKyc);
      if (req.body?.retentionYears !== undefined) j.retentionYears = Math.max(1, Math.min(15, Math.floor(Number(req.body.retentionYears))));
      if (req.body?.realMoneyEnabled !== undefined) {
        const want = Boolean(req.body.realMoneyEnabled);
        if (want && !j.legalSignOff) {
          return {
            error: `Cannot activate real money for ${j.label} without Legal Sign-Off checked first.` as const,
            code: 400,
          };
        }
        j.realMoneyEnabled = want;
      }
      if (!j.legalSignOff) j.realMoneyEnabled = false;
      j.updatedBy = req.account!.email;
      j.updatedAt = new Date().toISOString();

      appendAudit(
        db,
        'JURISDICTION_UPDATED',
        { countryCode: j.countryCode, regionCode: j.regionCode, legalSignOff: j.legalSignOff, realMoneyEnabled: j.realMoneyEnabled, maxEntryEtb: j.maxEntryEtb, by: req.account!.email },
        { accountId: req.account!.id }
      );
      return { jurisdiction: j };
    });

    if ('error' in result) {
      res.status(result.code ?? 400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.delete('/api/admin/jurisdictions/:code/:region', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const code = String(req.params.code).toUpperCase();
    const region = String(req.params.region).toUpperCase();
    await withTransaction((db) => {
      db.jurisdictions = db.jurisdictions.filter((x) => !(x.countryCode === code && x.regionCode === region));
      appendAudit(db, 'JURISDICTION_DELETED', { countryCode: code, regionCode: region, by: req.account!.email });
    });
    res.json({ ok: true });
  });

  app.get('/api/admin/geo-attestations', requireAdmin, (_req, res) => {
    res.json({ attestations: getDb().geoAttestations.slice(0, 150) });
  });

  app.post('/api/admin/compliance/emergency-rollback', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const reason = String(req.body?.reason ?? 'Super Admin emergency kill-switch').trim();
    const result = await withTransaction((db) => {
      db.flags.FEATURE_REAL_MONEY = false;
      let disabledCount = 0;
      for (const j of db.jurisdictions) {
        if (j.realMoneyEnabled) {
          j.realMoneyEnabled = false;
          j.updatedBy = req.account!.email;
          j.updatedAt = new Date().toISOString();
          disabledCount += 1;
        }
      }
      appendAudit(db, 'EMERGENCY_REAL_MONEY_ROLLBACK', { reason, disabledCount, by: req.account!.email });
      return { globalRealMoneyEnabled: false, disabledCount };
    });
    res.json(result);
  });

  // =========================================================================
  // Admin: Anti-Cheat / Anti-Collusion (Increments 3.8 & 3.9)
  // =========================================================================
  app.get('/api/admin/anticheat/flags', requireAdmin, (_req, res) => {
    const db = getDb();
    res.json({
      flags: db.antiCheatFlags.slice(0, 150),
      abandonmentFlags: db.abandonmentFlags.slice(0, 100),
      warningFlags: db.warningFlags.slice(0, 100),
    });
  });

  app.post('/api/admin/anticheat/compute', requireAdmin, async (req: AuthedRequest, res) => {
    const newFlags = await withTransaction((db) => {
      const created = runServerAntiCheatScan(db);
      appendAudit(db, 'ANTICHEAT_SCAN_COMPLETED', { newFlagsCount: created.length, by: req.account!.email });
      return created;
    });
    res.json({ newFlagsCount: newFlags.length, flags: getDb().antiCheatFlags.slice(0, 150) });
  });

  app.post('/api/admin/anticheat/flags/:id/review', requireAdmin, async (req: AuthedRequest, res) => {
    const decision = String(req.body?.decision ?? '').toUpperCase();
    const note = String(req.body?.note ?? '').trim().slice(0, 300);
    if (decision !== 'CONFIRMED' && decision !== 'CLEARED') {
      res.status(400).json({ error: 'Decision must be CONFIRMED or CLEARED.' });
      return;
    }
    const result = await withTransaction((db) => {
      const flag = db.antiCheatFlags.find((f) => f.id === req.params.id);
      if (!flag) return { error: 'Flag not found.' as const };
      flag.status = decision;
      flag.reviewedBy = req.account!.email;
      flag.reviewNote = note || null;
      flag.reviewedAt = new Date().toISOString();
      appendAudit(db, 'ANTICHEAT_FLAG_REVIEWED', { flagId: flag.id, decision, note }, { accountId: flag.accountId });
      return { flag };
    });
    if ('error' in result) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // =========================================================================
  // Admin: AML Rules & SAR Queue (Increment 4.5)
  // =========================================================================
  app.get('/api/admin/aml/rules', requireAdmin, (_req, res) => {
    res.json({ rules: getDb().amlRules });
  });

  app.patch('/api/admin/aml/rules/:id', requireSuperAdmin, async (req: AuthedRequest, res) => {
    const result = await withTransaction((db) => {
      const rule = db.amlRules.find((r) => r.id === req.params.id);
      if (!rule) return { error: 'AML rule not found.' as const };
      if (req.body?.isActive !== undefined) rule.isActive = Boolean(req.body.isActive);
      if (req.body?.thresholdValue !== undefined && Number.isFinite(Number(req.body.thresholdValue))) {
        rule.thresholdValue = Math.max(1, Number(req.body.thresholdValue));
      }
      appendAudit(db, 'AML_RULE_UPDATED', { ruleId: rule.id, isActive: rule.isActive, thresholdValue: rule.thresholdValue, by: req.account!.email });
      return { rule };
    });
    if ('error' in result) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/admin/aml/sars', requireAdmin, (_req, res) => {
    res.json({ sars: getDb().sarReports.slice(0, 150) });
  });

  app.post('/api/admin/aml/sars/:id/submit', requireAdmin, async (req: AuthedRequest, res) => {
    const result = await withTransaction((db) => {
      const sar = db.sarReports.find((s) => s.id === req.params.id);
      if (!sar) return { error: 'SAR report not found.' as const };
      sar.status = 'SUBMITTED';
      sar.filedAt = new Date().toISOString();
      appendAudit(db, 'AML_SAR_SUBMITTED', { sarId: sar.id, ruleName: sar.ruleName, by: req.account!.email }, { accountId: sar.accountId });
      return { sar };
    });
    if ('error' in result) {
      res.status(404).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  // =========================================================================
  // Admin: Tournaments & Live Escrow Reconciliation (Increments 4.2 & 4.3)
  // =========================================================================
  app.get('/api/admin/tournaments', requireAdmin, (_req, res) => {
    const db = getDb();
    res.json({ tiers: db.tournamentTiers, tournaments: db.tournaments.slice(0, 50) });
  });

  app.post('/api/admin/tournaments/:id/settle', requireAdmin, async (req: AuthedRequest, res) => {
    const result = await withTransaction((db) => {
      const t = db.tournaments.find((x) => x.id === req.params.id);
      if (!t || (t.status !== 'OPEN' && t.status !== 'IN_PROGRESS')) {
        return { error: 'Tournament cannot be settled in its current state.' as const };
      }
      const paid = t.entries.filter((e) => e.status === 'PAID');
      if (paid.length < 2) return { error: 'Need at least 2 paid entrants to settle.' as const };

      // Release locked stakes for all entrants
      for (const e of paid) {
        const acc = db.accounts.find((a) => a.id === e.accountId);
        if (acc) {
          acc.lockedEtb = Math.max(0, round2(acc.lockedEtb - t.entryFeeEtb));
          appendLedger(db, {
            accountId: acc.id,
            currency: 'ETB',
            bucket: 'locked',
            delta: -t.entryFeeEtb,
            reason: 'TOURNAMENT_SETTLE_UNLOCK',
            externalId: `${t.id}:${acc.id}:unlock`,
            balanceAfter: acc.availableEtb,
            note: `Tournament ${t.id} settled`,
          });
        }
      }

      const firstWinnerId = String(req.body?.firstWinnerAccountId ?? paid[0].accountId);
      const secondWinnerId = String(req.body?.secondWinnerAccountId ?? (paid.find((e) => e.accountId !== firstWinnerId)?.accountId ?? paid[0].accountId));
      const firstPrize = round2(t.prizePoolEtb * 0.7);
      const secondPrize = round2(t.prizePoolEtb - firstPrize);

      const payPrize = (accId: string, amt: number, rankLabel: string) => {
        const acc = db.accounts.find((a) => a.id === accId);
        const entry = paid.find((e) => e.accountId === accId);
        if (acc && amt > 0) {
          acc.availableEtb = round2(acc.availableEtb + amt);
          appendLedger(db, {
            accountId: acc.id,
            currency: 'ETB',
            bucket: 'available',
            delta: amt,
            reason: 'TOURNAMENT_PRIZE_PAYOUT',
            externalId: `${t.id}:${rankLabel}:${acc.id}`,
            balanceAfter: acc.availableEtb,
            note: `${rankLabel} prize in ${t.tierName}`,
          });
          if (entry) {
            entry.prizeEtb = round2(entry.prizeEtb + amt);
            entry.status = 'WINNER';
          }
          pushToAccount(acc.id, 'account:updated', sanitizeAccount(acc));
        }
      };

      payPrize(firstWinnerId, firstPrize, '1st');
      payPrize(secondWinnerId, secondPrize, '2nd');
      db.platformFeeBalanceEtb = round2(db.platformFeeBalanceEtb + t.rakeEtb);
      t.status = 'COMPLETED';
      t.endedAt = new Date().toISOString();
      t.reviewedBy = req.account!.email;

      appendAudit(db, 'TOURNAMENT_SETTLED', { tournamentId: t.id, prizePoolEtb: t.prizePoolEtb, rakeEtb: t.rakeEtb, firstWinnerId, secondWinnerId, by: req.account!.email });
      return { tournament: t };
    });

    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.post('/api/admin/tournaments/:id/cancel', requireAdmin, async (req: AuthedRequest, res) => {
    const result = await withTransaction((db) => {
      const t = db.tournaments.find((x) => x.id === req.params.id);
      if (!t || t.status === 'COMPLETED' || t.status === 'CANCELLED') {
        return { error: 'Tournament cannot be cancelled.' as const };
      }
      for (const e of t.entries) {
        if (e.status !== 'PAID') continue;
        const acc = db.accounts.find((a) => a.id === e.accountId);
        if (acc) {
          acc.lockedEtb = Math.max(0, round2(acc.lockedEtb - t.entryFeeEtb));
          acc.availableEtb = round2(acc.availableEtb + t.entryFeeEtb);
          appendLedger(db, {
            accountId: acc.id,
            currency: 'ETB',
            bucket: 'locked',
            delta: -t.entryFeeEtb,
            reason: 'TOURNAMENT_REFUND',
            externalId: `${t.id}:${acc.id}:unlock`,
            balanceAfter: acc.availableEtb,
            note: `Tournament ${t.id} cancelled`,
          });
          appendLedger(db, {
            accountId: acc.id,
            currency: 'ETB',
            bucket: 'available',
            delta: t.entryFeeEtb,
            reason: 'TOURNAMENT_REFUND',
            externalId: `${t.id}:${acc.id}:refund`,
            balanceAfter: acc.availableEtb,
            note: `Full refund for cancelled ${t.tierName}`,
          });
          pushToAccount(acc.id, 'account:updated', sanitizeAccount(acc));
        }
        e.status = 'REFUNDED';
      }
      t.status = 'CANCELLED';
      t.prizePoolEtb = 0;
      t.rakeEtb = 0;
      t.endedAt = new Date().toISOString();
      t.reviewedBy = req.account!.email;
      appendAudit(db, 'TOURNAMENT_CANCELLED', { tournamentId: t.id, by: req.account!.email });
      return { tournament: t };
    });

    if ('error' in result) {
      res.status(400).json({ error: result.error });
      return;
    }
    res.json(result);
  });

  app.get('/api/admin/escrows/reconcile', requireAdmin, (_req, res) => {
    const db = getDb();
    const playerLockedSum = round2(db.accounts.reduce((s, a) => s + (a.lockedEtb || 0), 0));
    const matchEscrowActive = round2(
      db.matchEscrows
        .filter((e) => e.status === 'OPEN' || e.status === 'IN_PLAY' || e.status === 'PENDING_ADMIN_APPROVAL')
        .reduce((s, e) => s + e.totalEscrowedEtb, 0)
    );
    const tournamentActive = round2(
      db.tournaments
        .filter((t) => t.status === 'OPEN' || t.status === 'IN_PROGRESS')
        .reduce((s, t) => s + t.entries.filter((e) => e.status === 'PAID').length * t.entryFeeEtb, 0)
    );
    const pendingWithdrawalsLocked = round2(
      db.withdrawals
        .filter((w) => w.status === 'PENDING' || w.status === 'APPROVED')
        .reduce((s, w) => s + w.amountEtb, 0)
    );
    const expectedLocked = round2(matchEscrowActive + tournamentActive + pendingWithdrawalsLocked);
    const drift = round2(playerLockedSum - expectedLocked);
    res.json({
      ok: Math.abs(drift) < 0.01,
      playerLockedSumEtb: playerLockedSum,
      matchEscrowActiveEtb: matchEscrowActive,
      tournamentActiveEtb: tournamentActive,
      pendingWithdrawalsLockedEtb: pendingWithdrawalsLocked,
      expectedLockedEtb: expectedLocked,
      driftEtb: drift,
      platformFeeBalanceEtb: db.platformFeeBalanceEtb,
      checkedAt: new Date().toISOString(),
    });
  });

  // =========================================================================
  // Admin: Regulatory Reporting, Dispute Replay & System Health (4.6 & X.2)
  // =========================================================================
  app.get('/api/admin/reports', requireAdmin, (_req, res) => {
    const reports = getDb().regulatoryExports.map(({ content: _c, ...meta }) => meta);
    res.json({ reports });
  });

  app.post('/api/admin/reports/generate', requireAdmin, async (req: AuthedRequest, res) => {
    const rawType = String(req.body?.type ?? 'TRANSACTIONS').toUpperCase();
    const valid: Array<ServerRegulatoryExport['type']> = [
      'TRANSACTIONS',
      'MATCHES',
      'KYC_SUMMARY',
      'SAR_SUMMARY',
      'GEO_COMPLIANCE',
    ];
    if (!valid.includes(rawType as ServerRegulatoryExport['type'])) {
      res.status(400).json({ error: 'Invalid report type.' });
      return;
    }
    const jurisdiction = String(req.body?.jurisdiction ?? 'ALL').trim().toUpperCase().slice(0, 16) || 'ALL';
    const report = await withTransaction((db) => {
      const exp = buildServerRegulatoryExport(db, rawType as ServerRegulatoryExport['type'], jurisdiction, req.account!.email);
      db.regulatoryExports.unshift(exp);
      if (db.regulatoryExports.length > 50) db.regulatoryExports.length = 50;
      appendAudit(db, 'REGULATORY_EXPORT_GENERATED', { exportId: exp.id, type: exp.type, jurisdiction, rowCount: exp.rowCount, by: req.account!.email });
      return exp;
    });
    res.json({ report });
  });

  app.get('/api/admin/reports/:id/download', requireAdmin, (req, res) => {
    const exp = getDb().regulatoryExports.find((r) => r.id === req.params.id);
    if (!exp) {
      res.status(404).json({ error: 'Report not found.' });
      return;
    }
    res.setHeader('Content-Type', exp.format === 'CSV' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${exp.type.toLowerCase()}-${exp.jurisdiction}.${exp.format.toLowerCase()}"`);
    res.send(exp.content);
  });

  app.post('/api/admin/matches/:matchId/replay', requireAdmin, (req, res) => {
    const match = getDb().matches.find((m) => m.matchId === req.params.matchId);
    if (!match) {
      res.status(404).json({ error: 'Match record not found.' });
      return;
    }
    res.json(verifyServerMatchReplay(match));
  });

  app.get('/api/admin/system/health', requireAdmin, async (_req, res) => {
    const db = getDb();
    const neon = await checkNeonPostgresHealth(false);
    const realtimeStats = getRealtimeStats();
    res.json({
      uptimeSec: Math.round(process.uptime()),
      neonPostgres: neon,
      redisConfigured: getEnvIntegrationStatus().redisConfigured,
      ipGeoApiConfigured: (process.env.IPGEO_API_KEY ?? '').trim().replace(/^['"]|['"]$/g, '').length >= 16,
      realtime: realtimeStats,
      counts: {
        accounts: db.accounts.length,
        matches: db.matches.length,
        auditEvents: db.auditEvents.length,
        geoAttestations: db.geoAttestations.length,
        sarReports: db.sarReports.length,
        antiCheatFlags: db.antiCheatFlags.length,
      },
    });
  });
}
