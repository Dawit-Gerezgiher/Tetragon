import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import { extractClientIp, hashIpAddress } from '../utils/compliance.ts';
import {
  OAUTH_NONCE_COOKIE,
  OIDC_EXCHANGE_COOKIE,
  consumeOAuthStateEntry,
  consumeOidcSessionExchange,
  createOAuthStateEntry,
  createOidcSessionExchange,
  discoverProviderMetadata,
  getConfiguredOidcProviders,
  getOidcCallbackUrl,
  getOidcProviderById,
  isAllowedOAuthOrigin,
  renderOAuthCallbackHtml,
  safeEqualStrings,
  sha256Base64Url,
  verifyOidcIdToken,
  type VerifiedOidcIdentity,
} from '../utils/oidc.ts';
import {
  appendAudit,
  appendLedger,
  createAccountObject,
  hashPassword,
  issueRefreshToken,
  issueSessionToken,
  sanitizeAccount,
  withTransaction,
} from '../utils/store.ts';

const router = Router();

function clearOAuthCookie(res: Response, name: string, cookiePath: string): void {
  res.clearCookie(name, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    path: cookiePath,
  });
}

async function upsertOidcAccount(
  identity: VerifiedOidcIdentity,
  providerId: 'google' | 'oidc',
  req: Request,
  deviceId: string | null
) {
  const ipHash = hashIpAddress(extractClientIp(req));
  const authProvider = providerId === 'google' ? 'GOOGLE' : 'OIDC';

  const result = await withTransaction((db) => {
    let acc = db.accounts.find(
      (a) =>
        (a.authProvider === authProvider && a.authProviderSubject === identity.sub) ||
        a.email.toLowerCase() === identity.email
    );
    let isNew = false;

    if (!acc) {
      isNew = true;
      acc = createAccountObject({
        email: identity.email,
        phone: '',
        displayName: identity.displayName,
        passwordHash: hashPassword(crypto.randomBytes(32).toString('hex')),
        role: 'PLAYER',
      });
      acc.authProvider = authProvider;
      acc.authProviderSubject = identity.sub;
      acc.kycFullName = identity.displayName;
      acc.deviceId = deviceId;
      acc.ipHash = ipHash;
      db.accounts.push(acc);
      appendAudit(
        db,
        'ACCOUNT_OIDC_REGISTERED',
        { email: acc.email, provider: authProvider, issuer: identity.issuer },
        { accountId: acc.id }
      );
    } else {
      if (!acc.enabled) {
        return { error: 'This account has been disabled by an administrator.' as const };
      }
      acc.authProvider = authProvider;
      acc.authProviderSubject = identity.sub;
      acc.lastSeenAt = new Date().toISOString();
      if (deviceId) acc.deviceId = deviceId;
      acc.ipHash = ipHash;
      appendAudit(
        db,
        'ACCOUNT_OIDC_LOGIN',
        { email: acc.email, provider: authProvider, issuer: identity.issuer },
        { accountId: acc.id }
      );
    }

    return { acc, isNew };
  });

  return result;
}

router.get('/api/auth/oidc/providers', (_req, res) => {
  const configured = getConfiguredOidcProviders();
  res.json({
    enabled: configured.length > 0,
    callbackUrl: getOidcCallbackUrl(),
    providers: configured.map((p) => ({
      id: p.id,
      displayName: p.displayName,
      issuerUrl: p.issuerUrl,
    })),
  });
});

router.get('/api/auth/oidc/url', async (req, res) => {
  const requestedId = String(req.query.provider ?? 'google').toLowerCase();
  const provider = getOidcProviderById(requestedId);
  if (!provider) {
    res.status(400).json({
      error: `OAuth 2.0 + OIDC provider "${requestedId}" is not configured yet. Set the provider client credentials in Secrets.`,
      code: 'OIDC_NOT_CONFIGURED',
    });
    return;
  }

  try {
    const meta = await discoverProviderMetadata(provider);
    const redirectUri = getOidcCallbackUrl();
    const deviceId =
      typeof req.query.deviceId === 'string' ? req.query.deviceId.trim().slice(0, 80) : null;

    const { state, browserNonce, oidcNonce, codeChallenge } = createOAuthStateEntry(
      provider.id,
      redirectUri,
      deviceId
    );

    const authUrl = new URL(meta.authorizationEndpoint);
    authUrl.searchParams.set('client_id', provider.clientId);
    authUrl.searchParams.set('redirect_uri', redirectUri);
    authUrl.searchParams.set('response_type', 'code');
    authUrl.searchParams.set('scope', provider.scopes.join(' '));
    authUrl.searchParams.set('state', state);
    authUrl.searchParams.set('nonce', oidcNonce);
    authUrl.searchParams.set('code_challenge', codeChallenge);
    authUrl.searchParams.set('code_challenge_method', 'S256');
    if (provider.id === 'google') {
      authUrl.searchParams.set('prompt', 'select_account');
    }

    res.cookie(OAUTH_NONCE_COOKIE, browserNonce, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/auth/callback',
      maxAge: 10 * 60 * 1000,
    });

    res.json({ url: authUrl.toString(), provider: provider.id, displayName: provider.displayName });
  } catch (err) {
    console.error('[oidc] failed to build authorization URL:', err instanceof Error ? err.message : err);
    res.status(502).json({ error: 'Could not reach the identity provider discovery endpoint.' });
  }
});

async function handleOidcCallback(req: Request, res: Response): Promise<void> {
  const sendHtml = (status: number, ok: boolean, providerName?: string, error?: string) => {
    clearOAuthCookie(res, OAUTH_NONCE_COOKIE, '/auth/callback');
    res.status(status).type('html').send(renderOAuthCallbackHtml({ ok, providerName, error }));
  };

  try {
    const providerError = typeof req.query.error === 'string' ? req.query.error : '';
    if (providerError) {
      sendHtml(400, false, undefined, 'Sign-in was cancelled or denied by the identity provider.');
      return;
    }

    const code = typeof req.query.code === 'string' ? req.query.code : '';
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    if (!code || !state) {
      sendHtml(400, false, undefined, 'Missing authorization code or state parameter.');
      return;
    }

    const stateEntry = consumeOAuthStateEntry(state);
    if (!stateEntry) {
      sendHtml(400, false, undefined, 'Sign-in session expired. Please try again.');
      return;
    }

    const cookieNonce = typeof req.cookies?.[OAUTH_NONCE_COOKIE] === 'string' ? req.cookies[OAUTH_NONCE_COOKIE] : '';
    if (!cookieNonce || !safeEqualStrings(sha256Base64Url(cookieNonce), stateEntry.nonceHash)) {
      sendHtml(403, false, undefined, 'Browser security verification failed. Please retry from Tetragon.');
      return;
    }

    const provider = getOidcProviderById(stateEntry.provider);
    if (!provider) {
      sendHtml(400, false, undefined, 'Identity provider is no longer configured.');
      return;
    }

    const meta = await discoverProviderMetadata(provider);
    const tokenResp = await fetch(meta.tokenEndpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: stateEntry.redirectUri,
        client_id: provider.clientId,
        client_secret: provider.clientSecret,
        code_verifier: stateEntry.codeVerifier,
      }),
    });

    if (!tokenResp.ok) {
      sendHtml(401, false, provider.displayName, 'Could not exchange authorization code with provider.');
      return;
    }

    const tokenJson = (await tokenResp.json()) as { id_token?: string };
    if (!tokenJson.id_token) {
      sendHtml(401, false, provider.displayName, 'Identity provider did not return a signed ID token.');
      return;
    }

    const identity = await verifyOidcIdToken(provider, tokenJson.id_token, stateEntry.oidcNonce);
    const upserted = await upsertOidcAccount(identity, provider.id, req, stateEntry.deviceId);
    if ('error' in upserted) {
      sendHtml(403, false, provider.displayName, upserted.error);
      return;
    }

    const token = issueSessionToken(upserted.acc);
    const refreshToken = issueRefreshToken(upserted.acc);
    const exchangeHandle = createOidcSessionExchange({
      accountId: upserted.acc.id,
      token,
      refreshToken,
    });

    res.cookie(OIDC_EXCHANGE_COOKIE, exchangeHandle, {
      httpOnly: true,
      secure: true,
      sameSite: 'none',
      path: '/api/auth/oidc/session',
      maxAge: 2 * 60 * 1000,
    });

    sendHtml(200, true, provider.displayName);
  } catch (err) {
    console.error('[oidc] callback failed:', err instanceof Error ? err.message : err);
    sendHtml(401, false, undefined, 'Identity verification failed. Please try signing in again.');
  }
}

router.get('/auth/callback', handleOidcCallback);
router.get('/auth/callback/', handleOidcCallback);
router.get('/api/auth/google/callback', handleOidcCallback);

router.post('/api/auth/oidc/session', async (req, res) => {
  // CSRF defense for SameSite=None exchange cookie
  const origin = req.headers.origin;
  if (!isAllowedOAuthOrigin(origin)) {
    res.status(403).json({ error: 'Cross-origin session exchange denied.' });
    return;
  }

  const handle =
    typeof req.cookies?.[OIDC_EXCHANGE_COOKIE] === 'string'
      ? req.cookies[OIDC_EXCHANGE_COOKIE]
      : '';
  clearOAuthCookie(res, OIDC_EXCHANGE_COOKIE, '/api/auth/oidc/session');

  if (!handle) {
    res.status(401).json({ error: 'No pending verified sign-in session found.' });
    return;
  }

  const entry = consumeOidcSessionExchange(handle);
  if (!entry) {
    res.status(401).json({ error: 'Sign-in verification expired. Please try again.' });
    return;
  }

  const { getDb } = await import('../utils/store.ts');
  const acc = getDb().accounts.find((a) => a.id === entry.accountId && a.enabled);
  if (!acc) {
    res.status(403).json({ error: 'Account is unavailable.' });
    return;
  }

  res.json({
    token: entry.token,
    refreshToken: entry.refreshToken,
    account: sanitizeAccount(acc),
  });
});

// Native Android / mobile OIDC ID token verification endpoint
router.post('/api/auth/oidc/mobile-verify', async (req, res) => {
  const providerId = String(req.body?.provider ?? 'google').toLowerCase();
  const idToken = String(req.body?.idToken ?? '').trim();
  const deviceId =
    typeof req.body?.deviceId === 'string' ? req.body.deviceId.trim().slice(0, 80) : null;

  if (!idToken) {
    res.status(400).json({ error: 'ID token is required.' });
    return;
  }

  const provider = getOidcProviderById(providerId);
  if (!provider) {
    res.status(400).json({ error: 'Requested OIDC provider is not configured on this server.' });
    return;
  }

  try {
    const identity = await verifyOidcIdToken(provider, idToken);
    const upserted = await upsertOidcAccount(identity, provider.id, req, deviceId);
    if ('error' in upserted) {
      res.status(403).json({ error: upserted.error });
      return;
    }
    const token = issueSessionToken(upserted.acc);
    const refreshToken = issueRefreshToken(upserted.acc);
    res.json({
      token,
      refreshToken,
      account: sanitizeAccount(upserted.acc),
    });
  } catch (err) {
    console.error('[oidc] mobile-verify failed:', err instanceof Error ? err.message : err);
    res.status(401).json({ error: 'Invalid or expired OpenID Connect ID token.' });
  }
});

export default router;
