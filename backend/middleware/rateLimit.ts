import type { NextFunction, Request, Response } from 'express';
import { extractClientIp } from '../utils/compliance.ts';

interface RateBucket {
  count: number;
  resetAt: number;
}

const MAX_BUCKETS = 20_000;

export function createRateLimiter(opts: {
  windowMs: number;
  max: number;
  message?: string;
  keyPrefix?: string;
}) {
  const buckets = new Map<string, RateBucket>();
  const prefix = opts.keyPrefix ?? 'rl';

  // Periodically prune expired buckets to avoid memory growth
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [k, b] of buckets.entries()) {
      if (b.resetAt <= now) buckets.delete(k);
    }
  }, Math.max(30_000, opts.windowMs));
  sweep.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = extractClientIp(req) || 'unknown';
    const key = `${prefix}:${ip}`;
    const now = Date.now();
    let bucket = buckets.get(key);

    if (!bucket || bucket.resetAt <= now) {
      if (buckets.size >= MAX_BUCKETS) {
        const firstKey = buckets.keys().next().value;
        if (firstKey) buckets.delete(firstKey);
      }
      bucket = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    const remaining = Math.max(0, opts.max - bucket.count);
    res.setHeader('X-RateLimit-Limit', String(opts.max));
    res.setHeader('X-RateLimit-Remaining', String(remaining));
    res.setHeader('X-RateLimit-Reset', String(Math.ceil(bucket.resetAt / 1000)));

    if (bucket.count > opts.max) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: opts.message || 'Too many requests. Please wait a moment and try again.',
        retryAfterSec,
      });
      return;
    }

    next();
  };
}

export function securityHeaders(isProduction: boolean) {
  return (_req: Request, res: Response, next: NextFunction): void => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=()');
    // Required so OAuth 2.0 / OIDC popups can communicate back via window.opener
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
    if (isProduction) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    next();
  };
}
