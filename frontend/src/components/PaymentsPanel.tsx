import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Download,
  FileUp,
  Loader2,
  Send,
  ShieldAlert,
  Wallet,
} from 'lucide-react';
import { BANK_CATALOG, VIP_DAILY_WITHDRAWAL_LIMIT_ETB } from '../domain/payments';
import type { BankCode, DepositReceipt, ManualWithdrawal, PaymentConfig, TelegramNotification } from '../game/types';
import {
  api,
  realtime,
  type IntegrationStatus,
  type PublicBankItem,
  type ServerSafeAccount,
  type ServerWalletSummary,
} from '../services/api';
import { ComplianceAndHubPanel } from './ComplianceAndHubPanel';

interface PaymentsPanelProps {
  account: ServerSafeAccount;
  onAccountUpdated: (acc: ServerSafeAccount) => void;
  onNotify: (msg: string, tone?: 'ok' | 'err' | 'warn') => void;
}

type PayTab = 'DEPOSIT' | 'DEPOSITS' | 'WALLET' | 'WITHDRAW' | 'COMPLIANCE' | 'TELEGRAM';

export const PaymentsPanel: React.FC<PaymentsPanelProps> = ({
  account,
  onAccountUpdated,
  onNotify,
}) => {
  const [tab, setTab] = useState<PayTab>('DEPOSIT');
  const [banks, setBanks] = useState<PublicBankItem[]>([]);
  const [config, setConfig] = useState<PaymentConfig | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationStatus | null>(null);
  const [receipts, setReceipts] = useState<DepositReceipt[]>([]);
  const [withdrawals, setWithdrawals] = useState<ManualWithdrawal[]>([]);
  const [wallet, setWallet] = useState<ServerWalletSummary | null>(null);
  const [tgNotifications, setTgNotifications] = useState<TelegramNotification[]>([]);
  const [tgLinkCode, setTgLinkCode] = useState(account.telegramLinkCode);
  const [tgInstruction, setTgInstruction] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // Deposit wizard state
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [selectedBank, setSelectedBank] = useState<BankCode | null>(null);
  const [assigned, setAssigned] = useState<{
    referenceCode: string;
    accountNumber: string;
    accountName: string;
    assignedAdminName: string | null;
  } | null>(null);
  const [declaredAmount, setDeclaredAmount] = useState('500');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [manualRef, setManualRef] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [lastSubmitted, setLastSubmitted] = useState<DepositReceipt | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Responsible limits
  const [depLimit, setDepLimit] = useState(String(account.dailyDepositLimitEtb));
  const [lossLimit, setLossLimit] = useState(String(account.dailyLossLimitEtb));
  const [kycInput, setKycInput] = useState(account.kycFullName || account.displayName);

  // Withdrawal form
  const [wdBank, setWdBank] = useState<BankCode>('TELEBIRR');
  const [wdHolder, setWdHolder] = useState(account.kycFullName || account.displayName);
  const [wdNumber, setWdNumber] = useState('');
  const [wdAmount, setWdAmount] = useState('');
  const [wdOtp, setWdOtp] = useState('');
  const [wdBusy, setWdBusy] = useState(false);

  const loadAll = useCallback(async () => {
    try {
      const [cfgRes, myRec, myWd, wRes, tgRes] = await Promise.all([
        api.receiptsConfig(),
        api.myReceipts(),
        api.myWithdrawals(),
        api.walletEtb(),
        api.telegramStatus(),
      ]);
      setBanks(cfgRes.banks);
      setConfig(cfgRes.paymentConfig);
      setIntegrations(cfgRes.integrations);
      setReceipts(myRec.receipts);
      setWithdrawals(myWd.withdrawals);
      setWallet(wRes.wallet);
      setTgLinkCode(tgRes.linkCode);
      setTgNotifications(tgRes.notifications);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load payment data.', 'err');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAll();
    const unsub = realtime.subscribe((type) => {
      if (
        type === 'receipt:updated' ||
        type === 'withdrawal:updated' ||
        type === 'account:updated'
      ) {
        void loadAll();
      }
    });
    return unsub;
  }, [loadAll]);

  const handleSelectBank = async (code: BankCode) => {
    setUploadError(null);
    try {
      const prep = await api.prepareDeposit(code);
      setSelectedBank(code);
      setAssigned(prep);
      setStep(2);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Bank unavailable.', 'err');
    }
  };

  const handleCopy = (value: string, label: string) => {
    void navigator.clipboard?.writeText(value);
    onNotify(`${label} copied.`, 'ok');
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBank || !assigned || !selectedFile) {
      setUploadError('Attach a JPG, PNG, or PDF receipt file first.');
      return;
    }
    setUploadError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('receipt', selectedFile);
      fd.append('paymentMethod', selectedBank);
      fd.append('declaredAmountEtb', declaredAmount);
      fd.append('referenceCode', assigned.referenceCode);
      if (manualRef.trim()) fd.append('manualReference', manualRef.trim());

      const res = await api.uploadReceipt(fd);
      setLastSubmitted(res.receipt);
      onAccountUpdated(res.account);
      setStep(4);
      setSelectedFile(null);
      setManualRef('');
      await loadAll();
      onNotify('Receipt uploaded and scanned on server.', 'ok');
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleExportCsv = async () => {
    try {
      const csv = await api.downloadStatementCsv();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'tetragon-etb-statement.csv';
      a.click();
      URL.revokeObjectURL(url);
      onNotify('Statement exported.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Export failed.', 'err');
    }
  };

  const handleStartTelegramLink = async () => {
    try {
      const res = await api.telegramStartLink();
      setTgLinkCode(res.linkCode);
      setTgInstruction(res.instruction);
      onNotify('Fresh Telegram link code generated.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not generate link code.', 'err');
    }
  };

  const handleRequestOtp = async () => {
    try {
      await api.telegramRequestOtp();
      onNotify('6-digit OTP sent to your linked Telegram.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not send OTP.', 'err');
    }
  };

  const handleSubmitWithdrawal = async (e: React.FormEvent) => {
    e.preventDefault();
    setWdBusy(true);
    try {
      const res = await api.requestWithdrawal({
        bankCode: wdBank,
        accountHolderName: wdHolder,
        accountNumber: wdNumber,
        amountEtb: Number(wdAmount),
        otpCode: wdOtp,
      });
      setWallet(res.wallet);
      setWdAmount('');
      setWdOtp('');
      await loadAll();
      onNotify('Withdrawal locked and queued for admin review.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Withdrawal failed.', 'err');
    } finally {
      setWdBusy(false);
    }
  };

  const activeBankMeta = selectedBank ? BANK_CATALOG[selectedBank] : null;
  const amountNum = Number(declaredAmount) || 0;
  const vipLimit = VIP_DAILY_WITHDRAWAL_LIMIT_ETB[wallet?.vipTier ?? 'BRONZE'];

  if (loading) {
    return (
      <div className="py-12 flex items-center justify-center gap-2 text-slate-400 text-sm">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading live wallet & receipts…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 bg-[#0B1220] p-1.5 rounded-xl border border-slate-800">
        {(
          [
            ['DEPOSIT', 'Deposit Receipt'],
            ['DEPOSITS', `My Deposits (${receipts.length})`],
            ['WALLET', 'ETB Wallet'],
            ['WITHDRAW', 'Withdraw'],
            ['COMPLIANCE', 'Geo & Tournaments'],
            ['TELEGRAM', 'Telegram'],
          ] as Array<[PayTab, string]>
        ).map(([id, label]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition ${
              tab === id ? 'bg-[#2DD4BF] text-[#0B1220]' : 'text-slate-300 hover:bg-slate-800/70'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* DEPOSIT WIZARD */}
      {tab === 'DEPOSIT' && (
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-5 space-y-5">
          {account.depositsFrozen && (
            <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 p-3 flex items-center gap-2 text-xs text-rose-200">
              <ShieldAlert className="w-4 h-4 shrink-0 text-rose-400" />
              Deposits are frozen after 3 flagged attempts. Contact an administrator to review and unfreeze your account.
            </div>
          )}

          {/* Step indicators */}
          <div className="flex items-center gap-2 text-[11px] font-medium text-slate-400">
            {[
              [1, 'Choose bank'],
              [2, 'Transfer'],
              [3, 'Upload receipt'],
              [4, 'Received'],
            ].map(([n, label]) => (
              <div
                key={n}
                className={`px-2.5 py-1 rounded-md border ${
                  step === n
                    ? 'border-[#2DD4BF] text-[#2DD4BF] bg-[#2DD4BF]/10'
                    : step > Number(n)
                    ? 'border-emerald-600/50 text-emerald-300 bg-emerald-500/10'
                    : 'border-slate-800 text-slate-500'
                }`}
              >
                {n}. {label}
              </div>
            ))}
          </div>

          {step === 1 && (
            <div className="space-y-3">
              <p className="text-sm text-slate-300">
                Select an enabled bank. Deposits are routed automatically to an active admin account with the lowest pending queue.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {banks.map((bank) => (
                  <button
                    key={bank.code}
                    disabled={!bank.enabled || account.depositsFrozen}
                    onClick={() => void handleSelectBank(bank.code)}
                    className={`flex items-center gap-3 p-3.5 rounded-xl border text-left transition ${
                      bank.enabled && !account.depositsFrozen
                        ? 'border-slate-700/80 bg-[#0B1220] hover:border-[#2DD4BF]/60'
                        : 'border-slate-800 bg-[#0B1220]/40 opacity-50 cursor-not-allowed'
                    }`}
                  >
                    <div
                      className="w-10 h-10 rounded-lg flex items-center justify-center font-bold text-xs text-white shrink-0"
                      style={{ backgroundColor: bank.badgeColor }}
                    >
                      {bank.initials}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate">{bank.name}</div>
                      <div className="text-[11px] text-slate-400">
                        {bank.enabled ? 'Available now' : 'No receiving account configured'}
                      </div>
                    </div>
                  </button>
                ))}
              </div>
              {banks.every((b) => !b.enabled) && (
                <p className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-3">
                  No bank accounts are configured yet.
                </p>
              )}
            </div>
          )}

          {step === 2 && activeBankMeta && assigned && (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Deposit Amount (ETB) — Min {config?.minDepositEtb ?? 10}, Max{' '}
                    {(config?.maxDepositEtb ?? 200000).toLocaleString()}
                  </label>
                  <input
                    type="number"
                    min={config?.minDepositEtb ?? 10}
                    max={config?.maxDepositEtb ?? 200000}
                    value={declaredAmount}
                    onChange={(e) => setDeclaredAmount(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-[#0B1220] border border-slate-700 text-lg font-mono text-white tabular-nums"
                  />
                </div>
                <div className="rounded-xl bg-[#0B1220] border border-slate-800 p-3 space-y-2 text-xs">
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Account Number</span>
                    <button
                      onClick={() => handleCopy(assigned.accountNumber, 'Account number')}
                      className="flex items-center gap-1 font-mono text-white hover:text-[#2DD4BF]"
                    >
                      {assigned.accountNumber} <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">Account Holder</span>
                    <span className="text-white font-semibold">{assigned.accountName}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-slate-400">Transfer Reference</span>
                    <button
                      onClick={() => handleCopy(assigned.referenceCode, 'Reference code')}
                      className="flex items-center gap-1 font-mono text-[#F59E0B] hover:text-amber-300"
                    >
                      {assigned.referenceCode} <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-[#0B1220] border border-slate-800 p-4 space-y-1.5">
                <p className="text-xs font-semibold text-white mb-2">
                  {activeBankMeta.name} transfer steps
                </p>
                {activeBankMeta
                  .instructions(amountNum, assigned.accountNumber, assigned.accountName, assigned.referenceCode)
                  .map((line, idx) => (
                    <p key={idx} className="text-xs text-slate-300">
                      {idx + 1}. {line}
                    </p>
                  ))}
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => setStep(1)}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-xs text-slate-300 hover:text-white"
                >
                  Change bank
                </button>
                <button
                  onClick={() => setStep(3)}
                  className="px-5 py-2 rounded-xl bg-[#2DD4BF] text-[#0B1220] font-semibold text-xs hover:bg-teal-300"
                >
                  I have transferred — Upload receipt
                </button>
              </div>
            </div>
          )}

          {step === 3 && activeBankMeta && assigned && (
            <form onSubmit={handleUploadSubmit} className="space-y-4">
              <div
                onClick={() => fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-700 hover:border-[#2DD4BF]/60 rounded-2xl p-6 text-center cursor-pointer bg-[#0B1220]/70 transition"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,application/pdf"
                  className="hidden"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                />
                <FileUp className="w-7 h-7 mx-auto text-[#2DD4BF] mb-2" />
                {selectedFile ? (
                  <div>
                    <p className="text-sm font-semibold text-white">{selectedFile.name}</p>
                    <p className="text-xs text-slate-400">
                      {(selectedFile.size / 1024).toFixed(1)} KB — ready for server magic-byte & OCR scan
                    </p>
                  </div>
                ) : (
                  <div>
                    <p className="text-sm font-semibold text-white">
                      Click to select receipt (JPG, PNG, or PDF — max {config?.maxReceiptSizeMb ?? 5} MB)
                    </p>
                    <p className="text-xs text-slate-400 mt-1">
                      Scanned on server via real pdf-parse / Tesseract OCR. File bytes are validated strictly.
                    </p>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-xs text-slate-400 mb-1">
                  Manual Transaction Reference (optional fallback — used only if OCR cannot read your receipt)
                </label>
                <input
                  type="text"
                  value={manualRef}
                  onChange={(e) => setManualRef(e.target.value)}
                  placeholder="e.g. FT26120ABCDE"
                  className="w-full px-3 py-2 rounded-xl bg-[#0B1220] border border-slate-700 text-sm font-mono text-white"
                />
              </div>

              {uploadError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
                  {uploadError}
                </div>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setStep(2)}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-xs text-slate-300"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={uploading || !selectedFile}
                  className="px-5 py-2.5 rounded-xl bg-[#2DD4BF] text-[#0B1220] font-semibold text-xs flex items-center gap-2 disabled:opacity-50"
                >
                  {uploading && <Loader2 className="w-4 h-4 animate-spin" />}
                  {uploading ? 'Scanning receipt with server OCR…' : 'Upload & Scan Receipt'}
                </button>
              </div>
            </form>
          )}

          {step === 4 && lastSubmitted && (
            <div className="space-y-4">
              <div className="flex items-center gap-2.5 text-emerald-300">
                <CheckCircle2 className="w-6 h-6" />
                <div>
                  <h3 className="text-base font-bold text-white">Receipt Received</h3>
                  <p className="text-xs text-slate-400">
                    Your wallet is not credited until an administrator verifies this transfer (usually under 5 minutes).
                  </p>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs bg-[#0B1220] p-4 rounded-xl border border-slate-800">
                <div>
                  <span className="text-slate-400 block">Reference Status</span>
                  <span className="font-mono text-white">
                    {lastSubmitted.extractedReference ?? 'Not detected'} (
                    {lastSubmitted.manualReferenceUsed
                      ? 'Manual review'
                      : lastSubmitted.ocrStatus === 'REF_FOUND'
                      ? 'Detected'
                      : lastSubmitted.ocrStatus}
                    )
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Amount Verification</span>
                  <span className="font-mono text-white">
                    Declared {lastSubmitted.declaredAmountEtb.toLocaleString()} ETB / Detected{' '}
                    {lastSubmitted.detectedAmountEtb !== null
                      ? `${lastSubmitted.detectedAmountEtb.toLocaleString()} ETB`
                      : 'unknown'}{' '}
                    ({lastSubmitted.amountStatus})
                  </span>
                </div>
                <div>
                  <span className="text-slate-400 block">Queue Status</span>
                  <span className="font-semibold text-[#F59E0B]">{lastSubmitted.status}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">SHA-256 Digest</span>
                  <span className="font-mono text-slate-300 truncate block">
                    {lastSubmitted.fileHashSha256.slice(0, 18)}…
                  </span>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setStep(1);
                    setLastSubmitted(null);
                  }}
                  className="px-4 py-2 rounded-xl bg-[#2DD4BF] text-[#0B1220] font-semibold text-xs"
                >
                  New Deposit
                </button>
                <button
                  onClick={() => setTab('DEPOSITS')}
                  className="px-4 py-2 rounded-xl border border-slate-700 text-xs text-slate-200"
                >
                  View My Deposits
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MY DEPOSITS */}
      {tab === 'DEPOSITS' && (
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-white">My Deposit Receipts</h3>
            <button onClick={() => setTab('DEPOSIT')} className="text-xs text-[#2DD4BF] hover:underline">
              + Upload new receipt
            </button>
          </div>
          {receipts.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center">No deposit receipts submitted yet.</p>
          ) : (
            <div className="space-y-2">
              {receipts.map((r) => (
                <div
                  key={r.id}
                  className="p-3.5 rounded-xl bg-[#0B1220] border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-white">
                        {r.declaredAmountEtb.toLocaleString()} ETB
                      </span>
                      <span className="text-slate-400">{r.bankCode}</span>
                      <span className="font-mono text-slate-300">
                        {r.extractedReference ?? r.referenceCode}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      {new Date(r.createdAt).toLocaleString()} · OCR: {r.ocrStatus} · Risk: {r.riskLevel}
                    </p>
                    {r.adminNote && <p className="text-[11px] text-amber-300 mt-1">Note: {r.adminNote}</p>}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`px-2 py-1 rounded text-[11px] font-semibold ${
                        r.status === 'APPROVED'
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : r.status === 'REJECTED'
                          ? 'bg-rose-500/15 text-rose-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {r.status}
                    </span>
                    {r.status === 'REJECTED' && (
                      <button
                        onClick={() => {
                          setStep(1);
                          setTab('DEPOSIT');
                        }}
                        className="text-[11px] text-[#2DD4BF] hover:underline"
                      >
                        Re-upload
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ETB WALLET */}
      {tab === 'WALLET' && wallet && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4">
              <p className="text-[11px] text-slate-400">Available ETB</p>
              <p className="text-2xl font-display font-bold text-[#2DD4BF] tabular-nums mt-1">
                {wallet.availableEtb.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
            </div>
            <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4">
              <p className="text-[11px] text-slate-400">Locked (Pending Withdrawals)</p>
              <p className="text-2xl font-display font-bold text-[#F59E0B] tabular-nums mt-1">
                {wallet.lockedEtb.toLocaleString(undefined, { minimumFractionDigits: 2 })}
              </p>
            </div>
            <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4">
              <p className="text-[11px] text-slate-400">VIP Tier & Daily Limit</p>
              <p className="text-lg font-display font-bold text-white mt-1">
                {wallet.vipTier} · {vipLimit.toLocaleString()} ETB/day
              </p>
            </div>
          </div>

          <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[#2DD4BF]" />
              <span className="text-slate-300">
                Ledger Reconciliation:{' '}
                <strong className={wallet.reconciliation.ok ? 'text-emerald-300' : 'text-rose-300'}>
                  {wallet.reconciliation.ok ? 'Balanced (0.00 drift)' : `Drift ${wallet.reconciliation.drift} ETB`}
                </strong>
              </span>
            </div>
            <button
              onClick={() => void handleExportCsv()}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-700 text-slate-200 hover:border-[#2DD4BF]"
            >
              <Download className="w-3.5 h-3.5" /> Export Statement CSV
            </button>
          </div>

          {/* Responsible Limits & KYC Submission */}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4 space-y-3">
              <h4 className="text-xs font-bold text-white">KYC Identity Verification</h4>
              <p className="text-[11px] text-slate-400">
                Current status: <span className="font-semibold text-white">{account.kycStatus}</span>
              </p>
              <div className="flex gap-2">
                <input
                  value={kycInput}
                  onChange={(e) => setKycInput(e.target.value)}
                  placeholder="Full legal name matching bank account"
                  className="flex-1 px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white"
                />
                <button
                  onClick={async () => {
                    try {
                      const res = await api.submitKyc(kycInput);
                      onAccountUpdated(res.account);
                      onNotify('KYC submitted for admin review.', 'ok');
                    } catch (err) {
                      onNotify(err instanceof Error ? err.message : 'KYC submit failed.', 'err');
                    }
                  }}
                  className="px-3 py-2 rounded-lg bg-[#2DD4BF] text-[#0B1220] text-xs font-semibold"
                >
                  Submit
                </button>
              </div>
            </div>

            <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4 space-y-3">
              <h4 className="text-xs font-bold text-white">Responsible Play Limits</h4>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={depLimit}
                  onChange={(e) => setDepLimit(e.target.value)}
                  placeholder="Daily deposit limit"
                  className="px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white"
                />
                <input
                  type="number"
                  value={lossLimit}
                  onChange={(e) => setLossLimit(e.target.value)}
                  placeholder="Daily loss limit"
                  className="px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white"
                />
              </div>
              <button
                onClick={async () => {
                  try {
                    const res = await api.updateLimits({
                      dailyDepositLimitEtb: Number(depLimit),
                      dailyLossLimitEtb: Number(lossLimit),
                    });
                    setWallet(res.wallet);
                    onAccountUpdated(res.account);
                    onNotify('Limits saved on server.', 'ok');
                  } catch (err) {
                    onNotify(err instanceof Error ? err.message : 'Failed to save limits.', 'err');
                  }
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-white hover:border-[#2DD4BF]"
              >
                Save Limits
              </button>
            </div>
          </div>

          <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-4 space-y-2">
            <h4 className="text-xs font-bold text-white">ETB Ledger History</h4>
            {wallet.ledger.length === 0 ? (
              <p className="text-xs text-slate-400">No ETB ledger movements yet.</p>
            ) : (
              <div className="max-h-60 overflow-y-auto space-y-1.5">
                {wallet.ledger.map((e) => (
                  <div
                    key={e.id}
                    className="flex justify-between text-xs p-2 rounded-lg bg-[#0B1220] border border-slate-800/80"
                  >
                    <div>
                      <span className="font-mono text-white">{e.reason}</span>
                      <span className="text-slate-500 ml-2">{e.bucket}</span>
                      {e.note && <span className="text-slate-400 ml-2">· {e.note}</span>}
                    </div>
                    <span
                      className={`font-mono tabular-nums ${
                        e.deltaEtb >= 0 ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {e.deltaEtb >= 0 ? '+' : ''}
                      {e.deltaEtb.toFixed(2)} ETB
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* WITHDRAW */}
      {tab === 'WITHDRAW' && (
        <div className="grid lg:grid-cols-2 gap-4">
          <form onSubmit={handleSubmitWithdrawal} className="bg-[#121B2E] border border-slate-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <ArrowUpRight className="w-4 h-4 text-[#2DD4BF]" /> Request Manual Withdrawal
            </h3>
            <p className="text-xs text-slate-400">
              Requires linked Telegram OTP, approved KYC matching holder name, wagering met, and ≥1 round played since last deposit.
            </p>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Bank</label>
              <select
                value={wdBank}
                onChange={(e) => setWdBank(e.target.value as BankCode)}
                className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white"
              >
                {Object.values(BANK_CATALOG).map((b) => (
                  <option key={b.code} value={b.code}>
                    {b.name}
                  </option>
                ))}
              </select>
            </div>
            <input
              required
              value={wdHolder}
              onChange={(e) => setWdHolder(e.target.value)}
              placeholder="Account holder name (must match KYC)"
              className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs text-white"
            />
            <input
              required
              value={wdNumber}
              onChange={(e) => setWdNumber(e.target.value)}
              placeholder="Bank account or wallet phone number"
              className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs font-mono text-white"
            />
            <input
              required
              type="number"
              min={10}
              value={wdAmount}
              onChange={(e) => setWdAmount(e.target.value)}
              placeholder="Amount (ETB)"
              className="w-full px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs font-mono text-white"
            />
            <div className="flex gap-2">
              <input
                required
                value={wdOtp}
                onChange={(e) => setWdOtp(e.target.value)}
                placeholder="6-digit Telegram OTP"
                className="flex-1 px-3 py-2 rounded-lg bg-[#0B1220] border border-slate-700 text-xs font-mono text-white"
              />
              <button
                type="button"
                onClick={() => void handleRequestOtp()}
                className="px-3 py-2 rounded-lg border border-[#2DD4BF]/50 text-[#2DD4BF] text-xs font-semibold hover:bg-[#2DD4BF]/10"
              >
                Send OTP
              </button>
            </div>
            <button
              type="submit"
              disabled={wdBusy}
              className="w-full py-2.5 rounded-xl bg-[#2DD4BF] text-[#0B1220] font-semibold text-xs disabled:opacity-50"
            >
              {wdBusy ? 'Submitting…' : 'Lock & Submit Withdrawal'}
            </button>
          </form>

          <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-5 space-y-2.5">
            <h3 className="text-sm font-bold text-white">My Withdrawals</h3>
            {withdrawals.length === 0 ? (
              <p className="text-xs text-slate-400">No withdrawal requests yet.</p>
            ) : (
              withdrawals.map((w) => (
                <div key={w.id} className="p-3 rounded-xl bg-[#0B1220] border border-slate-800 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="font-semibold text-white">
                      {w.amountEtb.toLocaleString()} ETB → {w.bankCode}
                    </span>
                    <span
                      className={`font-semibold ${
                        w.status === 'PAID'
                          ? 'text-emerald-300'
                          : w.status === 'REJECTED'
                          ? 'text-rose-300'
                          : 'text-amber-300'
                      }`}
                    >
                      {w.status}
                    </span>
                  </div>
                  <p className="text-slate-400 font-mono">{w.accountNumber} · {w.accountHolderName}</p>
                  {w.payoutTxnId && <p className="text-emerald-300 font-mono">Txn: {w.payoutTxnId}</p>}
                  {w.adminNote && <p className="text-amber-300">Note: {w.adminNote}</p>}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TELEGRAM */}
      {tab === 'TELEGRAM' && (
        <div className="bg-[#121B2E] border border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Send className="w-4 h-4 text-[#2DD4BF]" />
              <h3 className="text-sm font-bold text-white">Telegram Bot Verification & Alerts</h3>
            </div>
            <span className="text-xs text-slate-300">
              {account.telegramChatId ? `Linked (${account.telegramHandle})` : 'Not linked'}
            </span>
          </div>

          {!account.telegramChatId ? (
            <div className="p-4 rounded-xl bg-[#0B1220] border border-slate-800 space-y-3 text-xs">
              <p className="text-slate-300">
                Link your real Telegram account by sending the command below to your configured bot webhook (<span className="font-mono text-slate-200">/api/telegram/webhook</span>):
              </p>
              <div className="flex items-center gap-2">
                <code className="px-3 py-2 rounded-lg bg-[#121B2E] border border-slate-700 font-mono text-[#2DD4BF]">
                  /start {tgLinkCode}
                </code>
                <button
                  onClick={() => handleCopy(`/start ${tgLinkCode}`, 'Telegram command')}
                  className="px-3 py-2 rounded-lg border border-slate-700 text-slate-200"
                >
                  Copy
                </button>
                <button
                  onClick={() => void handleStartTelegramLink()}
                  className="px-3 py-2 rounded-lg border border-[#2DD4BF]/50 text-[#2DD4BF]"
                >
                  Rotate Code
                </button>
              </div>
              {tgInstruction && <p className="text-slate-400">{tgInstruction}</p>}
              {!integrations?.telegramBotConfigured && (
                <p className="text-amber-300">
                  TELEGRAM_BOT_TOKEN is not set in Secrets yet. Once added and pointed to /api/telegram/webhook, sending /start {tgLinkCode} links automatically.
                </p>
              )}
            </div>
          ) : (
            <button
              onClick={async () => {
                const res = await api.telegramUnlink();
                onAccountUpdated(res.account);
                onNotify('Telegram unlinked.', 'ok');
              }}
              className="px-3 py-1.5 rounded-lg border border-rose-500/40 text-xs text-rose-300"
            >
              Unlink Telegram
            </button>
          )}

          <div className="space-y-1.5">
            <h4 className="text-xs font-semibold text-white">Notification Log</h4>
            {tgNotifications.length === 0 ? (
              <p className="text-xs text-slate-400">No Telegram notifications logged yet.</p>
            ) : (
              tgNotifications.map((n) => (
                <div key={n.id} className="p-2.5 rounded-lg bg-[#0B1220] border border-slate-800 text-xs">
                  <div className="flex justify-between text-[11px] text-slate-400">
                    <span>{n.category}</span>
                    <span>{new Date(n.createdAt).toLocaleString()}</span>
                  </div>
                  <p className="text-slate-200 mt-0.5">{n.message}</p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'COMPLIANCE' && (
        <ComplianceAndHubPanel
          account={account}
          onAccountUpdated={onAccountUpdated}
          onNotify={onNotify}
        />
      )}
    </div>
  );
};
