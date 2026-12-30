import { useEffect, useState } from 'react';
import { ArrowRight, Loader2, LogIn, Radio, Users } from 'lucide-react';
import { api, setSessionToken, type PublicRoomInfo, type ServerSafeAccount } from '../services/api';

interface OnlineInviteGateProps {
  inviteCode?: string;
  onAuthenticated: (account: ServerSafeAccount) => void;
  onOpenSignIn: () => void;
  onNotify: (msg: string, tone?: 'ok' | 'err' | 'warn') => void;
}

export function OnlineInviteGate({
  inviteCode = '',
  onAuthenticated,
  onOpenSignIn,
  onNotify,
}: OnlineInviteGateProps) {
  const [nickname, setNickname] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [preview, setPreview] = useState<PublicRoomInfo | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  useEffect(() => {
    const clean = inviteCode.trim().toUpperCase();
    if (!clean) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    setLoadingPreview(true);
    api
      .roomPreview(clean)
      .then((info) => {
        if (!cancelled) setPreview(info);
      })
      .catch(() => {
        if (!cancelled) setPreview(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [inviteCode]);

  const handleGuestPlay = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = nickname.trim();
    if (clean.length < 2) {
      onNotify('Enter a nickname of at least 2 characters.', 'warn');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.guestLogin(clean);
      setSessionToken(res.token);
      onAuthenticated(res.account);
      onNotify(
        inviteCode ? `Joining room ${inviteCode.toUpperCase()} as ${clean}…` : `Welcome, ${clean}! Online lobby ready.`,
        'ok'
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not join online.', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-lg mx-auto py-8 px-2 space-y-4">
      <div className="bg-[#121B2E] border border-white/[0.1] rounded-2xl p-6 space-y-5">
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-2 text-xs font-mono text-teal-300">
            <Radio className="w-3.5 h-3.5" />
            {inviteCode ? `FRIEND INVITE · ROOM ${inviteCode.toUpperCase()}` : 'PLAY ONLINE WITH FRIENDS'}
          </div>
          <h3 className="font-display text-2xl font-bold text-white">
            {inviteCode ? 'Join Your Friend’s Game' : 'Play With Anyone, Anywhere'}
          </h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            Enter a nickname to jump straight into a free live online room—no account created or saved. To play real-money matches, access your Wallet, earn ranked ratings, or join clans, sign in or register.
          </p>
        </div>

        {/* Live invite preview */}
        {inviteCode && (
          <div className="rounded-xl bg-[#0B1220] border border-white/[0.08] p-4">
            {loadingPreview ? (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-300" /> Checking room {inviteCode.toUpperCase()}…
              </div>
            ) : preview?.status === 'OPEN' ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-white truncate">{preview.title}</span>
                  <span className="text-xs font-mono text-teal-300">OPEN</span>
                </div>
                <div className="text-xs text-slate-400 font-mono">
                  Host {preview.hostName} · {preview.seatedCount}/{preview.maxPlayers} seated · {preview.gridSize}×{preview.gridSize} ·{' '}
                  {preview.turnDurationSec}s
                </div>
                {(preview.entryFeeEtb ?? 0) > 0 && (
                  <div className="rounded-lg bg-amber-500/10 border border-amber-400/35 px-3 py-2 text-xs text-amber-200 space-y-0.5">
                    <div className="font-semibold">
                      Real-Money Match · Entry {preview.entryFeeEtb?.toLocaleString()} ETB
                    </div>
                    <div className="text-[11px] font-mono text-amber-100/80">
                      Current Pot: {(preview.totalEscrowedEtb ?? 0).toLocaleString()} ETB · Winner:{' '}
                      {(preview.winnerPrizeEtb ?? 0).toLocaleString()} ETB ({preview.platformFeePercent ?? 10}% fee)
                    </div>
                    <div className="text-[11px] text-amber-200/90">
                      Guest accounts start at 0 ETB — use <strong>Sign In / Register</strong> below to join with your funded wallet.
                    </div>
                  </div>
                )}
              </div>
            ) : preview?.status === 'PLAYING' ? (
              <div className="text-xs text-amber-300">
                Room {inviteCode.toUpperCase()} is already playing. You can still enter the lobby to create a new room or join another match.
              </div>
            ) : preview?.status === 'FULL' ? (
              <div className="text-xs text-amber-300">
                Room {inviteCode.toUpperCase()} is currently full. Enter your name to join another open room.
              </div>
            ) : (
              <div className="text-xs text-slate-400">
                Room {inviteCode.toUpperCase()} wasn&apos;t found yet—it may have ended, or you can double-check the code inside the lobby.
              </div>
            )}
          </div>
        )}

        <form onSubmit={handleGuestPlay} className="space-y-3">
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-teal-300" /> Your Display Name
            </span>
            <input
              type="text"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={24}
              placeholder="e.g. Abel, Sara, Player"
              autoFocus
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#0B1220] border border-white/[0.12] text-sm text-white placeholder:text-slate-500 outline-none focus:border-teal-400"
            />
          </label>
          <button
            type="submit"
            disabled={submitting || nickname.trim().length < 2}
            className="w-full inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-sm font-bold disabled:opacity-50 cursor-pointer"
          >
            {submitting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <>
                {inviteCode ? `Join Room ${inviteCode.toUpperCase()}` : 'Enter Online Lobby'}
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>

        <div className="pt-3 border-t border-white/[0.06] flex items-center justify-between gap-3">
          <span className="text-xs text-slate-400">Have an account?</span>
          <button
            type="button"
            onClick={onOpenSignIn}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg border border-white/[0.12] hover:border-teal-400/50 text-xs font-semibold text-white cursor-pointer"
          >
            <LogIn className="w-3.5 h-3.5" /> Sign In / Register
          </button>
        </div>
      </div>
    </div>
  );
}
