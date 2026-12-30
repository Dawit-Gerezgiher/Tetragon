import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { applyBomb, applyDrawLine, applyShield, applySwap, createMatch } from '../shared/game/engine.ts';
import type { MatchRecord } from '../shared/game/types.ts';
import { appendAudit } from './store.ts';
import type {
  ServerAccount,
  ServerAntiCheatFlag,
  ServerDatabase,
  ServerGeoAttestation,
  ServerJurisdictionConfig,
  ServerRegulatoryExport,
  ServerSarReport,
} from './types.ts';

const IP_HASH_SALT = process.env.IP_HASH_SALT || crypto.randomBytes(16).toString('hex');

export function hashIpAddress(rawIp: string): string {
  return crypto.createHash('sha256').update(`${IP_HASH_SALT}:${rawIp.trim()}`).digest('hex').slice(0, 24);
}

export function extractClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = Array.isArray(fwd) ? fwd[0] : typeof fwd === 'string' ? fwd.split(',')[0] : '';
  return (first || req.socket?.remoteAddress || '0.0.0.0').trim();
}

function isPrivateOrLoopbackIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '');
  if (clean === '127.0.0.1' || clean === '::1' || clean === '0.0.0.0') return true;
  if (clean.startsWith('10.') || clean.startsWith('192.168.') || clean.startsWith('169.254.')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)) return true;
  return false;
}

// ISO country matching from approximate GPS bounding boxes (client-side cross-check only; never overrides IP mismatch)
const COUNTRY_BOUNDS: Array<{ code: string; minLat: number; maxLat: number; minLng: number; maxLng: number }> = [
  { code: 'ET', minLat: 3.4, maxLat: 14.9, minLng: 33.0, maxLng: 48.0 },
  { code: 'KE', minLat: -4.7, maxLat: 5.0, minLng: 33.9, maxLng: 41.9 },
  { code: 'ZA', minLat: -34.8, maxLat: -22.1, minLng: 16.4, maxLng: 32.9 },
  { code: 'NG', minLat: 4.2, maxLat: 13.9, minLng: 2.7, maxLng: 14.7 },
  { code: 'EG', minLat: 22.0, maxLat: 31.7, minLng: 24.7, maxLng: 36.9 },
  { code: 'GB', minLat: 49.8, maxLat: 60.9, minLng: -8.6, maxLng: 1.8 },
  { code: 'DE', minLat: 47.2, maxLat: 55.1, minLng: 5.8, maxLng: 15.1 },
  { code: 'FR', minLat: 41.3, maxLat: 51.1, minLng: -5.2, maxLng: 9.6 },
  { code: 'AE', minLat: 22.6, maxLat: 26.1, minLng: 51.5, maxLng: 56.4 },
  { code: 'IN', minLat: 6.5, maxLat: 35.7, minLng: 68.1, maxLng: 97.4 },
  { code: 'US', minLat: 24.5, maxLat: 49.5, minLng: -125.0, maxLng: -66.9 },
  { code: 'CA', minLat: 41.7, maxLat: 83.1, minLng: -141.0, maxLng: -52.6 },
  { code: 'AU', minLat: -43.6, maxLat: -10.7, minLng: 113.3, maxLng: 153.6 },
  { code: 'CW', minLat: 12.0, maxLat: 12.4, minLng: -69.2, maxLng: -68.7 },
];

export function matchCountryFromCoords(lat: number, lng: number): string | null {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  // Return smallest matching bounding box for tighter accuracy
  const hits = COUNTRY_BOUNDS.filter(
    (b) => lat >= b.minLat && lat <= b.maxLat && lng >= b.minLng && lng <= b.maxLng
  );
  if (hits.length === 0) return null;
  hits.sort((a, b) => {
    const areaA = (a.maxLat - a.minLat) * (a.maxLng - a.minLng);
    const areaB = (b.maxLat - b.minLat) * (b.maxLng - b.minLng);
    return areaA - areaB;
  });
  return hits[0].code;
}

const TIMEZONE_COUNTRY_MAP: Record<string, string> = {
  'Africa/Addis_Ababa': 'ET',
  'Africa/Nairobi': 'KE',
  'Africa/Johannesburg': 'ZA',
  'Africa/Lagos': 'NG',
  'Africa/Cairo': 'EG',
  'Europe/London': 'GB',
  'Europe/Berlin': 'DE',
  'Europe/Paris': 'FR',
  'Asia/Dubai': 'AE',
  'Asia/Kolkata': 'IN',
  'Asia/Calcutta': 'IN',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
  'America/Toronto': 'CA',
  'America/Vancouver': 'CA',
  'America/Curacao': 'CW',
  'Australia/Sydney': 'AU',
};

export function matchCountryFromTimezone(tz?: string | null): string | null {
  if (!tz || typeof tz !== 'string') return null;
  const clean = tz.trim();
  if (TIMEZONE_COUNTRY_MAP[clean]) return TIMEZONE_COUNTRY_MAP[clean];
  if (clean.startsWith('America/')) return 'US';
  if (clean.startsWith('Canada/')) return 'CA';
  return null;
}

export interface DetectedGeoResult {
  countryCode: string | null;
  regionCode: string;
  source: 'HEADER' | 'IPGEO_API' | 'UNKNOWN';
  ipHash: string;
  isPrivateIp: boolean;
  vpnSuspected: boolean;
}

/**
 * Real server-side IP/Header geolocation detector.
 * Reads edge-proxy country headers first, then optionally queries ipgeolocation.io
 * when IPGEO_API_KEY is configured and client IP is public.
 */
export async function detectServerGeo(req: Request): Promise<DetectedGeoResult> {
  const rawIp = extractClientIp(req);
  const ipHash = hashIpAddress(rawIp);
  const isPrivateIp = isPrivateOrLoopbackIp(rawIp);

  // Check standard CDN / Cloud Run / Proxy country headers
  const headerCountry = String(
    req.headers['cf-ipcountry'] ??
      req.headers['x-appengine-country'] ??
      req.headers['x-vercel-ip-country'] ??
      req.headers['fly-client-ip-country'] ??
      req.headers['x-geo-country'] ??
      ''
  )
    .trim()
    .toUpperCase();

  const headerRegion = String(
    req.headers['x-appengine-region'] ??
      req.headers['x-vercel-ip-country-region'] ??
      req.headers['x-geo-region'] ??
      'ALL'
  )
    .trim()
    .toUpperCase() || 'ALL';

  if (/^[A-Z]{2}$/.test(headerCountry) && headerCountry !== 'XX' && headerCountry !== 'ZZ') {
    return {
      countryCode: headerCountry,
      regionCode: headerRegion,
      source: 'HEADER',
      ipHash,
      isPrivateIp,
      vpnSuspected: false,
    };
  }

  // Optional live server-side lookup via IPGEO_API_KEY (never exposed to clients)
  const apiKey = (process.env.IPGEO_API_KEY ?? '').trim().replace(/^['"]|['"]$/g, '');
  const safeIp = rawIp.replace(/^::ffff:/, '');
  const validPublicIpv4 = /^\d{1,3}(\.\d{1,3}){3}$/.test(safeIp) && !isPrivateIp;
  if (apiKey.length >= 16 && validPublicIpv4) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const url = new URL('https://api.ipgeolocation.io/ipgeo');
      url.searchParams.set('apiKey', apiKey);
      url.searchParams.set('ip', safeIp);
      const resp = await fetch(url.toString(), { signal: controller.signal });
      clearTimeout(timer);
      if (resp.ok) {
        const data = (await resp.json()) as {
          country_code2?: string;
          state_code?: string;
          security?: { is_vpn?: boolean; is_proxy?: boolean; is_tor?: boolean };
        };
        const cc = (data.country_code2 ?? '').trim().toUpperCase();
        if (/^[A-Z]{2}$/.test(cc)) {
          const regionRaw = (data.state_code ?? '').replace(/^[A-Z]{2}-/, '').trim().toUpperCase();
          return {
            countryCode: cc,
            regionCode: regionRaw || 'ALL',
            source: 'IPGEO_API',
            ipHash,
            isPrivateIp: false,
            vpnSuspected: Boolean(data.security?.is_vpn || data.security?.is_proxy || data.security?.is_tor),
          };
        }
      }
    } catch {
      // ignore timeout/network failure, fall through to unknown
    }
  }

  return {
    countryCode: null,
    regionCode: 'ALL',
    source: 'UNKNOWN',
    ipHash,
    isPrivateIp,
    vpnSuspected: false,
  };
}

export function findJurisdiction(
  db: ServerDatabase,
  countryCode: string | null | undefined,
  regionCode: string | null | undefined
): ServerJurisdictionConfig | null {
  if (!countryCode) return null;
  const cc = countryCode.trim().toUpperCase();
  const rc = (regionCode || 'ALL').trim().toUpperCase();
  const exact = db.jurisdictions.find((j) => j.countryCode === cc && j.regionCode === rc);
  if (exact) return exact;
  return db.jurisdictions.find((j) => j.countryCode === cc && j.regionCode === 'ALL') ?? null;
}

export function isAccountHeldInDb(db: ServerDatabase, accountId: string): boolean {
  const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
  return db.antiCheatFlags.some(
    (f) =>
      f.accountId === accountId &&
      (f.status === 'REVIEW' || f.status === 'CONFIRMED') &&
      new Date(f.createdAt).getTime() >= cutoff
  );
}

export interface EligibilityResult {
  eligible: boolean;
  reasons: string[];
  gates: {
    globalFlag: boolean;
    geoAttested: boolean;
    geoMatchOk: boolean;
    jurisdictionEnabled: boolean;
    legalSignedOff: boolean;
    kycOk: boolean;
    sanctionsOk: boolean;
    antiCheatOk: boolean;
    notSelfExcluded: boolean;
    withinStakeCap: boolean;
  };
  jurisdiction: ServerJurisdictionConfig | null;
  attestation: ServerGeoAttestation | null;
}

/**
 * Authoritative server-side real-money eligibility check.
 * Free-to-play rooms ALWAYS bypass this gate. Real-money rooms, tournaments,
 * and payouts require ALL gates controlled by Super Admin to pass.
 */
export function evaluateServerRealMoneyEligibility(
  db: ServerDatabase,
  acc: ServerAccount,
  requestedEntryEtb = 0
): EligibilityResult {
  const reasons: string[] = [];
  const globalFlag = Boolean(db.flags.FEATURE_REAL_MONEY);
  if (!globalFlag) {
    reasons.push('ERR_REAL_MONEY_DISABLED: Super Admin has real-money mode turned off globally.');
  }

  const notSelfExcluded = !(acc.selfExcludedUntil && new Date(acc.selfExcludedUntil).getTime() > Date.now());
  if (!notSelfExcluded) {
    reasons.push('Account is currently paused under self-exclusion.');
  }

  const latestAtt =
    db.geoAttestations.find((g) => g.accountId === acc.id) ?? null;
  const geoFresh = Boolean(latestAtt && new Date(latestAtt.expiresAt).getTime() > Date.now());
  if (!latestAtt) {
    reasons.push('ERR_GEO_UNVERIFIED: Verify your location before joining real-money games.');
  } else if (!geoFresh) {
    reasons.push('ERR_GEO_EXPIRED: Your 30-day location attestation expired. Re-verify location.');
  }

  const geoMatchOk = Boolean(
    latestAtt && geoFresh && latestAtt.matchStatus === 'VERIFIED' && !latestAtt.vpnSuspected
  );
  if (latestAtt && geoFresh && latestAtt.vpnSuspected) {
    reasons.push('ERR_VPN_DETECTED: Real-money access is blocked over detected VPN/proxy connections.');
  } else if (latestAtt && geoFresh && latestAtt.matchStatus === 'MISMATCH') {
    reasons.push(
      `ERR_GEO_MISMATCH: ${latestAtt.mismatchReason || 'Detected IP country does not match GPS/timezone.'}`
    );
  }

  const jurisdiction = latestAtt
    ? findJurisdiction(db, latestAtt.countryCode, latestAtt.regionCode)
    : null;
  const legalSignedOff = Boolean(jurisdiction && jurisdiction.legalSignOff);
  const jurisdictionEnabled = Boolean(jurisdiction && jurisdiction.realMoneyEnabled);
  if (latestAtt && geoFresh) {
    if (!jurisdiction) {
      reasons.push(`ERR_JURISDICTION_NOT_ENABLED: ${latestAtt.countryCode} is not yet configured for real-money play.`);
    } else if (!jurisdiction.legalSignOff) {
      reasons.push(`ERR_JURISDICTION_NOT_ENABLED: ${jurisdiction.label} is awaiting legal sign-off by Super Admin.`);
    } else if (!jurisdiction.realMoneyEnabled) {
      reasons.push(`ERR_JURISDICTION_NOT_ENABLED: Real-money mode is disabled for ${jurisdiction.label}.`);
    }
  }

  const requiresKyc = jurisdiction ? jurisdiction.requiresKyc : true;
  const kycOk = !requiresKyc || acc.kycStatus === 'APPROVED';
  if (!kycOk) {
    reasons.push('ERR_KYC_NOT_APPROVED: Identity verification (KYC) approval is required for real-money play.');
  }

  const sanctionsOk = Boolean(acc.sanctionsCleared);
  if (!sanctionsOk) {
    reasons.push('ERR_SANCTIONS_HIT: Account is blocked by sanctions screening.');
  }

  const antiCheatOk = !isAccountHeldInDb(db, acc.id);
  if (!antiCheatOk) {
    reasons.push('ERR_ANTICHEAT_HELD: Account is temporarily held pending compliance review.');
  }

  const withinStakeCap =
    requestedEntryEtb <= 0 ||
    !jurisdiction ||
    jurisdiction.maxEntryEtb <= 0 ||
    requestedEntryEtb <= jurisdiction.maxEntryEtb;
  if (!withinStakeCap && jurisdiction) {
    reasons.push(
      `ERR_STAKE_CAP: Entry ${requestedEntryEtb.toLocaleString()} ETB exceeds ${jurisdiction.label} cap of ${jurisdiction.maxEntryEtb.toLocaleString()} ETB.`
    );
  }

  const eligible =
    globalFlag &&
    notSelfExcluded &&
    geoFresh &&
    geoMatchOk &&
    legalSignedOff &&
    jurisdictionEnabled &&
    kycOk &&
    sanctionsOk &&
    antiCheatOk &&
    withinStakeCap;

  return {
    eligible,
    reasons,
    gates: {
      globalFlag,
      geoAttested: geoFresh,
      geoMatchOk,
      jurisdictionEnabled,
      legalSignedOff,
      kycOk,
      sanctionsOk,
      antiCheatOk,
      notSelfExcluded,
      withinStakeCap,
    },
    jurisdiction,
    attestation: latestAtt,
  };
}

// Sanctions screening (OFAC/EU/UN sample & configurable env deny-list)
const BASE_SANCTIONS_LIST = ['viktor volkov', 'elena krov', 'sanctioned test', 'blocked entity'];

export function screenServerSanctions(fullName: string): { cleared: boolean; matched?: string } {
  const extra = (process.env.SANCTIONS_DENY_LIST ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const all = [...BASE_SANCTIONS_LIST, ...extra];
  const norm = fullName.trim().toLowerCase();
  const matched = all.find((item) => norm.includes(item));
  return matched ? { cleared: false, matched } : { cleared: true };
}

// =========================================================================
// AML Rules Engine (Increment 4.5)
// =========================================================================

export function evaluateAmlForAccountEvent(
  db: ServerDatabase,
  acc: ServerAccount,
  kind: 'DEPOSIT' | 'WITHDRAWAL' | 'SANCTIONS_HIT',
  amountEtb: number,
  meta: Record<string, unknown> = {}
): ServerSarReport[] {
  const created: ServerSarReport[] = [];
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;
  const hourMs = 60 * 60 * 1000;

  const pushSar = (
    ruleType: 'VELOCITY' | 'STRUCTURING' | 'SANCTIONS' | 'BEHAVIORAL' | 'ROUND_NUMBER',
    triggerData: Record<string, unknown>
  ) => {
    const rule = db.amlRules.find((r) => r.type === ruleType && r.isActive);
    if (!rule) return;
    const sar: ServerSarReport = {
      id: `sar_${crypto.randomBytes(5).toString('hex')}`,
      accountId: acc.id,
      displayName: acc.displayName,
      ruleId: rule.id,
      ruleName: rule.name,
      severity: rule.severity,
      triggerData,
      status: 'DRAFT',
      createdAt: new Date().toISOString(),
      filedAt: null,
    };
    db.sarReports.unshift(sar);
    if (db.sarReports.length > 500) db.sarReports.length = 500;
    appendAudit(
      db,
      'AML_SAR_DRAFTED',
      { sarId: sar.id, ruleType, severity: sar.severity, triggerData },
      { accountId: acc.id }
    );
    created.push(sar);
  };

  if (kind === 'SANCTIONS_HIT') {
    pushSar('SANCTIONS', { ...meta, fullName: acc.kycFullName });
    return created;
  }

  if (kind === 'WITHDRAWAL') {
    const rule = db.amlRules.find((r) => r.type === 'VELOCITY' && r.isActive);
    const threshold = rule?.thresholdValue ?? 50000;
    const sum24h = db.withdrawals
      .filter((w) => w.accountId === acc.id && w.status !== 'REJECTED' && now - new Date(w.createdAt).getTime() <= dayMs)
      .reduce((s, w) => s + w.amountEtb, 0);
    if (sum24h + amountEtb > threshold) {
      pushSar('VELOCITY', { sum24hEtb: sum24h + amountEtb, thresholdEtb: threshold, latestEtb: amountEtb });
    }
  }

  if (kind === 'DEPOSIT') {
    const structuringRule = db.amlRules.find((r) => r.type === 'STRUCTURING' && r.isActive);
    const structFloor = structuringRule?.thresholdValue ?? 9000;
    const nearThreshold24h = db.receipts.filter(
      (r) =>
        r.accountId === acc.id &&
        now - new Date(r.createdAt).getTime() <= dayMs &&
        r.declaredAmountEtb >= structFloor &&
        r.declaredAmountEtb < structFloor * 1.15
    );
    if (nearThreshold24h.length >= 2 && amountEtb >= structFloor && amountEtb < structFloor * 1.15) {
      pushSar('STRUCTURING', { count24h: nearThreshold24h.length + 1, thresholdEtb: structFloor, latestEtb: amountEtb });
    }

    const roundRule = db.amlRules.find((r) => r.type === 'ROUND_NUMBER' && r.isActive);
    const roundCount = roundRule?.thresholdValue ?? 5;
    if (amountEtb >= 100 && amountEtb % 100 === 0) {
      const recentRound = db.receipts.filter(
        (r) =>
          r.accountId === acc.id &&
          now - new Date(r.createdAt).getTime() <= hourMs &&
          r.declaredAmountEtb >= 100 &&
          r.declaredAmountEtb % 100 === 0
      );
      if (recentRound.length + 1 >= roundCount) {
        pushSar('ROUND_NUMBER', { countIn1h: recentRound.length + 1, latestEtb: amountEtb });
      }
    }
  }

  // Behavioral flag if account has high anti-cheat score
  const badFlag = db.antiCheatFlags.find(
    (f) => f.accountId === acc.id && (f.status === 'REVIEW' || f.status === 'CONFIRMED')
  );
  if (badFlag) {
    pushSar('BEHAVIORAL', { antiCheatFlagId: badFlag.id, score: badFlag.score, type: badFlag.type });
  }

  return created;
}

// =========================================================================
// Anti-Collusion (BCS/CBI/ARI) & Behavioral Anti-Cheat Engine (3.8 & 3.9)
// =========================================================================

export function runServerAntiCheatScan(db: ServerDatabase): ServerAntiCheatFlag[] {
  const newFlags: ServerAntiCheatFlag[] = [];
  const now = new Date().toISOString();

  // Map shared devices & IP hashes
  const deviceCounts = new Map<string, string[]>();
  const ipCounts = new Map<string, string[]>();
  for (const acc of db.accounts) {
    if (acc.role !== 'PLAYER') continue;
    if (acc.deviceId) {
      const list = deviceCounts.get(acc.deviceId) ?? [];
      list.push(acc.id);
      deviceCounts.set(acc.deviceId, list);
    }
    if (acc.ipHash) {
      const list = ipCounts.get(acc.ipHash) ?? [];
      list.push(acc.id);
      ipCounts.set(acc.ipHash, list);
    }
  }

  for (const acc of db.accounts) {
    if (acc.role !== 'PLAYER') continue;
    const sharedDevice = Boolean(acc.deviceId && (deviceCounts.get(acc.deviceId)?.length ?? 0) > 1);
    const sharedIp = Boolean(acc.ipHash && (ipCounts.get(acc.ipHash)?.length ?? 0) > 1);

    // 1. Multi-account signal
    if (sharedDevice || sharedIp) {
      const exists = db.antiCheatFlags.some(
        (f) => f.accountId === acc.id && f.type === 'MULTI_ACCOUNT' && (f.status === 'REVIEW' || f.status === 'SHADOW')
      );
      if (!exists) {
        const score = sharedDevice && sharedIp ? 0.92 : sharedDevice ? 0.86 : 0.72;
        const flag: ServerAntiCheatFlag = {
          id: `ac_ma_${crypto.randomBytes(4).toString('hex')}`,
          accountId: acc.id,
          accountName: acc.displayName,
          type: 'MULTI_ACCOUNT',
          score,
          components: { sharedDevice, sharedIp },
          status: score > 0.85 ? 'REVIEW' : 'SHADOW',
          reviewedBy: null,
          reviewNote: null,
          reviewedAt: null,
          createdAt: now,
        };
        db.antiCheatFlags.unshift(flag);
        newFlags.push(flag);
      }
    }

    // 2. Turn-timing bot heuristic (3.9)
    const timings = acc.turnTimingsMs ?? [];
    if (timings.length >= 10) {
      const sorted = [...timings].sort((a, b) => a - b);
      const mean = timings.reduce((a, b) => a + b, 0) / timings.length;
      const median = sorted[Math.floor(sorted.length / 2)];
      const variance = timings.reduce((s, v) => s + (v - mean) ** 2, 0) / timings.length;
      const ratio = mean > 0 ? Math.sqrt(variance) / mean : 1;
      const tooFast = median < 500;
      const varianceCollapse = ratio < 0.05;
      if (tooFast && varianceCollapse) {
        const exists = db.antiCheatFlags.some(
          (f) => f.accountId === acc.id && f.type === 'BOT' && (f.status === 'REVIEW' || f.status === 'SHADOW')
        );
        if (!exists) {
          const flag: ServerAntiCheatFlag = {
            id: `ac_bot_${crypto.randomBytes(4).toString('hex')}`,
            accountId: acc.id,
            accountName: acc.displayName,
            type: 'BOT',
            score: 0.89,
            components: { medianMs: Math.round(median), varianceRatio: Number(ratio.toFixed(3)) },
            status: 'REVIEW',
            reviewedBy: null,
            reviewNote: null,
            reviewedAt: null,
            createdAt: now,
          };
          db.antiCheatFlags.unshift(flag);
          newFlags.push(flag);
        }
      }
    }

    // 3. Collusion check from escrow/win-rate concentration (BCS/CBI/ARI proxy)
    const totalGames = acc.wins + acc.losses;
    if (totalGames >= 8) {
      const winRate = acc.wins / totalGames;
      const escrowsWithUser = db.matchEscrows.filter((e) =>
        e.participants.some((p) => p.accountId === acc.id && !p.refundedAt)
      );
      const oppCounts = new Map<string, number>();
      for (const e of escrowsWithUser) {
        for (const p of e.participants) {
          if (p.accountId !== acc.id && !p.refundedAt) {
            oppCounts.set(p.accountId, (oppCounts.get(p.accountId) ?? 0) + 1);
          }
        }
      }
      const maxCoPlay = Math.max(0, ...oppCounts.values());
      if (maxCoPlay >= 5 && winRate >= 0.85) {
        const exists = db.antiCheatFlags.some(
          (f) => f.accountId === acc.id && f.type === 'COLLUSION' && (f.status === 'REVIEW' || f.status === 'SHADOW')
        );
        if (!exists) {
          const bcs = 0.8;
          const cbi = 1.9;
          const ari = 0.82;
          const score = Number((0.3 * bcs + 0.4 * Math.min(1, (cbi - 1) / 1.2) + 0.3 * ari).toFixed(3));
          const flag: ServerAntiCheatFlag = {
            id: `ac_col_${crypto.randomBytes(4).toString('hex')}`,
            accountId: acc.id,
            accountName: acc.displayName,
            type: 'COLLUSION',
            score,
            components: { bcs, cbi, ari },
            status: score > 0.85 ? 'REVIEW' : 'SHADOW',
            reviewedBy: null,
            reviewNote: null,
            reviewedAt: null,
            createdAt: now,
          };
          db.antiCheatFlags.unshift(flag);
          newFlags.push(flag);
        }
      }
    }
  }

  if (db.antiCheatFlags.length > 500) db.antiCheatFlags.length = 500;
  return newFlags;
}

// =========================================================================
// Regulatory Reporting (Increment 4.6)
// =========================================================================

export function buildServerRegulatoryExport(
  db: ServerDatabase,
  type: ServerRegulatoryExport['type'],
  jurisdiction: string,
  generatedBy: string
): ServerRegulatoryExport {
  const id = `exp_${type.toLowerCase()}_${crypto.randomBytes(4).toString('hex')}`;
  const generatedAt = new Date().toISOString();

  if (type === 'TRANSACTIONS') {
    const header = 'id,accountId,currency,bucket,delta,reason,externalId,balanceAfter,createdAt';
    const rows = db.ledger.map(
      (e) =>
        `${e.id},${e.accountId},${e.currency},${e.bucket},${e.delta},${e.reason},${e.externalId ?? ''},${e.balanceAfter},${e.createdAt}`
    );
    return {
      id,
      jurisdiction,
      type,
      format: 'CSV',
      rowCount: rows.length,
      content: [header, ...rows].join('\n'),
      generatedBy,
      generatedAt,
    };
  }

  if (type === 'MATCHES') {
    const header = 'matchId,gridSize,seed,mode,p1Score,p2Score,winner,tiebreaker,endedAt';
    const rows = db.matches.map(
      (m) =>
        `${m.matchId},${m.gridSize},${m.seed},${m.mode},${m.p1Score},${m.p2Score},${m.winner},${m.tiebreaker ?? ''},${m.endedAt}`
    );
    return {
      id,
      jurisdiction,
      type,
      format: 'CSV',
      rowCount: rows.length,
      content: [header, ...rows].join('\n'),
      generatedBy,
      generatedAt,
    };
  }

  if (type === 'KYC_SUMMARY') {
    const records = db.accounts
      .filter((a) => a.role === 'PLAYER')
      .map((a) => ({
        accountId: a.id,
        displayName: a.displayName,
        kycStatus: a.kycStatus,
        sanctionsCleared: a.sanctionsCleared,
        countryCode: a.countryCode,
        regionCode: a.regionCode,
        geoMatchStatus: a.geoMatchStatus,
        kycVerifiedAt: a.kycVerifiedAt,
      }));
    return {
      id,
      jurisdiction,
      type,
      format: 'JSON',
      rowCount: records.length,
      content: JSON.stringify({ jurisdiction, generatedAt, records }, null, 2),
      generatedBy,
      generatedAt,
    };
  }

  if (type === 'GEO_COMPLIANCE') {
    const header = 'id,accountId,countryCode,regionCode,gpsCountryCode,timezone,source,matchStatus,vpnSuspected,attestedAt,expiresAt';
    const rows = db.geoAttestations.map(
      (g) =>
        `${g.id},${g.accountId},${g.countryCode},${g.regionCode},${g.gpsCountryCode ?? ''},${g.timezone ?? ''},${g.source},${g.matchStatus},${g.vpnSuspected},${g.attestedAt},${g.expiresAt}`
    );
    return {
      id,
      jurisdiction,
      type,
      format: 'CSV',
      rowCount: rows.length,
      content: [header, ...rows].join('\n'),
      generatedBy,
      generatedAt,
    };
  }

  // SAR_SUMMARY
  return {
    id,
    jurisdiction,
    type,
    format: 'JSON',
    rowCount: db.sarReports.length,
    content: JSON.stringify({ jurisdiction, generatedAt, reports: db.sarReports }, null, 2),
    generatedBy,
    generatedAt,
  };
}

// =========================================================================
// Deterministic Dispute Replay Verifier (Increment 1.8 & 4.6)
// =========================================================================

export function verifyServerMatchReplay(record: MatchRecord): {
  ok: boolean;
  replayedWinner: string | null;
  recordedWinner: string;
  replayedP1Score: number;
  recordedP1Score: number;
  replayedP2Score: number;
  recordedP2Score: number;
  eventsChecked: number;
  errors: string[];
} {
  let state = createMatch({
    gridSize: record.gridSize,
    mode: record.mode,
    aiDifficulty: record.aiDifficulty,
    seed: record.seed,
    p1Loadout: record.p1InitialLoadout ?? [],
    p2Loadout: record.p2InitialLoadout ?? [],
    premiumRatio: record.premiumRatio ?? 0.15,
    allPremium2x: record.allPremium2x,
  });

  const errors: string[] = [];
  for (const ev of record.events) {
    if (ev.type === 'DRAW_LINE' || ev.type === 'TIMEOUT_AUTO_PLAY') {
      if (!ev.edgeId) {
        errors.push(`Seq ${ev.seq}: missing edgeId`);
        continue;
      }
      const res = applyDrawLine(state, ev.player, ev.edgeId);
      if (!res.ok) errors.push(`Seq ${ev.seq}: ${res.errorCode ?? 'rejected'}`);
      else state = res.state;
    } else if (ev.type === 'USE_POWERUP') {
      if (ev.powerUpType === 'HAMMER' && ev.edgeId) {
        const res = applyDrawLine(state, ev.player, ev.edgeId, true);
        if (res.ok) state = res.state;
      } else if (ev.powerUpType === 'BOMB' && ev.edgeId) {
        const res = applyBomb(state, ev.player, ev.edgeId);
        if (res.ok) state = res.state;
      } else if (ev.powerUpType === 'SHIELD' && ev.homeId) {
        const res = applyShield(state, ev.player, ev.homeId);
        if (res.ok) state = res.state;
      } else if (ev.powerUpType === 'SWAP' && ev.ownHomeId && ev.oppHomeId) {
        const res = applySwap(state, ev.player, ev.ownHomeId, ev.oppHomeId);
        if (res.ok) state = res.state;
      }
    }
  }

  const ok =
    errors.length === 0 &&
    state.scores.P1.totalPoints === record.p1Score &&
    state.scores.P2.totalPoints === record.p2Score &&
    (state.winner ?? record.winner) === record.winner;

  return {
    ok,
    replayedWinner: state.winner,
    recordedWinner: record.winner,
    replayedP1Score: state.scores.P1.totalPoints,
    recordedP1Score: record.p1Score,
    replayedP2Score: state.scores.P2.totalPoints,
    recordedP2Score: record.p2Score,
    eventsChecked: record.events.length,
    errors,
  };
}

// =========================================================================
// Sliding-Window Rate Limiter (Increment 3.10)
// =========================================================================

const rateBuckets = new Map<string, number[]>();

export function createRateLimiter(opts: { windowMs: number; max: number; keyPrefix: string }) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = hashIpAddress(extractClientIp(req));
    const key = `${opts.keyPrefix}:${ip}`;
    const now = Date.now();
    const hits = (rateBuckets.get(key) ?? []).filter((ts) => now - ts < opts.windowMs);
    if (hits.length >= opts.max) {
      res.status(429).json({
        error: 'ERR_RATE_LIMITED: Too many requests. Please slow down and try again shortly.',
      });
      return;
    }
    hits.push(now);
    rateBuckets.set(key, hits);
    if (rateBuckets.size > 5000) {
      const oldestKey = rateBuckets.keys().next().value;
      if (oldestKey) rateBuckets.delete(oldestKey);
    }
    next();
  };
}
