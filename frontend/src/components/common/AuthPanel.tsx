import React, { useState } from 'react';
import { Lock, ShieldCheck, UserPlus, LogIn, X } from 'lucide-react';
import { api, setRefreshToken, setSessionToken, type ServerSafeAccount } from '../../services/api';

interface AuthPanelProps {
  superAdminClaimed: boolean;
  onAuthenticated: (account: ServerSafeAccount, token: string) => void;
  onClose?: () => void;
  title?: string;
}

export const AuthPanel: React.FC<AuthPanelProps> = ({
  superAdminClaimed,
  onAuthenticated,
  onClose,
  title,
}) => {
  const [mode, setMode] = useState<'SETUP' | 'LOGIN' | 'REGISTER'>(
    superAdminClaimed ? 'LOGIN' : 'SETUP'
  );
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      let res: { token: string; refreshToken?: string; account: ServerSafeAccount };
      if (mode === 'SETUP') {
        res = await api.bootstrapSuperAdmin({ email, displayName, password, phone });
      } else if (mode === 'REGISTER') {
        res = await api.register({ email, displayName, password, phone });
      } else {
        res = await api.login({ email, password });
      }
      setSessionToken(res.token);
      setRefreshToken(res.refreshToken ?? null);
      onAuthenticated(res.account, res.token);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="bg-[#121B2E] border border-slate-700/80 rounded-2xl p-6 max-w-md w-full shadow-2xl"
      role="dialog"
      aria-modal="true"
      aria-label={title ?? 'Account Sign In'}
    >
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <div className="flex items-center gap-2 text-[#2DD4BF] mb-1">
            {mode === 'SETUP' ? <ShieldCheck className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            <h2 className="font-display text-lg font-bold text-white">
              {title ??
                (mode === 'SETUP'
                  ? 'First-Run Super Admin Setup'
                  : mode === 'REGISTER'
                  ? 'Create Tetragon Account'
                  : 'Sign In to Tetragon')}
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            {mode === 'SETUP'
              ? 'No Super Admin exists yet. Claim ownership once — passwords are salted and hashed with scrypt and locked permanently.'
              : 'Accounts are saved securely only when you sign up. Sessions stay in memory.'}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
            aria-label="Close sign-in dialog"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {superAdminClaimed ? (
        <div className="flex gap-1 bg-[#0B1220] p-1 rounded-xl border border-slate-800 mb-4">
          <button
            type="button"
            onClick={() => {
              setMode('LOGIN');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mode === 'LOGIN' ? 'bg-[#2DD4BF] text-[#0B1220]' : 'text-slate-300 hover:text-white'
            }`}
          >
            <LogIn className="w-3.5 h-3.5" /> Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('REGISTER');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg flex items-center justify-center gap-1.5 transition cursor-pointer ${
              mode === 'REGISTER' ? 'bg-[#2DD4BF] text-[#0B1220]' : 'text-slate-300 hover:text-white'
            }`}
          >
            <UserPlus className="w-3.5 h-3.5" /> Register
          </button>
        </div>
      ) : (
        <div className="flex gap-1 bg-[#0B1220] p-1 rounded-xl border border-slate-800 mb-4">
          <button
            type="button"
            onClick={() => {
              setMode('SETUP');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
              mode === 'SETUP' ? 'bg-[#F59E0B] text-[#0B1220]' : 'text-slate-300 hover:text-white'
            }`}
          >
            Claim Super Admin
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('REGISTER');
              setError(null);
            }}
            className={`flex-1 py-2 text-xs font-semibold rounded-lg transition cursor-pointer ${
              mode === 'REGISTER' ? 'bg-[#2DD4BF] text-[#0B1220]' : 'text-slate-300 hover:text-white'
            }`}
          >
            Player Register
          </button>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3">
        {(mode === 'SETUP' || mode === 'REGISTER') && (
          <div>
            <label htmlFor="auth-display-name" className="block text-[11px] font-medium text-slate-400 mb-1">
              Display Name
            </label>
            <input
              id="auth-display-name"
              type="text"
              required
              minLength={2}
              autoComplete="name"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={mode === 'SETUP' ? 'Dawit (Super Admin)' : 'Your player name'}
              className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-sm text-white focus:border-[#2DD4BF] outline-none"
            />
          </div>
        )}

        <div>
          <label htmlFor="auth-email" className="block text-[11px] font-medium text-slate-400 mb-1">
            Email Address
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-sm text-white focus:border-[#2DD4BF] outline-none"
          />
        </div>

        {(mode === 'SETUP' || mode === 'REGISTER') && (
          <div>
            <label htmlFor="auth-phone" className="block text-[11px] font-medium text-slate-400 mb-1">
              Phone <span className="text-slate-500">(optional, used for bank matching)</span>
            </label>
            <input
              id="auth-phone"
              type="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+251 9..."
              className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-sm text-white focus:border-[#2DD4BF] outline-none"
            />
          </div>
        )}

        <div>
          <label htmlFor="auth-password" className="block text-[11px] font-medium text-slate-400 mb-1">
            Password{' '}
            {mode !== 'LOGIN' && <span className="text-slate-500">(minimum 8 characters)</span>}
          </label>
          <input
            id="auth-password"
            type="password"
            required
            minLength={mode === 'LOGIN' ? 1 : 8}
            autoComplete={mode === 'LOGIN' ? 'current-password' : 'new-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-sm text-white focus:border-[#2DD4BF] outline-none"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2"
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={busy}
          className={`w-full py-2.5 rounded-xl font-semibold text-sm transition disabled:opacity-50 cursor-pointer ${
            mode === 'SETUP'
              ? 'bg-[#F59E0B] hover:bg-amber-400 text-[#0B1220]'
              : 'bg-[#2DD4BF] hover:bg-teal-300 text-[#0B1220]'
          }`}
        >
          {busy
            ? 'Working…'
            : mode === 'SETUP'
            ? 'Create Super Admin Account'
            : mode === 'REGISTER'
            ? 'Create Account'
            : 'Sign In'}
        </button>
      </form>
    </div>
  );
};
