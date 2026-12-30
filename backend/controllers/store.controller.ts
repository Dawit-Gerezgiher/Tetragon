import type { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../middleware/authMiddleware.ts';
import { COSMETICS_CATALOG } from '../shared/domain/catalog.ts';
import { POWERUP_CATALOG, type PowerUpType } from '../shared/game/types.ts';
import { pushToAccount } from '../socket/socket.ts';
import { appendAudit, appendLedger, sanitizeAccount, withTransaction } from '../utils/store.ts';

export function registerStoreHandlers(router: Router): void {
router.post('/api/store/cosmetics/:id/buy', requireAuth, async (req: AuthedRequest, res) => {
  const item = COSMETICS_CATALOG.find((c) => c.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Cosmetic item not found.' });
    return;
  }
  const accountId = req.account!.id;
  const result = await withTransaction((db) => {
    const acc = db.accounts.find((a) => a.id === accountId);
    if (!acc) return { error: 'Account not found.' as const, code: 404 };
    if (acc.ownedCosmetics.includes(item.id)) return { error: 'Already owned.' as const, code: 409 };
    if (acc.coinBalance < item.priceCoins) return { error: 'Insufficient Line Coins.' as const, code: 400 };
    acc.coinBalance -= item.priceCoins;
    acc.ownedCosmetics.push(item.id);
    acc.equippedCosmetics[item.type] = item.id;
    appendLedger(db, {
      accountId: acc.id,
      currency: 'COINS',
      bucket: 'available',
      delta: -item.priceCoins,
      reason: 'COSMETIC_PURCHASE',
      externalId: `${item.id}_${Date.now()}`,
      balanceAfter: acc.coinBalance,
      note: item.name,
    });
    appendAudit(db, 'COSMETIC_PURCHASED', { cosmeticId: item.id, priceCoins: item.priceCoins }, { accountId: acc.id });
    return { account: sanitizeAccount(acc) };
  });
  if ('error' in result) {
    res.status(result.code ?? 400).json({ error: result.error });
    return;
  }
  pushToAccount(accountId, 'account:updated', result.account);
  res.json({ account: result.account });
});

router.post('/api/store/cosmetics/:id/equip', requireAuth, async (req: AuthedRequest, res) => {
  const item = COSMETICS_CATALOG.find((c) => c.id === req.params.id);
  if (!item) {
    res.status(404).json({ error: 'Cosmetic item not found.' });
    return;
  }
  const accountId = req.account!.id;
  const result = await withTransaction((db) => {
    const acc = db.accounts.find((a) => a.id === accountId);
    if (!acc) return { error: 'Account not found.' as const, code: 404 };
    if (!acc.ownedCosmetics.includes(item.id)) {
      return { error: 'You do not own this cosmetic.' as const, code: 403 };
    }
    acc.equippedCosmetics[item.type] = item.id;
    return { account: sanitizeAccount(acc) };
  });
  if ('error' in result) {
    res.status(result.code ?? 403).json({ error: result.error });
    return;
  }
  pushToAccount(accountId, 'account:updated', result.account);
  res.json({ account: result.account });
});

router.post('/api/store/powerups/:type/buy', requireAuth, async (req: AuthedRequest, res) => {
  const pType = String(req.params.type).toUpperCase() as PowerUpType;
  const meta = POWERUP_CATALOG[pType];
  if (!meta) {
    res.status(404).json({ error: 'Unknown power-up.' });
    return;
  }
  const accountId = req.account!.id;
  const result = await withTransaction((db) => {
    const acc = db.accounts.find((a) => a.id === accountId);
    if (!acc) return { error: 'Account not found.' as const };
    if (acc.coinBalance < meta.priceCoins) return { error: 'Insufficient Line Coins.' as const };
    acc.coinBalance -= meta.priceCoins;
    acc.inventory[pType] = (acc.inventory[pType] ?? 0) + 1;
    appendLedger(db, {
      accountId: acc.id,
      currency: 'COINS',
      bucket: 'available',
      delta: -meta.priceCoins,
      reason: 'POWERUP_PURCHASE',
      externalId: `${pType}_${Date.now()}`,
      balanceAfter: acc.coinBalance,
      note: meta.label,
    });
    return { account: sanitizeAccount(acc) };
  });
  if ('error' in result) {
    res.status(400).json({ error: result.error });
    return;
  }
  pushToAccount(accountId, 'account:updated', result.account);
  res.json({ account: result.account });
});

router.post('/api/store/loadout', requireAuth, async (req: AuthedRequest, res) => {
  const raw = Array.isArray(req.body?.loadout) ? req.body.loadout : [];
  const valid = raw.filter((t: unknown): t is PowerUpType => typeof t === 'string' && t in POWERUP_CATALOG).slice(0, 2);
  await withTransaction(() => {
    req.account!.defaultLoadout = valid;
  });
  res.json({ account: sanitizeAccount(req.account!) });
});
}
