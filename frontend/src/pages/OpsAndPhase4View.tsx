import { useState } from 'react';
import {
  CheckCircle2,
  Download,
  Flag,
  Play,
  ShieldAlert,
  ShieldCheck,
  AlertTriangle,
} from 'lucide-react';
import {
  ADR_RECORDS,
  ALL_INCREMENTS,
  TOURNAMENT_TIERS,
} from '../domain/catalog';
import {
  analyzeTurnTimings,
  isAccountHeld,
  verifyAuditEvents,
} from '../domain/auditAndSecurity';
import {
  checkVelocityLimits,
  computeEscrowLedgerBalance,
  evaluateEligibility,
  screenSanctions,
} from '../domain/compliance';
import { applyDrawLine, applySwap, createMatch, getLegalEdges } from '../game/engine';
import { chooseAiMove } from '../game/ai';
import { updateGlicko2 } from '../game/glicko2';
import { reconcileWallet } from '../game/storage';
import {
  AdminBankAccount,
  AppState,
  FeatureFlags,
  RegulatoryExport,
  TournamentTierConfig,
} from '../game/types';
import { AdminPaymentsPanel as _Unused } from '../components/admin/AdminPaymentsPanel';

interface OpsAndPhase4ViewProps {
  appState: AppState;
  onVerifyAuditResult: (msg: string) => void;
  onTamperAuditTest: () => void;
  onSeedCollusion: () => void;
  onReviewAntiCheatFlag: (flagId: string, decision: 'CONFIRMED' | 'CLEARED') => void;
  onSimulateBotSignal: () => void;
  onSubmitKyc: (fullName: string, approve: boolean) => void;
  onAttestGeo: (countryCode: string, regionCode: string) => void;
  onToggleJurisdiction: (countryCode: string, regionCode: string) => void;
  onRunTournament: (tier: TournamentTierConfig) => void;
  onRequestWithdrawal: (amountCents: number) => { ok: boolean; msg: string };
  onReviewWithdrawal: (id: string, action: 'PAID' | 'REJECTED') => void;
  onTriggerAml: (ruleType: 'VELOCITY' | 'STRUCTURING' | 'SANCTIONS' | 'BEHAVIORAL' | 'ROUND_NUMBER') => void;
  onSubmitSar: (sarId: string) => void;
  onGenerateExport: (type: RegulatoryExport['type']) => RegulatoryExport;
  onToggleFlag: (key: keyof FeatureFlags) => void;
  onEmergencyRollback: () => void;
  // Manual Payments & Multi-Admin
  onSwitchAdmin: (adminId: string) => void;
  onApproveReceipt: (params: {
    receiptId: string;
    adjustedAmountEtb: number | null;
    adjustmentReason?: string;
    adminNote?: string;
    statementVerified: boolean;
  }) => { ok: boolean; msg: string };
  onRejectReceipt: (params: { receiptId: string; reason: string }) => { ok: boolean; msg: string };
  onReviewManualWithdrawal: (params: {
    withdrawalId: string;
    action: 'APPROVE' | 'MARK_PAID' | 'REJECT';
    payoutTxnId?: string;
    payoutProofFileName?: string;
    adminNote?: string;
  }) => { ok: boolean; msg: string };
  onCreateAdmin: (name: string, email: string) => { ok: boolean; msg: string };
  onToggleAdminEnabled: (adminId: string) => void;
  onAddAdminBank: (adminId: string, bank: Omit<AdminBankAccount, 'id'>) => void;
  onToggleAdminBank: (adminId: string, bankId: string) => void;
  onRemoveAdminBank: (adminId: string, bankId: string) => void;
  onUnfreezePlayerDeposits: () => void;
}

interface TestResultItem {
  name: string;
  ok: boolean;
  detail: string;
}

export function OpsAndPhase4View({
  appState,
  onVerifyAuditResult,
  onTamperAuditTest,
  onSeedCollusion,
  onReviewAntiCheatFlag,
  onSimulateBotSignal,
  onSubmitKyc,
  onAttestGeo,
  onToggleJurisdiction,
  onRunTournament,
  onRequestWithdrawal,
  onReviewWithdrawal,
  onTriggerAml,
  onSubmitSar,
  onGenerateExport,
  onToggleFlag,
  onEmergencyRollback,
  onSwitchAdmin,
  onApproveReceipt,
  onRejectReceipt,
  onReviewManualWithdrawal,
  onCreateAdmin,
  onToggleAdminEnabled,
  onAddAdminBank,
  onToggleAdminBank,
  onRemoveAdminBank,
  onUnfreezePlayerDeposits,
}: OpsAndPhase4ViewProps) {
  const [section, setSection] = useState<
    'pending' | 'history' | 'withdrawals' | 'reconcile' | 'multi_admin' | 'anticheat' | 'phase4' | 'roadmap'
  >('pending');
  const [auditMessage, setAuditMessage] = useState<string | null>(null);
  const [kycName, setKycName] = useState(appState.kyc.fullName);
  const [sanctionsQuery, setSanctionsQuery] = useState('');
  const [sanctionsRes, setSanctionsRes] = useState<string | null>(null);
  const [selectedGeo, setSelectedGeo] = useState('US:NY');
  const [withdrawUsd, setWithdrawUsd] = useState(50);
  const [phase4Msg, setPhase4Msg] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<TestResultItem[] | null>(null);
  const [runningTests, setRunningTests] = useState(false);

  const timingStats = analyzeTurnTimings(appState.turnTimingsMs);
  const eligibility = evaluateEligibility(appState);
  const escrowLedgerBal = computeEscrowLedgerBalance(appState.escrowTransactions);
  const escrowDrift = appState.escrowProviderBalanceCents - escrowLedgerBal;
  const walletRecon = reconcileWallet(appState);

  const handleVerifyAudit = async () => {
    const res = await verifyAuditEvents(appState.auditEvents);
    const msg = res.ok
      ? `All ${appState.auditEvents.length} HMAC-SHA256 audit signatures verified valid.`
      : `TAMPER DETECTED: ${res.invalidIds.length} invalid signature(s): ${res.invalidIds.slice(0, 3).join(', ')}`;
    setAuditMessage(msg);
    onVerifyAuditResult(msg);
  };

  const handleDownloadExport = (type: RegulatoryExport['type']) => {
    const exp = onGenerateExport(type);
    const blob = new Blob([exp.content], {
      type: exp.format === 'CSV' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${exp.type.toLowerCase()}-${exp.jurisdiction}.${exp.format.toLowerCase()}`;
    a.click();
    URL.revokeObjectURL(url);
    setPhase4Msg(`Exported ${exp.type} (${exp.rowCount} rows, ${exp.format}).`);
  };

  // Real Executable Quality Gate + AI Calibration + Load Benchmark (X.1, 1.8, 2.8, 2.11)
  const runQualityGateSuite = () => {
    setRunningTests(true);
    window.setTimeout(() => {
      const results: TestResultItem[] = [];

      // 1. Determinism test (50 seeded games)
      let detOk = true;
      for (let i = 0; i < 50; i++) {
        let s1 = createMatch({ gridSize: 3, mode: 'AI', aiDifficulty: 'ROOKIE', p1Loadout: [], seed: 1000 + i });
        let s2 = createMatch({ gridSize: 3, mode: 'AI', aiDifficulty: 'ROOKIE', p1Loadout: [], seed: 1000 + i });
        for (let step = 0; step < 30 && s1.phase !== 'ENDED'; step++) {
          const e = getLegalEdges(s1)[0];
          if (!e) break;
          s1 = applyDrawLine(s1, s1.activePlayer, e).state;
          s2 = applyDrawLine(s2, s2.activePlayer, e).state;
        }
        if (s1.scores.P1.totalPoints !== s2.scores.P1.totalPoints || s1.winner !== s2.winner) {
          detOk = false;
          break;
        }
      }
      results.push({ name: '1.1 Rules determinism (50 seeded games)', ok: detOk, detail: detOk ? '100% identical outputs' : 'Divergence detected' });

      // 2. Hammer non-stacking anti-exploit check
      let hm = createMatch({ gridSize: 3, mode: 'LOCAL', aiDifficulty: 'ROOKIE', p1Loadout: ['HAMMER'], seed: 42 });
      hm.lines['H:0:0'] = 'P1';
      hm.lines['H:1:0'] = 'P1';
      hm.lines['V:0:0'] = 'P1';
      const hmRes = applyDrawLine(hm, 'P1', 'V:0:1', true);
      const hammerOk = hmRes.ok && hmRes.claimedHomeIds.includes('0,0') && !hmRes.grantedExtraTurn;
      results.push({ name: '3.3 Hammer anti-stacking check', ok: hammerOk, detail: hammerOk ? 'Claimed home, NO extra turn granted' : 'Failed rule check' });

      // 3. Beneficial Swap check (rejects equal or higher own value)
      let sw = createMatch({ gridSize: 3, mode: 'LOCAL', aiDifficulty: 'ROOKIE', p1Loadout: ['SWAP'], seed: 7 });
      sw.homes['0,0'].ownerId = 'P1'; sw.homes['0,0'].value = 3;
      sw.homes['0,1'].ownerId = 'P2'; sw.homes['0,1'].value = 2;
      const badSwap = applySwap(sw, 'P1', '0,0', '0,1');
      const swapOk = !badSwap.ok && badSwap.errorCode === 'ERR_POWERUP_TARGET_INVALID';
      results.push({ name: '3.3 Swap strict own < opp check', ok: swapOk, detail: swapOk ? 'Rejected with ERR_POWERUP_TARGET_INVALID' : 'Unexpected result' });

      // 4. Double-entry wallet reconciliation
      results.push({ name: '3.1 Wallet double-entry ledger', ok: walletRecon.ok, detail: `Balance ${walletRecon.walletBalance} === Sum ${walletRecon.ledgerSum}` });

      // 5. Glicko-2 loss-aversion shield
      const gLoss = updateGlicko2(1500, 200, 0.06, 1500, 200, false, 0, false);
      results.push({ name: '2.5 Glicko-2 loss-aversion shield', ok: gLoss.delta === 0, detail: `Loss delta = ${gLoss.delta}, RD updated to ${gLoss.rd}` });

      // 6. Bot-vs-bot load benchmark (20 full matches, timing p50/p90)
      const t0 = performance.now();
      let completed = 0;
      let totalMoves = 0;
      for (let m = 0; m < 20; m++) {
        let gm = createMatch({ gridSize: 3, mode: 'AI', aiDifficulty: 'ROOKIE', p1Loadout: [], seed: 500 + m });
        let guard = 0;
        while (gm.phase !== 'ENDED' && guard++ < 60) {
          const dec = chooseAiMove(gm, gm.activePlayer);
          if (!dec?.edgeId) break;
          gm = applyDrawLine(gm, gm.activePlayer, dec.edgeId).state;
          totalMoves++;
        }
        if (gm.phase === 'ENDED') completed++;
      }
      const elapsed = Math.round(performance.now() - t0);
      results.push({
        name: '2.11 Bot-vs-bot load smoke test (20 matches)',
        ok: completed === 20,
        detail: `${completed}/20 finished (${totalMoves} moves in ${elapsed}ms, ${(elapsed / Math.max(1, totalMoves)).toFixed(2)}ms/move)`,
      });

      // 7. Escrow reconciliation
      results.push({
        name: '4.2 Escrow ledger reconciliation',
        ok: escrowDrift === 0,
        detail: `Drift: $${(escrowDrift / 100).toFixed(2)}`,
      });

      setTestResults(results);
      setRunningTests(false);
    }, 60);
  };

  const todayWithdrawCents = appState.withdrawals
    .filter((w) => w.status !== 'REJECTED')
    .reduce((acc, w) => acc + w.amountCents, 0);
  const velCheck = checkVelocityLimits(withdrawUsd * 100, todayWithdrawCents, appState.kyc.verifiedAt);

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-3xl font-bold text-white tracking-tight">Admin, Payments &amp; Compliance</h1>
          <p className="text-sm text-slate-400 mt-1">
            Receipt verification, dual approval, multi-admin bank account distribution, CSV reconciliation, anti-cheat, and Phase 4 controls.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#121B2E] border border-white/[0.08] rounded-lg w-fit max-w-full overflow-x-auto">
          {[
            { id: 'pending' as const, label: 'Pending Receipts' },
            { id: 'history' as const, label: 'History' },
            { id: 'withdrawals' as const, label: 'Withdrawals' },
            { id: 'reconcile' as const, label: 'Reconcile CSV' },
            { id: 'multi_admin' as const, label: 'Multi-Admin' },
            { id: 'anticheat' as const, label: 'Anti-Cheat & Audit' },
            { id: 'phase4' as const, label: 'Phase 4' },
            { id: 'roadmap' as const, label: 'Roadmap & Tests' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSection(t.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                section === t.id ? 'bg-[#1D2A44] text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {(section === 'pending' ||
        section === 'history' ||
        section === 'withdrawals' ||
        section === 'reconcile' ||
        section === 'multi_admin') && (
        <div className="bg-[#121B2E] border border-slate-800 rounded-xl p-5 text-xs text-slate-300">
          Live deposit, withdrawal, bank reconciliation, and multi-admin operations are mounted in the authenticated Admin tab.
        </div>
      )}

      {/* ANTI-CHEAT & AUDIT (Increments 3.7, 3.8, 3.9, 3.10) */}
      {section === 'anticheat' && (
        <div className="flex flex-col gap-6">
          {/* 3.7 Audit Log Hardening */}
          <section className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-white">3.7 Append-Only Audit Log (HMAC-SHA256)</h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Every match end, wallet write, power-up, clan donation, and admin decision is cryptographically signed.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => void handleVerifyAudit()}
                  className="px-3.5 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-semibold cursor-pointer"
                >
                  Verify Signatures ({appState.auditEvents.length})
                </button>
                <button
                  type="button"
                  disabled={appState.auditEvents.length === 0}
                  onClick={() => {
                    onTamperAuditTest();
                    setAuditMessage('Simulated tampering on newest audit event. Run Verify Signatures to detect it.');
                  }}
                  className="px-3.5 py-2 rounded-lg border border-rose-500/35 text-rose-300 text-xs font-semibold hover:bg-rose-500/10 cursor-pointer disabled:opacity-40"
                >
                  Simulate Tamper
                </button>
              </div>
            </div>

            {auditMessage && (
              <div className={`rounded-lg px-4 py-2.5 text-xs border ${auditMessage.includes('TAMPER') ? 'bg-rose-500/10 border-rose-500/35 text-rose-200' : 'bg-teal-400/10 border-teal-400/30 text-teal-200'}`}>
                {auditMessage}
              </div>
            )}

            <div className="max-h-[240px] overflow-auto thin-scroll border border-white/[0.06] rounded-lg">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0E1626] text-slate-400 border-b border-white/[0.06] sticky top-0">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Type</th>
                    <th className="px-4 py-2.5 font-medium">Payload</th>
                    <th className="px-4 py-2.5 font-medium">Signature</th>
                    <th className="px-4 py-2.5 font-medium">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {appState.auditEvents.length === 0 ? (
                    <tr><td colSpan={4} className="px-4 py-4 text-slate-400">Complete a match or store action to emit signed AuditEvents.</td></tr>
                  ) : (
                    appState.auditEvents.slice(0, 25).map((ev) => (
                      <tr key={ev.id}>
                        <td className="px-4 py-2 font-mono text-amber-300 whitespace-nowrap">{ev.type}</td>
                        <td className="px-4 py-2 font-mono text-slate-300 max-w-xs truncate">{JSON.stringify(ev.payload)}</td>
                        <td className="px-4 py-2 font-mono text-teal-300 whitespace-nowrap">{ev.signature.slice(0, 14)}...</td>
                        <td className="px-4 py-2 font-mono text-slate-500 whitespace-nowrap">{new Date(ev.createdAt).toLocaleTimeString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>

          {/* 3.8 Anti-Collusion Engine & 3.9 Behavioral Anti-Cheat */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-8 bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-white">3.8 Anti-Collusion Engine (BCS / CBI / ARI)</h2>
                  <p className="text-xs text-slate-400 mt-0.5 font-mono">
                    Sᵢ = 0.3·BCSᵢ + 0.4·CBIᵢ + 0.3·maxⱼ(ARIᵢ,ⱼ) · &gt;0.70 SHADOW · &gt;0.85 REVIEW
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onSeedCollusion}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B1220] text-xs font-semibold cursor-pointer whitespace-nowrap"
                  >
                    Seed Collusion Pairs
                  </button>
                  <button
                    type="button"
                    onClick={onSimulateBotSignal}
                    className="px-3 py-1.5 rounded-lg border border-white/[0.12] text-xs font-medium text-slate-200 hover:border-rose-400/40 cursor-pointer whitespace-nowrap"
                  >
                    Sim Bot Account
                  </button>
                </div>
              </div>

              <div className="overflow-x-auto border border-white/[0.06] rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0E1626] text-slate-400 border-b border-white/[0.06]">
                    <tr>
                      <th className="px-4 py-2.5 font-medium">Account</th>
                      <th className="px-4 py-2.5 font-medium">Type</th>
                      <th className="px-4 py-2.5 font-medium">Score</th>
                      <th className="px-4 py-2.5 font-medium">Status</th>
                      <th className="px-4 py-2.5 font-medium">Admin Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {appState.antiCheatFlags.length === 0 ? (
                      <tr><td colSpan={5} className="px-4 py-4 text-slate-400">No flags recorded. Click &ldquo;Seed Collusion Pairs&rdquo; to test precision & hold gates.</td></tr>
                    ) : (
                      appState.antiCheatFlags.map((flag) => (
                        <tr key={flag.id}>
                          <td className="px-4 py-2.5 text-white font-medium">{flag.accountName}</td>
                          <td className="px-4 py-2.5 font-mono text-slate-300">{flag.type}</td>
                          <td className="px-4 py-2.5 font-mono tabular-nums text-amber-300">{flag.score}</td>
                          <td className={`px-4 py-2.5 font-mono font-semibold ${flag.status === 'CLEARED' ? 'text-teal-300' : flag.status === 'SHADOW' ? 'text-slate-300' : 'text-rose-400'}`}>
                            {flag.status}
                          </td>
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => onReviewAntiCheatFlag(flag.id, 'CONFIRMED')}
                                className="text-rose-300 hover:underline cursor-pointer"
                              >
                                Confirm
                              </button>
                              <span className="text-slate-600">/</span>
                              <button
                                type="button"
                                onClick={() => onReviewAntiCheatFlag(flag.id, 'CLEARED')}
                                className="text-teal-300 hover:underline cursor-pointer"
                              >
                                Clear
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            {/* 3.9 Behavioral Turn Timing */}
            <section className="lg:col-span-4 bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-3">
              <h2 className="text-base font-semibold text-white">3.9 Turn-Timing Telemetry</h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="bg-[#0B1220] rounded-lg p-3 border border-white/[0.06]">
                  <div className="text-slate-400">Samples</div>
                  <div className="text-lg font-mono font-bold text-white tabular-nums">{timingStats.count}</div>
                </div>
                <div className="bg-[#0B1220] rounded-lg p-3 border border-white/[0.06]">
                  <div className="text-slate-400">Median</div>
                  <div className="text-lg font-mono font-bold text-white tabular-nums">{timingStats.medianMs}ms</div>
                </div>
                <div className="bg-[#0B1220] rounded-lg p-3 border border-white/[0.06]">
                  <div className="text-slate-400">Mean</div>
                  <div className="text-lg font-mono font-bold text-white tabular-nums">{timingStats.meanMs}ms</div>
                </div>
                <div className="bg-[#0B1220] rounded-lg p-3 border border-white/[0.06]">
                  <div className="text-slate-400">Variance Ratio</div>
                  <div className="text-lg font-mono font-bold text-teal-300 tabular-nums">{timingStats.varianceRatio}</div>
                </div>
              </div>
              <div className="text-xs text-slate-400 pt-1">
                Pre-payout hold ({appState.account.displayName}):{' '}
                <span className={isAccountHeld(appState.antiCheatFlags, appState.account.id) ? 'text-rose-400 font-semibold' : 'text-teal-300 font-semibold'}>
                  {isAccountHeld(appState.antiCheatFlags, appState.account.id) ? 'HELD' : 'CLEAR'}
                </span>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* PHASE 4 COMPLIANCE, ESCROW, TOURNAMENTS, PAYOUTS, AML, REPORTING */}
      {section === 'phase4' && (
        <div className="flex flex-col gap-6">
          {/* Gate Warning Banner */}
          <div className="rounded-xl p-4 bg-amber-500/10 border border-amber-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5 text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>
                Sandbox simulation only — no real money or live payment processor keys are connected. Jurisdictions require documented legal sign-off before enabling real-money contests.
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                onEmergencyRollback();
                setPhase4Msg('Emergency rollback triggered: FEATURE_REAL_MONEY and all jurisdictions disabled.');
              }}
              className="px-3.5 py-2 rounded-lg bg-rose-500/20 border border-rose-500/40 text-rose-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              Rollback Kill Switch
            </button>
          </div>

          {phase4Msg && (
            <div className="rounded-lg px-4 py-2.5 text-xs bg-[#121B2E] border border-white/[0.12] text-teal-200">
              {phase4Msg}
            </div>
          )}

          {/* 4.1 Compliance Foundation */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
              <h2 className="text-lg font-semibold text-white">4.1 KYC, Geo-Attestation & Sanctions</h2>
              <div className="flex flex-col gap-2 text-xs">
                <span className="text-slate-400">Stripe Identity Sandbox KYC</span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={kycName}
                    onChange={(e) => setKycName(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      onSubmitKyc(kycName, true);
                      setPhase4Msg('KYC submitted and sanctions screened.');
                    }}
                    className="px-3 py-2 rounded-lg bg-teal-400 text-[#0B1220] font-semibold cursor-pointer"
                  >
                    Approve KYC
                  </button>
                </div>
                <div className="text-slate-300 font-mono">Status: {appState.kyc.status} · Sanctions: {appState.kyc.sanctionsCleared ? 'CLEAR' : 'HIT'}</div>
              </div>

              <div className="flex flex-col gap-2 text-xs pt-2 border-t border-white/[0.06]">
                <span className="text-slate-400">Geo-Attestation (30-day TTL)</span>
                <div className="flex items-center gap-2">
                  <select
                    value={selectedGeo}
                    onChange={(e) => setSelectedGeo(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-white"
                  >
                    {appState.jurisdictions.map((j) => (
                      <option key={`${j.countryCode}:${j.regionCode}`} value={`${j.countryCode}:${j.regionCode}`}>
                        {j.label} {j.legalSignOff ? '(Signed Off)' : '(No Sign-Off)'}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => {
                      const [cc, rc] = selectedGeo.split(':');
                      onAttestGeo(cc, rc);
                      setPhase4Msg(`Geo-attested as ${cc}-${rc} for 30 days.`);
                    }}
                    className="px-3 py-2 rounded-lg bg-[#1D2A44] text-white font-semibold cursor-pointer"
                  >
                    Attest
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-2 text-xs pt-2 border-t border-white/[0.06]">
                <span className="text-slate-400">Sanctions Screening (try &ldquo;Viktor Volkov&rdquo;)</span>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="Full name to screen"
                    value={sanctionsQuery}
                    onChange={(e) => setSanctionsQuery(e.target.value)}
                    className="flex-1 px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const r = screenSanctions(sanctionsQuery);
                      setSanctionsRes(r.cleared ? 'CLEAR — no OFAC/EU/UN sample match.' : `MATCH HIT: "${r.matched}" — blocked.`);
                    }}
                    className="px-3 py-2 rounded-lg border border-white/[0.12] text-slate-200 cursor-pointer"
                  >
                    Screen
                  </button>
                </div>
                {sanctionsRes && <span className="text-amber-300">{sanctionsRes}</span>}
              </div>

              {/* Eligibility summary */}
              <div className={`rounded-lg p-3 text-xs border ${eligibility.eligible ? 'bg-teal-400/10 border-teal-400/35 text-teal-200' : 'bg-[#0B1220] border-white/[0.08] text-slate-300'}`}>
                <div className="font-semibold mb-1">
                  GET /payments/eligibility → {eligibility.eligible ? 'ELIGIBLE' : 'NOT ELIGIBLE'}
                </div>
                {eligibility.reasons.map((r) => (
                  <div key={r} className="text-[11px] text-slate-400">· {r}</div>
                ))}
              </div>
            </section>

            {/* 4.7 Legal Gate Jurisdiction Table */}
            <section className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-3">
              <h2 className="text-lg font-semibold text-white">4.7 Jurisdiction Legal Sign-Off Gate</h2>
              <p className="text-xs text-slate-400">
                Markets without documented legal sign-off cannot be toggled live (blocks India PROGA 2025 & pending markets).
              </p>
              <div className="divide-y divide-white/[0.06]">
                {appState.jurisdictions.map((j) => (
                  <div key={`${j.countryCode}:${j.regionCode}`} className="py-3 flex items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="text-white font-medium">{j.label}</div>
                      <div className="text-slate-400 font-mono">{j.legalDocRef ?? 'Legal sign-off missing'}</div>
                    </div>
                    <button
                      type="button"
                      disabled={!j.legalSignOff}
                      onClick={() => onToggleJurisdiction(j.countryCode, j.regionCode)}
                      className={`px-3 py-1.5 rounded-md font-semibold cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
                        j.realMoneyEnabled ? 'bg-teal-400 text-[#0B1220]' : 'bg-[#0B1220] border border-white/[0.12] text-slate-300'
                      }`}
                    >
                      {j.realMoneyEnabled ? 'Enabled' : 'Disabled'}
                    </button>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* 4.2 Escrow & 4.3 Tournament Tiers */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-5 bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
              <h2 className="text-lg font-semibold text-white">4.3 Fixed-Fee Tournament Tiers</h2>
              <div className="flex flex-col gap-3">
                {TOURNAMENT_TIERS.map((tier) => {
                  const pool = tier.entryFeeCents * tier.maxPlayers * (1 - tier.rakePercent);
                  const rake = tier.entryFeeCents * tier.maxPlayers * tier.rakePercent;
                  return (
                    <div key={tier.id} className="bg-[#0B1220] border border-white/[0.07] rounded-lg p-4 flex items-center justify-between gap-3">
                      <div className="text-xs">
                        <div className="text-sm font-semibold text-white">{tier.name} (${(tier.entryFeeCents / 100).toFixed(0)} entry)</div>
                        <div className="text-slate-400 font-mono mt-0.5">
                          Pool ${(pool / 100).toFixed(2)} · Rake ${(rake / 100).toFixed(2)} ({Math.round(tier.rakePercent * 100)}%)
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onRunTournament(tier);
                          setPhase4Msg(`Simulated 10-player ${tier.name} (45 round-robin matches, 70/30 payout, escrow reconciled).`);
                        }}
                        className="px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#0B1220] text-xs font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Run Sim
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="lg:col-span-7 bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-lg font-semibold text-white">4.2 Escrow Ledger & Reconciliation</h2>
                <span className={`text-xs font-mono font-semibold ${escrowDrift === 0 ? 'text-teal-300' : 'text-rose-400'}`}>
                  Drift: ${(escrowDrift / 100).toFixed(2)}
                </span>
              </div>
              <div className="max-h-[230px] overflow-auto thin-scroll border border-white/[0.06] rounded-lg">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0E1626] text-slate-400 border-b border-white/[0.06] sticky top-0">
                    <tr>
                      <th className="px-4 py-2 font-medium">Type</th>
                      <th className="px-4 py-2 font-medium">Amount</th>
                      <th className="px-4 py-2 font-medium">Note</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {appState.escrowTransactions.length === 0 ? (
                      <tr><td colSpan={3} className="px-4 py-4 text-slate-400">Run a tournament simulation to populate escrow entries.</td></tr>
                    ) : (
                      appState.escrowTransactions.slice(0, 20).map((t) => (
                        <tr key={t.id}>
                          <td className="px-4 py-2 font-mono text-amber-300 whitespace-nowrap">{t.type}</td>
                          <td className="px-4 py-2 font-mono tabular-nums text-white">${(t.amountCents / 100).toFixed(2)}</td>
                          <td className="px-4 py-2 text-slate-400">{t.note ?? '—'}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* 4.4 Payout Pipeline & 4.5 AML / 4.6 Regulatory Exports */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
              <h2 className="text-lg font-semibold text-white">4.4 Withdrawal & Held Payout Queue</h2>
              <div className="flex items-center gap-2 text-xs">
                <input
                  type="number"
                  min={10}
                  max={1000}
                  value={withdrawUsd}
                  onChange={(e) => setWithdrawUsd(Number(e.target.value))}
                  className="w-28 px-3 py-2 rounded-lg bg-[#0B1220] border border-white/[0.1] font-mono text-white"
                />
                <button
                  type="button"
                  onClick={() => {
                    const res = onRequestWithdrawal(withdrawUsd * 100);
                    setPhase4Msg(res.msg);
                  }}
                  className="px-4 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] font-semibold cursor-pointer"
                >
                  Request Withdrawal
                </button>
                <span className={velCheck.ok ? 'text-slate-400' : 'text-rose-400'}>
                  {velCheck.ok ? 'Velocity OK' : 'Over daily cap'}
                </span>
              </div>

              <div className="divide-y divide-white/[0.05] text-xs">
                {appState.withdrawals.length === 0 ? (
                  <p className="text-slate-400">No withdrawal requests yet.</p>
                ) : (
                  appState.withdrawals.slice(0, 6).map((w) => (
                    <div key={w.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <span className="font-mono text-white">${(w.amountCents / 100).toFixed(2)}</span>
                        <span className={`ml-2 font-mono font-semibold ${w.status === 'PAID' ? 'text-teal-300' : w.status === 'REJECTED' ? 'text-rose-400' : 'text-amber-300'}`}>
                          {w.status}
                        </span>
                        {w.holdReason && <div className="text-[11px] text-slate-400">{w.holdReason}</div>}
                      </div>
                      {w.status === 'PENDING' && (
                        <div className="flex items-center gap-2">
                          <button type="button" onClick={() => onReviewWithdrawal(w.id, 'PAID')} className="text-teal-300 hover:underline cursor-pointer">Release</button>
                          <button type="button" onClick={() => onReviewWithdrawal(w.id, 'REJECTED')} className="text-rose-300 hover:underline cursor-pointer">Reject</button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            <section className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
              <h2 className="text-lg font-semibold text-white">4.5 AML Rules & 4.6 Regulatory Exports</h2>
              <div className="flex flex-wrap gap-2">
                {(['VELOCITY', 'STRUCTURING', 'SANCTIONS', 'BEHAVIORAL', 'ROUND_NUMBER'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      onTriggerAml(r);
                      setPhase4Msg(`Triggered ${r} AML rule — SAR draft added to queue.`);
                    }}
                    className="px-2.5 py-1.5 rounded-md border border-white/[0.1] text-[11px] font-mono text-slate-200 hover:border-amber-400/50 cursor-pointer"
                  >
                    Trigger {r}
                  </button>
                ))}
              </div>

              {appState.sarReports.length > 0 && (
                <div className="max-h-[120px] overflow-auto thin-scroll divide-y divide-white/[0.05] text-xs">
                  {appState.sarReports.map((s) => (
                    <div key={s.id} className="py-1.5 flex items-center justify-between gap-2">
                      <span className="text-slate-200">{s.ruleName} <span className="font-mono text-amber-300">({s.severity})</span></span>
                      {s.status === 'DRAFT' ? (
                        <button type="button" onClick={() => onSubmitSar(s.id)} className="text-teal-300 hover:underline cursor-pointer">Submit SAR</button>
                      ) : (
                        <span className="font-mono text-teal-300">SUBMITTED</span>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="pt-2 border-t border-white/[0.06] flex flex-wrap gap-2">
                {(['TRANSACTIONS', 'MATCHES', 'KYC_SUMMARY', 'SAR_SUMMARY'] as RegulatoryExport['type'][]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleDownloadExport(t)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0B1220] border border-white/[0.1] text-[11px] font-medium text-slate-200 hover:border-teal-400/40 cursor-pointer"
                  >
                    <Download className="w-3 h-3" /> {t}
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ROADMAP, QUALITY GATE, FEATURE FLAGS, OBSERVABILITY, ADRs */}
      {section === 'roadmap' && (
        <div className="flex flex-col gap-6">
          {/* Observability (X.2) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-4">
              <div className="text-xs text-slate-400">Increments Built</div>
              <div className="text-2xl font-bold font-mono text-teal-300 mt-1">{appState.completedIncrements.length}/{ALL_INCREMENTS.length}</div>
            </div>
            <div className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-4">
              <div className="text-xs text-slate-400">Audit Events Signed</div>
              <div className="text-2xl font-bold font-mono text-white mt-1">{appState.auditEvents.length}</div>
            </div>
            <div className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-4">
              <div className="text-xs text-slate-400">SAR Queue Depth</div>
              <div className="text-2xl font-bold font-mono text-amber-300 mt-1">
                {appState.sarReports.filter((s) => s.status === 'DRAFT').length}
              </div>
            </div>
            <div className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-4">
              <div className="text-xs text-slate-400">Escrow Drift</div>
              <div className={`text-2xl font-bold font-mono mt-1 ${escrowDrift === 0 ? 'text-teal-300' : 'text-rose-400'}`}>
                ${(escrowDrift / 100).toFixed(2)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Quality Gate Runner (X.1) */}
            <section className="lg:col-span-7 bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-lg font-semibold text-white">X.1 Local Quality Gate Runner</h2>
                  <p className="text-xs text-slate-400 mt-0.5">Executes real live invariant checks across engine, wallet, Glicko-2, load test & escrow.</p>
                </div>
                <button
                  type="button"
                  disabled={runningTests}
                  onClick={runQualityGateSuite}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-semibold cursor-pointer whitespace-nowrap"
                >
                  <Play className="w-3.5 h-3.5" /> {runningTests ? 'Running...' : 'Run All Tests'}
                </button>
              </div>
              <div className="divide-y divide-white/[0.05] text-xs">
                {!testResults ? (
                  <p className="text-slate-400 py-2">Click &ldquo;Run All Tests&rdquo; to execute the live verification suite.</p>
                ) : (
                  testResults.map((r) => (
                    <div key={r.name} className="py-2.5 flex items-center justify-between gap-3">
                      <span className="inline-flex items-center gap-2 text-white font-medium">
                        {r.ok ? <CheckCircle2 className="w-4 h-4 text-teal-300 shrink-0" /> : <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />}
                        {r.name}
                      </span>
                      <span className="font-mono text-slate-400 text-right">{r.detail}</span>
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Feature Flag Service (X.3) */}
            <section className="lg:col-span-5 bg-[#121B2E] border border-white/[0.08] rounded-xl p-6 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <Flag className="w-4 h-4 text-amber-400" />
                <h2 className="text-lg font-semibold text-white">X.3 Feature Flags</h2>
              </div>
              <div className="divide-y divide-white/[0.05]">
                {(Object.keys(appState.flags) as Array<keyof FeatureFlags>).map((key) => {
                  const on = appState.flags[key];
                  return (
                    <div key={key} className="py-2.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-xs text-slate-200">{key}</span>
                      <button
                        type="button"
                        onClick={() => onToggleFlag(key)}
                        className={`px-3 py-1 rounded-md text-xs font-semibold cursor-pointer ${
                          on ? 'bg-teal-400 text-[#0B1220]' : 'bg-[#0B1220] border border-white/[0.12] text-slate-400'
                        }`}
                      >
                        {on ? 'ON' : 'OFF'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>

          {/* All 43 Increments Matrix */}
          <section className="bg-[#121B2E] border border-white/[0.08] rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-white/[0.08] flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Complete v3 Incremental Plan (0.1 → 4.7 + X.1–X.4)</h2>
              <span className="text-xs font-mono text-teal-300">{ALL_INCREMENTS.length} increments</span>
            </div>
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto thin-scroll">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0E1626] text-slate-400 border-b border-white/[0.06] sticky top-0">
                  <tr>
                    <th className="px-5 py-2.5 font-medium">ID</th>
                    <th className="px-5 py-2.5 font-medium">Phase</th>
                    <th className="px-5 py-2.5 font-medium">Increment</th>
                    <th className="px-5 py-2.5 font-medium">Goal</th>
                    <th className="px-5 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {ALL_INCREMENTS.map((inc) => (
                    <tr key={inc.id}>
                      <td className="px-5 py-2.5 font-mono text-teal-300 font-semibold whitespace-nowrap">{inc.id}</td>
                      <td className="px-5 py-2.5 text-slate-400 whitespace-nowrap">{inc.phase}</td>
                      <td className="px-5 py-2.5 text-white font-medium whitespace-nowrap">{inc.title}</td>
                      <td className="px-5 py-2.5 text-slate-400">{inc.goal}</td>
                      <td className="px-5 py-2.5 font-mono text-teal-300 whitespace-nowrap inline-flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" /> Built
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* X.4 ADR Log */}
          <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {ADR_RECORDS.map((adr) => (
              <div key={adr.id} className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-5 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono text-amber-300">{adr.id}</span>
                  <span className="text-teal-300 font-medium">{adr.status}</span>
                </div>
                <h3 className="text-sm font-semibold text-white">{adr.title}</h3>
                <p className="text-xs text-slate-400 leading-relaxed">{adr.summary}</p>
              </div>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}
