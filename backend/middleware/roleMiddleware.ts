import type { NextFunction, Response } from 'express';
import { type AuthedRequest, requireAuth } from './authMiddleware.ts';

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.account?.role !== 'ADMIN' && req.account?.role !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Admin access required.' });
      return;
    }
    next();
  });
}

export function requireSuperAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.account?.role !== 'SUPER_ADMIN') {
      res.status(403).json({ error: 'Super Admin access required.' });
      return;
    }
    next();
  });
}
