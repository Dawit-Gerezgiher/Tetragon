import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Globe,
  Loader2,
  Lock,
  MapPin,
  ShieldCheck,
  Trophy,
  XCircle,
} from 'lucide-react';
import {
  api,
  type JurisdictionConfigItem,
  type ServerEligibilityItem,
  type ServerSafeAccount,
  type TournamentItem,
} from '../services/api';

interface ComplianceAndHubPanelProps {
  account: ServerSafeAccount;
  onAccountUpdated: (acc: ServerSafeAccount) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err' | 'warn') => void;
}

export const ComplianceAndHubPanel: React.FC<ComplianceAndHubPanelProps> = ({
  account,
  onAccountUpdated,
  onNotify,
}) => {
  const [loading, setLoading] = useState(true);
  const [verifying, setVerifying] = useState(false);
  const [eligibility, setEligibility] = useState<ServerEligibilityItem | null>(null);
  const [jurisdictions, setJurisdictions] = useState<JurisdictionConfigItem[]>([]);
  const [globalEnabled, setGlobalEnabled] = useState(false);
  const [detectedSource, setDetectedSource] = useState<{ countryCode: string | null; isPrivateIp: boolean; source: string } | null>(null);
  const [devCountry, setDevCountry] = useState('ET');
  const [territory, setTerritory] = useState<{
    season: { name: string };
    homesClaimed: number;
    premiumHomesClaimed: number;
    progressPercent: number;
    milestones: Array<{ at: number; coins: number; label: string; claimed: boolean }>;
  } | null>(null);
  const [tiers, setTiers] = useState<
    Array<{
      id: 'MICRO' | 'STANDARD' | 'HIGH_STAKES';
      name: string;
      entryFeeEtb: number;
      maxPlayers: number;
      rakePercent: number;
    }>
  >([]);
  const [tournaments, setTournaments] = useState<TournamentItem[]>([]);
  const [enteringTier, setEnteringTier] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    try {
      const [elig, jRes, det, terr, tRes] = await Promise.all([
        api.complianceEligibility(0),
        api.complianceJurisdictions(),
        api.geoDetect(),
        api.territoryMap(),
        api.tournamentsList(),
      ]);
      setEligibility(elig);
      setJurisdictions(jRes.jurisdictions);
      setGlobalEnabled(jRes.globalRealMoneyEnabled);
      setDetectedSource({
        countryCode: det.detected.countryCode,
        isPrivateIp: det.detected.isPrivateIp,
        source: det.detected.source,
      });
      setTerritory(terr);
      setTiers(tRes.tiers);
      setTournaments(tRes.tournaments);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load compliance status.', 'err');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleVerifyLocation = async () => {
    setVerifying(true);
    try {
      let lat: number | undefined;
      let lng: number | undefined;
      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        try {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: false,
              timeout: 4500,
              maximumAge: 60000,
            });
          });
          lat = pos.coords.latitude;
          lng = pos.coords.longitude;
        } catch {
          // GPS denied or unavailable; server falls back to IP headers / timezone
        }
      }

      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const locale = navigator.language;
      let deviceId = 'web_client';
      try {
        const stored = window.localStorage.getItem('ll_device_id');
        if (stored) deviceId = stored;
        else {
          deviceId = `web_${crypto.randomUUID().slice(0, 12)}`;
          window.localStorage.setItem('ll_device_id', deviceId);
        }
      } catch {
        // ignore storage restrictions
      }

      const res = await api.geoAttest({
        lat,
        lng,
        timezone,
        locale,
        deviceId,
        countryCode: detectedSource?.isPrivateIp ? devCountry : undefined,
      });
      setEligibility(res.eligibility);
      onAccountUpdated(res.account);
      if (res.attestation.matchStatus === 'MISMATCH') {
        onNotify(res.attestation.mismatchReason || 'Location mismatch detected.', 'warn');
      } else {
        onNotify(`Location verified: ${res.attestation.countryCode} (${res.attestation.source}).`, 'ok');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Location verification failed.', 'err');
    } finally {
      setVerifying(false);
    }
  };

  const handleEnterTournament = async (tierId: 'MICRO' | 'STANDARD' | 'HIGH_STAKES') => {
    setEnteringTier(tierId);
    try {
      const res = await api.tournamentEnter(tierId);
      onAccountUpdated(res.account);
      onNotify(`Entered ${res.tournament.tierName}! Entry fee locked in escrow.`, 'ok');
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not enter tournament.', 'err');
    } finally {
      setEnteringTier(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-slate-400 text-xs gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-teal-300" /> Loading compliance &amp; hubs...
      </div>
    );
  }

  const gateItems = eligibility
    ? [
        { label: 'Global Real Money Switch (Super Admin)', ok: eligibility.gates.globalFlag },
        { label: '30-Day Geo-Attestation Active', ok: eligibility.gates.geoAttested },
        { label: 'No VPN / Country Mismatch', ok: eligibility.gates.geoMatchOk },
        { label: 'Country Legal Sign-Off', ok: eligibility.gates.legalSignedOff },
        { label: 'Country Enabled for Real Money', ok: eligibility.gates.jurisdictionEnabled },
        { label: 'KYC Identity Approved', ok: eligibility.gates.kycOk },
        { label: 'Sanctions Screening Cleared', ok: eligibility.gates.sanctionsOk },
        { label: 'Anti-Cheat Account Clear', ok: eligibility.gates.antiCheatOk },
      ]
    : [];

  const activeCountries = jurisdictions.filter((j) => j.realMoneyEnabled && j.legalSignOff);

  return (
    <div className="space-y-6">
      {/* Location Verification & Eligibility Gate */}
      <section className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white inline-flex items-center gap-2">
              <MapPin className="w-4 h-4 text-teal-300" /> Location &amp; Real-Money Eligibility
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Free-to-play matches work worldwide. Real-money play requires verified location in a country approved by the Super Admin.
            </p>
          </div>
          <span
            className={`px-3 py-1 rounded-full text-xs font-bold border w-fit ${
              eligibility?.eligible
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30'
                : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
            }`}
          >
            {eligibility?.eligible ? 'ELIGIBLE FOR REAL MONEY' : 'FREE-TO-PLAY ONLY'}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-[#0B1220] border border-white/[0.06] rounded-xl p-4 space-y-3">
            <div className="text-xs text-slate-300 font-semibold">Current Verification</div>
            <div className="text-xs text-slate-400 space-y-1 font-mono">
              <div>
                Country:{' '}
                <strong className="text-white">
                  {account.countryCode ?? detectedSource?.countryCode ?? 'Unverified'}
                </strong>
                {account.regionCode ? ` · ${account.regionCode}` : ''}
              </div>
              <div>
                Match Status:{' '}
                <strong
                  className={
                    account.geoMatchStatus === 'VERIFIED'
                      ? 'text-emerald-300'
                      : account.geoMatchStatus === 'MISMATCH'
                      ? 'text-rose-300'
                      : 'text-amber-300'
                  }
                >
                  {account.geoMatchStatus}
                </strong>
              </div>
              <div>
                Global Real Money:{' '}
                <strong className={globalEnabled ? 'text-emerald-300' : 'text-slate-300'}>
                  {globalEnabled ? 'ACTIVE' : 'OFF (Default)'}
                </strong>
              </div>
              <div>
                Eligible Countries:{' '}
                <strong className="text-teal-300">
                  {activeCountries.length > 0
                    ? activeCountries.map((c) => `${c.countryCode}${c.regionCode !== 'ALL' ? `-${c.regionCode}` : ''}`).join(', ')
                    : 'None enabled yet'}
                </strong>
              </div>
            </div>

            {detectedSource?.isPrivateIp && (
              <label className="block space-y-1 pt-1">
                <span className="text-[11px] text-slate-400">Preview/Local Network Country Check</span>
                <select
                  value={devCountry}
                  onChange={(e) => setDevCountry(e.target.value)}
                  className="w-full px-3 py-1.5 rounded-lg bg-[#121B2E] border border-white/[0.12] text-xs text-white"
                >
                  {jurisdictions.map((j) => (
                    <option key={`${j.countryCode}-${j.regionCode}`} value={j.countryCode}>
                      {j.label} ({j.countryCode}) — {j.realMoneyEnabled && j.legalSignOff ? 'Allowed' : 'Blocked'}
                    </option>
                  ))}
                </select>
              </label>
            )}

            <button
              type="button"
              onClick={() => void handleVerifyLocation()}
              disabled={verifying}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              {verifying ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
              Verify My Location Now
            </button>
          </div>

          <div className="bg-[#0B1220] border border-white/[0.06] rounded-xl p-4 space-y-2">
            <div className="text-xs text-slate-300 font-semibold mb-1.5">Eligibility Checklist</div>
            {gateItems.map((g) => (
              <div key={g.label} className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-300">{g.label}</span>
                {g.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-slate-500 shrink-0" />
                )}
              </div>
            ))}
            {eligibility && !eligibility.eligible && eligibility.reasons[0] && (
              <div className="mt-2 p-2.5 rounded-lg bg-amber-500/10 border border-amber-400/25 text-[11px] text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{eligibility.reasons[0]}</span>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Real-Money Skill Tournaments */}
      <section className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-4">
        <div>
          <h3 className="text-base font-bold text-white inline-flex items-center gap-2">
            <Trophy className="w-4 h-4 text-amber-300" /> Regulated Skill Tournaments
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Fixed entry fees held in escrow. 70% to 1st place, 30% to 2nd place after platform fee &amp; admin approval.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {tiers.map((tier) => {
            const fullPool = tier.entryFeeEtb * tier.maxPlayers;
            const rake = Math.round(fullPool * tier.rakePercent);
            const prizePool = fullPool - rake;
            return (
              <div key={tier.id} className="bg-[#0B1220] border border-white/[0.08] rounded-xl p-4 space-y-3">
                <div>
                  <div className="text-xs font-mono text-teal-300">{tier.id}</div>
                  <div className="text-sm font-bold text-white">{tier.name}</div>
                </div>
                <div className="text-xs font-mono text-slate-400 space-y-1">
                  <div>Entry: <strong className="text-white">{tier.entryFeeEtb.toLocaleString()} ETB</strong></div>
                  <div>Max Pool ({tier.maxPlayers}P): <strong className="text-emerald-300">{prizePool.toLocaleString()} ETB</strong></div>
                  <div>Platform Fee: <strong className="text-amber-300">{Math.round(tier.rakePercent * 100)}%</strong></div>
                </div>
                <button
                  type="button"
                  disabled={!eligibility?.eligible || enteringTier !== null}
                  onClick={() => void handleEnterTournament(tier.id)}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#1D2A44] hover:bg-[#253555] text-white text-xs font-semibold disabled:opacity-45 cursor-pointer"
                >
                  {enteringTier === tier.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : eligibility?.eligible ? (
                    <ShieldCheck className="w-3.5 h-3.5 text-teal-300" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  {eligibility?.eligible ? 'Enter Contest' : 'Geo / KYC Locked'}
                </button>
              </div>
            );
          })}
        </div>

        {tournaments.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
            <div className="text-xs font-semibold text-slate-300">Active &amp; Recent Contests</div>
            {tournaments.slice(0, 5).map((t) => (
              <div key={t.id} className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#0B1220] px-3 py-2 rounded-lg border border-white/[0.05]">
                <span className="font-semibold text-white">{t.tierName}</span>
                <span className="font-mono text-slate-400">
                  {t.entries.length} entrants · Pool {t.prizePoolEtb.toLocaleString()} ETB · {t.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Season Territory Map */}
      {territory && (
        <section className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-white">{territory.season.name} — Territory Map</h3>
              <p className="text-xs text-slate-400">
                {territory.homesClaimed} total homes claimed ({territory.premiumHomesClaimed} premium) · {territory.progressPercent}% complete
              </p>
            </div>
          </div>
          <div className="h-2.5 w-full rounded-full bg-[#0B1220] overflow-hidden border border-white/[0.06]">
            <div
              className="h-full bg-teal-400 transition-all"
              style={{ width: `${territory.progressPercent}%` }}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {territory.milestones.map((m) => (
              <div
                key={m.at}
                className={`p-2.5 rounded-lg border text-xs ${
                  m.claimed
                    ? 'bg-emerald-500/10 border-emerald-400/30 text-emerald-200'
                    : 'bg-[#0B1220] border-white/[0.06] text-slate-400'
                }`}
              >
                <div className="font-mono font-bold">{m.at} homes</div>
                <div className="text-[11px] truncate">{m.label}</div>
                <div className="text-[10px] text-amber-300 mt-0.5">+{m.coins} coins</div>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};
