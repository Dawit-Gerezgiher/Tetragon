import crypto from 'crypto';
import type { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../middleware/authMiddleware.ts';
import { evaluateAmlForAccountEvent, screenServerSanctions } from '../utils/compliance.ts';
import { appendAudit, appendLedger, getDb, sanitizeAccount, withTransaction } from '../utils/store.ts';

export function registerSocialHandlers(router: Router): void {
router.get('/api/clans', (_req, res) => {
  res.json({ clans: getDb().clans });
});

router.post('/api/clans', requireAuth, async (req: AuthedRequest, res) => {
  const name = String(req.body?.name ?? '').trim();
  const tag = String(req.body?.tag ?? '').trim().toUpperCase();
  const description = String(req.body?.description ?? '').trim();
  if (name.length < 3 || tag.length < 2 || tag.length > 5) {
    res.status(400).json({ error: 'Clan name (>=3 chars) and tag (2-5 chars) are required.' });
    return;
  }
  const acc = req.account!;
  const result = await withTransaction((db) => {
    if (db.clans.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      return { error: 'Clan name already taken.' as const };
    }
    if (db.clans.some((c) => c.tag.toUpperCase() === tag)) {
      return { error: 'Clan tag already taken.' as const };
    }
    const clan = {
      id: `clan_${crypto.randomBytes(5).toString('hex')}`,
      name,
      tag,
      description,
      ownerId: acc.id,
      maxMembers: 50,
      members: [
        {
          accountId: acc.id,
          name: acc.displayName,
          role: 'OWNER' as const,
          homesContributed: 0,
          coinsDonated: 0,
          joinedAt: new Date().toISOString(),
        },
      ],
      weeklyHomes: 0,
      coinPool: 0,
      weekKey: db.clans[0]?.weekKey ?? '2026-W51',
      createdAt: new Date().toISOString(),
    };
    db.clans.unshift(clan);
    acc.activeClanId = clan.id;
    return { clan };
  });
  if ('error' in result) {
    res.status(409).json({ error: result.error });
    return;
  }
  res.status(201).json({ clan: result.clan, account: sanitizeAccount(acc) });
});

router.post('/api/clans/:id/join', requireAuth, async (req: AuthedRequest, res) => {
  const acc = req.account!;
  const result = await withTransaction((db) => {
    const clan = db.clans.find((c) => c.id === req.params.id);
    if (!clan) return { error: 'Clan not found.' as const, code: 404 };
    if (clan.members.length >= clan.maxMembers) return { error: 'Clan is full.' as const, code: 400 };
    if (!clan.members.some((m) => m.accountId === acc.id)) {
      clan.members.push({
        accountId: acc.id,
        name: acc.displayName,
        role: 'MEMBER',
        homesContributed: 0,
        coinsDonated: 0,
        joinedAt: new Date().toISOString(),
      });
    }
    acc.activeClanId = clan.id;
    return { clan };
  });
  if ('error' in result) {
    res.status(result.code ?? 400).json({ error: result.error });
    return;
  }
  res.json({ clan: result.clan, account: sanitizeAccount(acc) });
});

router.post('/api/clans/:id/donate', requireAuth, async (req: AuthedRequest, res) => {
  const amount = Math.floor(Number(req.body?.amount));
  if (!Number.isFinite(amount) || amount <= 0) {
    res.status(400).json({ error: 'Donation amount must be positive.' });
    return;
  }
  const acc = req.account!;
  const result = await withTransaction((db) => {
    const clan = db.clans.find((c) => c.id === req.params.id);
    if (!clan) return { error: 'Clan not found.' as const, code: 404 };
    if (acc.coinBalance < amount) return { error: 'Insufficient Line Coins.' as const, code: 400 };
    if (acc.dailyDonatedCoins + amount > 500) return { error: 'Daily clan donation cap is 500 Line Coins.' as const, code: 400 };
    acc.coinBalance -= amount;
    acc.dailyDonatedCoins += amount;
    clan.coinPool += amount;
    const member = clan.members.find((m) => m.accountId === acc.id);
    if (member) member.coinsDonated += amount;
    appendLedger(db, {
      accountId: acc.id,
      currency: 'COINS',
      bucket: 'available',
      delta: -amount,
      reason: 'CLAN_DONATION',
      externalId: `${clan.id}_${Date.now()}`,
      balanceAfter: acc.coinBalance,
      note: `Donated to ${clan.name}`,
    });
    return { clan };
  });
  if ('error' in result) {
    res.status(result.code ?? 400).json({ error: result.error });
    return;
  }
  res.json({ clan: result.clan, account: sanitizeAccount(acc) });
});

router.post('/api/kyc/submit', requireAuth, async (req: AuthedRequest, res) => {
  const fullName = String(req.body?.fullName ?? '').trim();
  if (fullName.length < 3) {
    res.status(400).json({ error: 'Full legal name is required.' });
    return;
  }
  const screen = screenServerSanctions(fullName);
  await withTransaction((db) => {
    req.account!.kycFullName = fullName;
    req.account!.sanctionsCleared = screen.cleared;
    req.account!.kycStatus = screen.cleared ? 'PENDING' : 'REJECTED';
    if (!screen.cleared) {
      evaluateAmlForAccountEvent(db, req.account!, 'SANCTIONS_HIT', 0, { matched: screen.matched ?? 'DENY_LIST' });
    }
    appendAudit(db, 'KYC_SUBMITTED', { fullName, sanctionsCleared: screen.cleared }, { accountId: req.account!.id });
  });
  res.json({
    account: sanitizeAccount(req.account!),
    sanctionsCleared: screen.cleared,
  });
});

router.get('/api/leaderboard', (_req, res) => {
  const entries = [...getDb().accounts]
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 50)
    .map((a, idx) => ({
      rank: idx + 1,
      id: a.id,
      displayName: a.displayName,
      rating: a.rating,
      wins: a.wins,
      losses: a.losses,
      totalHomesClaimed: a.totalHomesClaimed,
    }));
  res.json({ entries });
});

router.get('/api/matches/mine', requireAuth, (req: AuthedRequest, res) => {
  res.json({ matches: getDb().matches.slice(0, 40) });
});
}
