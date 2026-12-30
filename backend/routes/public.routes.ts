import { Router } from 'express';
import { checkNeonPostgresHealth } from '../utils/neonAdapter.ts';
import { getEnabledBankCatalog } from '../utils/bankAccounts.ts';
import { buildTetragonFullStackZip } from '../utils/exportZip.ts';
import { getEnvIntegrationStatus } from '../utils/services.ts';
import { getDb } from '../utils/store.ts';
import { getPublicOpenRoomsSnapshot, getPublicRoomInfo } from '../socket/socket.ts';

const router = Router();

router.get('/api/health', async (_req, res) => {
  const neon = await Promise.race([
    checkNeonPostgresHealth(false),
    new Promise<{
      configured: boolean;
      connected: boolean;
      databaseUrlValid: boolean;
      usingDirectUrlFallback: boolean;
      driver: string;
    }>((resolve) =>
      setTimeout(
        () =>
          resolve({
            configured: Boolean(process.env.DATABASE_URL?.trim() || process.env.DIRECT_URL?.trim()),
            connected: false,
            databaseUrlValid: false,
            usingDirectUrlFallback: false,
            driver: 'prisma-neon-postgresql',
          }),
        3000
      )
    ),
  ]);
  res.json({
    ok: true,
    time: new Date().toISOString(),
    database: 'neon-postgresql-prisma',
    postgres: neon.connected ? 'connected' : neon.configured ? 'configured-unreachable' : 'not-configured',
    databaseUrlValid: neon.databaseUrlValid,
    usingDirectUrlFallback: neon.usingDirectUrlFallback,
    redis: getEnvIntegrationStatus().redisConfigured,
    uptimeSec: Math.round(process.uptime()),
  });
});

router.get('/api/system/integrations', (_req, res) => {
  res.json(getEnvIntegrationStatus());
});

router.get('/api/receipts/config', (_req, res) => {
  const db = getDb();
  res.json({
    paymentConfig: db.paymentConfig,
    banks: getEnabledBankCatalog(db),
    flags: db.flags,
    integrations: getEnvIntegrationStatus(),
  });
});

router.get('/api/rooms', (_req, res) => {
  res.json(getPublicOpenRoomsSnapshot());
});

router.get('/api/rooms/:code', (req, res) => {
  const info = getPublicRoomInfo(String(req.params.code ?? ''));
  res.json(info);
});

router.get('/api/escrows/config', (_req, res) => {
  const db = getDb();
  res.json({
    minStakeEtb: 10,
    maxStakeEtb: 50000,
    platformFeePercent: db.platformFeePercent,
  });
});

router.get('/api/export/tetragon-web.zip', async (_req, res) => {
  try {
    const buffer = await buildTetragonFullStackZip();
    if (!buffer) {
      res.status(404).json({ error: 'Full-stack archive export is only available from the combined workspace.' });
      return;
    }
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="Tetragon.zip"');
    res.setHeader('Content-Length', String(buffer.length));
    res.send(buffer);
  } catch (err) {
    console.error('[export] failed to build Tetragon.zip:', err);
    res.status(500).json({ error: 'Could not generate Tetragon.zip archive.' });
  }
});

export default router;
