import crypto from 'crypto';
import type { Router } from 'express';
import { requireAuth, type AuthedRequest } from '../middleware/authMiddleware.ts';
import { pushToAccount } from '../socket/socket.ts';
import { getDb, sanitizeAccount, withTransaction } from '../utils/store.ts';
import { getEnvIntegrationStatus } from '../utils/services.ts';
import {
  generateServerOtp,
  hashOtp,
  notifyPlayerAndLog,
  sendTelegramBotMessage,
} from '../utils/telegramService.ts';

export function registerTelegramHandlers(router: Router): void {
router.get('/api/telegram/status', requireAuth, (req: AuthedRequest, res) => {
  const acc = req.account!;
  const db = getDb();
  const envStatus = getEnvIntegrationStatus();
  res.json({
    linked: Boolean(acc.telegramChatId),
    handle: acc.telegramHandle ?? '',
    linkCode: acc.telegramLinkCode,
    linkedAt: acc.telegramLinkedAt,
    botConfigured: envStatus.telegramBotConfigured,
    botUsername: envStatus.telegramBotUsername,
    notifications: db.telegramNotifications
      .filter((n) => n.recipient === 'PLAYER' && (n.recipientLabel === acc.telegramHandle || n.recipientLabel === acc.displayName))
      .slice(0, 30),
  });
});

router.post('/api/telegram/link/start', requireAuth, async (req: AuthedRequest, res) => {
  const newCode = `LL-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  await withTransaction(() => {
    req.account!.telegramLinkCode = newCode;
  });
  const envStatus = getEnvIntegrationStatus();
  res.json({
    linkCode: newCode,
    botConfigured: envStatus.telegramBotConfigured,
    botUsername: envStatus.telegramBotUsername,
    instruction: envStatus.telegramBotUsername
      ? `Open @${envStatus.telegramBotUsername} on Telegram and send /start ${newCode}`
      : `Send /start ${newCode} to your configured Telegram bot once TELEGRAM_BOT_TOKEN & webhook are set.`,
  });
});

router.post('/api/telegram/unlink', requireAuth, async (req: AuthedRequest, res) => {
  await withTransaction(() => {
    req.account!.telegramChatId = null;
    req.account!.telegramHandle = null;
    req.account!.telegramLinkedAt = null;
    req.account!.telegramOtpHash = null;
    req.account!.telegramOtpExpiresAt = null;
  });
  res.json({ ok: true, account: sanitizeAccount(req.account!) });
});

// Real Telegram webhook endpoint (supports optional TELEGRAM_WEBHOOK_SECRET header check)
router.post('/api/telegram/webhook', async (req, res) => {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret) {
    const incoming = String(req.headers['x-telegram-bot-api-secret-token'] ?? '');
    if (incoming !== secret) {
      res.status(401).json({ ok: false });
      return;
    }
  }
  const message = req.body?.message;
  const text = String(message?.text ?? '').trim();
  const chatId = message?.chat?.id ? String(message.chat.id) : null;
  const username = message?.from?.username ? `@${message.from.username}` : message?.from?.first_name || 'Telegram User';

  if (chatId && text.startsWith('/start')) {
    const code = text.split(/\s+/)[1]?.trim().toUpperCase();
    if (code) {
      const linked = await withTransaction(async (db) => {
        const acc = db.accounts.find((a) => a.telegramLinkCode.toUpperCase() === code);
        if (!acc) return null;
        acc.telegramChatId = chatId;
        acc.telegramHandle = username;
        acc.telegramLinkedAt = new Date().toISOString();
        await notifyPlayerAndLog(db, acc, 'LINK', 'Your Telegram account is now linked to Tetragon for deposit alerts and withdrawal OTP.');
        return acc;
      });
      if (linked) {
        pushToAccount(linked.id, 'account:updated', sanitizeAccount(linked));
        res.json({ ok: true, linked: true });
        return;
      }
      await sendTelegramBotMessage(chatId, 'Link code not found. Please generate a fresh link code in Tetragon.');
    }
  }
  res.json({ ok: true });
});

router.post('/api/telegram/otp/request', requireAuth, async (req: AuthedRequest, res) => {
  const acc = req.account!;
  if (!acc.telegramChatId) {
    res.status(400).json({ error: 'Link your Telegram account before requesting a withdrawal OTP.' });
    return;
  }
  const otp = generateServerOtp();
  const delivery = await sendTelegramBotMessage(
    acc.telegramChatId,
    `Tetragon withdrawal OTP: ${otp} (expires in 10 minutes). Never share this code.`
  );
  if (!delivery.delivered) {
    res.status(503).json({
      error: `Could not deliver OTP via Telegram (${delivery.reason}). Configure TELEGRAM_BOT_TOKEN in Secrets.`,
    });
    return;
  }
  await withTransaction(async (db) => {
    acc.telegramOtpHash = hashOtp(otp);
    acc.telegramOtpExpiresAt = new Date(Date.now() + 10 * 60000).toISOString();
    acc.telegramOtpAttempts = 0;
    db.telegramNotifications.unshift({
      id: `tg_${crypto.randomBytes(5).toString('hex')}`,
      recipient: 'PLAYER',
      recipientLabel: acc.telegramHandle || acc.displayName,
      category: 'WITHDRAWAL_OTP',
      message: 'A 6-digit withdrawal OTP was delivered to your linked Telegram.',
      createdAt: new Date().toISOString(),
    });
  });
  res.json({ ok: true, expiresInSeconds: 600 });
});

router.get('/api/telegram/notifications', requireAuth, (req: AuthedRequest, res) => {
  const db = getDb();
  const acc = req.account!;
  if (acc.role === 'ADMIN' || acc.role === 'SUPER_ADMIN') {
    res.json({ notifications: db.telegramNotifications.slice(0, 80) });
    return;
  }
  res.json({
    notifications: db.telegramNotifications
      .filter((n) => n.recipient === 'PLAYER' && (n.recipientLabel === acc.telegramHandle || n.recipientLabel === acc.displayName))
      .slice(0, 40),
  });
});
}
