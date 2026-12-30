import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  Globe,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  api,
  type AmlRuleItem,
  type AntiCheatFlagItem,
  type GeoAttestationItem,
  type JurisdictionConfigItem,
  type SarReportItem,
  type TournamentItem,
} from '../../services/api';

interface AdminComplianceTabsProps {
  mode: 'GEO' | 'AML' | 'REPORTS';
  isSuperAdmin: boolean;
  onNotify: (msg: string, tone?: 'ok' | 'err' | 'warn') => void;
}

export const AdminComplianceTabs: React.FC<AdminComplianceTabsProps> = ({
  mode,
  isSuperAdmin,
  onNotify,
}) => {
  const [loading, setLoading] = useState(true);
  const [globalEnabled, setGlobalEnabled] = useState(false);
  const [jurisdictions, setJurisdictions] = useState<JurisdictionConfigItem[]>([]);
  const [attestations, setAttestations] = useState<GeoAttestationItem[]>([]);
  const [acFlags, setAcFlags] = useState<AntiCheatFlagItem[]>([]);
  const [amlRules, setAmlRules] = useState<AmlRuleItem[]>([]);
  const [sars, setSars] = useState<SarReportItem[]>([]);
  const [tournaments, setTournaments] = useState<TournamentItem[]>([]);
  const [reconcile, setReconcile] = useState<{
    ok: boolean;
    playerLockedSumEtb: number;
    matchEscrowActiveEtb: number;
    tournamentActiveEtb: number;
    pendingWithdrawalsLockedEtb: number;
    expectedLockedEtb: number;
    driftEtb: number;
    platformFeeBalanceEtb: number;
  } | null>(null);
  const [health, setHealth] = useState<{
    uptimeSec: number;
    neonPostgres: { configured: boolean; connected: boolean; latencyMs: number | null; note: string };
    redisConfigured: boolean;
    ipGeoApiConfigured: boolean;
    realtime: { connectedClients: number; activeMatches: number; openRooms: number; queueDepth: number };
    counts: { accounts: number; matches: number; auditEvents: number; geoAttestations: number; sarReports: number; antiCheatFlags: number };
  } | null>(null);
  const [reports, setReports] = useState<
    Array<{ id: string; jurisdiction: string; type: string; format: string; rowCount: number; generatedAt: string }>
  >([]);

  // New jurisdiction form (Super Admin)
  const [newCode, setNewCode] = useState('');
  const [newRegion, setNewRegion] = useState('ALL');
  const [newLabel, setNewLabel] = useState('');
  const [newCap, setNewCap] = useState('2500');
  const [replayMatchId, setReplayMatchId] = useState('');
  const [replayResult, setReplayResult] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    try {
      if (mode === 'GEO') {
        const [jRes, gRes] = await Promise.all([api.adminJurisdictions(), api.adminGeoAttestations()]);
        setGlobalEnabled(jRes.globalRealMoneyEnabled);
        setJurisdictions(jRes.jurisdictions);
        setAttestations(gRes.attestations);
      } else if (mode === 'AML') {
        const [acRes, rRes, sRes] = await Promise.all([
          api.adminAntiCheatFlags(),
          api.adminAmlRules(),
          api.adminAmlSars(),
        ]);
        setAcFlags(acRes.flags);
        setAmlRules(rRes.rules);
        setSars(sRes.sars);
      } else {
        const [tRes, rec, rep, h] = await Promise.all([
          api.adminTournaments(),
          api.adminReconcileEscrows(),
          api.adminReports(),
          api.adminSystemHealth(),
        ]);
        setTournaments(tRes.tournaments);
        setReconcile(rec);
        setReports(rep.reports);
        setHealth(h);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load admin compliance view.', 'err');
    } finally {
      setLoading(false);
    }
  }, [mode, onNotify]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleToggleGlobalRealMoney = async () => {
    try {
      const next = !globalEnabled;
      await api.adminSetFlag('FEATURE_REAL_MONEY', next);
      setGlobalEnabled(next);
      onNotify(`Global Real-Money mode ${next ? 'ENABLED' : 'DISABLED'}.`, next ? 'ok' : 'warn');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Toggle failed.', 'err');
    }
  };

  const handleEmergencyRollback = async () => {
    try {
      const res = await api.adminEmergencyRollback('Super Admin emergency disable');
      setGlobalEnabled(false);
      onNotify(`Emergency rollback complete. Disabled ${res.disabledCount} jurisdiction(s).`, 'warn');
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Rollback failed.', 'err');
    }
  };

  const handlePatchJurisdiction = async (j: JurisdictionConfigItem, patch: Parameters<typeof api.adminUpdateJurisdiction>[2]) => {
    try {
      await api.adminUpdateJurisdiction(j.countryCode, j.regionCode, patch);
      onNotify(`Updated ${j.label}.`, 'ok');
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'err');
    }
  };

  const handleAddJurisdiction = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.adminCreateJurisdiction({
        countryCode: newCode.trim().toUpperCase(),
        regionCode: newRegion.trim().toUpperCase() || 'ALL',
        label: newLabel.trim(),
        maxEntryEtb: Number(newCap) || 0,
        requiresKyc: true,
        retentionYears: 7,
        legalSignOff: false,
        realMoneyEnabled: false,
      });
      setNewCode('');
      setNewRegion('ALL');
      setNewLabel('');
      onNotify('Jurisdiction added (disabled pending Legal Sign-Off).', 'ok');
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not add country.', 'err');
    }
  };

  const handleGenerateReport = async (type: 'TRANSACTIONS' | 'MATCHES' | 'KYC_SUMMARY' | 'SAR_SUMMARY' | 'GEO_COMPLIANCE') => {
    try {
      const { report } = await api.adminGenerateReport(type, 'ALL');
      const blob = new Blob([report.content], {
        type: report.format === 'CSV' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${report.type.toLowerCase()}-${report.jurisdiction}.${report.format.toLowerCase()}`;
      a.click();
      URL.revokeObjectURL(url);
      onNotify(`Exported ${report.type} (${report.rowCount} rows).`, 'ok');
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Report export failed.', 'err');
    }
  };

  const handleReplay = async () => {
    if (!replayMatchId.trim()) return;
    try {
      const res = await api.adminReplayMatch(replayMatchId.trim());
      setReplayResult(
        res.ok
          ? `VERIFIED · Winner ${res.replayedWinner} (${res.replayedP1Score}-${res.replayedP2Score}) across ${res.eventsChecked} moves.`
          : `DIVERGENCE · ${res.errors.join('; ') || 'Score mismatch'}`
      );
    } catch (err) {
      setReplayResult(err instanceof Error ? err.message : 'Replay failed.');
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12 text-slate-400 text-xs gap-2">
        <Loader2 className="w-4 h-4 animate-spin text-teal-300" /> Loading compliance console...
      </div>
    );
  }

  if (mode === 'GEO') {
    return (
      <div className="space-y-5">
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="text-base font-bold text-white inline-flex items-center gap-2">
              <Globe className="w-4 h-4 text-teal-300" /> Country-Level Real-Money Gate
            </h3>
            <p className="text-xs text-slate-400 mt-1">
              Free-to-play works globally. Real-money ETB rooms &amp; tournaments only allow players verified inside countries with both <strong>Legal Sign-Off</strong> and <strong>Active</strong> toggled ON by Super Admin.
            </p>
          </div>
          {isSuperAdmin && (
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => void handleToggleGlobalRealMoney()}
                className={`px-4 py-2 rounded-xl text-xs font-bold cursor-pointer ${
                  globalEnabled
                    ? 'bg-emerald-500 text-[#0B1220] hover:bg-emerald-400'
                    : 'bg-[#1D2A44] text-slate-200 hover:bg-[#253555]'
                }`}
              >
                Global Real Money: {globalEnabled ? 'ON' : 'OFF'}
              </button>
              <button
                type="button"
                onClick={() => void handleEmergencyRollback()}
                className="px-3.5 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 text-xs font-bold cursor-pointer inline-flex items-center gap-1.5"
              >
                <ShieldAlert className="w-3.5 h-3.5" /> Emergency Off
              </button>
            </div>
          )}
        </div>

        {/* Jurisdiction Table */}
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-[#0B1220] text-slate-400 border-b border-white/[0.08]">
                <tr>
                  <th className="px-4 py-3">Country / Region</th>
                  <th className="px-4 py-3">Legal Sign-Off</th>
                  <th className="px-4 py-3">Real Money</th>
                  <th className="px-4 py-3">Max Stake (ETB)</th>
                  <th className="px-4 py-3">KYC Req.</th>
                  {isSuperAdmin && <th className="px-4 py-3 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {jurisdictions.map((j) => (
                  <tr key={`${j.countryCode}-${j.regionCode}`} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-white">{j.label}</div>
                      <div className="text-[11px] font-mono text-slate-400">
                        {j.countryCode} · {j.regionCode} · Retention {j.retentionYears}y
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        disabled={!isSuperAdmin}
                        onClick={() => void handlePatchJurisdiction(j, { legalSignOff: !j.legalSignOff })}
                        className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer disabled:cursor-default ${
                          j.legalSignOff
                            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                            : 'bg-slate-800 text-slate-400 border border-slate-700'
                        }`}
                      >
                        {j.legalSignOff ? 'SIGNED' : 'PENDING'}
                      </button>
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        disabled={!isSuperAdmin || !j.legalSignOff}
                        onClick={() => void handlePatchJurisdiction(j, { realMoneyEnabled: !j.realMoneyEnabled })}
                        className={`px-2.5 py-1 rounded-md font-bold cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                          j.realMoneyEnabled
                            ? 'bg-teal-400 text-[#0B1220]'
                            : 'bg-slate-800 text-slate-300 border border-slate-700'
                        }`}
                      >
                        {j.realMoneyEnabled ? 'ACTIVE' : 'BLOCKED'}
                      </button>
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-200">
                      {j.maxEntryEtb > 0 ? j.maxEntryEtb.toLocaleString() : '—'}
                    </td>
                    <td className="px-4 py-3 text-slate-300">{j.requiresKyc ? 'Yes' : 'No'}</td>
                    {isSuperAdmin && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await api.adminDeleteJurisdiction(j.countryCode, j.regionCode);
                            onNotify(`Removed ${j.countryCode}.`, 'ok');
                            await loadAll();
                          }}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 cursor-pointer"
                          title="Delete jurisdiction"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Add Jurisdiction Form */}
        {isSuperAdmin && (
          <form onSubmit={handleAddJurisdiction} className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-4 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end">
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">ISO Code</span>
              <input
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                maxLength={2}
                placeholder="GH"
                required
                className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-white uppercase"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Region</span>
              <input
                value={newRegion}
                onChange={(e) => setNewRegion(e.target.value)}
                placeholder="ALL"
                className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-white uppercase"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Country Name</span>
              <input
                value={newLabel}
                onChange={(e) => setNewLabel(e.target.value)}
                placeholder="Ghana"
                required
                className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-white"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-slate-400">Max Stake ETB</span>
              <input
                type="number"
                value={newCap}
                onChange={(e) => setNewCap(e.target.value)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-white font-mono"
              />
            </label>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-bold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Country
            </button>
          </form>
        )}

        {/* Recent Geo Attestations */}
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold text-white">Recent User Geo-Attestations ({attestations.length})</h4>
            <button type="button" onClick={() => void loadAll()} className="text-xs text-teal-300 hover:underline inline-flex items-center gap-1 cursor-pointer">
              <RefreshCw className="w-3 h-3" /> Refresh
            </button>
          </div>
          {attestations.length === 0 ? (
            <div className="text-xs text-slate-400 py-3">No geo-attestations recorded yet.</div>
          ) : (
            <div className="space-y-1.5 max-h-60 overflow-y-auto thin-scroll">
              {attestations.slice(0, 20).map((g) => (
                <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 text-xs bg-[#0B1220] px-3 py-2 rounded-lg border border-white/[0.05]">
                  <div>
                    <span className="font-semibold text-white">{g.displayName}</span>
                    <span className="text-slate-400 font-mono ml-2">
                      {g.countryCode} ({g.source}) · TZ {g.timezone ?? '—'}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[10px] font-bold ${
                      g.matchStatus === 'VERIFIED'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-rose-500/15 text-rose-300'
                    }`}
                  >
                    {g.matchStatus}{g.vpnSuspected ? ' · VPN?' : ''}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  if (mode === 'AML') {
    return (
      <div className="space-y-5">
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-white">Anti-Collusion &amp; Behavioral Anti-Cheat</h3>
              <p className="text-xs text-slate-400">BCS/CBI/ARI collusion scoring, turn-timing variance checks, and device/IP multi-account signals.</p>
            </div>
            <button
              type="button"
              onClick={async () => {
                const res = await api.adminComputeAntiCheat();
                onNotify(`Scan complete: ${res.newFlagsCount} new flag(s) detected.`, 'ok');
                await loadAll();
              }}
              className="px-3.5 py-2 rounded-lg bg-teal-400 text-[#0B1220] text-xs font-bold cursor-pointer"
            >
              Run Anti-Cheat Scan
            </button>
          </div>
          {acFlags.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">No active anti-cheat flags.</div>
          ) : (
            <div className="space-y-2">
              {acFlags.map((f) => (
                <div key={f.id} className="bg-[#0B1220] border border-white/[0.06] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-bold text-white">{f.accountName}</span>
                    <span className="ml-2 font-mono text-amber-300">{f.type} · score {f.score}</span>
                    <span className="ml-2 text-slate-400">[{f.status}]</span>
                  </div>
                  {(f.status === 'REVIEW' || f.status === 'SHADOW') && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={async () => {
                          await api.adminReviewAntiCheat(f.id, 'CONFIRMED', 'Admin confirmed');
                          onNotify('Flag confirmed.', 'warn');
                          await loadAll();
                        }}
                        className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-200 font-semibold cursor-pointer"
                      >
                        Confirm Hold
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.adminReviewAntiCheat(f.id, 'CLEARED', 'Admin cleared');
                          onNotify('Flag cleared.', 'ok');
                          await loadAll();
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-200 font-semibold cursor-pointer"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-bold text-white">AML Rules Engine (5 Rules)</h3>
          <div className="space-y-2">
            {amlRules.map((r) => (
              <div key={r.id} className="bg-[#0B1220] border border-white/[0.06] rounded-xl p-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold text-white">{r.name} <span className="text-[10px] font-mono text-amber-300 ml-1">{r.severity}</span></div>
                  <div className="text-slate-400">{r.description}</div>
                </div>
                <button
                  type="button"
                  disabled={!isSuperAdmin}
                  onClick={async () => {
                    await api.adminUpdateAmlRule(r.id, { isActive: !r.isActive });
                    await loadAll();
                  }}
                  className={`px-3 py-1 rounded-md font-bold cursor-pointer disabled:opacity-50 ${
                    r.isActive ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {r.isActive ? 'ON' : 'OFF'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-3">
          <h3 className="text-base font-bold text-white">SAR Reports Queue ({sars.length})</h3>
          {sars.length === 0 ? (
            <div className="text-xs text-slate-400 py-2">No suspicious activity drafts.</div>
          ) : (
            <div className="space-y-2">
              {sars.map((s) => (
                <div key={s.id} className="bg-[#0B1220] border border-white/[0.06] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <span className="font-bold text-white">{s.displayName}</span>
                    <span className="ml-2 text-amber-300 font-mono">{s.ruleName} ({s.severity})</span>
                    <span className="ml-2 text-slate-400">[{s.status}]</span>
                  </div>
                  {s.status === 'DRAFT' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.adminSubmitSar(s.id);
                        onNotify('SAR report marked SUBMITTED.', 'ok');
                        await loadAll();
                      }}
                      className="px-3 py-1 rounded bg-teal-400 text-[#0B1220] font-bold cursor-pointer"
                    >
                      Mark Submitted
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* System Health & Neon Postgres Status */}
      {health && (
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="space-y-1">
            <div className="text-slate-400 inline-flex items-center gap-1.5"><Database className="w-3.5 h-3.5 text-teal-300" /> Database (Neon Postgres)</div>
            <div className={`font-bold ${health.neonPostgres.connected ? 'text-emerald-300' : 'text-amber-300'}`}>
              {health.neonPostgres.connected ? `Connected (${health.neonPostgres.latencyMs}ms)` : health.neonPostgres.configured ? 'Configured (Unreachable)' : 'Local Atomic Store (Set DATABASE_URL)'}
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-slate-400">Live Traffic &amp; Rooms</div>
            <div className="font-mono text-white">
              {health.realtime.connectedClients} WS · {health.realtime.activeMatches} matches · {health.realtime.openRooms} open
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-slate-400">Records</div>
            <div className="font-mono text-white">
              {health.counts.accounts} users · {health.counts.geoAttestations} geo · {health.counts.auditEvents} audit
            </div>
          </div>
        </div>
      )}

      {/* Escrow Reconciliation */}
      {reconcile && (
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-sm font-bold text-white inline-flex items-center gap-2">
              {reconcile.ok ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <XCircle className="w-4 h-4 text-rose-400" />}
              Real-Time Escrow Reconciliation: {reconcile.ok ? 'ZERO DRIFT' : `DRIFT ${reconcile.driftEtb} ETB`}
            </div>
            <div className="text-xs font-mono text-slate-400">
              Locked {reconcile.playerLockedSumEtb} ETB · Match Escrows {reconcile.matchEscrowActiveEtb} ETB · Tournaments {reconcile.tournamentActiveEtb} ETB · Pending Payouts {reconcile.pendingWithdrawalsLockedEtb} ETB · Fees {reconcile.platformFeeBalanceEtb} ETB
            </div>
          </div>
          <button type="button" onClick={() => void loadAll()} className="px-3 py-1.5 rounded-lg bg-[#1D2A44] text-xs font-semibold text-white cursor-pointer">
            Re-check
          </button>
        </div>
      )}

      {/* Tournament Admin Queue */}
      <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-3">
        <h3 className="text-base font-bold text-white">Regulated Tournaments ({tournaments.length})</h3>
        {tournaments.length === 0 ? (
          <div className="text-xs text-slate-400">No tournament entries yet.</div>
        ) : (
          <div className="space-y-2">
            {tournaments.map((t) => (
              <div key={t.id} className="bg-[#0B1220] border border-white/[0.06] rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-bold text-white">{t.tierName}</span>
                  <span className="ml-2 font-mono text-slate-400">{t.entries.length} entrants · Pool {t.prizePoolEtb} ETB · [{t.status}]</span>
                </div>
                {(t.status === 'OPEN' || t.status === 'IN_PROGRESS') && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await api.adminSettleTournament(t.id);
                        onNotify('Tournament settled & prizes distributed.', 'ok');
                        await loadAll();
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-200 font-semibold cursor-pointer"
                    >
                      Settle 70/30
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await api.adminCancelTournament(t.id);
                        onNotify('Tournament cancelled & refunded.', 'warn');
                        await loadAll();
                      }}
                      className="px-2.5 py-1 rounded bg-rose-500/20 text-rose-200 font-semibold cursor-pointer"
                    >
                      Cancel &amp; Refund
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Regulatory Exports & Dispute Replay */}
      <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-4">
        <h3 className="text-base font-bold text-white">Regulatory Exports &amp; Dispute Replay</h3>
        <div className="flex flex-wrap gap-2">
          {(['TRANSACTIONS', 'MATCHES', 'KYC_SUMMARY', 'SAR_SUMMARY', 'GEO_COMPLIANCE'] as const).map((type) => (
            <button
              key={type}
              type="button"
              onClick={() => void handleGenerateReport(type)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D2A44] hover:bg-[#253555] text-white text-xs font-semibold cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-teal-300" /> {type.replace('_', ' ')}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/[0.06]">
          <input
            value={replayMatchId}
            onChange={(e) => setReplayMatchId(e.target.value)}
            placeholder="Match ID to verify replay..."
            className="flex-1 min-w-[200px] px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-xs text-white font-mono"
          />
          <button
            type="button"
            onClick={() => void handleReplay()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-400 text-[#0B1220] text-xs font-bold cursor-pointer"
          >
            <ShieldCheck className="w-3.5 h-3.5" /> Verify Replay
          </button>
        </div>
        {replayResult && (
          <div className="text-xs font-mono text-teal-200 bg-[#0B1220] border border-teal-400/25 rounded-lg px-3 py-2">
            {replayResult}
          </div>
        )}
        {reports.length > 0 && (
          <div className="text-[11px] font-mono text-slate-400">
            Recent exports: {reports.slice(0, 4).map((r) => `${r.type} (${r.rowCount} rows)`).join(' · ')}
          </div>
        )}
      </div>
    </div>
  );
};
