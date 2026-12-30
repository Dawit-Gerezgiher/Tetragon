import type { NextFunction, Request, Response } from 'express';
import { getGuestSession, isGuestId } from '../utils/guestStore.ts';
import { getDb, verifySessionToken } from '../utils/store.ts';
import type { ServerAccount } from '../utils/types.ts';

export interface AuthedRequest extends Request {
  account?: ServerAccount;
  isGuest?: boolean;
}

export function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  return header.slice(7).trim();
}

function resolveSession(req: AuthedRequest, res: Response, allowGuest: boolean): boolean {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required.' });
    return false;
  }
  const verified = verifySessionToken(token);
  if (!verified || verified.typ === 'refresh') {
    res.status(401).json({ error: 'Invalid or expired session.' });
    return false;
  }

  const isGuestSession = verified.role === 'GUEST' || Boolean(verified.isGuest) || isGuestId(verified.sub);
  if (isGuestSession) {
    if (!allowGuest) {
      res.status(403).json({
        error: 'Create a free account or sign in to access this feature.',
        code: 'GUEST_RESTRICTED',
      });
      return false;
    }
    const guest = getGuestSession(verified.sub);
    if (!guest) {
      res.status(401).json({ error: 'Guest session expired. Please enter a nickname again.' });
      return false;
    }
    req.account = guest;
    req.isGuest = true;
    return true;
  }

  const acc = getDb().accounts.find((a) => a.id === verified.sub);
  if (!acc || !acc.enabled) {
    res.status(403).json({ error: 'Account unavailable or disabled.' });
    return false;
  }
  acc.lastSeenAt = new Date().toISOString();
  req.account = acc;
  req.isGuest = false;
  return true;
}

/** Strict auth: blocks ephemeral guest sessions (used on wallet, store, social, compliance, admin routes). */
export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!resolveSession(req, res, false)) return;
  next();
}

/** Allows both registered accounts and ephemeral free-play guests (used only on /me & /logout). */
export function requireAuthAllowGuest(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!resolveSession(req, res, true)) return;
  next();
}
