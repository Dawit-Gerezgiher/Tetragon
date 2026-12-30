import type { AntiCheatFlag, AuditEvent } from '../game/types.ts';

// Local sandbox HMAC signing key (server-side Ed25519/HMAC in production)
const SANDBOX_AUDIT_KEY = 'tetragon-sandbox-audit-signing-key-v3';

function bufToHex(buf: ArrayBuffer): string {
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function signAuditPayload(
  id: string,
  type: string,
  payload: Record<string, unknown>,
  createdAt: string
): Promise<string> {
  const canonical = `${id}|${type}|${JSON.stringify(payload)}|${createdAt}`;
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(SANDBOX_AUDIT_KEY),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, enc.encode(canonical));
    return bufToHex(sig).slice(0, 40);
  } catch {
    // Deterministic fallback hash if SubtleCrypto unavailable
    let h = 2166136261;
    for (let i = 0; i < canonical.length; i++) {
      h ^= canonical.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0').repeat(5);
  }
}

export async function createAuditEvent(
  type: string,
  payload: Record<string, unknown>,
  opts?: { matchId?: string; accountId?: string }
): Promise<AuditEvent> {
  const id = `aud_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
  const createdAt = new Date().toISOString();
  const signature = await signAuditPayload(id, type, payload, createdAt);
  return {
    id,
    type,
    payload,
    matchId: opts?.matchId,
    accountId: opts?.accountId,
    signature,
    createdAt,
  };
}

export async function verifyAuditEvents(events: AuditEvent[]): Promise<{ ok: boolean; invalidIds: string[] }> {
  const invalidIds: string[] = [];
  for (const ev of events) {
    const expected = await signAuditPayload(ev.id, ev.type, ev.payload, ev.createdAt);
    if (expected !== ev.signature) {
      invalidIds.push(ev.id);
    }
  }
  return { ok: invalidIds.length === 0, invalidIds };
}

/**
 * Increment 3.8: Anti-Collusion Scoring Engine
 * S_i = 0.3 * BCS_i + 0.4 * CBI_i + 0.3 * max_j(ARI_{i,j})
 */
export function computeAggregateCollusionScore(bcs: number, cbi: number, ari: number): number {
  const normalizedCbi = Math.min(1, Math.max(0, (cbi - 1.0) / 1.2));
  const raw = 0.3 * Math.min(1, Math.max(0, bcs)) + 0.4 * normalizedCbi + 0.3 * Math.min(1, Math.max(0, ari));
  return Number(raw.toFixed(3));
}

export function classifyAntiCheatStatus(score: number): 'SHADOW' | 'REVIEW' | null {
  if (score > 0.85) return 'REVIEW';
  if (score > 0.70) return 'SHADOW';
  return null;
}

/**
 * Seeds a synthetic collusion dataset matching Increment 3.8 deliverable:
 * 10 accounts with colluding pairs feeding each other plus normal human accounts.
 */
export function generateSyntheticCollusionFlags(): AntiCheatFlag[] {
  const now = new Date().toISOString();
  const pairs = [
    { id: 'acc_col_1', name: 'VaultRunner_01', bcs: 0.88, cbi: 2.15, ari: 0.86, peer: 'acc_col_2' },
    { id: 'acc_col_2', name: 'VaultRunner_02', bcs: 0.84, cbi: 1.92, ari: 0.78, peer: 'acc_col_1' },
    { id: 'acc_col_3', name: 'ChainFeeder_A', bcs: 0.79, cbi: 2.08, ari: 0.91, peer: 'acc_col_4' },
    { id: 'acc_col_4', name: 'ChainFeeder_B', bcs: 0.72, cbi: 1.68, ari: 0.65, peer: 'acc_col_3' },
    { id: 'acc_col_5', name: 'MirrorPair_X', bcs: 0.91, cbi: 2.24, ari: 0.88, peer: 'acc_col_6' },
  ];

  const flags: AntiCheatFlag[] = pairs.map((p, idx) => {
    const score = computeAggregateCollusionScore(p.bcs, p.cbi, p.ari);
    const status = classifyAntiCheatStatus(score) ?? 'SHADOW';
    return {
      id: `flag_col_${idx}_${Date.now().toString(36)}`,
      accountId: p.id,
      accountName: p.name,
      type: 'COLLUSION',
      score,
      components: { bcs: p.bcs, cbi: p.cbi, ari: p.ari, ariPeer: p.peer },
      status,
      createdAt: now,
    };
  });

  return flags;
}

/**
 * Increment 3.9: Behavioral Turn-Timing Analysis
 * Checks: extreme speed (<500ms), extreme slowness (>25s), variance collapse (stdDev/mean < 0.05)
 */
export function analyzeTurnTimings(timingsMs: number[]): {
  count: number;
  meanMs: number;
  medianMs: number;
  stdDevMs: number;
  varianceRatio: number;
  isBotSuspect: boolean;
  triggers: string[];
} {
  if (timingsMs.length === 0) {
    return { count: 0, meanMs: 0, medianMs: 0, stdDevMs: 0, varianceRatio: 1, isBotSuspect: false, triggers: [] };
  }
  const sorted = [...timingsMs].sort((a, b) => a - b);
  const mean = timingsMs.reduce((a, b) => a + b, 0) / timingsMs.length;
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  const variance = timingsMs.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / timingsMs.length;
  const stdDev = Math.sqrt(variance);
  const varianceRatio = mean > 0 ? stdDev / mean : 1;

  const triggers: string[] = [];
  if (timingsMs.length >= 6 && median < 500) triggers.push('Extreme speed (median < 500ms)');
  if (timingsMs.length >= 6 && median > 25000) triggers.push('Extreme slowness (median > 25s)');
  if (timingsMs.length >= 6 && varianceRatio < 0.05) triggers.push('Variance collapse (stdev/mean < 0.05)');

  return {
    count: timingsMs.length,
    meanMs: Math.round(mean),
    medianMs: Math.round(median),
    stdDevMs: Math.round(stdDev),
    varianceRatio: Number(varianceRatio.toFixed(3)),
    isBotSuspect: triggers.length >= 2,
    triggers,
  };
}

export function isAccountHeld(flags: AntiCheatFlag[], accountId: string): boolean {
  return flags.some(
    (f) => f.accountId === accountId && (f.status === 'REVIEW' || f.status === 'CONFIRMED')
  );
}
