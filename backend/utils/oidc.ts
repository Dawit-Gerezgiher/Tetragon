import crypto from 'crypto';
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from 'jose';

export type OidcProviderId = 'google' | 'oidc';

export interface OidcProviderConfig {
  id: OidcProviderId;
  displayName: string;
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  authorizationEndpoint?: string;
  tokenEndpoint?: string;
  jwksUri?: string;
  scopes: string[];
}

interface DiscoveryDoc {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  userinfo_endpoint?: string;
  fetchedAt: number;
}

interface PendingOAuthState {
  provider: OidcProviderId;
  nonceHash: string;
  oidcNonce: string;
  codeVerifier: string;
  redirectUri: string;
  deviceId: string | null;
  expiresAt: number;
}

interface PendingOidcSessionExchange {
  accountId: string;
  token: string;
  refreshToken: string;
  expiresAt: number;
}

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const EXCHANGE_TTL_MS = 2 * 60 * 1000; // 2 minutes
const DISCOVERY_TTL_MS = 60 * 60 * 1000; // 1 hour
const MAX_PENDING_STATES = 5000;

const g = globalThis as unknown as {
  __tetragonOAuthStates?: Map<string, PendingOAuthState>;
  __tetragonOidcExchanges?: Map<string, PendingOidcSessionExchange>;
  __tetragonOidcDiscovery?: Map<string, DiscoveryDoc>;
  __tetragonOidcJwks?: Map<string, ReturnType<typeof createRemoteJWKSet>>;
};

export const OAUTH_NONCE_COOKIE = 'oauth_state_nonce';
export const OIDC_EXCHANGE_COOKIE = 'tetragon_oidc_session';

function cleanEnv(val: string | undefined): string {
  if (!val) return '';
  let s = val.trim();
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    s = s.slice(1, -1).trim();
  }
  return s;
}

export function getPublicAppUrl(): string {
  const raw = cleanEnv(process.env.APP_URL);
  if (raw) {
    try {
      const u = new URL(raw);
      return u.origin;
    } catch {
      // fall through
    }
  }
  const port = Number(process.env.PORT) || 3000;
  return `http://localhost:${port}`;
}

export function getOidcCallbackUrl(): string {
  return `${getPublicAppUrl()}/auth/callback`;
}

function normalizeIssuerUrl(raw: string): string {
  const cleaned = cleanEnv(raw).replace(/\/+$/, '');
  if (!cleaned) return '';
  try {
    const u = new URL(cleaned.startsWith('http') ? cleaned : `https://${cleaned}`);
    const host = u.hostname.toLowerCase();
    if (host === 'google.com' || host === 'www.google.com' || host === 'accounts.google.com') {
      return 'https://accounts.google.com';
    }
    return `${u.origin}${u.pathname}`.replace(/\/+$/, '');
  } catch {
    return cleaned;
  }
}

export function getConfiguredOidcProviders(): OidcProviderConfig[] {
  const providers: OidcProviderConfig[] = [];

  const googleId = cleanEnv(process.env.GOOGLE_CLIENT_ID);
  const googleSecret = cleanEnv(process.env.GOOGLE_CLIENT_SECRET);
  if (googleId && googleSecret && googleId.length > 8 && googleSecret.length > 8) {
    providers.push({
      id: 'google',
      displayName: 'Google',
      issuerUrl: 'https://accounts.google.com',
      clientId: googleId,
      clientSecret: googleSecret,
      authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenEndpoint: 'https://oauth2.googleapis.com/token',
      jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
      scopes: ['openid', 'email', 'profile'],
    });
  }

  const oidcIssuer = normalizeIssuerUrl(process.env.OIDC_ISSUER_URL ?? '');
  const oidcId = cleanEnv(process.env.OIDC_CLIENT_ID);
  const oidcSecret = cleanEnv(process.env.OIDC_CLIENT_SECRET);
  const isDuplicateGoogle =
    providers.some((p) => p.id === 'google') &&
    (oidcIssuer === 'https://accounts.google.com' || oidcId === googleId);

  if (
    !isDuplicateGoogle &&
    oidcIssuer &&
    oidcId &&
    oidcSecret &&
    oidcIssuer.startsWith('http') &&
    oidcId.length > 4 &&
    oidcSecret.length > 4
  ) {
    const isGoogle = oidcIssuer === 'https://accounts.google.com';
    providers.push({
      id: 'oidc',
      displayName: cleanEnv(process.env.OIDC_PROVIDER_NAME) || (isGoogle ? 'Google' : 'OpenID Connect'),
      issuerUrl: oidcIssuer,
      clientId: oidcId,
      clientSecret: oidcSecret,
      ...(isGoogle
        ? {
            authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
            tokenEndpoint: 'https://oauth2.googleapis.com/token',
            jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
          }
        : {}),
      scopes: ['openid', 'email', 'profile'],
    });
  }

  return providers;
}

export function getOidcProviderById(id: string): OidcProviderConfig | null {
  return getConfiguredOidcProviders().find((p) => p.id === id) ?? null;
}

function getStatesMap(): Map<string, PendingOAuthState> {
  if (!g.__tetragonOAuthStates) g.__tetragonOAuthStates = new Map();
  return g.__tetragonOAuthStates;
}

function getExchangesMap(): Map<string, PendingOidcSessionExchange> {
  if (!g.__tetragonOidcExchanges) g.__tetragonOidcExchanges = new Map();
  return g.__tetragonOidcExchanges;
}

function getDiscoveryMap(): Map<string, DiscoveryDoc> {
  if (!g.__tetragonOidcDiscovery) g.__tetragonOidcDiscovery = new Map();
  return g.__tetragonOidcDiscovery;
}

function getJwksClient(jwksUri: string): ReturnType<typeof createRemoteJWKSet> {
  if (!g.__tetragonOidcJwks) g.__tetragonOidcJwks = new Map();
  let client = g.__tetragonOidcJwks.get(jwksUri);
  if (!client) {
    client = createRemoteJWKSet(new URL(jwksUri));
    g.__tetragonOidcJwks.set(jwksUri, client);
  }
  return client;
}

export function sha256Base64Url(input: string): string {
  return crypto.createHash('sha256').update(input).digest('base64url');
}

export function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && crypto.timingSafeEqual(bufA, bufB);
}

export function createOAuthStateEntry(provider: OidcProviderId, redirectUri: string, deviceId: string | null) {
  const states = getStatesMap();
  const now = Date.now();
  for (const [k, v] of states.entries()) {
    if (v.expiresAt <= now) states.delete(k);
  }
  if (states.size >= MAX_PENDING_STATES) {
    const oldest = states.keys().next().value;
    if (oldest) states.delete(oldest);
  }

  const state = crypto.randomBytes(24).toString('base64url');
  const browserNonce = crypto.randomBytes(32).toString('base64url');
  const oidcNonce = crypto.randomBytes(24).toString('base64url');
  const codeVerifier = crypto.randomBytes(32).toString('base64url');
  const codeChallenge = sha256Base64Url(codeVerifier);

  states.set(state, {
    provider,
    nonceHash: sha256Base64Url(browserNonce),
    oidcNonce,
    codeVerifier,
    redirectUri,
    deviceId,
    expiresAt: now + STATE_TTL_MS,
  });

  return { state, browserNonce, oidcNonce, codeChallenge };
}

export function consumeOAuthStateEntry(state: string): PendingOAuthState | null {
  const states = getStatesMap();
  const entry = states.get(state);
  states.delete(state); // Always single-use
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry;
}

export function createOidcSessionExchange(data: {
  accountId: string;
  token: string;
  refreshToken: string;
}): string {
  const map = getExchangesMap();
  const now = Date.now();
  for (const [k, v] of map.entries()) {
    if (v.expiresAt <= now) map.delete(k);
  }
  const handle = crypto.randomBytes(32).toString('base64url');
  map.set(handle, {
    ...data,
    expiresAt: now + EXCHANGE_TTL_MS,
  });
  return handle;
}

export function consumeOidcSessionExchange(handle: string): PendingOidcSessionExchange | null {
  const map = getExchangesMap();
  const entry = map.get(handle);
  map.delete(handle); // Strictly single-use
  if (!entry || entry.expiresAt <= Date.now()) return null;
  return entry;
}

export async function discoverProviderMetadata(provider: OidcProviderConfig): Promise<{
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
}> {
  if (provider.authorizationEndpoint && provider.tokenEndpoint && provider.jwksUri) {
    return {
      issuer: provider.issuerUrl,
      authorizationEndpoint: provider.authorizationEndpoint,
      tokenEndpoint: provider.tokenEndpoint,
      jwksUri: provider.jwksUri,
    };
  }

  const cache = getDiscoveryMap();
  const cached = cache.get(provider.issuerUrl);
  if (cached && Date.now() - cached.fetchedAt < DISCOVERY_TTL_MS) {
    return {
      issuer: cached.issuer,
      authorizationEndpoint: cached.authorization_endpoint,
      tokenEndpoint: cached.token_endpoint,
      jwksUri: cached.jwks_uri,
    };
  }

  const url = `${provider.issuerUrl}/.well-known/openid-configuration`;
  const resp = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!resp.ok) {
    throw new Error(`OIDC discovery failed with status ${resp.status}`);
  }
  const doc = (await resp.json()) as Partial<DiscoveryDoc>;
  if (!doc.issuer || !doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) {
    throw new Error('OIDC discovery metadata missing required endpoints.');
  }
  cache.set(provider.issuerUrl, {
    issuer: doc.issuer,
    authorization_endpoint: doc.authorization_endpoint,
    token_endpoint: doc.token_endpoint,
    jwks_uri: doc.jwks_uri,
    userinfo_endpoint: doc.userinfo_endpoint,
    fetchedAt: Date.now(),
  });
  return {
    issuer: doc.issuer,
    authorizationEndpoint: doc.authorization_endpoint,
    tokenEndpoint: doc.token_endpoint,
    jwksUri: doc.jwks_uri,
  };
}

export interface VerifiedOidcIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
  issuer: string;
}

export async function verifyOidcIdToken(
  provider: OidcProviderConfig,
  idToken: string,
  expectedNonce?: string
): Promise<VerifiedOidcIdentity> {
  const meta = await discoverProviderMetadata(provider);
  const jwks = getJwksClient(meta.jwksUri);

  // Google accepts both https://accounts.google.com and accounts.google.com
  const issuerCheck =
    provider.id === 'google'
      ? ['https://accounts.google.com', 'accounts.google.com']
      : meta.issuer;

  const { payload } = await jwtVerify(idToken, jwks, {
    issuer: issuerCheck,
    audience: provider.clientId,
    clockTolerance: 30,
  });

  const claims = payload as JWTPayload & {
    email?: string;
    email_verified?: boolean | string;
    name?: string;
    given_name?: string;
    nonce?: string;
  };

  if (expectedNonce && (!claims.nonce || !safeEqualStrings(claims.nonce, expectedNonce))) {
    throw new Error('OIDC nonce verification failed.');
  }

  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : '';
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
  if (!claims.sub || !email || !email.includes('@')) {
    throw new Error('ID token is missing required sub or email claim.');
  }
  if (!emailVerified) {
    throw new Error('Your identity provider has not verified this email address.');
  }

  const rawName =
    (typeof claims.name === 'string' && claims.name.trim()) ||
    (typeof claims.given_name === 'string' && claims.given_name.trim()) ||
    email.split('@')[0];

  return {
    sub: claims.sub,
    email,
    emailVerified,
    displayName: rawName.slice(0, 40),
    issuer: meta.issuer,
  };
}

export function isAllowedOAuthOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    const reqOrigin = new URL(originHeader).origin;
    const expectedOrigin = getPublicAppUrl();
    if (reqOrigin === expectedOrigin) return true;
    const host = new URL(reqOrigin).hostname;
    if (host === 'localhost' || host === '127.0.0.1') return true;
    const extra = (process.env.ALLOWED_ORIGINS ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    return extra.includes(reqOrigin);
  } catch {
    return false;
  }
}

export function escapeJsonForScript(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function renderOAuthCallbackHtml(opts: {
  ok: boolean;
  providerName?: string;
  error?: string;
}): string {
  const payload = opts.ok
    ? { type: 'OAUTH_AUTH_SUCCESS', provider: opts.providerName || 'OIDC' }
    : { type: 'OAUTH_AUTH_ERROR', error: opts.error || 'Authentication could not be completed.' };

  const title = opts.ok ? 'Sign-in verified' : 'Sign-in failed';
  const bodyText = opts.ok
    ? 'Verified! Returning you to Tetragon...'
    : opts.error || 'Authentication failed. You may close this window.';
  const targetOrigin = getPublicAppUrl();

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} — Tetragon</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0f172a; color: #f8fafc; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
    .card { max-width: 360px; background: #1e293b; border: 1px solid #334155; border-radius: 16px; padding: 24px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 14px; color: #cbd5e1; margin: 0; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${title}</h1>
    <p>${bodyText.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
  </div>
  <script>
    (function () {
      var msg = ${escapeJsonForScript(payload)};
      var origin = ${escapeJsonForScript(targetOrigin)};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(msg, origin);
        }
      } catch (e) {}
      setTimeout(function () { window.close(); }, ${opts.ok ? 120 : 1200});
    })();
  </script>
</body>
</html>`;
}
