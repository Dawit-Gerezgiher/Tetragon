import { PrismaClient } from '@prisma/client';

function cleanEnvUrl(value: string | undefined | null): string {
  if (!value) return '';
  let s = value.trim();
  // Strip matching surrounding quotes (common when pasted from .env files)
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  // Strip accidental KEY= prefix pasted into secret value
  s = s.replace(/^(DATABASE_URL|DIRECT_URL)\s*=\s*/i, '').trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

export function isValidPostgresUrl(value: string | undefined | null): value is string {
  const cleaned = cleanEnvUrl(value);
  return cleaned.startsWith('postgres://') || cleaned.startsWith('postgresql://');
}

/**
 * Resolves the active Neon Postgres connection string without ever logging secrets.
 * Falls back to DIRECT_URL when DATABASE_URL is missing or misconfigured.
 */
export function resolvePostgresUrl(): string | null {
  const db = cleanEnvUrl(process.env.DATABASE_URL);
  if (db.startsWith('postgres://') || db.startsWith('postgresql://')) {
    return db;
  }
  const direct = cleanEnvUrl(process.env.DIRECT_URL);
  if (direct.startsWith('postgres://') || direct.startsWith('postgresql://')) {
    return direct;
  }
  return null;
}

/**
 * Adds safe Neon serverless pooler/timeout defaults when absent so idle disconnects
 * reconnect cleanly instead of stalling. Never logs the URL.
 */
function normalizeNeonUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    if (!u.searchParams.has('connect_timeout')) {
      u.searchParams.set('connect_timeout', '15');
    }
    if (u.hostname.includes('-pooler.') && !u.searchParams.has('pgbouncer')) {
      u.searchParams.set('pgbouncer', 'true');
    }
    // 15s was too tight: a busy diff sync momentarily saturates the small pool
    // and produced P2024. Give the pool more time to hand out a connection.
    if (!u.searchParams.has('pool_timeout')) {
      u.searchParams.set('pool_timeout', '30');
    }
    // Explicit cap keeps the pool size predictable across machines (Prisma's
    // default depends on CPU count). Raise in prod if your Neon plan allows it.
    if (!u.searchParams.has('connection_limit')) {
      u.searchParams.set('connection_limit', '5');
    }
    return u.toString();
  } catch {
    return rawUrl;
  }
}

export function isDatabaseUrlValid(): boolean {
  return isValidPostgresUrl(process.env.DATABASE_URL);
}

export function isPostgresConfigured(): boolean {
  return resolvePostgresUrl() !== null;
}

/**
 * Returns true only for genuine connection-level failures that are safe to retry.
 *
 * NOTE: P2024 (connection-pool timeout) and P2028 (interactive-transaction
 * timeout) are deliberately NOT retryable. Retrying them immediately creates a
 * retry storm: the previous transaction is still releasing its connection, so
 * the next attempt saturates the pool again. Fix the timeout / pool size, don't
 * mask it with retries.
 */
export function isTransientConnectionError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  const code = (err as { code?: string } | null)?.code;

  if (code === 'P1001' || code === 'P1002' || code === 'P1008' || code === 'P1017') {
    return true;
  }
  if (code === 'P2024' || code === 'P2028') {
    return false;
  }

  // Only match real socket-level errors here — note the absence of the bare
  // word "timeout", which would otherwise also catch P2024/P2028 messages.
  return /kind:\s*Closed|Server has closed the connection|Connection (terminated|reset|closed)|ECONNRESET|ETIMEDOUT|Can't reach database server/i.test(
    msg
  );
}

let singletonClient: PrismaClient | null = null;
let singletonUrl: string | null = null;

export function getPrisma(): PrismaClient {
  const rawUrl = resolvePostgresUrl();
  if (!rawUrl) {
    throw new Error(
      'Neon Postgres connection string is missing. Set a valid DATABASE_URL (postgresql://...) or DIRECT_URL in environment variables.'
    );
  }
  const url = normalizeNeonUrl(rawUrl);
  if (singletonClient && singletonUrl === url) return singletonClient;

  // Disconnect previous client if URL changed (e.g. env injected/updated)
  if (singletonClient) {
    void singletonClient.$disconnect().catch(() => undefined);
    singletonClient = null;
  }

  const client = new PrismaClient({
    datasources: {
      db: { url },
    },
    // Prisma's defaults are maxWait=2s / timeout=5s. Our diff sync does many
    // sequential upserts over the network to Neon and needs far more headroom.
    transactionOptions: {
      maxWait: 15_000,
      timeout: 60_000,
    },
    log:
      process.env.PRISMA_LOG_QUERIES === 'true'
        ? [{ level: 'query', emit: 'stdout' }, { level: 'error', emit: 'event' }, { level: 'warn', emit: 'stdout' }]
        : [{ level: 'error', emit: 'event' }],
  });

  // Suppress noisy idle-socket close messages from Neon pooler (handled via auto-reconnect/retry)
  client.$on('error', (event) => {
    if (isTransientConnectionError(event.message)) {
      return;
    }
    console.error('[prisma]', event.message);
  });

  singletonClient = client;
  singletonUrl = url;
  return client;
}

/**
 * Executes a Prisma operation with automatic retry on transient Neon
 * Serverless Postgres idle/closed socket errors.
 *
 * Uses jittered exponential backoff and intentionally does NOT call
 * `$connect()` between retries: Prisma reconnects lazily on the next query,
 * whereas `$connect()` blocks for the full `connect_timeout`.
 */
export async function withPrismaRetry<T>(fn: (prisma: PrismaClient) => Promise<T>, maxRetries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const prisma = getPrisma();
      return await fn(prisma);
    } catch (err) {
      lastErr = err;
      if (attempt < maxRetries && isTransientConnectionError(err)) {
        // Exponential backoff with jitter: 250ms, 500ms, 1000ms, … capped at 4s.
        const delay = Math.min(250 * 2 ** attempt, 4000) + Math.floor(Math.random() * 250);
        await new Promise((res) => setTimeout(res, delay));
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

export interface PrismaHealthStatus {
  configured: boolean;
  connected: boolean;
  latencyMs: number | null;
  driver: 'prisma-neon-postgresql';
  databaseUrlValid: boolean;
  usingDirectUrlFallback: boolean;
  note: string;
}

let lastHealth: { at: number; status: PrismaHealthStatus } | null = null;
const HEALTH_CACHE_MS = 15_000;

export async function checkPrismaHealth(force = false): Promise<PrismaHealthStatus> {
  const url = resolvePostgresUrl();
  const dbUrlValid = isDatabaseUrlValid();
  const usingFallback = Boolean(url) && !dbUrlValid;

  if (!url) {
    return {
      configured: false,
      connected: false,
      latencyMs: null,
      driver: 'prisma-neon-postgresql',
      databaseUrlValid: false,
      usingDirectUrlFallback: false,
      note: 'DATABASE_URL / DIRECT_URL not configured with a valid postgresql:// URL.',
    };
  }

  if (!force && lastHealth && Date.now() - lastHealth.at < HEALTH_CACHE_MS) {
    return lastHealth.status;
  }

  const t0 = Date.now();
  try {
    await Promise.race([
      withPrismaRetry((prisma) => prisma.$queryRaw`SELECT 1 AS ok`, 1),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 5000)),
    ]);
    const status: PrismaHealthStatus = {
      configured: true,
      connected: true,
      latencyMs: Date.now() - t0,
      driver: 'prisma-neon-postgresql',
      databaseUrlValid: dbUrlValid,
      usingDirectUrlFallback: usingFallback,
      note: usingFallback
        ? 'Connected to Neon Postgres via Prisma (using DIRECT_URL because DATABASE_URL is invalid).'
        : 'Connected to Neon Postgres via Prisma.',
    };
    lastHealth = { at: Date.now(), status };
    return status;
  } catch (err) {
    const status: PrismaHealthStatus = {
      configured: true,
      connected: false,
      latencyMs: Date.now() - t0,
      driver: 'prisma-neon-postgresql',
      databaseUrlValid: dbUrlValid,
      usingDirectUrlFallback: usingFallback,
      note: `Neon Postgres unreachable: ${err instanceof Error ? err.message : 'connection error'}`,
    };
    lastHealth = { at: Date.now(), status };
    return status;
  }
}

export async function disconnectPrisma(): Promise<void> {
  if (singletonClient) {
    const c = singletonClient;
    singletonClient = null;
    singletonUrl = null;
    await c.$disconnect().catch(() => undefined);
  }
}