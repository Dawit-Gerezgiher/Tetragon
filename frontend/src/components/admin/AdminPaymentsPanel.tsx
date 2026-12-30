import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  KeyRound,
  Loader2,
  Plus,
  ShieldCheck,
  Trash2,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { BANK_CATALOG, QUICK_REJECT_REASONS } from '../../domain/payments';
import type { AdminBankAccount, BankCode, DepositReceipt, FeatureFlags, ManualWithdrawal } from '../../game/types';
import { api, realtime, type MatchEscrowItem, type ServerSafeAccount } from '../../services/api';
import { AdminComplianceTabs } from './AdminComplianceTabs';

interface AdminPaymentsPanelProps {
  account: ServerSafeAccount;
  onNotify: (msg: string, tone?: 'ok' | 'err' | 'warn') => void;
}

type AdminTab = 'QUEUE' | 'ESCROW' | 'WITHDRAWALS' | 'RECONCILE' | 'PLAYERS' | 'GEO' | 'AML' | 'REPORTS' | 'ADMINS' | 'AUDIT';

export const AdminPaymentsPanel: React.FC<AdminPaymentsPanelProps> = ({ account, onNotify }) => {
  const [tab, setTab] = useState<AdminTab>('QUEUE');
  const [loading, setLoading] = useState(true);
  const [overview, setOverview] = useState<{
    pendingReceipts: number;
    approvedTodayCount: number;
    volumeTodayEtb: number;
    pendingWithdrawals: number;
    pendingEscrows: number;
    escrowedActiveEtb: number;
    platformFeeBalanceEtb: number;
    platformFeePercent: number;
    frozenPlayers: Array<{ id: string; displayName: string; email: string; depositStrikes: number }>;
    flags: FeatureFlags;
    players: Array<{
      id: string;
      displayName: string;
      email: string;
      kycStatus: string;
      kycFullName: string;
      availableEtb: number;
      depositsFrozen: boolean;
      depositStrikes: number;
    }>;
  } | null>(null);
  const [receipts, setReceipts] = useState<DepositReceipt[]>([]);
  const [withdrawals, setWithdrawals] = useState<ManualWithdrawal[]>([]);
  const [escrows, setEscrows] = useState<MatchEscrowItem[]>([]);
  const [escrowFeeBalance, setEscrowFeeBalance] = useState(0);
  const [escrowFeePct, setEscrowFeePct] = useState(10);
  const [escrowFeeInput, setEscrowFeeInput] = useState('10');
  const [escrowNotes, setEscrowNotes] = useState<Record<string, string>>({});
  const [escrowRefundTarget, setEscrowRefundTarget] = useState<string | null>(null);
  const [escrowRefundReason, setEscrowRefundReason] = useState('');
  const [admins, setAdmins] = useState<
    Array<{
      id: string;
      name: string;
      email: string;
      role: 'ADMIN' | 'SUPER_ADMIN';
      enabled: boolean;
      assignedBanks: AdminBankAccount[];
    }>
  >([]);
  const [auditEvents, setAuditEvents] = useState<
    Array<{ id: string; type: string; signature: string; createdAt: string; payload: Record<string, unknown> }>
  >([]);
  const [auditVerify, setAuditVerify] = useState<{ ok: boolean; total: number; invalidIds: string[] } | null>(null);

  // Selected receipt review modal
  const [previewUrl, setPreviewUrl] = useState<{ url: string; magicType: string; fileName: string; expiresInSeconds: number } | null>(null);
  const [reviewReceipt, setReviewReceipt] = useState<DepositReceipt | null>(null);
  const [stmtVerified, setStmtVerified] = useState(false);
  const [adjustAmt, setAdjustAmt] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [rejectReason, setRejectReason] = useState(QUICK_REJECT_REASONS[0]);

  // CSV Reconciliation
  const [csvText, setCsvText] = useState('');
  const [reconcileResult, setReconcileResult] = useState<{
    matched: Array<{ bankRef: string; bankAmount: number; receiptId: string; playerName: string; diff: number }>;
    unmatchedApproved: DepositReceipt[];
    unmatchedBankRows: Array<{ reference: string; amount: number; date: string; note: string }>;
  } | null>(null);

  // Payout proof form
  const [paidTargetId, setPaidTargetId] = useState<string | null>(null);
  const [payoutTxnId, setPayoutTxnId] = useState('');
  const [payoutFile, setPayoutFile] = useState<File | null>(null);

  // Super Admin create sub-admin & bank forms
  const [newAdminName, setNewAdminName] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [bankTargetAdminId, setBankTargetAdminId] = useState('');
  const [newBankCode, setNewBankCode] = useState<BankCode>('TELEBIRR');
  const [newBankNumber, setNewBankNumber] = useState('');
  const [newBankName, setNewBankName] = useState('');

  const isSuperAdmin = account.role === 'SUPER_ADMIN';

  const loadAll = useCallback(async () => {
    try {
      const [ov, rec, wd, esc] = await Promise.all([
        api.adminOverview(),
        api.adminReceipts('ALL'),
        api.adminWithdrawals(),
        api.adminEscrows(),
      ]);
      setOverview(ov);
      setReceipts(rec.receipts);
      setWithdrawals(wd.withdrawals);
      setEscrows(esc.escrows);
      setEscrowFeeBalance(esc.platformFeeBalanceEtb);
      setEscrowFeePct(esc.platformFeePercent);
      setEscrowFeeInput(String(esc.platformFeePercent));
      if (isSuperAdmin) {
        const [adm, aud] = await Promise.all([api.adminListAdmins(), api.adminAudit()]);
        setAdmins(adm.admins);
        setAuditEvents(aud.events);
        if (!bankTargetAdminId && adm.admins[0]) setBankTargetAdminId(adm.admins[0].id);
      } else {
        setAdmins([]);
        setAuditEvents([]);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Admin load failed.', 'err');
    } finally {
      setLoading(false);
    }
  }, [isSuperAdmin, bankTargetAdminId, onNotify]);

  useEffect(() => {
    if (!isSuperAdmin && (tab === 'ADMINS' || tab === 'AUDIT')) {
      setTab('QUEUE');
    }
  }, [isSuperAdmin, tab]);

  useEffect(() => {
    void loadAll();
    const unsub = realtime.subscribe((type) => {
      if (
        type === 'admin:receipt_updated' ||
        type === 'admin:withdrawal_updated' ||
        type === 'admin:escrow_updated'
      ) {
        void loadAll();
      }
    });
    return unsub;
  }, [loadAll]);

  const openReceiptPreview = async (r: DepositReceipt) => {
    setReviewReceipt(r);
    setStmtVerified(false);
    setAdjustAmt(String(r.declaredAmountEtb));
    setAdjustReason('');
    try {
      const signed = await api.adminReceiptPreviewUrl(r.id);
      setPreviewUrl(signed);
    } catch (err) {
      setPreviewUrl(null);
      onNotify(err instanceof Error ? err.message : 'Could not fetch signed preview URL.', 'err');
    }
  };

  const handleApprove = async () => {
    if (!reviewReceipt) return;
    try {
      const numAdj = Number(adjustAmt);
      const changed = Math.abs(numAdj - reviewReceipt.declaredAmountEtb) > 0.01;
      const res = await api.adminApproveReceipt(reviewReceipt.id, {
        statementVerified: stmtVerified,
        adjustedAmountEtb: changed ? numAdj : undefined,
        adjustmentReason: changed ? adjustReason : undefined,
      });
      onNotify(
        res.pendingSecond ? 'First approval recorded. Awaiting second admin.' : 'Deposit approved & credited.',
        'ok'
      );
      setReviewReceipt(null);
      setPreviewUrl(null);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Approve failed.', 'err');
    }
  };

  const handleReject = async () => {
    if (!reviewReceipt) return;
    try {
      await api.adminRejectReceipt(reviewReceipt.id, rejectReason);
      onNotify('Receipt rejected and player notified.', 'ok');
      setReviewReceipt(null);
      setPreviewUrl(null);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Reject failed.', 'err');
    }
  };

  const handleMarkPaid = async (wdId: string) => {
    if (!payoutFile || !payoutTxnId.trim()) {
      onNotify('Upload bank proof file and enter transaction ID.', 'err');
      return;
    }
    try {
      const fd = new FormData();
      fd.append('proof', payoutFile);
      fd.append('payoutTxnId', payoutTxnId.trim());
      await api.adminMarkWithdrawalPaid(wdId, fd);
      onNotify('Withdrawal marked paid with stored proof.', 'ok');
      setPaidTargetId(null);
      setPayoutTxnId('');
      setPayoutFile(null);
      await loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to mark paid.', 'err');
    }
  };

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading Admin Operations…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Dedicated Role Header Banner */}
      <div
        className={`rounded-2xl border p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 ${
          isSuperAdmin
            ? 'bg-gradient-to-r from-[#1A1A2E] via-[#121B2E] to-[#121B2E] border-amber-500/35'
            : 'bg-[#121B2E] border-teal-400/30'
        }`}
      >
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider">
            <ShieldCheck className={`w-4 h-4 ${isSuperAdmin ? 'text-amber-300' : 'text-[#2DD4BF]'}`} />
            <span className={isSuperAdmin ? 'text-amber-300' : 'text-[#2DD4BF]'}>
              {isSuperAdmin ? 'Super Admin Console · Full Platform Control' : 'Admin Desk · Assigned Accounts Only'}
            </span>
          </div>
          <h2 className="font-display text-xl font-bold text-white">{account.displayName}</h2>
          <p className="text-xs text-slate-400 font-mono">{account.email}</p>
        </div>

        {isSuperAdmin ? (
          <div className="flex items-center gap-5 text-xs font-mono tabular-nums">
            <div>
              <div className="text-[11px] text-slate-400">Active Admins</div>
              <div className="text-lg font-bold text-white">{admins.filter((a) => a.enabled).length}</div>
            </div>
            <div>
              <div className="text-[11px] text-slate-400">Receiving Banks</div>
              <div className="text-lg font-bold text-amber-300">
                {admins.reduce((sum, a) => sum + a.assignedBanks.length, 0)}
              </div>
            </div>
          </div>
        ) : (
          <div className="text-xs space-y-1.5 md:text-right">
            <div className="text-[11px] text-slate-400">Your Assigned Receiving Banks</div>
            {account.assignedBanks.length === 0 ? (
              <p className="text-amber-300 text-[11px]">None assigned yet — contact Super Admin.</p>
            ) : (
              <div className="flex flex-wrap md:justify-end gap-1.5">
                {account.assignedBanks.map((b) => (
                  <span key={b.id} className="px-2.5 py-1 rounded-md bg-[#0B1220] border border-slate-700 font-mono text-[11px] text-slate-200">
                    {b.bankCode} · {b.accountNumber}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] text-slate-400">{isSuperAdmin ? 'All Pending Receipts' : 'My Pending Receipts'}</p>
          <p className="text-2xl font-display font-bold text-[#F59E0B] tabular-nums">{overview?.pendingReceipts ?? 0}</p>
        </div>
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] text-slate-400">Pending Escrows</p>
          <p className="text-2xl font-display font-bold text-amber-300 tabular-nums">{overview?.pendingEscrows ?? 0}</p>
        </div>
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] text-slate-400">Platform Fee Pool (ETB)</p>
          <p className="text-2xl font-display font-bold text-emerald-300 tabular-nums">
            {escrowFeeBalance.toLocaleString()}
          </p>
        </div>
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] text-slate-400">{isSuperAdmin ? 'Deposit Volume (24h)' : 'Desk Volume (24h)'}</p>
          <p className="text-2xl font-display font-bold text-[#2DD4BF] tabular-nums">
            {(overview?.volumeTodayEtb ?? 0).toLocaleString()}
          </p>
        </div>
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] text-slate-400">Open Withdrawals</p>
          <p className="text-2xl font-display font-bold text-white tabular-nums">{overview?.pendingWithdrawals ?? 0}</p>
        </div>
      </div>

      {/* Role-scoped Sub-tabs */}
      <div className="flex flex-wrap gap-1.5 bg-[#0B1220] p-1.5 rounded-xl border border-slate-800">
        {(
          isSuperAdmin
            ? ([
                ['QUEUE', `All Deposits (${receipts.length})`],
                ['ESCROW', `Escrow Payouts (${escrows.filter((e) => e.status === 'PENDING_ADMIN_APPROVAL').length})`],
                ['WITHDRAWALS', `All Withdrawals (${withdrawals.length})`],
                ['RECONCILE', 'Bank CSV Match'],
                ['PLAYERS', 'Players & KYC'],
                ['GEO', 'Geo & Legal'],
                ['AML', 'AML & Anti-Cheat'],
                ['REPORTS', 'Reports & Health'],
                ['ADMINS', 'Admins & Banks'],
                ['AUDIT', 'Audit & Flags'],
              ] as Array<[AdminTab, string]>)
            : ([
                ['QUEUE', `My Deposit Queue (${receipts.length})`],
                ['ESCROW', `Escrow Payouts (${escrows.filter((e) => e.status === 'PENDING_ADMIN_APPROVAL').length})`],
                ['WITHDRAWALS', `Withdrawals (${withdrawals.length})`],
                ['RECONCILE', 'Bank CSV Match'],
                ['PLAYERS', 'Players & KYC'],
                ['GEO', 'Geo Status'],
                ['AML', 'AML & Anti-Cheat'],
                ['REPORTS', 'Reports & Health'],
              ] as Array<[AdminTab, string]>)
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition cursor-pointer ${
              tab === id ? 'bg-[#2DD4BF] text-[#0B1220]' : 'text-slate-300 hover:bg-slate-800/70'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* DEPOSIT QUEUE */}
      {tab === 'QUEUE' && (
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-5 space-y-2.5">
          {receipts.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No deposit receipts in queue.</p>
          ) : (
            receipts.map((r) => (
              <div
                key={r.id}
                className="p-3.5 rounded-xl bg-[#0B1220] border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-white">{r.playerName}</span>
                    <span className="font-mono text-[#2DD4BF]">{r.declaredAmountEtb.toLocaleString()} ETB</span>
                    <span className="text-slate-400">{r.bankCode}</span>
                    <span className="font-mono text-slate-300">{r.extractedReference ?? r.referenceCode}</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    OCR: {r.ocrStatus} · Amount: {r.amountStatus} · Risk: {r.riskLevel}
                    {r.riskFlags.length > 0 && ` · Flags: ${r.riskFlags.join(', ')}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2 py-1 rounded text-[11px] font-semibold ${
                      r.status === 'APPROVED'
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : r.status === 'REJECTED'
                        ? 'bg-rose-500/15 text-rose-300'
                        : r.status === 'AUTO_FLAGGED'
                        ? 'bg-rose-500/20 text-rose-200'
                        : 'bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {r.status}
                  </span>
                  <button
                    onClick={() => void openReceiptPreview(r)}
                    className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-200 hover:border-[#2DD4BF] flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" /> Inspect
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* ESCROW PAYOUTS */}
      {tab === 'ESCROW' && (
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
            <div>
              <h3 className="text-sm font-bold text-white">Real-Money Match Escrows & Winner Distributions</h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Active Fee: <span className="font-mono text-amber-300">{escrowFeePct}%</span> · Collected Platform Fees:{' '}
                <span className="font-mono text-emerald-300">{escrowFeeBalance.toLocaleString()} ETB</span> · Active Escrowed:{' '}
                <span className="font-mono text-white">{(overview?.escrowedActiveEtb ?? 0).toLocaleString()} ETB</span>
              </p>
            </div>
            {isSuperAdmin && (
              <div className="flex items-center gap-2 text-xs">
                <label className="text-slate-400">Fee %</label>
                <input
                  type="number"
                  min={0}
                  max={30}
                  step="0.5"
                  value={escrowFeeInput}
                  onChange={(e) => setEscrowFeeInput(e.target.value)}
                  className="w-20 px-2.5 py-1.5 rounded-lg bg-[#0B1220] border border-slate-700 font-mono text-white"
                />
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await api.adminUpdateEscrowFee(Number(escrowFeeInput));
                      setEscrowFeePct(res.platformFeePercent);
                      onNotify(`Platform escrow fee updated to ${res.platformFeePercent}%.`, 'ok');
                      await loadAll();
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'Fee update failed.', 'err');
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-amber-400 text-[#0B1220] font-semibold cursor-pointer"
                >
                  Save Fee
                </button>
              </div>
            )}
          </div>

          {escrows.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No real-money escrowed matches recorded yet.</p>
          ) : (
            <div className="space-y-3">
              {escrows.map((esc) => {
                const canApprove = esc.status === 'PENDING_ADMIN_APPROVAL';
                const canRefund = ['PENDING_ADMIN_APPROVAL', 'OPEN', 'IN_PLAY'].includes(esc.status);
                const statusClass =
                  esc.status === 'DISTRIBUTED'
                    ? 'bg-emerald-500/15 text-emerald-300'
                    : esc.status === 'PENDING_ADMIN_APPROVAL'
                    ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                    : esc.status === 'REFUNDED' || esc.status === 'CANCELLED'
                    ? 'bg-rose-500/15 text-rose-300'
                    : 'bg-sky-500/15 text-sky-300';

                return (
                  <div key={esc.id} className="p-4 rounded-xl bg-[#0B1220] border border-slate-800 space-y-3 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-white">{esc.roomTitle}</span>
                          <span className="font-mono text-amber-300">Room {esc.roomCode}</span>
                          <span className="font-mono text-slate-400">{esc.gridSize}×{esc.gridSize} · {esc.entryFeeEtb.toLocaleString()} ETB entry</span>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          {esc.winnerName ? (
                            <>Winner: <strong className="text-emerald-300">{esc.winnerName} ({esc.winnerSeat})</strong>{esc.tiebreaker ? ` · Tiebreaker: ${esc.tiebreaker}` : ''}</>
                          ) : (
                            'Match winner not finalized yet.'
                          )}
                          {esc.reviewedBy ? ` · Reviewed by ${esc.reviewedBy}` : ''}
                        </p>
                      </div>
                      <span className={`px-2.5 py-1 rounded text-[11px] font-mono font-bold ${statusClass}`}>
                        {esc.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 font-mono text-[11px]">
                      <div className="p-2.5 rounded-lg bg-[#121B2E] border border-slate-800">
                        <div className="text-slate-400">Total Escrowed</div>
                        <div className="text-white font-bold">{esc.totalEscrowedEtb.toLocaleString()} ETB</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#121B2E] border border-slate-800">
                        <div className="text-slate-400">Platform Fee ({esc.platformFeePercent}%)</div>
                        <div className="text-teal-300 font-bold">{esc.platformFeeEtb.toLocaleString()} ETB</div>
                      </div>
                      <div className="p-2.5 rounded-lg bg-[#121B2E] border border-slate-800">
                        <div className="text-slate-400">Winner Payout</div>
                        <div className="text-amber-300 font-bold">{esc.winnerPrizeEtb.toLocaleString()} ETB</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {esc.participants.map((p) => {
                        const score = esc.finalScores ? esc.finalScores[p.seat] : undefined;
                        const isWinner = esc.winnerAccountId === p.accountId;
                        return (
                          <span
                            key={`${esc.id}_${p.accountId}`}
                            className={`px-2.5 py-1 rounded-md border font-mono text-[11px] ${
                              p.refundedAt
                                ? 'bg-slate-900 border-slate-700 text-slate-500 line-through'
                                : isWinner
                                ? 'bg-emerald-500/10 border-emerald-400/40 text-emerald-200'
                                : 'bg-[#121B2E] border-slate-800 text-slate-300'
                            }`}
                          >
                            {p.seat} {p.displayName} · {p.stakeEtb.toLocaleString()} ETB
                            {score !== undefined ? ` · ${score} pts` : ''}
                            {p.refundedAt ? ' (refunded)' : ''}
                          </span>
                        );
                      })}
                    </div>

                    {esc.reviewNote && (
                      <p className="text-[11px] text-slate-400 italic">Note: {esc.reviewNote}</p>
                    )}

                    {(canApprove || canRefund) && (
                      <div className="space-y-2 pt-2 border-t border-slate-800">
                        {canApprove && (
                          <div className="flex flex-wrap gap-2">
                            <input
                              value={escrowNotes[esc.id] ?? ''}
                              onChange={(e) => setEscrowNotes((prev) => ({ ...prev, [esc.id]: e.target.value }))}
                              placeholder="Optional verification note"
                              className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg bg-[#121B2E] border border-slate-700 text-xs text-white"
                            />
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const res = await api.adminApproveEscrow(esc.id, escrowNotes[esc.id]);
                                  onNotify(
                                    `Distributed ${res.escrow.winnerPrizeEtb.toLocaleString()} ETB to ${res.escrow.winnerName} (+${res.escrow.platformFeeEtb.toLocaleString()} ETB fee).`,
                                    'ok'
                                  );
                                  await loadAll();
                                } catch (err) {
                                  onNotify(err instanceof Error ? err.message : 'Approval failed.', 'err');
                                }
                              }}
                              className="px-4 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-[#0B1220] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Approve & Distribute
                            </button>
                          </div>
                        )}

                        {canRefund && (
                          escrowRefundTarget === esc.id ? (
                            <div className="flex flex-wrap gap-2">
                              <input
                                value={escrowRefundReason}
                                onChange={(e) => setEscrowRefundReason(e.target.value)}
                                placeholder="Refund reason (required, min 3 chars)"
                                className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg bg-[#121B2E] border border-rose-500/40 text-xs text-white"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await api.adminRefundEscrow(esc.id, escrowRefundReason);
                                    onNotify('All stakes refunded from escrow.', 'ok');
                                    setEscrowRefundTarget(null);
                                    setEscrowRefundReason('');
                                    await loadAll();
                                  } catch (err) {
                                    onNotify(err instanceof Error ? err.message : 'Refund failed.', 'err');
                                  }
                                }}
                                className="px-3.5 py-1.5 rounded-lg bg-rose-500 text-white font-semibold cursor-pointer"
                              >
                                Confirm Refund All
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEscrowRefundTarget(null);
                                  setEscrowRefundReason('');
                                }}
                                className="px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEscrowRefundTarget(esc.id);
                                setEscrowRefundReason('');
                              }}
                              className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-300 hover:bg-rose-500/10 font-semibold cursor-pointer"
                            >
                              Void & Refund All Players
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* WITHDRAWALS */}
      {tab === 'WITHDRAWALS' && (
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-5 space-y-3">
          {withdrawals.length === 0 ? (
            <p className="text-xs text-slate-400 py-8 text-center">No withdrawal requests.</p>
          ) : (
            withdrawals.map((w) => (
              <div key={w.id} className="p-4 rounded-xl bg-[#0B1220] border border-slate-800 text-xs space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-white">{w.playerName}</span> —{' '}
                    <span className="font-mono text-[#F59E0B]">{w.amountEtb.toLocaleString()} ETB</span> →{' '}
                    {w.bankCode} ({w.accountNumber})
                    <p className="text-[11px] text-slate-400">Holder: {w.accountHolderName} · OTP verified: {w.telegramOtpVerified ? 'Yes' : 'No'}</p>
                  </div>
                  <span className="font-semibold text-slate-200">{w.status}</span>
                </div>

                {w.status === 'PENDING' && (
                  <div className="flex gap-2">
                    <button
                      onClick={async () => {
                        try {
                          const res = await api.adminApproveWithdrawal(w.id);
                          onNotify(res.pendingSecond ? 'First approval recorded.' : 'Withdrawal approved.', 'ok');
                          await loadAll();
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : 'Approve failed.', 'err');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg bg-[#2DD4BF] text-[#0B1220] font-semibold"
                    >
                      Approve
                    </button>
                    <button
                      onClick={async () => {
                        try {
                          await api.adminRejectWithdrawal(w.id, 'Rejected by admin');
                          onNotify('Withdrawal rejected & refunded.', 'ok');
                          await loadAll();
                        } catch (err) {
                          onNotify(err instanceof Error ? err.message : 'Reject failed.', 'err');
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-rose-300"
                    >
                      Reject & Refund
                    </button>
                  </div>
                )}

                {w.status === 'APPROVED' && (
                  <div className="space-y-2">
                    {paidTargetId === w.id ? (
                      <div className="grid sm:grid-cols-3 gap-2">
                        <input
                          value={payoutTxnId}
                          onChange={(e) => setPayoutTxnId(e.target.value)}
                          placeholder="Bank payout txn ID"
                          className="px-3 py-1.5 rounded-lg bg-[#121B2E] border border-slate-700 text-xs font-mono text-white"
                        />
                        <input
                          type="file"
                          accept="image/jpeg,image/png,application/pdf"
                          onChange={(e) => setPayoutFile(e.target.files?.[0] ?? null)}
                          className="text-[11px] text-slate-300"
                        />
                        <button
                          onClick={() => void handleMarkPaid(w.id)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 text-[#0B1220] font-semibold flex items-center justify-center gap-1"
                        >
                          <Upload className="w-3.5 h-3.5" /> Confirm Paid
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setPaidTargetId(w.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-emerald-200 font-semibold"
                      >
                        Upload Proof & Mark Paid
                      </button>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* CSV RECONCILE */}
      {tab === 'RECONCILE' && (
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2 text-white text-sm font-bold">
            <FileSpreadsheet className="w-4 h-4 text-[#2DD4BF]" /> Server Bank Statement CSV Matcher
          </div>
          <textarea
            rows={5}
            value={csvText}
            onChange={(e) => setCsvText(e.target.value)}
            placeholder="reference,amount,date,note&#10;FT26120ABCDE,500,2026-12-22,telebirr transfer"
            className="w-full p-3 rounded-xl bg-[#0B1220] border border-slate-700 font-mono text-xs text-white"
          />
          <button
            onClick={async () => {
              try {
                const res = await api.adminReconcileCsv(csvText);
                setReconcileResult(res);
                onNotify(`Matched ${res.matched.length} approved receipt(s).`, 'ok');
              } catch (err) {
                onNotify(err instanceof Error ? err.message : 'Reconciliation failed.', 'err');
              }
            }}
            className="px-4 py-2 rounded-xl bg-[#2DD4BF] text-[#0B1220] text-xs font-semibold"
          >
            Run Reconciliation
          </button>

          {reconcileResult && (
            <div className="grid md:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-[#0B1220] border border-emerald-500/30">
                <p className="font-semibold text-emerald-300 mb-1">Matched ({reconcileResult.matched.length})</p>
                {reconcileResult.matched.map((m) => (
                  <p key={m.receiptId} className="font-mono text-slate-300">{m.bankRef}: {m.bankAmount} ETB</p>
                ))}
              </div>
              <div className="p-3 rounded-xl bg-[#0B1220] border border-amber-500/30">
                <p className="font-semibold text-amber-300 mb-1">Unmatched Approved ({reconcileResult.unmatchedApproved.length})</p>
                {reconcileResult.unmatchedApproved.map((r) => (
                  <p key={r.id} className="font-mono text-slate-300">{r.extractedReference ?? r.referenceCode}: {r.declaredAmountEtb} ETB</p>
                ))}
              </div>
              <div className="p-3 rounded-xl bg-[#0B1220] border border-rose-500/30">
                <p className="font-semibold text-rose-300 mb-1">Unmatched Bank Rows ({reconcileResult.unmatchedBankRows.length})</p>
                {reconcileResult.unmatchedBankRows.map((b, i) => (
                  <p key={i} className="font-mono text-slate-300">{b.reference}: {b.amount} ETB</p>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* PLAYERS & KYC */}
      {tab === 'PLAYERS' && overview && (
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-5 space-y-2.5">
          {overview.players.length === 0 ? (
            <p className="text-xs text-slate-400">No registered players yet.</p>
          ) : (
            overview.players.map((p) => (
              <div key={p.id} className="p-3 rounded-xl bg-[#0B1220] border border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-white">{p.displayName}</span>{' '}
                  <span className="text-slate-400">({p.email})</span>
                  <p className="text-[11px] text-slate-400">
                    ETB: {p.availableEtb.toLocaleString()} · KYC: {p.kycStatus} ({p.kycFullName}) · Strikes: {p.depositStrikes}
                  </p>
                </div>
                <div className="flex gap-2">
                  {p.kycStatus !== 'APPROVED' && (
                    <button
                      onClick={async () => {
                        await api.adminReviewKyc(p.id, 'APPROVED');
                        onNotify('KYC approved.', 'ok');
                        await loadAll();
                      }}
                      className="px-2.5 py-1 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-500/40"
                    >
                      Approve KYC
                    </button>
                  )}
                  {p.depositsFrozen && (
                    <button
                      onClick={async () => {
                        await api.adminUnfreezeAccount(p.id);
                        onNotify('Player deposits unfrozen.', 'ok');
                        await loadAll();
                      }}
                      className="px-2.5 py-1 rounded bg-amber-500/20 text-amber-200 border border-amber-500/40"
                    >
                      Unfreeze Deposits
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* SUPER ADMIN: ADMINS & BANKS */}
      {tab === 'ADMINS' && isSuperAdmin && (
        <div className="space-y-4">
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4 space-y-3">
              <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-[#2DD4BF]" /> Create Sub-Admin
              </h4>
              <input value={newAdminName} onChange={(e) => setNewAdminName(e.target.value)} placeholder="Display name" className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white" />
              <input value={newAdminEmail} onChange={(e) => setNewAdminEmail(e.target.value)} placeholder="Email" className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white" />
              <input type="password" value={newAdminPassword} onChange={(e) => setNewAdminPassword(e.target.value)} placeholder="Password (min 8 chars)" className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white" />
              <button
                onClick={async () => {
                  try {
                    await api.adminCreateAdmin({ name: newAdminName, email: newAdminEmail, password: newAdminPassword });
                    setNewAdminName(''); setNewAdminEmail(''); setNewAdminPassword('');
                    onNotify('Sub-admin created.', 'ok');
                    await loadAll();
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : 'Create failed.', 'err');
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#2DD4BF] text-[#0B1220] text-xs font-semibold"
              >
                Create Sub-Admin
              </button>
            </div>

            <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4 space-y-3">
              <h4 className="text-xs font-bold text-white flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[#F59E0B]" /> Assign Receiving Bank Account
              </h4>
              <select value={bankTargetAdminId} onChange={(e) => setBankTargetAdminId(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white">
                {admins.map((a) => (
                  <option key={a.id} value={a.id}>{a.name} ({a.role})</option>
                ))}
              </select>
              <select value={newBankCode} onChange={(e) => setNewBankCode(e.target.value as BankCode)} className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white">
                {Object.values(BANK_CATALOG).map((b) => (
                  <option key={b.code} value={b.code}>{b.name}</option>
                ))}
              </select>
              <input value={newBankNumber} onChange={(e) => setNewBankNumber(e.target.value)} placeholder="Account or wallet number" className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs font-mono text-white" />
              <input value={newBankName} onChange={(e) => setNewBankName(e.target.value)} placeholder="Account holder name" className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white" />
              <button
                onClick={async () => {
                  try {
                    await api.adminAddBank(bankTargetAdminId, {
                      bankCode: newBankCode,
                      accountNumber: newBankNumber,
                      accountName: newBankName,
                    });
                    setNewBankNumber(''); setNewBankName('');
                    onNotify('Receiving bank account assigned.', 'ok');
                    await loadAll();
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : 'Add bank failed.', 'err');
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#F59E0B] text-[#0B1220] text-xs font-semibold"
              >
                Assign Bank
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {admins.map((a) => (
              <div key={a.id} className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4 space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <div>
                    <span className="font-bold text-white">{a.name}</span>{' '}
                    <span className="text-slate-400">({a.role} · {a.email})</span>
                  </div>
                  {a.role === 'ADMIN' && (
                    <button
                      onClick={async () => {
                        await api.adminToggleAdmin(a.id, !a.enabled);
                        await loadAll();
                      }}
                      className="px-2.5 py-1 rounded border border-slate-700 text-slate-200"
                    >
                      {a.enabled ? 'Disable' : 'Enable'}
                    </button>
                  )}
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {a.assignedBanks.map((b) => (
                    <div key={b.id} className="p-2.5 rounded-lg bg-[#0B1220] border border-slate-800 flex justify-between items-center">
                      <div>
                        <p className="font-semibold text-white">{b.bankCode} · {b.accountNumber}</p>
                        <p className="text-[11px] text-slate-400">{b.accountName}</p>
                      </div>
                      <button
                        onClick={async () => {
                          await api.adminDeleteBank(a.id, b.id);
                          await loadAll();
                        }}
                        className="text-rose-400 hover:text-rose-300"
                        aria-label="Remove bank"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUPER ADMIN ONLY: AUDIT & FLAGS */}
      {tab === 'AUDIT' && isSuperAdmin && overview && (
        <div className="space-y-4">
          <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <p className="font-bold text-white">Server HMAC-SHA256 Audit Verification</p>
              {auditVerify && (
                <p className={auditVerify.ok ? 'text-emerald-300' : 'text-rose-300'}>
                  {auditVerify.ok
                    ? `All ${auditVerify.total} signed audit events passed integrity verification.`
                    : `${auditVerify.invalidIds.length} invalid signature(s) found!`}
                </p>
              )}
            </div>
            <button
              onClick={async () => {
                const res = await api.adminAuditVerify();
                setAuditVerify(res);
                onNotify(res.ok ? 'Audit chain verified.' : 'Integrity mismatch!', res.ok ? 'ok' : 'err');
              }}
              className="px-4 py-2 rounded-lg bg-[#2DD4BF] text-[#0B1220] font-semibold"
            >
              Verify Signatures
            </button>
          </div>

          {isSuperAdmin && (
            <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-2 text-xs">
              {(Object.keys(overview.flags) as Array<keyof FeatureFlags>).map((k) => (
                <button
                  key={k}
                  onClick={async () => {
                    await api.adminSetFlag(k, !overview.flags[k]);
                    await loadAll();
                  }}
                  className="p-2.5 rounded-lg bg-[#0B1220] border border-slate-800 flex justify-between items-center"
                >
                  <span className="font-mono text-slate-300">{k}</span>
                  <span className={overview.flags[k] ? 'text-emerald-300 font-semibold' : 'text-slate-500'}>
                    {overview.flags[k] ? 'ON' : 'OFF'}
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4 max-h-72 overflow-y-auto space-y-1.5 text-xs">
            {auditEvents.map((ev) => (
              <div key={ev.id} className="p-2 rounded bg-[#0B1220] border border-slate-800 flex justify-between gap-2">
                <span className="font-mono text-white">{ev.type}</span>
                <span className="font-mono text-slate-500 truncate max-w-[160px]">{ev.signature}</span>
                <span className="text-slate-400 shrink-0">{new Date(ev.createdAt).toLocaleTimeString()}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* REVIEW MODAL WITH 5-MIN SIGNED RECEIPT URL */}
      {reviewReceipt && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="bg-[#121B2E] border border-slate-700 rounded-2xl max-w-3xl w-full p-5 grid md:grid-cols-2 gap-4 max-h-[90vh] overflow-y-auto">
            <div className="space-y-2">
              <div className="flex justify-between items-center">
                <h4 className="text-sm font-bold text-white">Signed Receipt Preview</h4>
                <span className="text-[11px] text-slate-400">Expires in {previewUrl?.expiresInSeconds ?? 300}s</span>
              </div>
              <div className="rounded-xl bg-[#0B1220] border border-slate-800 min-h-[260px] flex items-center justify-center overflow-hidden">
                {previewUrl ? (
                  previewUrl.magicType === 'pdf' ? (
                    <iframe src={previewUrl.url} title={previewUrl.fileName} className="w-full h-72" />
                  ) : (
                    <img src={previewUrl.url} alt={previewUrl.fileName} className="max-h-72 w-auto object-contain" />
                  )
                ) : (
                  <p className="text-xs text-slate-500">Loading signed preview…</p>
                )}
              </div>
              <p className="text-[11px] font-mono text-slate-400">
                SHA-256: {reviewReceipt.fileHashSha256}
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <h4 className="text-sm font-bold text-white">{reviewReceipt.playerName}</h4>
                <button onClick={() => { setReviewReceipt(null); setPreviewUrl(null); }} className="text-slate-400 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-slate-300">
                {reviewReceipt.bankCode} · Declared: <strong>{reviewReceipt.declaredAmountEtb} ETB</strong> · OCR Detected: <strong>{reviewReceipt.detectedAmountEtb ?? 'none'}</strong>
              </p>
              <p className="text-slate-400 font-mono">Ref: {reviewReceipt.extractedReference ?? 'NONE'} ({reviewReceipt.ocrStatus})</p>

              <label className="flex items-center gap-2 p-2.5 rounded-lg bg-[#0B1220] border border-slate-800 cursor-pointer">
                <input type="checkbox" checked={stmtVerified} onChange={(e) => setStmtVerified(e.target.checked)} />
                <span>I verified this exact transfer on the real bank statement</span>
              </label>

              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Credit Amount (ETB)</label>
                <input type="number" value={adjustAmt} onChange={(e) => setAdjustAmt(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 font-mono text-white" />
              </div>
              {Math.abs(Number(adjustAmt) - reviewReceipt.declaredAmountEtb) > 0.01 && (
                <input value={adjustReason} onChange={(e) => setAdjustReason(e.target.value)} placeholder="Adjustment reason (required)" className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-white" />
              )}

              <div className="flex gap-2">
                <button
                  onClick={() => void handleApprove()}
                  disabled={reviewReceipt.status === 'APPROVED' || reviewReceipt.status === 'REJECTED'}
                  className="flex-1 py-2 rounded-xl bg-emerald-500 text-[#0B1220] font-semibold flex items-center justify-center gap-1 disabled:opacity-40"
                >
                  <CheckCircle2 className="w-4 h-4" /> Approve
                </button>
              </div>

              <div className="pt-2 border-t border-slate-800 space-y-2">
                <select value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-white">
                  {QUICK_REJECT_REASONS.map((reason) => (
                    <option key={reason} value={reason}>{reason}</option>
                  ))}
                </select>
                <button
                  onClick={() => void handleReject()}
                  disabled={reviewReceipt.status === 'APPROVED' || reviewReceipt.status === 'REJECTED'}
                  className="w-full py-2 rounded-xl border border-rose-500/40 text-rose-300 font-semibold flex items-center justify-center gap-1 disabled:opacity-40"
                >
                  <XCircle className="w-4 h-4" /> Reject Receipt
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {(tab === 'GEO' || tab === 'AML' || tab === 'REPORTS') && (
        <AdminComplianceTabs mode={tab} isSuperAdmin={isSuperAdmin} onNotify={onNotify} />
      )}
    </div>
  );
};
