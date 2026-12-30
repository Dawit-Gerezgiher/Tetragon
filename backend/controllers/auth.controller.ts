import crypto from 'crypto';
import type { Request, Response } from 'express';
import { extractClientIp, hashIpAddress } from '../utils/compliance.ts';
import { buildWalletSummary } from '../utils/helpers.ts';
import { getEnvIntegrationStatus } from '../utils/services.ts';
import {
  appendAudit,
  appendLedger,
  createAccountObject,
  getDb,
  hashPassword,
  issueRefreshToken,
  issueSessionToken,
  sanitizeAccount,
  verifyPassword,
  withTransaction,
} from '../utils/store.ts';
import { createGuestSession, deleteGuestSession } from '../utils/guestStore.ts';
import { getConfiguredOidcProviders } from '../utils/oidc.ts';
import type { AuthedRequest } from '../middleware/authMiddleware.ts';
import { Router } from 'express';
import { getBearerToken, requireAuth, requireAuthAllowGuest } from '../middleware/authMiddleware.ts';
import { verifySessionToken } from '../utils/store.ts';

export function registerAuthHandlers(router: Router): void {
router.get('/api/auth/status', (_req, res) => {
  const db = getDb();
  const hasSuperAdmin = db.accounts.some((a) => a.role === 'SUPER_ADMIN');
  const oidcProviders = getConfiguredOidcProviders();
  res.json({
    superAdminClaimed: db.superAdminClaimed && hasSuperAdmin,
    accountCount: db.accounts.length,
    oidcConfigured: oidcProviders.length > 0,
    oidcProviders: oidcProviders.map((p) => ({ id: p.id, displayName: p.displayName })),
    integrations: getEnvIntegrationStatus(),
  });
});

router.post('/api/auth/bootstrap-super-admin', async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const displayName = String(req.body?.displayName ?? '').trim();
  const password = String(req.body?.password ?? '');
  const phone = String(req.body?.phone ?? '').trim();

  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  if (!displayName || displayName.length < 2) {
    res.status(400).json({ error: 'Display name must be at least 2 characters.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters.' });
    return;
  }

  try {
    const created = await withTransaction((db) => {
      if (db.superAdminClaimed && db.accounts.some((a) => a.role === 'SUPER_ADMIN')) {
        return { error: 'Super Admin has already been claimed. Please sign in.' as const };
      }
      if (db.accounts.some((a) => a.email === email)) {
        return { error: 'An account with this email already exists.' as const };
      }
      const acc = createAccountObject({
        email,
        phone,
        displayName,
        passwordHash: hashPassword(password),
        role: 'SUPER_ADMIN',
      });
      acc.kycStatus = 'APPROVED';
      acc.kycVerifiedAt = new Date().toISOString();
      db.accounts.push(acc);
      db.superAdminClaimed = true;
      appendAudit(db, 'SUPER_ADMIN_CLAIMED', { email }, { accountId: acc.id });
      return { acc };
    });

    if ('error' in created) {
      res.status(409).json({ error: created.error });
      return;
    }

    const token = issueSessionToken(created.acc);
    res.status(201).json({ token, account: sanitizeAccount(created.acc) });
  } catch (err) {
    console.error('[auth] bootstrap failed:', err);
    res.status(500).json({ error: 'Could not complete Super Admin setup.' });
  }
});

router.post('/api/auth/register', async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const displayName = String(req.body?.displayName ?? '').trim();
  const password = String(req.body?.password ?? '');
  const phone = String(req.body?.phone ?? '').trim();

  if (!email || !email.includes('@')) {
    res.status(400).json({ error: 'Valid email address is required.' });
    return;
  }
  if (!displayName || displayName.length < 2) {
    res.status(400).json({ error: 'Display name must be at least 2 characters.' });
    return;
  }
  if (password.length < 8) {
    res.status(400).json({ error: 'Password must be at least 8 characters.' });
    return;
  }

  try {
    const result = await withTransaction((db) => {
      if (db.accounts.some((a) => a.email === email)) {
        return { error: 'An account with this email already exists.' as const };
      }
      const acc = createAccountObject({
        email,
        phone,
        displayName,
        passwordHash: hashPassword(password),
        role: 'PLAYER',
      });
      db.accounts.push(acc);
      appendAudit(db, 'ACCOUNT_REGISTERED', { email, role: 'PLAYER' }, { accountId: acc.id });
      return { acc };
    });

    if ('error' in result) {
      res.status(409).json({ error: result.error });
      return;
    }

    const token = issueSessionToken(result.acc);
    res.status(201).json({ token, account: sanitizeAccount(result.acc) });
  } catch (err) {
    console.error('[auth] register failed:', err);
    res.status(500).json({ error: 'Could not register account.' });
  }
});

router.post('/api/auth/guest', (req, res) => {
  const displayName = String(req.body?.displayName ?? '').trim().slice(0, 24);
  if (displayName.length < 2) {
    res.status(400).json({ error: 'Enter a nickname (at least 2 characters).' });
    return;
  }
  try {
    // Ephemeral guest session ONLY — never written to Neon PostgreSQL or Prisma!
    const guest = createGuestSession(displayName);
    const token = issueSessionToken(guest);
    res.status(201).json({
      token,
      isGuest: true,
      account: sanitizeAccount(guest),
    });
  } catch (err) {
    console.error('[auth] guest failed:', err);
    res.status(500).json({ error: 'Could not start guest session.' });
  }
});

router.post('/api/auth/login', async (req, res) => {
  const email = String(req.body?.email ?? '').trim().toLowerCase();
  const password = String(req.body?.password ?? '');

  if (!email || !password) {
    res.status(400).json({ error: 'Email and password are required.' });
    return;
  }

  const db = getDb();
  const acc = db.accounts.find((a) => a.email === email);
  if (!acc || !verifyPassword(password, acc.passwordHash)) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }
  if (!acc.enabled) {
    res.status(403).json({ error: 'This account has been disabled by an administrator.' });
    return;
  }

  const deviceId = typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim().slice(0, 80) : null;
  const ipHash = hashIpAddress(extractClientIp(req));
  await withTransaction(() => {
    acc.lastSeenAt = new Date().toISOString();
    if (deviceId) acc.deviceId = deviceId;
    acc.ipHash = ipHash;
  });

  const token = issueSessionToken(acc);
  const refreshToken = issueRefreshToken(acc);
  res.json({ token, refreshToken, account: sanitizeAccount(acc) });
});

router.post('/api/auth/logout', (req, res) => {
  const token = getBearerToken(req);
  if (token) {
    const verified = verifySessionToken(token);
    if (verified && (verified.role === 'GUEST' || verified.isGuest)) {
      deleteGuestSession(verified.sub);
    }
  }
  res.json({ ok: true });
});

router.get('/api/auth/me', requireAuthAllowGuest, (req: AuthedRequest, res) => {
  const db = getDb();
  const acc = req.account!;
  if (req.isGuest) {
    res.json({
      isGuest: true,
      account: sanitizeAccount(acc),
      wallet: null,
      flags: db.flags,
      integrations: getEnvIntegrationStatus(),
      coinLedger: [],
    });
    return;
  }
  res.json({
    isGuest: false,
    account: sanitizeAccount(acc),
    wallet: buildWalletSummary(db, acc),
    flags: db.flags,
    integrations: getEnvIntegrationStatus(),
    coinLedger: db.ledger.filter((e) => e.accountId === acc.id && e.currency === 'COINS').slice(0, 60),
  });
});

router.patch('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
  const displayName = req.body?.displayName !== undefined ? String(req.body.displayName).trim() : undefined;
  const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : undefined;
  await withTransaction(() => {
    if (displayName && displayName.length >= 2) req.account!.displayName = displayName;
    if (phone !== undefined) req.account!.phone = phone;
  });
  res.json({ account: sanitizeAccount(req.account!) });
});
}
