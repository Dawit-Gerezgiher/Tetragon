import 'dotenv/config';
import fs from 'fs';
import http from 'http';
import path from 'path';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import express from 'express';
import { requireAuth } from './middleware/authMiddleware.ts';
import { apiErrorHandler } from './middleware/errorHandler.ts';
import { createRateLimiter, securityHeaders } from './middleware/rateLimit.ts';
import { requireAdmin, requireSuperAdmin } from './middleware/roleMiddleware.ts';
import adminRoutes from './routes/admin.routes.ts';
import authRoutes from './routes/auth.routes.ts';
import oidcRoutes from './routes/oidc.routes.ts';
import publicRoutes from './routes/public.routes.ts';
import receiptRoutes from './routes/receipt.routes.ts';
import socialRoutes from './routes/social.routes.ts';
import storeRoutes from './routes/store.routes.ts';
import telegramRoutes from './routes/telegram.routes.ts';
import { mountV3Routes } from './routes/v3.routes.ts';
import walletRoutes from './routes/wallet.routes.ts';
import withdrawalRoutes from './routes/withdrawal.routes.ts';
import { attachWebSocketServer } from './socket/socket.ts';
import { initStoreFromPrisma, isPrismaStoreActive, withTransaction } from './utils/store.ts';
import { disconnectPrisma, isPostgresConfigured } from './utils/prisma.ts';

const PORT = (() => {
  const n = Number(process.env.PORT);
  return Number.isInteger(n) && n > 0 && n <= 65535 ? n : 3000;
})();

const isProduction =
  process.env.NODE_ENV !== 'development' &&
  (process.env.NODE_ENV === 'production' || Boolean(process.env.K_SERVICE || process.env.K_REVISION));


const app = express();
app.set('trust proxy', 1);

// Strict origin allowlist — never wildcard with credentials
const allowedOrigins = [
  ...(process.env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()),
  (() => {
    try {
      return process.env.APP_URL ? new URL(process.env.APP_URL).origin : '';
    } catch {
      return '';
    }
  })(),
].filter(Boolean);

app.use(
  cors({
    origin(origin, cb) {
      if (!origin) return cb(null, true);
      if (allowedOrigins.length === 0 || allowedOrigins.includes(origin)) return cb(null, true);
      try {
        const u = new URL(origin);
        if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname.endsWith('.run.app')) {
          return cb(null, true);
        }
      } catch {
        // ignore malformed origin
      }
      return cb(null, false);
    },
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(compression());
app.use(cookieParser());
app.use(express.json({ limit: '2mb' }));

// Security headers (COOP preserves OAuth popup communication; iframe embedding allowed for preview)
app.use(securityHeaders(isProduction));

// API rate limiting (tampering & brute-force protection NFR)
app.use(
  '/api',
  createRateLimiter({
    windowMs: 60_000,
    max: 240,
    keyPrefix: 'api',
    message: 'Too many API requests. Please wait a moment.',
  })
);
app.use(
  ['/api/auth/login', '/api/auth/register', '/api/auth/guest', '/api/auth/oidc'],
  createRateLimiter({
    windowMs: 60_000,
    max: 30,
    keyPrefix: 'auth',
    message: 'Too many authentication attempts. Please wait a minute.',
  })
);

// Mount OAuth 2.0 + OIDC callback & session routes BEFORE SPA catch-all
app.use(oidcRoutes);

// Mount layered route modules
app.use(publicRoutes);
app.use(authRoutes);
app.use(receiptRoutes);
app.use(walletRoutes);
app.use(telegramRoutes);
app.use(withdrawalRoutes);
app.use(storeRoutes);
app.use(socialRoutes);
app.use(adminRoutes);

mountV3Routes(app, { requireAuth, requireAdmin, requireSuperAdmin });

// Generic API error handler (never leaks stack traces)
app.use('/api', apiErrorHandler);

async function startServer() {
  await initStoreFromPrisma();

  // Remove any legacy persisted guest placeholder rows from Neon Postgres
  if (isPrismaStoreActive()) {
    try {
      await withTransaction((db) => {
        const before = db.accounts.length;
        db.accounts = db.accounts.filter(
          (a) =>
            !a.email.endsWith('@guest.tetragon.local') &&
            !a.email.endsWith('@guest.lineleague.local')
        );
        const removed = before - db.accounts.length;
        if (removed > 0) {
          console.log(`[tetragon] pruned ${removed} legacy guest account(s) from Neon Postgres`);
        }
      });
    } catch (err) {
      console.warn('[tetragon] skipped legacy guest cleanup:', err instanceof Error ? err.message : err);
    }
  }

  const httpServer = http.createServer(app);
  attachWebSocketServer(httpServer);

  const apiOnly = process.env.API_ONLY === 'true';
  if (!apiOnly) {
    if (!isProduction) {
      const { createServer: createViteServer } = await import('vite');
      const vite = await createViteServer({
        server: { middlewareMode: true, hmr: false },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distDir = path.resolve(process.cwd(), 'dist');
      app.use(
        '/assets',
        express.static(path.join(distDir, 'assets'), {
          maxAge: '1y',
          immutable: true,
        })
      );
      app.use(
        express.static(distDir, {
          maxAge: '1h',
        })
      );
      app.get(/^\/(?!api(?:\/|$)|auth\/callback(?:\/|$)).*/, (_req, res) => {
        const indexFile = path.join(distDir, 'index.html');
        if (fs.existsSync(indexFile)) {
          res.setHeader('Cache-Control', 'no-cache');
          res.sendFile(indexFile);
        } else {
          res.status(503).send('Application build missing. Run npm run build.');
        }
      });
    }
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    const mode = isPrismaStoreActive() ? 'neon-prisma' : isPostgresConfigured() ? 'neon-reconnecting' : 'standby-no-db-url';
    console.log(`[tetragon] server running on http://0.0.0.0:${PORT} (ws: /ws, db: ${mode}, prod: ${isProduction})`);
  });

  // If Neon wasn't reachable/configured at boot (e.g. cold wake-up), retry gently in background
  let reconnectTimer: ReturnType<typeof setInterval> | null = null;
  if (!isPrismaStoreActive()) {
    reconnectTimer = setInterval(() => {
      if (isPrismaStoreActive()) {
        if (reconnectTimer) clearInterval(reconnectTimer);
        reconnectTimer = null;
        return;
      }
      if (!isPostgresConfigured()) return;
      void initStoreFromPrisma().then(() => {
        if (isPrismaStoreActive() && reconnectTimer) {
          clearInterval(reconnectTimer);
          reconnectTimer = null;
        }
      });
    }, 10_000);
    reconnectTimer.unref();
  }

  const shutdown = () => {
    if (reconnectTimer) clearInterval(reconnectTimer);
    void disconnectPrisma().finally(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('[tetragon] failed to start server:', err);
  process.exit(1);
});
