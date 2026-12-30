import { checkPrismaHealth, isPostgresConfigured } from './prisma.ts';

export interface NeonHealthStatus {
  configured: boolean;
  connected: boolean;
  latencyMs: number | null;
  driver: 'prisma-neon-postgresql';
  databaseUrlValid: boolean;
  usingDirectUrlFallback: boolean;
  note: string;
}

/**
 * Checks connectivity to real Neon Postgres via Prisma.
 * Uses parameterized query execution only (SELECT 1).
 */
export async function checkNeonPostgresHealth(force = false): Promise<NeonHealthStatus> {
  return checkPrismaHealth(force);
}

export function isNeonConfigured(): boolean {
  return isPostgresConfigured();
}
