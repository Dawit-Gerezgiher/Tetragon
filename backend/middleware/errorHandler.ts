import type { NextFunction, Request, Response } from 'express';

export function apiErrorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  console.error('[api] unhandled error:', err);
  res.status(500).json({ error: 'Internal server error.' });
}
