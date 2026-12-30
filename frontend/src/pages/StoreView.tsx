import { useState } from 'react';
import { ArrowLeftRight, Bomb, Check, Coins, Crown, Hammer, Shield, Sparkles } from 'lucide-react';
import { COSMETICS_CATALOG } from '../domain/catalog';
import {
  COSMETIC_CATEGORY_TABS,
  getBannerBackground,
  getBoardThemeColors,
  getEquippedCosmetic,
  getFrameStyle,
} from '../domain/cosmetics';
import { reconcileWallet } from '../game/storage';
import {
  AppState,
  CosmeticItem,
  CosmeticType,
  DepositReceipt,
  ManualWithdrawal,
  POWERUP_CATALOG,
  PowerUpType,
  TelegramNotification,
} from '../game/types';

interface StoreViewProps {
  appState: AppState;
  availableEtb: number;
  playerName?: string;
  onBuyCosmetic: (item: CosmeticItem) => void;
  onEquipCosmetic: (item: CosmeticItem) => void;
  onBuyPowerUp: (type: PowerUpType) => void;
  onToggleDefaultLoadout: (type: PowerUpType) => void;
  onSubmitReceipt: (
    receipt: DepositReceipt,
    meta: { autoFlagged: boolean; strikesAdded: number; notifications: TelegramNotification[] }
  ) => void;
  onRequestTelegramOtp: () => string;
  onLinkTelegram: (handle: string) => void;
  onUnlinkTelegram: () => void;
  onSubmitWithdrawal: (withdrawal: ManualWithdrawal) => void;
  onUpdateEtbLimits: (patch: {
    dailyDepositLimitEtb?: number;
    dailyLossLimitEtb?: number;
    selfExcludedUntil?: string | null;
  }) => void;
}

const POWER_ICONS: Record<PowerUpType, typeof Hammer> = {
  HAMMER: Hammer,
  SHIELD: Shield,
  SWAP: ArrowLeftRight,
  BOMB: Bomb,
};

function CosmeticPreview({ item, initials }: { item: CosmeticItem; initials: string }) {
  if (item.type === 'LINE_SKIN') {
    return (
      <div className="h-12 rounded-lg bg-[#0B1220] border border-white/[0.06] flex items-center justify-center px-4">
        <svg viewBox="0 0 180 28" className="w-full h-7">
          <circle cx="16" cy="14" r="4" fill="#E6EDF7" />
          <circle cx="164" cy="14" r="4" fill="#E6EDF7" />
          {(item.style === 'glow' || item.style === 'champion') && (
            <line
              x1="16" y1="14" x2="164" y2="14"
              stroke={item.colorHex}
              strokeWidth="12"
              strokeLinecap="round"
              opacity="0.3"
            />
          )}
          <line
            x1="16" y1="14" x2="164" y2="14"
            stroke={item.colorHex}
            strokeWidth="7"
            strokeLinecap="round"
          />
          {item.style === 'double' && (
            <line x1="16" y1="14" x2="164" y2="14" stroke={item.secondaryHex ?? '#E0F2FE'} strokeWidth="2.2" strokeLinecap="round" />
          )}
          {item.style === 'stitched' && (
            <line x1="16" y1="14" x2="164" y2="14" stroke={item.secondaryHex ?? '#E0E7FF'} strokeWidth="2" strokeDasharray="5 5" strokeLinecap="round" />
          )}
          {item.style === 'champion' && (
            <line x1="16" y1="14" x2="164" y2="14" stroke={item.secondaryHex ?? '#FEF3C7'} strokeWidth="2.4" strokeLinecap="round" />
          )}
        </svg>
      </div>
    );
  }

  if (item.type === 'HOME_EFFECT') {
    return (
      <div className="h-16 rounded-lg bg-[#0B1220] border border-white/[0.06] flex items-center justify-center">
        <svg viewBox="0 0 64 64" className="w-14 h-14">
          <rect x="8" y="8" width="48" height="48" rx="7" fill={`${item.colorHex}40`} stroke={item.colorHex} strokeWidth="2.5" />
          {item.style === 'inlay' && (
            <rect x="13" y="13" width="38" height="38" rx="5" fill="none" stroke={item.secondaryHex ?? item.colorHex} strokeWidth="1.6" />
          )}
          {item.style === 'corners' && (
            <g stroke={item.secondaryHex ?? item.colorHex} strokeWidth="2.2" strokeLinecap="round" fill="none">
              <path d="M 12 22 V 12 H 22" />
              <path d="M 42 12 H 52 V 22" />
              <path d="M 12 42 V 52 H 22" />
              <path d="M 42 52 H 52 V 42" />
            </g>
          )}
          {item.style === 'diagonal' && (
            <g stroke={item.secondaryHex ?? item.colorHex} strokeWidth="1.4" opacity="0.55">
              <line x1="12" y1="28" x2="28" y2="12" />
              <line x1="12" y1="52" x2="52" y2="12" />
              <line x1="36" y1="52" x2="52" y2="36" />
            </g>
          )}
          {item.style === 'crown' && (
            <>
              <rect x="12" y="12" width="40" height="40" rx="5" fill="none" stroke={item.secondaryHex ?? '#FEF08A'} strokeWidth="1.8" />
              <path d="M 24 22 L 26 16 L 32 20 L 38 16 L 40 22 Z" fill="#FBBF24" />
            </>
          )}
          <text x="32" y="37" textAnchor="middle" fill="#FFFFFF" fontSize="14" fontWeight="700" fontFamily="monospace">
            {initials}
          </text>
        </svg>
      </div>
    );
  }

  if (item.type === 'BADGE_FRAME') {
    const style = getFrameStyle(item);
    return (
      <div className="h-14 rounded-lg bg-[#0B1220] border border-white/[0.06] flex items-center justify-center">
        <div
          className="w-10 h-10 rounded-full flex items-center justify-center font-mono font-bold text-xs text-white bg-[#121B2E] border-2"
          style={style}
        >
          {initials}
        </div>
      </div>
    );
  }

  if (item.type === 'TITLE') {
    return (
      <div className="h-12 rounded-lg bg-[#0B1220] border border-white/[0.06] flex items-center justify-center px-3">
        <span
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-bold border"
          style={{
            color: item.colorHex,
            borderColor: `${item.colorHex}66`,
            backgroundColor: `${item.colorHex}18`,
          }}
        >
          <Crown className="w-3.5 h-3.5" />
          {item.titleText ?? item.name}
        </span>
      </div>
    );
  }

  if (item.type === 'BOARD_THEME') {
    const t = getBoardThemeColors(item);
    return (
      <div
        className="h-14 rounded-lg border-2 flex items-center justify-center gap-4 px-4"
        style={{ backgroundColor: t.bg, borderColor: t.accent }}
      >
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: t.dotFill }} />
        ))}
      </div>
    );
  }

  if (item.type === 'VICTORY_BANNER') {
    return (
      <div
        className="h-12 rounded-lg border flex items-center justify-between px-3.5"
        style={{
          background: getBannerBackground(item) ?? item.colorHex,
          borderColor: `${item.colorHex}88`,
        }}
      >
        <span className="text-xs font-bold text-white">{initials} · Champion Brand</span>
        <Sparkles className="w-3.5 h-3.5 text-amber-300" />
      </div>
    );
  }

  if (item.emotes) {
    return (
      <div className="flex flex-wrap gap-1.5 pt-1">
        {item.emotes.map((e) => (
          <span
            key={e}
            className="px-2 py-1 rounded-md bg-[#0B1220] border border-white/[0.08] text-[11px] font-medium text-slate-200"
          >
            {e}
          </span>
        ))}
      </div>
    );
  }

  return null;
}

export function StoreView({
  appState,
  availableEtb,
  playerName,
  onBuyCosmetic,
  onEquipCosmetic,
  onBuyPowerUp,
  onToggleDefaultLoadout,
  onSubmitReceipt,
  onRequestTelegramOtp,
  onLinkTelegram,
  onUnlinkTelegram,
  onSubmitWithdrawal,
  onUpdateEtbLimits,
}: StoreViewProps) {
  const [section, setSection] = useState<'cosmetics' | 'powerups' | 'ledger'>('cosmetics');
  void onSubmitReceipt; void onRequestTelegramOtp; void onLinkTelegram; void onUnlinkTelegram; void onSubmitWithdrawal; void onUpdateEtbLimits;
  const [cat, setCat] = useState<CosmeticType>('LINE_SKIN');
  const recon = reconcileWallet(appState);

  const visibleItems = COSMETICS_CATALOG.filter((c) => c.type === cat);
  const displayName = playerName || appState.account.displayName || 'Player';
  const initials = displayName.slice(0, 2).toUpperCase();

  const equippedFrame = getEquippedCosmetic(appState.equippedCosmetics, 'BADGE_FRAME');
  const equippedTitle = getEquippedCosmetic(appState.equippedCosmetics, 'TITLE');
  const equippedBanner = getEquippedCosmetic(appState.equippedCosmetics, 'VICTORY_BANNER');
  const equippedLine = getEquippedCosmetic(appState.equippedCosmetics, 'LINE_SKIN');
  const equippedHome = getEquippedCosmetic(appState.equippedCosmetics, 'HOME_EFFECT');
  const equippedTheme = getEquippedCosmetic(appState.equippedCosmetics, 'BOARD_THEME');
  const equippedEmote = getEquippedCosmetic(appState.equippedCosmetics, 'EMOTE_PACK');

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.08] pb-5">
        <div>
          <h1 className="text-3xl font-bold text-white tracking-tight">Line Coins Store</h1>
          <p className="text-sm text-slate-400 mt-1">
            Personalize your board, emotes, title, and brand card shown to every opponent. Earned with Line Coins — never real money.
          </p>
        </div>
        <div className="flex items-center gap-5 text-sm font-mono tabular-nums">
          <div>
            <div className="text-[11px] text-slate-400">Available ETB</div>
            <div className="text-lg font-bold text-teal-300">
              {availableEtb.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
          </div>
          <div className="flex items-center gap-1.5 text-lg font-bold text-amber-300">
            <Coins className="w-5 h-5" />
            {appState.walletBalance}
          </div>
        </div>
      </div>

      {/* Live Brand Reflection Card (how other players see you) */}
      <div
        className="rounded-xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
        style={{
          background: getBannerBackground(equippedBanner) ?? '#121B2E',
          borderColor: `${equippedFrame?.colorHex ?? '#334155'}88`,
        }}
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className="w-12 h-12 rounded-full bg-[#0B1220] border-2 flex items-center justify-center font-mono font-bold text-sm text-white shrink-0"
            style={getFrameStyle(equippedFrame)}
          >
            {initials}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-bold text-white truncate">{displayName}</span>
              {equippedTitle && (
                <span
                  className="text-[11px] font-bold px-2 py-0.5 rounded border"
                  style={{
                    color: equippedTitle.colorHex,
                    borderColor: `${equippedTitle.colorHex}55`,
                    backgroundColor: `${equippedTitle.colorHex}18`,
                  }}
                >
                  {equippedTitle.titleText ?? equippedTitle.name}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              Live Brand Preview · Line: <span className="text-white">{equippedLine?.name ?? 'Default'}</span> · Home:{' '}
              <span className="text-white">{equippedHome?.name ?? 'Clean Fill'}</span> · Board:{' '}
              <span className="text-white">{equippedTheme?.name ?? 'Blueprint'}</span> · Emotes:{' '}
              <span className="text-white">{equippedEmote?.name ?? 'Sportsman'}</span>
            </p>
          </div>
        </div>
        <div className="text-[11px] font-mono text-amber-300 shrink-0">
          {appState.ownedCosmetics.length}/{COSMETICS_CATALOG.length} unlocked
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-1 p-1 bg-[#121B2E] border border-white/[0.08] rounded-lg w-fit max-w-full overflow-x-auto">
        {[
          { id: 'cosmetics' as const, label: `Cosmetics & Brand (${COSMETICS_CATALOG.length})` },
          { id: 'powerups' as const, label: 'Power-Ups' },
          { id: 'ledger' as const, label: 'Coins Ledger' },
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

      {/* Cosmetics Section */}
      {section === 'cosmetics' && (
        <div className="flex flex-col gap-5">
          {!appState.flags.FEATURE_COSMETICS && (
            <div className="rounded-lg px-4 py-3 text-xs bg-amber-500/10 border border-amber-500/30 text-amber-200">
              FEATURE_COSMETICS is disabled in Feature Flags (Admin → Roadmap & Tests).
            </div>
          )}

          <div className="flex items-center gap-2 flex-wrap">
            {COSMETIC_CATEGORY_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setCat(t.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                  cat === t.id
                    ? 'bg-teal-400/15 border-teal-400/40 text-teal-300'
                    : 'bg-[#121B2E] border-white/[0.08] text-slate-300 hover:border-white/20'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleItems.map((item) => {
              const owned = appState.ownedCosmetics.includes(item.id);
              const equipped = appState.equippedCosmetics[item.type] === item.id;
              const canAfford = appState.walletBalance >= item.priceCoins;
              return (
                <div
                  key={item.id}
                  className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex flex-col gap-3">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400 font-medium">
                        {item.rarity}
                        {item.achievementTag ? ` · ${item.achievementTag}` : ''}
                      </span>
                      <span className="font-mono tabular-nums text-amber-300">
                        {item.priceCoins === 0 ? 'Starter' : `${item.priceCoins.toLocaleString()} coins`}
                      </span>
                    </div>

                    <CosmeticPreview item={item} initials={initials} />

                    <div className="min-w-0">
                      <div className="text-base font-semibold text-white truncate">{item.name}</div>
                      <div className="text-xs text-slate-400 mt-0.5">{item.description}</div>
                    </div>
                  </div>

                  {owned ? (
                    <button
                      type="button"
                      disabled={equipped || !appState.flags.FEATURE_COSMETICS}
                      onClick={() => onEquipCosmetic(item)}
                      className={`inline-flex items-center justify-center gap-1.5 w-full py-2 px-4 rounded-lg text-xs font-semibold transition-colors cursor-pointer disabled:cursor-default ${
                        equipped
                          ? 'bg-teal-400/15 border border-teal-400/35 text-teal-300'
                          : 'bg-[#1D2A44] hover:bg-[#253555] text-white'
                      }`}
                    >
                      {equipped && <Check className="w-3.5 h-3.5" />}
                      {equipped ? 'Equipped' : 'Equip'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!canAfford || !appState.flags.FEATURE_COSMETICS}
                      onClick={() => onBuyCosmetic(item)}
                      className="w-full py-2 px-4 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-white/[0.06] disabled:text-slate-500 text-[#0B1220] text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                      {canAfford ? `Buy & Equip · ${item.priceCoins.toLocaleString()} coins` : 'Insufficient Line Coins'}
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Power-Ups Section */}
      {section === 'powerups' && (
        <div className="flex flex-col gap-5">
          {!appState.flags.FEATURE_POWERUPS && (
            <div className="rounded-lg px-4 py-3 text-xs bg-amber-500/10 border border-amber-500/30 text-amber-200">
              FEATURE_POWERUPS is disabled in Feature Flags.
            </div>
          )}

          {/* Fair-play separation rule */}
          <div className="rounded-xl px-4 py-3 bg-[#121B2E] border border-amber-400/35 text-xs text-amber-100 leading-relaxed">
            <span className="font-bold text-amber-300">Free-Play Only Rule:</span> Every match includes its own built-in power-ups. Purchased power-ups stored in your bag can be used <span className="font-semibold text-white">only in Free-Play matches</span> (offline &amp; free online rooms) after you use the match&apos;s own copy. In <span className="font-semibold text-white">Real-Money ETB matches</span>, purchased power-ups are disabled — players can use only the match&apos;s built-in power-ups for strict fairness.
          </div>

          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Select up to 2 power-ups for your default gauntlet loadout.</span>
            <span className="font-mono text-white tabular-nums">
              {appState.defaultLoadout.length}/2 equipped
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {(['HAMMER', 'SHIELD', 'SWAP', 'BOMB'] as PowerUpType[]).map((type) => {
              const Icon = POWER_ICONS[type];
              const meta = POWERUP_CATALOG[type];
              const owned = appState.inventory[type] ?? 0;
              const inLoadout = appState.defaultLoadout.includes(type);
              const canBuy = appState.walletBalance >= meta.priceCoins && appState.flags.FEATURE_POWERUPS;
              return (
                <div key={type} className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-5 flex flex-col justify-between gap-4">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between">
                      <div className="inline-flex items-center gap-2 text-base font-semibold text-white">
                        <Icon className="w-4 h-4 text-amber-400" />
                        {meta.label}
                      </div>
                      <span className="text-sm font-mono font-bold tabular-nums text-teal-300">
                        Bag: ×{owned}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400 leading-relaxed">{meta.rule}</p>
                  </div>

                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={!canBuy}
                      onClick={() => onBuyPowerUp(type)}
                      className="flex-1 py-2 px-3 rounded-lg bg-amber-500 hover:bg-amber-400 disabled:bg-white/[0.06] disabled:text-slate-500 text-[#0B1220] text-xs font-semibold transition-colors cursor-pointer disabled:cursor-not-allowed"
                    >
                      Buy +1 ({meta.priceCoins.toLocaleString()} coins)
                    </button>
                    <button
                      type="button"
                      disabled={!inLoadout && owned <= 0}
                      onClick={() => onToggleDefaultLoadout(type)}
                      className={`flex-1 py-2 px-3 rounded-lg text-xs font-semibold border transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        inLoadout
                          ? 'bg-teal-400/15 border-teal-400/40 text-teal-300'
                          : 'bg-[#0B1220] border-white/[0.1] text-slate-200 hover:border-white/25'
                      }`}
                    >
                      {inLoadout ? 'In Loadout' : 'Equip Loadout'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Double-Entry Wallet Ledger Section */}
      {section === 'ledger' && (
        <div className="flex flex-col gap-4">
          <div className="bg-[#121B2E] border border-white/[0.08] rounded-xl p-5 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <div className="text-xs text-slate-400">Wallet Balance</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-white mt-0.5">{recon.walletBalance}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Sum(LedgerEntry.delta)</div>
              <div className="text-2xl font-bold font-mono tabular-nums text-teal-300 mt-0.5">{recon.ledgerSum}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Reconciliation Status</div>
              <div className={`text-lg font-semibold mt-1 ${recon.ok ? 'text-teal-300' : 'text-rose-400'}`}>
                {recon.ok ? 'Balanced (0 drift)' : `Drift detected: ${recon.drift}`}
              </div>
            </div>
          </div>

          <div className="bg-[#121B2E] border border-white/[0.08] rounded-xl overflow-hidden">
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto thin-scroll">
              <table className="w-full text-left text-xs">
                <thead className="bg-[#0E1626] text-slate-400 border-b border-white/[0.06] sticky top-0">
                  <tr>
                    <th className="px-5 py-3 font-medium">Reason</th>
                    <th className="px-5 py-3 font-medium">Delta</th>
                    <th className="px-5 py-3 font-medium">Balance After</th>
                    <th className="px-5 py-3 font-medium">Reference</th>
                    <th className="px-5 py-3 font-medium">Timestamp</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {appState.ledger.map((e) => (
                    <tr key={e.id}>
                      <td className="px-5 py-2.5 font-mono text-slate-200">{e.reason}</td>
                      <td className={`px-5 py-2.5 font-mono tabular-nums font-semibold ${e.delta >= 0 ? 'text-teal-300' : 'text-rose-400'}`}>
                        {e.delta >= 0 ? `+${e.delta}` : e.delta}
                      </td>
                      <td className="px-5 py-2.5 font-mono tabular-nums text-white">{e.balanceAfter}</td>
                      <td className="px-5 py-2.5 font-mono text-slate-400">{e.refId ?? '—'}</td>
                      <td className="px-5 py-2.5 font-mono tabular-nums text-slate-400">
                        {new Date(e.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
