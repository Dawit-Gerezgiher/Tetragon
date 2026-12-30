import { useEffect, useState } from 'react';
import { Award, Check, Coins, KeyRound, Loader2, ShieldCheck, Trophy, Users } from 'lucide-react';
import { TERRITORY_MILESTONES } from '../domain/catalog';
import { getBannerBackground, getEquippedCosmetic, getFrameStyle } from '../domain/cosmetics';
import { getRankProgress, getRankTier } from '../game/glicko2';
import { AppState } from '../game/types';
import {
  api,
  getRefreshToken,
  setRefreshToken,
  setSessionToken,
  type ServerSafeAccount,
} from '../services/api';

interface SocialViewProps {
  appState: AppState;
  authAccount: ServerSafeAccount | null;
  onAuthAccountUpdated?: (acc: ServerSafeAccount) => void;
  onRequestSignIn?: () => void;
  onCreateClan: (name: string, tag: string, description: string) => { ok: boolean; error?: string };
  onJoinClan: (clanId: string) => void;
  onLeaveClan: () => void;
  onDonateClan: (amount: number) => { ok: boolean; error?: string };
  onTriggerClanRollover: () => void;
  onUpdateAccount: (patch: { displayName?: string; email?: string; locale?: string }) => void;
  onRotateSession: (nextVersion?: number) => void;
}

const RANK_LADDER = [
  { tier: 'Bronze', range: '< 1200' },
  { tier: 'Silver', range: '1200–1499' },
  { tier: 'Gold', range: '1500–1799' },
  { tier: 'Diamond', range: '1800–2099' },
  { tier: 'Master', range: '2100+' },
];

export function SocialView({
  appState,
  authAccount,
  onAuthAccountUpdated,
  onRequestSignIn,
  onCreateClan,
  onJoinClan,
  onLeaveClan,
  onDonateClan,
  onTriggerClanRollover,
  onUpdateAccount,
  onRotateSession,
}: SocialViewProps) {
  const [section, setSection] = useState<'rank' | 'clans' | 'profile'>('rank');
  const [clanName, setClanName] = useState('');
  const [clanTag, setClanTag] = useState('');
  const [clanDesc, setClanDesc] = useState('');
  const [clanMsg, setClanMsg] = useState<string | null>(null);
  const [donateAmt, setDonateAmt] = useState(50);

  // Session security state
  const [refreshBusy, setRefreshBusy] = useState(false);
  const [authFeedback, setAuthFeedback] = useState<{ tone: 'ok' | 'err' | 'warn'; text: string } | null>(null);

  // OTP sandbox state (Increment 2.1)
  const [otpRequested, setOtpRequested] = useState(false);
  const [otpInput, setOtpInput] = useState('');
  const [otpAttempts, setOtpAttempts] = useState(0);
  const [otpStatus, setOtpStatus] = useState<string | null>(null);
  const [displayNameDraft, setDisplayNameDraft] = useState(authAccount?.displayName ?? appState.account.displayName);
  const [emailDraft, setEmailDraft] = useState(authAccount?.email ?? appState.account.email);

  useEffect(() => {
    if (authAccount) {
      setDisplayNameDraft(authAccount.displayName);
      setEmailDraft(authAccount.email);
    }
  }, [authAccount]);

  const handleRotateSessionReal = async () => {
    setAuthFeedback(null);
    if (!authAccount) {
      setAuthFeedback({ tone: 'warn', text: 'Sign in first to rotate a real server session.' });
      onRequestSignIn?.();
      return;
    }
    const refreshToken = getRefreshToken();
    if (!refreshToken) {
      setAuthFeedback({
        tone: 'warn',
        text: 'No refresh token is in memory for this session. Sign out and sign back in with email & password to issue a rotatable refresh token.',
      });
      return;
    }
    setRefreshBusy(true);
    try {
      const res = await api.refreshSession(refreshToken);
      setSessionToken(res.token);
      setRefreshToken(res.refreshToken);
      onAuthAccountUpdated?.(res.account);
      onRotateSession(res.account.refreshTokenVersion);
      setAuthFeedback({
        tone: 'ok',
        text: `Session rotated on server. Refresh token version is now v${res.account.refreshTokenVersion ?? 1}.`,
      });
    } catch (err) {
      setAuthFeedback({
        tone: 'err',
        text: err instanceof Error ? err.message : 'Session rotation failed.',
      });
    } finally {
      setRefreshBusy(false);
    }
  };

  const rankInfo = getRankProgress(appState.rating);
  const activeClan = appState.clans.find((c) => c.id === appState.activeClanId) ?? null;
  const sortedClans = [...appState.clans].sort((a, b) => b.weeklyHomes - a.weeklyHomes);

  const equippedMap = authAccount?.equippedCosmetics ?? appState.equippedCosmetics;
  const frameItem = getEquippedCosmetic(equippedMap, 'BADGE_FRAME');
  const titleItem = getEquippedCosmetic(equippedMap, 'TITLE');
  const bannerItem = getEquippedCosmetic(equippedMap, 'VICTORY_BANNER');
  const lineSkinItem = getEquippedCosmetic(equippedMap, 'LINE_SKIN');
  const homeFxItem = getEquippedCosmetic(equippedMap, 'HOME_EFFECT');
  const boardThemeItem = getEquippedCosmetic(equippedMap, 'BOARD_THEME');

  const leaderboard = [
    { name: appState.account.displayName, rating: appState.rating, rd: appState.rd, matches: appState.wins + appState.losses, isYou: true },
    { name: 'Kira_V', rating: 2145, rd: 62, matches: 88, isYou: false },
    { name: 'AtlasGrid', rating: 1938, rd: 74, matches: 61, isYou: false },
    { name: 'Rami_D', rating: 1712, rd: 85, matches: 43, isYou: false },
    { name: 'BlueLine', rating: 1480, rd: 102, matches: 29, isYou: false },
    { name: 'TempoK', rating: 1295, rd: 118, matches: 17, isYou: false },
  ].sort((a, b) => b.rating - a.rating);

  const handleOtpVerify = () => {
    if (otpAttempts >= 5) {
      setOtpStatus('ERR_AUTH_OTP_ATTEMPTS: Max 5 attempts exceeded. Request a new code.');
      return;
    }
    if (otpInput === '123456') {
      setOtpStatus('Email OTP verified! Session issued (access 15m, refresh 30d).');
      onUpdateAccount({ email: emailDraft });
      onRotateSession();
    } else {
      setOtpAttempts((a) => a + 1);
      setOtpStatus(`Invalid code (demo code: 123456). Attempt ${otpAttempts + 1}/5.`);
    }
  };

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
      <div className="border-b border-white/[0.08] pb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-white tracking-tight">Social, Rank & Account</h1>
          <p className="text-sm text-slate-400 mt-1">
            Glicko-2 ladder, 200-home Territory Map, Tetragon clans with shared coin pools, and full account/session controls.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#121B2E] border border-white/[0.08] rounded-lg w-fit">
          {[
            { id: 'rank' as const, label: 'Rank & Territory' },
            { id: 'clans' as const, label: 'Tetragon Clans' },
            { id: 'profile' as const, label: 'Profile & Auth' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                section === t.id ? 'bg-[#1D2A44] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* RANK & TERRITORY */}
      {section === 'rank' && (
        <div className="flex flex-col gap-6">
          {/* Territory Map (Increment 3.4: 200 homes with milestones at 10, 25, 50, 100, 200) */}
          <section className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-white">Season Territory Map</h2>
              <span className="text-xs font-mono tabular-nums text-teal-300">
                {appState.totalHomesClaimed} / 200 homes claimed
              </span>
            </div>

            <div className="grid grid-cols-10 sm:grid-cols-20 gap-1">
              {Array.from({ length: 200 }).map((_, idx) => {
                const filled = idx < appState.totalHomesClaimed;
                const isMilestone = [9, 24, 49, 99, 199].includes(idx);
                return (
                  <div
                    key={idx}
                    title={`Home ${idx + 1}`}
                    className={`aspect-square rounded-[2px] ${
                      filled
                        ? isMilestone ? 'bg-amber-400' : 'bg-teal-400/85'
                        : isMilestone ? 'bg-[#0B1220] border border-amber-500/45' : 'bg-[#0B1220] border border-white/[0.04]'
                    }`}
                  />
                );
              })}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2">
              {TERRITORY_MILESTONES.map((m) => {
                const claimed = appState.claimedMilestones.includes(m.at);
                return (
                  <div key={m.at} className={`rounded-lg p-3 border ${claimed ? 'bg-teal-400/10 border-teal-400/30' : 'bg-[#0B1220] border-white/[0.06]'}`}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-semibold text-white">{m.at} homes</span>
                      {claimed && <Check className="w-3.5 h-3.5 text-teal-300" />}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5">{m.label}</div>
                    <div className="text-[11px] text-amber-300 font-mono mt-1">
                      +{m.coins} coins{m.cosmeticId ? ' + item' : ''}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Leaderboard */}
            <section className="lg:col-span-7 bg-[#121B2E] border border-white/[0.08] rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Global Glicko-2 Leaderboard</h2>
                <span className="text-xs text-slate-400">Loss-aversion shield active</span>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0E1626] text-slate-400 border-b border-white/[0.06]">
                  <tr>
                    <th className="px-5 py-3 font-medium">Player</th>
                    <th className="px-5 py-3 font-medium">Tier</th>
                    <th className="px-5 py-3 font-medium">Rating</th>
                    <th className="px-5 py-3 font-medium">RD</th>
                    <th className="px-5 py-3 font-medium">Matches</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {leaderboard.map((row, i) => (
                    <tr key={row.name} className={row.isYou ? 'bg-teal-400/[0.06]' : undefined}>
                      <td className="px-5 py-3 text-white font-medium">
                        <div className="flex items-center gap-2.5">
                          <span className="font-mono text-slate-400 w-4">{i + 1}.</span>
                          {row.isYou ? (
                            <span
                              className="w-7 h-7 rounded-full bg-[#0B1220] border-2 flex items-center justify-center text-[10px] font-bold text-white shrink-0"
                              style={getFrameStyle(frameItem)}
                            >
                              {row.name.slice(0, 2).toUpperCase()}
                            </span>
                          ) : (
                            <span className="w-7 h-7 rounded-full bg-[#1D2A44] flex items-center justify-center text-[10px] font-bold text-slate-300 shrink-0">
                              {row.name.slice(0, 2).toUpperCase()}
                            </span>
                          )}
                          <div className="min-w-0">
                            <div className="truncate">
                              {row.name} {row.isYou ? '(You)' : ''}
                            </div>
                            {row.isYou && titleItem && (
                              <div className="text-[10px] font-semibold truncate" style={{ color: titleItem.colorHex }}>
                                {titleItem.titleText ?? titleItem.name}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-amber-300">{getRankTier(row.rating)}</td>
                      <td className="px-5 py-3 font-mono tabular-nums text-white font-semibold">{row.rating}</td>
                      <td className="px-5 py-3 font-mono tabular-nums text-slate-400">{row.rd}</td>
                      <td className="px-5 py-3 font-mono tabular-nums text-slate-400">{row.matches}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            {/* Rank Ladder */}
            <section className="lg:col-span-5 bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Trophy className="w-4 h-4 text-amber-400" />
                <h2 className="text-base font-semibold text-white">Rank Ladder & Streaks</h2>
              </div>
              <div className="divide-y divide-white/[0.05]">
                {RANK_LADDER.map((r) => {
                  const isCurr = r.tier === rankInfo.current;
                  return (
                    <div key={r.tier} className="py-2 flex items-center justify-between text-sm">
                      <span className={isCurr ? 'text-amber-300 font-semibold' : 'text-slate-300'}>
                        {r.tier}{isCurr ? ' · Current' : ''}
                      </span>
                      <span className="font-mono text-xs text-slate-400">{r.range}</span>
                    </div>
                  );
                })}
              </div>
              <div className="text-xs text-slate-400 pt-2 border-t border-white/[0.06] leading-relaxed">
                3-win streak multiplies rank points by <span className="text-white font-mono">1.5×</span>; 5-win streak by <span className="text-white font-mono">2.0×</span>. Home Streak Fire adds <span className="text-amber-300 font-mono">+50%</span> and grants a random power-up.
              </div>
            </section>
          </div>
        </div>
      )}

      {/* TETRAGON CLANS (BASIC + FULL) */}
      {section === 'clans' && (
        <div className="flex flex-col gap-6">
          {!appState.flags.FEATURE_CLANS && (
            <div className="rounded-lg px-4 py-3 text-xs bg-amber-500/10 border border-amber-500/30 text-amber-200">
              FEATURE_CLANS is disabled in Feature Flags.
            </div>
          )}

          {clanMsg && (
            <div className="rounded-lg px-4 py-2.5 text-xs bg-[#121B2E] border border-white/[0.12] text-teal-200">
              {clanMsg}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Active Clan or Create Clan */}
            <section className="lg:col-span-5 bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
              {activeClan ? (
                <>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-mono text-teal-300">[{activeClan.tag}] · {activeClan.weekKey}</div>
                      <h2 className="text-xl font-bold text-white mt-0.5">{activeClan.name}</h2>
                      <p className="text-xs text-slate-400 mt-1">{activeClan.description}</p>
                    </div>
                    <Users className="w-5 h-5 text-slate-400 shrink-0" />
                  </div>

                  <div className="grid grid-cols-3 gap-3 py-3 border-y border-white/[0.06]">
                    <div>
                      <div className="text-[11px] text-slate-400">Members</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-white">
                        {activeClan.members.length}/{activeClan.maxMembers}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Weekly Homes</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-teal-300">
                        {activeClan.weeklyHomes}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-slate-400">Coin Pool</div>
                      <div className="text-lg font-bold font-mono tabular-nums text-amber-300">
                        {activeClan.coinPool}
                      </div>
                    </div>
                  </div>

                  {/* Donate to Clan Pool (500/day, 10k/week cap per Increment 3.6) */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-300 font-medium">Donate Line Coins</span>
                      <span className="text-slate-400 font-mono tabular-nums">
                        {appState.dailyDonatedCoins}/500 today
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        min={10}
                        max={500}
                        step={10}
                        value={donateAmt}
                        onChange={(e) => setDonateAmt(Number(e.target.value))}
                        className="w-28 px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-xs font-mono text-white"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const res = onDonateClan(donateAmt);
                          setClanMsg(res.ok ? `Donated ${donateAmt} Line Coins to ${activeClan.name}.` : res.error ?? 'Donation failed.');
                        }}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B1220] text-xs font-semibold cursor-pointer"
                      >
                        <Coins className="w-3.5 h-3.5" /> Donate
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        onTriggerClanRollover();
                        setClanMsg('Weekly rollover executed: top-3 clans awarded CLAN_BADGE + 10% pro-rata pool bonus.');
                      }}
                      className="flex-1 py-2 px-3 rounded-lg bg-teal-400/15 border border-teal-400/35 text-teal-300 text-xs font-semibold hover:bg-teal-400/20 cursor-pointer"
                    >
                      Run Weekly Rollover
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onLeaveClan();
                        setClanMsg('Left clan.');
                      }}
                      className="py-2 px-3 rounded-lg border border-white/[0.12] text-slate-300 text-xs font-medium hover:bg-white/[0.04] cursor-pointer"
                    >
                      Leave
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <h2 className="text-lg font-semibold text-white">Create a Clan</h2>
                  <div className="flex flex-col gap-3">
                    <input
                      type="text"
                      placeholder="Clan name (unique)"
                      value={clanName}
                      onChange={(e) => setClanName(e.target.value)}
                      className="px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-sm text-white placeholder:text-slate-500"
                    />
                    <input
                      type="text"
                      placeholder="Tag (3–5 chars, e.g. GMB)"
                      maxLength={5}
                      value={clanTag}
                      onChange={(e) => setClanTag(e.target.value.toUpperCase())}
                      className="px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-sm font-mono text-white placeholder:text-slate-500"
                    />
                    <input
                      type="text"
                      placeholder="Short description"
                      value={clanDesc}
                      onChange={(e) => setClanDesc(e.target.value)}
                      className="px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-sm text-white placeholder:text-slate-500"
                    />
                    <button
                      type="button"
                      disabled={!appState.flags.FEATURE_CLANS}
                      onClick={() => {
                        const res = onCreateClan(clanName, clanTag, clanDesc);
                        if (res.ok) {
                          setClanName('');
                          setClanTag('');
                          setClanDesc('');
                          setClanMsg('Clan created and joined as Owner.');
                        } else {
                          setClanMsg(res.error ?? 'Could not create clan.');
                        }
                      }}
                      className="py-2.5 px-4 rounded-lg bg-teal-400 hover:bg-teal-300 disabled:opacity-40 text-[#0B1220] text-sm font-semibold cursor-pointer"
                    >
                      Create Clan
                    </button>
                  </div>
                </>
              )}
            </section>

            {/* Weekly Clan Leaderboard */}
            <section className="lg:col-span-7 bg-[#121B2E] border border-white/[0.08] rounded-xl overflow-hidden">
              <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
                <h2 className="text-base font-semibold text-white">Weekly Tetragon Clans Leaderboard</h2>
                <span className="text-xs text-slate-400">Ranked by collective homes</span>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {sortedClans.map((c, idx) => {
                  const isMine = c.id === appState.activeClanId;
                  return (
                    <div key={c.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <div className="flex items-center gap-2 text-xs text-slate-400">
                          <span className="font-mono text-amber-300">#{idx + 1}</span>
                          <span className="font-mono">[{c.tag}]</span>
                          <span>·</span>
                          <span>{c.members.length}/{c.maxMembers} members</span>
                        </div>
                        <div className="text-base font-semibold text-white mt-0.5">{c.name}</div>
                        <div className="text-xs text-slate-400 mt-0.5">
                          Pool: {c.coinPool} Line Coins · {c.weeklyHomes} homes this week
                        </div>
                      </div>
                      {!isMine ? (
                        <button
                          type="button"
                          disabled={!appState.flags.FEATURE_CLANS || c.members.length >= c.maxMembers}
                          onClick={() => {
                            onJoinClan(c.id);
                            setClanMsg(`Joined ${c.name} (auto-left previous clan per v3 §2.10).`);
                          }}
                          className="px-3.5 py-2 rounded-lg border border-white/[0.12] hover:border-teal-400/50 text-xs font-semibold text-white cursor-pointer disabled:opacity-40 whitespace-nowrap"
                        >
                          Join Clan
                        </button>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-teal-300 whitespace-nowrap">
                          <Award className="w-3.5 h-3.5" /> Your Clan
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* PROFILE & AUTH (Increment 2.1) */}
      {section === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <section className="bg-[#121B2E] border border-white/[0.08] rounded-xl overflow-hidden flex flex-col">
            <div
              className="p-6 border-b border-white/[0.08] flex items-center gap-3.5"
              style={{ backgroundImage: getBannerBackground(bannerItem) }}
            >
              <div
                className="w-14 h-14 rounded-full flex items-center justify-center text-base font-bold text-white bg-[#0B1220] border-2 shrink-0"
                style={getFrameStyle(frameItem)}
              >
                {(authAccount?.displayName ?? appState.account.displayName).slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-lg font-bold text-white truncate">
                    {authAccount?.displayName ?? appState.account.displayName}
                  </h2>
                  {titleItem && (
                    <span
                      className="text-[11px] font-semibold px-2 py-0.5 rounded bg-black/35 border"
                      style={{ color: titleItem.colorHex, borderColor: `${titleItem.colorHex}55` }}
                    >
                      {titleItem.titleText ?? titleItem.name}
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-300 mt-0.5">
                  {rankInfo.current} ({appState.rating}) · {appState.wins}W / {appState.losses}L
                </div>
              </div>
            </div>

            <div className="p-6 flex flex-col gap-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                <div className="rounded-lg bg-[#0B1220] border border-white/[0.06] px-2.5 py-2">
                  <div className="text-slate-500">Line Skin</div>
                  <div className="font-semibold text-white truncate mt-0.5" style={{ color: lineSkinItem?.colorHex }}>
                    {lineSkinItem?.name ?? 'Default'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0B1220] border border-white/[0.06] px-2.5 py-2">
                  <div className="text-slate-500">Home Effect</div>
                  <div className="font-semibold text-white truncate mt-0.5" style={{ color: homeFxItem?.colorHex }}>
                    {homeFxItem?.name ?? 'Default'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0B1220] border border-white/[0.06] px-2.5 py-2">
                  <div className="text-slate-500">Board Theme</div>
                  <div className="font-semibold text-white truncate mt-0.5" style={{ color: boardThemeItem?.colorHex }}>
                    {boardThemeItem?.name ?? 'Default'}
                  </div>
                </div>
                <div className="rounded-lg bg-[#0B1220] border border-white/[0.06] px-2.5 py-2">
                  <div className="text-slate-500">Banner</div>
                  <div className="font-semibold text-white truncate mt-0.5" style={{ color: bannerItem?.colorHex }}>
                    {bannerItem?.name ?? 'Default'}
                  </div>
                </div>
              </div>

            <div className="flex flex-col gap-3">
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Display Name
                <input
                  type="text"
                  value={displayNameDraft}
                  onChange={(e) => setDisplayNameDraft(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-sm text-white"
                />
              </label>
              <label className="flex flex-col gap-1 text-xs text-slate-400">
                Email Address
                <input
                  type="email"
                  value={emailDraft}
                  onChange={(e) => setEmailDraft(e.target.value)}
                  className="px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-sm text-white"
                />
              </label>
              <button
                type="button"
                onClick={() => {
                  onUpdateAccount({ displayName: displayNameDraft.trim() || 'Commander', email: emailDraft.trim() });
                  setOtpStatus('Profile updated (PATCH /me).');
                }}
                className="py-2 px-4 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-semibold cursor-pointer w-fit"
              >
                Save Profile
              </button>
            </div>

            <div className="pt-3 border-t border-white/[0.06] flex flex-col gap-1.5 text-xs font-mono text-slate-400">
              <div>Account ID: <span className="text-slate-200">{authAccount?.id ?? appState.account.id}</span></div>
              <div>Device Fingerprint: <span className="text-slate-200">{appState.account.deviceId}</span></div>
              <div>IP Hash: <span className="text-slate-200">{appState.account.ipHash}</span></div>
              <div>
                Refresh Token Gen:{' '}
                <span className="text-teal-300">
                  v{authAccount?.refreshTokenVersion ?? appState.account.refreshTokenVersion}
                </span>
              </div>
            </div>
            </div>
          </section>

          <section className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-teal-300" />
                <h2 className="text-lg font-semibold text-white">Auth & Session Security</h2>
              </div>
              {!authAccount && onRequestSignIn && (
                <button
                  type="button"
                  onClick={onRequestSignIn}
                  className="text-xs font-semibold text-teal-300 hover:underline cursor-pointer"
                >
                  Sign In
                </button>
              )}
            </div>

            <p className="text-xs text-slate-400 leading-relaxed">
              Your account is authenticated with email and password. Rotate your server refresh token below to invalidate older sessions without signing out.
            </p>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={refreshBusy}
                onClick={() => void handleRotateSessionReal()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#1D2A44] hover:bg-[#253555] text-xs font-semibold text-white cursor-pointer disabled:opacity-40"
              >
                {refreshBusy ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5" />
                )}
                Rotate Session
              </button>
            </div>

            {authFeedback && (
              <p
                className={`text-xs ${
                  authFeedback.tone === 'err'
                    ? 'text-rose-300'
                    : authFeedback.tone === 'warn'
                    ? 'text-amber-300'
                    : 'text-teal-300'
                }`}
              >
                {authFeedback.text}
              </p>
            )}

            <div className="pt-3 border-t border-white/[0.06] flex flex-col gap-3">
              <div className="text-xs font-semibold text-slate-200">Email OTP Verification (6-digit, 10m TTL, max 5 attempts)</div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOtpRequested(true);
                    setOtpAttempts(0);
                    setOtpStatus('OTP sent (sandbox code: 123456).');
                  }}
                  className="px-3 py-2 rounded-lg border border-white/[0.12] text-xs font-medium text-slate-200 hover:bg-white/[0.05] cursor-pointer whitespace-nowrap"
                >
                  Request OTP
                </button>
                <input
                  type="text"
                  maxLength={6}
                  placeholder="123456"
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value)}
                  disabled={!otpRequested}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-xs font-mono text-white disabled:opacity-40"
                />
                <button
                  type="button"
                  disabled={!otpRequested}
                  onClick={handleOtpVerify}
                  className="px-3 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 disabled:opacity-40 text-[#0B1220] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  Verify
                </button>
              </div>
              {otpStatus && <p className="text-xs text-amber-300">{otpStatus}</p>}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
