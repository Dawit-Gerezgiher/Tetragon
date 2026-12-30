import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowLeftRight,
  Bomb,
  Bot,
  Check,
  Clock,
  Database,
  Eye,
  EyeOff,
  Flame,
  Hammer,
  History,
  Maximize2,
  MessageSquare,
  Minimize2,
  Play,
  RotateCcw,
  ScrollText,
  Shield,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  WifiOff,
  X,
} from 'lucide-react';
import { GameBoard } from '../components/GameBoard';
import { ProtocolLogView } from './ProtocolLogView';
import { analyzePosition, replayMatchRecord } from '../game/engine';
import { DAILY_GAUNTLET, WEEKLY_GAUNTLET } from '../game/gauntlets';
import { getBannerBackground, getEquippedCosmetic, getFrameStyle, getPlayerEmotes } from '../domain/cosmetics';
import { getRankTier } from '../game/glicko2';
import {
  ALL_PLAYER_IDS,
  ALL_POWERUPS,
  PLAYER_PALETTE,
  POWERUP_CATALOG,
  type AiDifficulty,
  type AppState,
  type GameMode,
  type GameRoomState,
  type GauntletStage,
  type GridSize,
  type MatchRewardSummary,
  type PlayerId,
  type PowerUpMode,
  type PowerUpType,
  type ProtocolLogEntry,
} from '../game/types';

export interface LocalPendingConfig {
  gridSize: GridSize;
  mode: GameMode;
  aiDifficulty: AiDifficulty;
  playerCount: 2 | 3 | 4;
  playerNames: Record<PlayerId, string>;
  powerUpMode: PowerUpMode;
  turnDurationSec: number;
  loadout: PowerUpType[];
}

interface MatchArenaProps {
  state: GameRoomState;
  appState: AppState;
  logs: ProtocolLogEntry[];
  activePowerUp: PowerUpType | null;
  swapOwnHomeId: string | null;
  pendingEdgeId: string | null;
  rejectedEdgeId: string | null;
  statusBanner: { kind: 'info' | 'error' | 'warn'; text: string } | null;
  showChainHints: boolean;
  soundEnabled: boolean;
  aiThinking: boolean;
  simulatedLatencyMs: number;
  lastEmote: string | null;
  emoteCooldown: number;
  pendingConfig: LocalPendingConfig;
  rewardSummary: MatchRewardSummary | null;
  onConfigChange: (patch: Partial<LocalPendingConfig>) => void;
  onStartNewMatch: (opts?: { modeOverride?: GameMode }) => void;
  onLaunchGauntlet: (stage: GauntletStage) => void;
  onEdgeClick: (edgeId: string) => void;
  onHomeClick: (homeId: string) => void;
  onSelectPowerUp: (p: PowerUpType) => void;
  onCancelPowerUp: () => void;
  onToggleChainHints: () => void;
  onToggleSound: () => void;
  onLatencyChange: (ms: number) => void;
  onSendEmote: (text: string) => void;
  onToggleDisconnect: () => void;
  onSimulateCrashRecovery: () => void;
  onDismissReward: () => void;
  onSwitchToOnline?: () => void;
  onClearLogs?: () => void;
}

const POWER_ICON: Record<PowerUpType, typeof Hammer> = {
  HAMMER: Hammer,
  BOMB: Bomb,
  SHIELD: Shield,
  SWAP: ArrowLeftRight,
};

const GRID_PRESETS: GridSize[] = [3, 4, 6, 8, 12, 16, 20];
const TIMER_OPTIONS = [15, 30, 45, 60];
const AI_TIERS: Array<{ id: AiDifficulty; label: string; desc: string }> = [
  { id: 'ROOKIE', label: 'Rookie', desc: 'Casual warm-up' },
  { id: 'PRO', label: 'Pro', desc: 'Chain-aware AI' },
  { id: 'MASTER', label: 'Master', desc: 'Parity & endgame' },
];

export function MatchArena({
  state,
  appState,
  logs,
  activePowerUp,
  swapOwnHomeId,
  pendingEdgeId,
  rejectedEdgeId,
  statusBanner,
  showChainHints,
  soundEnabled,
  aiThinking,
  simulatedLatencyMs,
  lastEmote,
  emoteCooldown,
  pendingConfig,
  rewardSummary,
  onConfigChange,
  onStartNewMatch,
  onLaunchGauntlet,
  onEdgeClick,
  onHomeClick,
  onSelectPowerUp,
  onCancelPowerUp,
  onToggleChainHints,
  onToggleSound,
  onLatencyChange,
  onSendEmote,
  onToggleDisconnect,
  onSimulateCrashRecovery,
  onDismissReward,
  onSwitchToOnline,
  onClearLogs,
}: MatchArenaProps) {
  const [subTab, setSubTab] = useState<'lobby' | 'live' | 'protocol' | 'gauntlets' | 'replays'>('lobby');
  const [focusBoard, setFocusBoard] = useState(false);
  const [replayStatus, setReplayStatus] = useState<Record<string, string>>({});

  const analysis = useMemo(() => analyzePosition(state), [state]);
  const activeSeat = state.activePlayer;
  const activePalette = PLAYER_PALETTE[activeSeat];
  const activeName =
    state.mode === 'AI' && activeSeat === 'P2'
      ? `AI (${state.aiDifficulty})`
      : state.playerNames?.[activeSeat] || activePalette.label;

  const lineSkin = getEquippedCosmetic(appState.equippedCosmetics, 'LINE_SKIN');
  const homeFx = getEquippedCosmetic(appState.equippedCosmetics, 'HOME_EFFECT');
  const badgeFrame = getEquippedCosmetic(appState.equippedCosmetics, 'BADGE_FRAME');
  const playerTitle = getEquippedCosmetic(appState.equippedCosmetics, 'TITLE');
  const boardTheme = getEquippedCosmetic(appState.equippedCosmetics, 'BOARD_THEME');
  const victoryBanner = getEquippedCosmetic(appState.equippedCosmetics, 'VICTORY_BANNER');
  const emotes = getPlayerEmotes(appState.equippedCosmetics);

  const activeSeatColor = activeSeat === 'P1' && lineSkin?.colorHex ? lineSkin.colorHex : activePalette.hex;
  const activeLoadout = appState.flags.FEATURE_POWERUPS ? state.loadouts[activeSeat] ?? [] : [];
  const isHumanTurn = state.mode === 'LOCAL' || activeSeat === 'P1';
  const boardLocked =
    state.phase === 'ENDED' ||
    (state.mode === 'AI' && activeSeat === 'P2') ||
    aiThinking ||
    !state.presence.P1.connected;

  const rank = getRankTier(appState.rating);
  const timerPct =
    state.turnDuration > 0 ? Math.max(0, Math.min(1, state.turnTimer / state.turnDuration)) : 0;

  const powerButtonsToShow: PowerUpType[] =
    state.powerUpMode === 'NONE' ? [] : ALL_POWERUPS;

  const powerShortEffect: Record<PowerUpType, string> = {
    HAMMER: 'Extra line',
    BOMB: 'Remove line',
    SHIELD: 'Lock 3 turns',
    SWAP: 'Upgrade home',
  };

  const standings = useMemo(() => {
    return [...state.playerOrder]
      .map((seat) => ({
        seat,
        name:
          state.mode === 'AI' && seat === 'P2'
            ? `AI (${state.aiDifficulty})`
            : state.playerNames?.[seat] || PLAYER_PALETTE[seat].label,
        ...state.scores[seat],
      }))
      .sort((a, b) => b.totalPoints - a.totalPoints || b.homes - a.homes);
  }, [state]);

  const turnActionHint = (() => {
    if (state.phase === 'ENDED') {
      const winner = standings[0];
      return `Match finished — ${winner?.name ?? 'Winner'} leads with ${winner?.totalPoints ?? 0} pts.`;
    }
    if (state.phase === 'SUDDEN_DEATH') {
      return 'Sudden Death! Claim any single-line home first to win.';
    }
    if (aiThinking || (state.mode === 'AI' && activeSeat === 'P2')) {
      return `AI (${state.aiDifficulty}) is evaluating the board…`;
    }
    if (activePowerUp === 'HAMMER') return 'Hammer armed — tap any open line (no extra turn).';
    if (activePowerUp === 'BOMB') return 'Bomb armed — tap a highlighted line to reopen a chain.';
    if (activePowerUp === 'SHIELD') return 'Shield armed — tap an unclaimed 2×, 3×, or 5× home.';
    if (activePowerUp === 'SWAP') {
      return swapOwnHomeId
        ? 'Swap step 2/2 — tap an opponent home with higher value.'
        : 'Swap step 1/2 — tap one of your claimed homes.';
    }
    if (state.mode === 'LOCAL') {
      return `Pass device to ${activeName} — tap an open line or arm a power-up.`;
    }
    return 'Tap an open line to claim territory or arm a power-up below.';
  })();

  const handleLaunchLocal = () => {
    onStartNewMatch();
    setSubTab('live');
  };

  return (
    <div
      className={
        subTab === 'live'
          ? 'w-full max-w-[1680px] mx-auto px-2 sm:px-3 py-1 flex flex-col gap-1.5 lg:h-[calc(100dvh-96px)] lg:overflow-hidden'
          : 'max-w-[1280px] mx-auto px-4 sm:px-6 py-5 flex flex-col gap-5'
      }
    >
      {/* Sub-navigation bar (hidden on live board to maximize play area; Setup/Log live in top bar) */}
      {subTab !== 'live' && (
        <div className="shrink-0 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#121B2E] border border-white/[0.08] rounded-lg w-fit overflow-x-auto">
            {[
              { id: 'lobby' as const, label: 'Match Setup' },
              { id: 'live' as const, label: 'Active Board' },
              { id: 'protocol' as const, label: `Protocol Log (${logs.length})` },
              { id: 'gauntlets' as const, label: 'Gauntlets' },
              { id: 'replays' as const, label: `Replays (${appState.matchHistory.length})` },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  subTab === t.id ? 'bg-[#1D2A44] text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="hidden sm:flex items-center gap-3 text-xs text-slate-400 font-mono tabular-nums">
            <span>
              {rank} {appState.rating} · {appState.walletBalance} coins · Streak {appState.winStreak}
            </span>
          </div>
        </div>
      )}

      {/* CUSTOMIZED OFFLINE / AI LOBBY & MATCH SETUP */}
      {subTab === 'lobby' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <section className="lg:col-span-8 bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 sm:p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-xl font-bold text-white">Create Offline or Practice Match</h2>
                <p className="text-xs text-slate-400 mt-1">
                  Configure 2–4 local players or challenge the AI. Every player starts with Hammer, Bomb, Shield, and Swap by default.
                </p>
              </div>
              {onSwitchToOnline && (
                <button
                  type="button"
                  onClick={onSwitchToOnline}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-teal-400/40 text-teal-300 text-xs font-semibold hover:bg-teal-400/10 whitespace-nowrap cursor-pointer"
                >
                  <Users className="w-3.5 h-3.5" /> Invite Online Friends
                </button>
              )}
            </div>

            {/* Mode Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onConfigChange({ mode: 'LOCAL' })}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                  pendingConfig.mode === 'LOCAL'
                    ? 'bg-teal-400/10 border-teal-400/60'
                    : 'bg-[#0B1220] border-white/[0.08] hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
                    <Users className="w-4 h-4 text-teal-300" /> Offline Multiplayer
                  </span>
                  {pendingConfig.mode === 'LOCAL' && <Check className="w-4 h-4 text-teal-300" />}
                </div>
                <p className="text-xs text-slate-400 mt-1.5">
                  Pass &amp; Play on one device for 2, 3, or 4 players with custom names and full power-ups.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onConfigChange({ mode: 'AI' })}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                  pendingConfig.mode === 'AI'
                    ? 'bg-teal-400/10 border-teal-400/60'
                    : 'bg-[#0B1220] border-white/[0.08] hover:border-white/20'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-2 text-sm font-bold text-white">
                    <Bot className="w-4 h-4 text-amber-300" /> Practice vs AI
                  </span>
                  {pendingConfig.mode === 'AI' && <Check className="w-4 h-4 text-teal-300" />}
                </div>
                <p className="text-xs text-slate-400 mt-1.5">
                  Play ranked 1v1 against Rookie, Pro, or Master AI to earn Line Coins, rating, and streaks.
                </p>
              </button>
            </div>

            {/* Player Count & Custom Names (Offline Multiplayer) */}
            {pendingConfig.mode === 'LOCAL' ? (
              <div className="bg-[#0B1220] border border-white/[0.07] rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">Players Seated</span>
                  <div className="flex items-center gap-1 bg-[#121B2E] p-1 rounded-lg border border-white/[0.07]">
                    {([2, 3, 4] as const).map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() => onConfigChange({ playerCount: cnt })}
                        className={`px-3 py-1 text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer ${
                          pendingConfig.playerCount === cnt
                            ? 'bg-teal-400 text-[#0B1220]'
                            : 'text-slate-300 hover:text-white'
                        }`}
                      >
                        {cnt} Players
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {ALL_PLAYER_IDS.slice(0, pendingConfig.playerCount).map((seat) => {
                    const pal = PLAYER_PALETTE[seat];
                    return (
                      <label key={seat} className="flex items-center gap-2.5 bg-[#121B2E] border border-white/[0.08] rounded-lg px-3 py-2">
                        <span
                          className="w-7 h-7 rounded-md flex items-center justify-center text-xs font-mono font-bold text-[#0B1220] shrink-0"
                          style={{ backgroundColor: pal.hex }}
                        >
                          {pal.badge}
                        </span>
                        <input
                          type="text"
                          value={pendingConfig.playerNames[seat] ?? pal.label}
                          maxLength={18}
                          onChange={(e) =>
                            onConfigChange({
                              playerNames: {
                                ...pendingConfig.playerNames,
                                [seat]: e.target.value,
                              },
                            })
                          }
                          placeholder={pal.label}
                          className="w-full bg-transparent text-xs font-semibold text-white outline-none placeholder:text-slate-500"
                        />
                        <span className="text-[11px] font-mono text-slate-500 shrink-0">{seat}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="bg-[#0B1220] border border-white/[0.07] rounded-xl p-4 space-y-3">
                <span className="text-xs font-semibold text-white">AI Difficulty Tier</span>
                <div className="grid grid-cols-3 gap-2">
                  {AI_TIERS.map((tier) => (
                    <button
                      key={tier.id}
                      type="button"
                      onClick={() => onConfigChange({ aiDifficulty: tier.id })}
                      className={`p-3 rounded-lg border text-left cursor-pointer ${
                        pendingConfig.aiDifficulty === tier.id
                          ? 'bg-[#1D2A44] border-teal-400/50 text-white'
                          : 'bg-[#121B2E] border-white/[0.07] text-slate-300'
                      }`}
                    >
                      <div className="text-xs font-bold">{tier.label}</div>
                      <div className="text-[11px] text-slate-400 mt-0.5">{tier.desc}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Board Size 3x3 - 20x20 */}
            <div className="bg-[#0B1220] border border-white/[0.07] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-white">Board Grid Size (3×3 – 20×20)</span>
                <span className="font-mono font-semibold text-teal-300 tabular-nums">
                  {pendingConfig.gridSize}×{pendingConfig.gridSize} · {pendingConfig.gridSize * pendingConfig.gridSize} homes ·{' '}
                  {2 * pendingConfig.gridSize * (pendingConfig.gridSize + 1)} lines
                </span>
              </div>
              <input
                type="range"
                min={3}
                max={20}
                step={1}
                value={pendingConfig.gridSize}
                onChange={(e) => onConfigChange({ gridSize: Number(e.target.value) as GridSize })}
                className="w-full accent-teal-400 cursor-pointer"
                aria-label="Grid size from 3 to 20"
              />
              <div className="grid grid-cols-7 gap-1.5">
                {GRID_PRESETS.map((gs) => (
                  <button
                    key={gs}
                    type="button"
                    onClick={() => onConfigChange({ gridSize: gs })}
                    className={`py-1.5 text-xs font-mono font-semibold rounded-md cursor-pointer transition-colors ${
                      pendingConfig.gridSize === gs
                        ? 'bg-teal-400 text-[#0B1220]'
                        : 'bg-[#121B2E] text-slate-300 hover:text-white border border-white/[0.06]'
                    }`}
                  >
                    {gs}×{gs}
                  </button>
                ))}
              </div>
            </div>

            {/* Power-Up Kit & Turn Timer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="bg-[#0B1220] border border-white/[0.07] rounded-xl p-4 space-y-2.5">
                <span className="text-xs font-semibold text-white">Power-Up Kit</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'ALL_4' as PowerUpMode, label: 'All 4' },
                    { id: 'CLASSIC_2' as PowerUpMode, label: 'Classic 2' },
                    { id: 'NONE' as PowerUpMode, label: 'None' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onConfigChange({ powerUpMode: opt.id })}
                      className={`py-2 text-xs font-semibold rounded-md border whitespace-nowrap cursor-pointer ${
                        pendingConfig.powerUpMode === opt.id
                          ? 'bg-amber-400/20 border-amber-400/60 text-amber-200'
                          : 'bg-[#121B2E] border-white/[0.07] text-slate-300'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400">
                  {pendingConfig.powerUpMode === 'ALL_4' && 'Every player receives Hammer, Bomb, Shield, and Swap.'}
                  {pendingConfig.powerUpMode === 'CLASSIC_2' && 'Each player brings 2 power-ups (Hammer & Shield).'}
                  {pendingConfig.powerUpMode === 'NONE' && 'Pure Dots & Boxes — no power-ups.'}
                </p>
              </div>

              <div className="bg-[#0B1220] border border-white/[0.07] rounded-xl p-4 space-y-2.5">
                <span className="text-xs font-semibold text-white">Turn Timer</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {TIMER_OPTIONS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => onConfigChange({ turnDurationSec: sec })}
                      className={`py-2 text-xs font-mono font-semibold rounded-md border whitespace-nowrap cursor-pointer ${
                        pendingConfig.turnDurationSec === sec
                          ? 'bg-teal-400/20 border-teal-400/60 text-teal-200'
                          : 'bg-[#121B2E] border-white/[0.07] text-slate-300'
                      }`}
                    >
                      {sec}s
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400">
                  Timeout auto-plays a legal line so games never stall.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleLaunchLocal}
                className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 py-3 px-6 rounded-xl bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-sm font-bold cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                {pendingConfig.mode === 'LOCAL'
                  ? `Start ${pendingConfig.playerCount}-Player Match`
                  : `Start Match vs ${pendingConfig.aiDifficulty} AI`}
              </button>
              <button
                type="button"
                onClick={() => setSubTab('live')}
                className="py-3 px-5 rounded-xl border border-white/[0.12] hover:border-white/30 text-xs font-semibold text-slate-200 whitespace-nowrap cursor-pointer"
              >
                Resume Current Board
              </button>
            </div>
          </section>

          {/* Right Summary Card: Power-Up Reference */}
          <aside className="lg:col-span-4 bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-4">
            <h3 className="font-display text-base font-bold text-white">Power-Up Arsenal</h3>
            <div className="space-y-3">
              {ALL_POWERUPS.map((p) => {
                const Icon = POWER_ICON[p];
                return (
                  <div key={p} className="bg-[#0B1220] border border-white/[0.07] rounded-xl p-3 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-amber-500/15 text-amber-300 flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-white">{POWERUP_CATALOG[p].label}</div>
                      <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">{POWERUP_CATALOG[p].rule}</p>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="pt-3 border-t border-white/[0.06] space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Simulated RTT (Prediction)</span>
                <span className="font-mono tabular-nums text-teal-300">{simulatedLatencyMs}ms</span>
              </div>
              <input
                type="range"
                min={0}
                max={300}
                step={50}
                value={simulatedLatencyMs}
                onChange={(e) => onLatencyChange(Number(e.target.value))}
                className="w-full accent-teal-400 cursor-pointer"
              />
            </div>
          </aside>
        </div>
      )}

      {/* LIVE MATCH ARENA — Clear, Non-Scrolling, Maximum-Size Board Stage */}
      {subTab === 'live' && (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5 lg:overflow-hidden">
          {/* Ultra-Compact Top Turn Indicator Bar */}
          <div
            className="shrink-0 rounded-xl overflow-hidden border transition-colors duration-200"
            style={{
              backgroundColor: '#121B2E',
              borderColor:
                state.phase === 'ENDED'
                  ? 'rgba(148,163,184,0.18)'
                  : state.phase === 'SUDDEN_DEATH'
                  ? '#F59E0B'
                  : `${activeSeatColor}88`,
            }}
          >
            <div className="px-2 py-1 flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className="w-6 h-6 rounded-md flex items-center justify-center text-[10px] font-mono font-extrabold text-[#0B1220] shrink-0"
                  style={{
                    backgroundColor: state.phase === 'ENDED' ? '#94A3B8' : activeSeatColor,
                  }}
                >
                  {state.phase === 'ENDED' ? 'GG' : activePalette.badge}
                </span>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="text-[13px] font-bold truncate leading-tight"
                      style={{ color: state.phase === 'ENDED' ? '#E2E8F0' : activeSeatColor }}
                    >
                      {state.phase === 'ENDED'
                        ? `${standings[0]?.name ?? 'Winner'} Won!`
                        : `${activeName}'s Turn`}
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">T{state.turnNumber}</span>
                    {state.phase === 'SUDDEN_DEATH' && (
                      <span className="text-[10px] font-bold font-mono text-amber-300">SUDDEN DEATH</span>
                    )}
                    {state.streaks[activeSeat]?.fireActive && state.phase !== 'ENDED' && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-300">
                        <Flame className="w-3 h-3" /> {state.streaks[activeSeat].count}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-300 truncate leading-tight">
                    {statusBanner ? statusBanner.text : turnActionHint}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <div
                  className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-[#0B1220] border border-white/[0.08] text-xs font-bold font-mono tabular-nums ${
                    state.turnTimer <= 8 && state.phase !== 'ENDED' ? 'text-rose-400' : 'text-white'
                  }`}
                >
                  <Clock className="w-3 h-3 opacity-80" />
                  {state.phase === 'ENDED' ? '--' : `${state.turnTimer}s`}
                </div>
                <button
                  type="button"
                  onClick={onToggleChainHints}
                  title="Toggle chain hints"
                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-lg border cursor-pointer ${
                    showChainHints
                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                      : 'bg-[#0B1220] border-white/[0.08] text-slate-300 hover:text-white'
                  }`}
                >
                  {showChainHints ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                  <span className="hidden sm:inline">Chains</span>
                </button>
                <button
                  type="button"
                  onClick={onToggleSound}
                  aria-label="Toggle sound"
                  className="inline-flex items-center px-1.5 py-1 rounded-lg border bg-[#0B1220] border-white/[0.08] text-slate-300 hover:text-white cursor-pointer"
                >
                  {soundEnabled ? <Volume2 className="w-3 h-3" /> : <VolumeX className="w-3 h-3" />}
                </button>
                <button
                  type="button"
                  onClick={() => setFocusBoard((v) => !v)}
                  title={focusBoard ? 'Show sidebars' : 'Maximize board'}
                  className={`hidden lg:inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded-lg border cursor-pointer ${
                    focusBoard
                      ? 'bg-teal-400/20 border-teal-400/60 text-teal-200'
                      : 'bg-[#0B1220] border-white/[0.08] text-slate-300 hover:text-white'
                  }`}
                >
                  {focusBoard ? <Minimize2 className="w-3 h-3" /> : <Maximize2 className="w-3 h-3" />}
                  <span>{focusBoard ? 'Panels' : 'Max'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('protocol')}
                  className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded-lg border bg-[#0B1220] border-white/[0.08] text-slate-300 hover:text-white cursor-pointer"
                >
                  <ScrollText className="w-3 h-3" />
                  <span className="hidden md:inline">Log</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubTab('lobby')}
                  className="inline-flex items-center gap-1 px-1.5 py-1 text-[11px] font-medium rounded-lg border bg-[#0B1220] border-white/[0.08] text-slate-300 hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="w-3 h-3" />
                  <span className="hidden sm:inline">Setup</span>
                </button>
              </div>
            </div>

            {state.phase !== 'ENDED' && (
              <div className="h-0.5 w-full bg-[#0B1220] overflow-hidden">
                <div
                  className="h-full w-full origin-left transition-transform duration-700 ease-linear"
                  style={{
                    transform: `scaleX(${timerPct})`,
                    backgroundColor: state.turnTimer <= 8 ? '#EF4444' : activeSeatColor,
                  }}
                />
              </div>
            )}
          </div>

          {/* Disconnect Alert (only when disconnected) */}
          {!state.presence.P1.connected && (
            <div className="shrink-0 rounded-lg px-3 py-1.5 text-[11px] bg-rose-500/15 border border-rose-500/40 text-rose-200 flex items-center justify-between gap-3">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <WifiOff className="w-3 h-3" /> Disconnected — {state.presence.P1.graceRemaining}s grace remaining.
              </span>
              <button
                type="button"
                onClick={onToggleDisconnect}
                className="px-2 py-0.5 rounded bg-white text-[#0B1220] text-[10px] font-semibold cursor-pointer"
              >
                Reconnect
              </button>
            </div>
          )}

          {/* Main 3-Column Maximum-Board Play Stage */}
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row gap-1.5 lg:overflow-hidden">
            {/* LEFT RAIL: Slim 2-4 Player Scoreboard */}
            <aside className={`${focusBoard ? 'lg:hidden' : 'lg:w-[152px]'} shrink-0 flex flex-col gap-1 lg:h-full lg:min-h-0`}>
              <div className="grid grid-cols-2 lg:grid-cols-1 gap-1 flex-1 min-h-0 overflow-y-auto pr-0.5">
                {state.playerOrder.map((seat) => {
                  const pal = PLAYER_PALETTE[seat];
                  const seatHex = seat === 'P1' && lineSkin?.colorHex ? lineSkin.colorHex : pal.hex;
                  const sc = state.scores[seat];
                  const sk = state.streaks[seat];
                  const isActive = state.activePlayer === seat && state.phase !== 'ENDED';
                  const seatName =
                    state.mode === 'AI' && seat === 'P2'
                      ? `AI (${state.aiDifficulty})`
                      : state.playerNames?.[seat] || pal.label;
                  const remPowerUps = state.loadouts[seat] ?? [];

                  const isP1 = seat === 'P1';
                  const cardBanner = isP1 ? getBannerBackground(victoryBanner) : undefined;
                  return (
                    <div
                      key={seat}
                      className="rounded-lg px-2 py-1.5 border transition-colors flex flex-col justify-between"
                      style={{
                        background: cardBanner ?? (isActive ? '#18243D' : '#121B2E'),
                        borderColor: isActive ? seatHex : isP1 && badgeFrame ? `${badgeFrame.colorHex}88` : 'rgba(255,255,255,0.08)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className="w-4 h-4 rounded text-[10px] font-mono font-bold text-[#0B1220] flex items-center justify-center shrink-0 border"
                            style={{
                              backgroundColor: seatHex,
                              ...(isP1 ? getFrameStyle(badgeFrame) : { borderColor: 'transparent' }),
                            }}
                          >
                            {pal.badge}
                          </span>
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold text-white truncate leading-tight">{seatName}</div>
                            {isP1 && playerTitle && (
                              <div className="text-[9px] font-semibold truncate leading-tight" style={{ color: playerTitle.colorHex }}>
                                {playerTitle.titleText ?? playerTitle.name}
                              </div>
                            )}
                          </div>
                        </div>
                        {isActive && (
                          <span
                            className="text-[9px] font-mono font-bold uppercase tracking-wider shrink-0"
                            style={{ color: seatHex }}
                          >
                            TURN
                          </span>
                        )}
                      </div>

                      <div className="mt-1 flex items-baseline justify-between gap-1">
                        <div className="flex items-baseline gap-1">
                          <span className="text-xl font-bold font-mono tabular-nums text-white leading-none">
                            {sc.totalPoints}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono tabular-nums">{sc.homes}h</span>
                        </div>
                        {sk.fireActive ? (
                          <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-amber-300">
                            <Flame className="w-2.5 h-2.5" /> {sk.count}
                          </span>
                        ) : (
                          <span className="text-[9px] text-slate-500 font-mono tabular-nums">
                            {sc.premiumHomes} prem
                          </span>
                        )}
                      </div>

                      {powerButtonsToShow.length > 0 && (
                        <div className="mt-1 flex items-center gap-0.5">
                          {ALL_POWERUPS.map((p) => {
                            const Icon = POWER_ICON[p];
                            const avail = remPowerUps.includes(p);
                            return (
                              <span
                                key={p}
                                title={`${POWERUP_CATALOG[p].label}: ${avail ? 'Ready' : 'Used'}`}
                                className={`w-4 h-4 rounded flex items-center justify-center ${
                                  avail ? 'bg-amber-400/20 text-amber-300' : 'bg-white/[0.04] text-slate-600'
                                }`}
                              >
                                <Icon className="w-2.5 h-2.5" />
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Compact Match Summary + Quick Reset */}
              <div className="hidden lg:flex flex-col gap-0.5 bg-[#121B2E] border border-white/[0.08] rounded-lg p-2 text-[11px] shrink-0">
                <div className="flex items-center justify-between text-slate-300 font-mono">
                  <span>{state.gridSize}×{state.gridSize} · {state.turnDuration}s</span>
                  <span className="text-slate-400">{analysis.longChainCount} ch</span>
                </div>
                <div className="flex items-center justify-between text-[10px] text-slate-400">
                  <span>{state.mode === 'LOCAL' ? `${state.playerOrder.length}P Offline` : `vs ${state.aiDifficulty} AI`}</span>
                  <span className="font-mono tabular-nums">{state.stats.movesCount} moves</span>
                </div>
                <div className="grid grid-cols-2 gap-1 pt-0.5">
                  <button
                    type="button"
                    onClick={() => onStartNewMatch()}
                    className="py-1 rounded-md border border-white/[0.1] hover:border-teal-400/50 text-[10px] font-semibold text-white cursor-pointer"
                  >
                    Restart
                  </button>
                  <button
                    type="button"
                    onClick={onSimulateCrashRecovery}
                    className="py-1 rounded-md border border-white/[0.1] hover:border-white/25 text-[10px] font-medium text-slate-300 cursor-pointer inline-flex items-center justify-center gap-1"
                  >
                    <Database className="w-2.5 h-2.5" /> Recover
                  </button>
                </div>
              </div>
            </aside>

            {/* CENTER STAGE: Maximum-Space Board */}
            <section className="flex-1 min-w-0 min-h-[min(94vw,620px)] aspect-square lg:aspect-auto lg:min-h-0 flex items-center justify-center overflow-hidden p-0.5">
              <GameBoard
                state={state}
                activePowerUp={activePowerUp}
                swapOwnHomeId={swapOwnHomeId}
                pendingEdgeId={pendingEdgeId}
                rejectedEdgeId={rejectedEdgeId}
                showChainHints={showChainHints}
                disabled={boardLocked}
                p1LineColor={lineSkin?.colorHex}
                p1HomeColor={homeFx?.colorHex}
                playerLineSkins={lineSkin ? { P1: lineSkin } : undefined}
                playerHomeEffects={homeFx ? { P1: homeFx } : undefined}
                boardTheme={boardTheme}
                playerNames={state.playerNames}
                onEdgeClick={onEdgeClick}
                onHomeClick={onHomeClick}
                onCancelPowerUp={onCancelPowerUp}
                fitViewport
              />
            </section>

            {/* RIGHT RAIL: Slim Power-Up Dock & Actions */}
            <aside className={`${focusBoard ? 'lg:hidden' : 'lg:w-[152px]'} shrink-0 bg-[#121B2E] border border-white/[0.08] rounded-lg p-1.5 flex flex-col justify-between gap-1.5 lg:h-full`}>
              <div className="space-y-1">
                <div className="flex items-center justify-between gap-1.5">
                  <div className="min-w-0">
                    <h2 className="text-[11px] font-bold text-white leading-tight truncate">{activeName}&apos;s Power-Ups</h2>
                    <p className="text-[10px] text-slate-400 leading-tight">
                      {!appState.flags.FEATURE_POWERUPS
                        ? 'Disabled by flag'
                        : state.phase === 'SUDDEN_DEATH'
                        ? 'Off in Sudden Death'
                        : state.powerUpUsedThisTurn
                        ? 'Used — draw a line'
                        : powerButtonsToShow.length === 0
                        ? 'No power-ups mode'
                        : isHumanTurn
                        ? 'Tap to arm (1 per turn)'
                        : 'Waiting for turn'}
                    </p>
                  </div>
                  {activePowerUp && (
                    <button
                      type="button"
                      onClick={onCancelPowerUp}
                      className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-md bg-white/10 hover:bg-white/20 text-[10px] font-semibold text-white cursor-pointer shrink-0"
                    >
                      <X className="w-2.5 h-2.5" /> Cancel
                    </button>
                  )}
                </div>

                {powerButtonsToShow.length > 0 && (
                  <div className="grid grid-cols-2 lg:grid-cols-1 gap-1">
                    {powerButtonsToShow.map((p) => {
                      const Icon = POWER_ICON[p];
                      const inMatch = activeLoadout.includes(p);
                      const selected = activePowerUp === p;
                      const disabled = !isHumanTurn || !inMatch || state.phase !== 'ACTIVE' || state.powerUpUsedThisTurn;
                      return (
                        <button
                          key={p}
                          type="button"
                          disabled={disabled}
                          onClick={() => {
                            if (selected) {
                              onCancelPowerUp();
                            } else {
                              onSelectPowerUp(p);
                            }
                          }}
                          title={POWERUP_CATALOG[p].rule}
                          className={`px-1.5 py-1.5 rounded-md border text-left cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-between gap-1 ${
                            selected
                              ? 'bg-amber-400 text-[#0B1220] border-amber-300'
                              : inMatch
                              ? 'bg-[#0B1220] text-white border-white/[0.12] hover:border-amber-400/60'
                              : 'bg-[#0B1220]/60 text-slate-500 border-white/[0.05]'
                          }`}
                        >
                          <div className="flex items-center gap-1 min-w-0">
                            <Icon
                              className={`w-3 h-3 shrink-0 ${
                                selected ? 'text-[#0B1220]' : inMatch ? 'text-amber-300' : 'text-slate-600'
                              }`}
                            />
                            <div className="min-w-0">
                              <div className="text-[10px] font-bold leading-tight truncate">{POWERUP_CATALOG[p].label}</div>
                              <div
                                className={`text-[9px] leading-tight truncate ${
                                  selected ? 'text-[#0B1220]/80' : 'text-slate-400'
                                }`}
                              >
                                {powerShortEffect[p]}
                              </div>
                            </div>
                          </div>
                          <span
                            className={`text-[9px] font-mono font-bold shrink-0 ${
                              selected ? 'text-[#0B1220]' : inMatch ? 'text-teal-300' : 'text-slate-600'
                            }`}
                          >
                            {selected ? 'ARMED' : inMatch ? 'READY' : 'USED'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                {activePowerUp && (
                  <div className="rounded-md px-2 py-1.5 bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-200 leading-snug">
                    {activePowerUp === 'HAMMER' && 'Tap any open line on the board (no extra turn).'}
                    {activePowerUp === 'BOMB' && 'Tap a highlighted line to reopen a chain.'}
                    {activePowerUp === 'SHIELD' && 'Tap an unclaimed 2×, 3×, or 5× premium home.'}
                    {activePowerUp === 'SWAP' &&
                      (swapOwnHomeId
                        ? 'Step 2/2: Tap an opponent home with higher value.'
                        : 'Step 1/2: Tap one of your own claimed homes.')}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 pt-1.5 border-t border-white/[0.06]">
                <div className="flex items-center justify-between gap-1.5 text-[10px]">
                  <span className="inline-flex items-center gap-1 text-slate-400">
                    <MessageSquare className="w-2.5 h-2.5" /> Quick Say
                  </span>
                  {lastEmote && (
                    <span className="font-semibold truncate" style={{ color: activeSeatColor }}>
                      &ldquo;{lastEmote}&rdquo;
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {emotes.map((em) => (
                    <button
                      key={em}
                      type="button"
                      disabled={emoteCooldown > 0}
                      onClick={() => onSendEmote(em)}
                      className="px-1.5 py-0.5 text-[10px] rounded-md border border-white/[0.08] text-slate-300 hover:border-teal-400/50 disabled:opacity-40 truncate cursor-pointer"
                    >
                      {em}
                    </button>
                  ))}
                </div>

                {state.phase === 'ENDED' ? (
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => onStartNewMatch()}
                      className="py-1.5 rounded-md bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-[10px] font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" /> Rematch
                    </button>
                    <button
                      type="button"
                      onClick={() => setSubTab('lobby')}
                      className="py-1.5 rounded-md border border-white/[0.12] text-[10px] font-semibold text-white cursor-pointer"
                    >
                      Setup
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSubTab('protocol')}
                    className="w-full py-1 px-2 rounded-md border border-white/[0.1] hover:border-teal-400/40 text-[10px] font-semibold text-slate-300 inline-flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ScrollText className="w-3 h-3" /> Open Protocol Log ({logs.length})
                  </button>
                )}
              </div>
            </aside>
          </div>

          {/* End of Match Overlay Modal */}
          {state.phase === 'ENDED' && (
            <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4" role="dialog" aria-modal="true">
              <div className="w-full max-w-md bg-[#121B2E] border border-amber-400/40 rounded-2xl p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Trophy className="w-6 h-6 text-amber-400" />
                    <h4 className="font-display text-xl font-bold text-white">Final Standings</h4>
                  </div>
                  <span className="text-xs font-mono text-slate-400">
                    {state.mode === 'AI' ? `vs ${state.aiDifficulty} AI` : `${state.playerOrder.length}P Offline`}
                  </span>
                </div>
                <div className="space-y-2 py-2 border-y border-white/[0.08]">
                  {standings.map((row, idx) => (
                    <div key={row.seat} className="flex items-center justify-between bg-[#0B1220] px-3 py-2.5 rounded-lg text-xs">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-slate-400">#{idx + 1}</span>
                        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: PLAYER_PALETTE[row.seat].hex }} />
                        <span className="font-semibold text-white">{row.name}</span>
                      </div>
                      <span className="font-mono font-bold text-white tabular-nums">{row.totalPoints} pts ({row.homes}h)</span>
                    </div>
                  ))}
                </div>
                <div className="flex items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setSubTab('lobby')}
                    className="flex-1 py-2.5 rounded-lg border border-white/[0.12] text-xs font-semibold text-white cursor-pointer"
                  >
                    Back to Setup
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartNewMatch()}
                    className="flex-1 py-2.5 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Rematch
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* PROTOCOL LOG SUB-TAB */}
      {subTab === 'protocol' && (
        <ProtocolLogView
          logs={logs}
          title={`Protocol Log — ${state.mode === 'AI' ? `vs ${state.aiDifficulty} AI` : `${state.playerOrder.length}P Offline`}`}
          subtitle="Move-by-move trace of engine decisions, power-up usage, and state transitions."
          movesCount={state.stats.movesCount}
          onBack={() => setSubTab('live')}
          onClear={() => onClearLogs?.()}
        />
      )}

      {/* GAUNTLETS SUB-TAB */}
      {subTab === 'gauntlets' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[DAILY_GAUNTLET, WEEKLY_GAUNTLET].map((stage) => (
            <div
              key={stage.id}
              className="bg-[#121B2E] border border-white/[0.08] rounded-2xl p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-white">{stage.title}</h3>
                  <p className="text-xs text-slate-400 mt-1">{stage.description}</p>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded border border-amber-400/40 text-amber-300 bg-amber-500/10 shrink-0">
                  {stage.kind === 'DAILY' ? 'DAILY' : 'WEEKLY'}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-[11px] font-mono bg-[#0B1220] rounded-lg p-2.5 border border-white/[0.06]">
                <div>
                  <div className="text-slate-400">Grid</div>
                  <div className="text-white font-bold">{stage.gridSize}×{stage.gridSize}</div>
                </div>
                <div>
                  <div className="text-slate-400">Boards</div>
                  <div className="text-white font-bold">{stage.boards.length}</div>
                </div>
                <div>
                  <div className="text-slate-400">Difficulty</div>
                  <div className="text-white font-bold">{stage.aiDifficulty}</div>
                </div>
                <div>
                  <div className="text-slate-400">Reward</div>
                  <div className="text-amber-300 font-bold">{stage.rewardCoins} coins</div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onLaunchGauntlet(stage)}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-[#0B1220] text-sm font-bold cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" /> Launch Gauntlet
              </button>
            </div>
          ))}
        </div>
      )}

      {/* REPLAYS SUB-TAB */}
      {subTab === 'replays' && (
        <div className="bg-[#121B2E] border border-white/[0.08] rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/[0.08] flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <History className="w-4 h-4 text-teal-300" /> Past Matches ({appState.matchHistory.length})
            </h3>
          </div>
          {appState.matchHistory.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">
              No completed matches yet. Play a game and it will appear here for replay verification.
            </div>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {appState.matchHistory.map((rec) => {
                const status = replayStatus[rec.matchId];
                return (
                  <div key={rec.matchId} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-white truncate">{rec.matchId}</span>
                        <span className="text-[11px] font-mono text-slate-400">
                          {rec.gridSize}×{rec.gridSize}
                        </span>
                        <span
                          className="text-[11px] font-mono font-bold px-2 py-0.5 rounded"
                          style={{
                            color: rec.winner ? PLAYER_PALETTE[rec.winner as PlayerId]?.hex ?? '#94A3B8' : '#94A3B8',
                            backgroundColor: `${PLAYER_PALETTE[rec.winner as PlayerId]?.hex ?? '#94A3B8'}18`,
                          }}
                        >
                          {rec.winner ? `Winner: ${rec.winner}` : 'Tie'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-400 font-mono mt-0.5">
                        P1 {rec.p1Score} · P2 {rec.p2Score} · {rec.endedAt}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {status && (
                        <span
                          className={`text-[11px] font-mono font-bold px-2 py-0.5 rounded ${
                            status === 'OK'
                              ? 'text-teal-300 bg-teal-500/10 border border-teal-400/40'
                              : 'text-rose-300 bg-rose-500/10 border border-rose-400/40'
                          }`}
                        >
                          {status}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          try {
                            const result = replayMatchRecord(rec);
                            const ok = result && (result as { ok?: boolean }).ok !== false;
                            setReplayStatus((prev) => ({ ...prev, [rec.matchId]: ok ? 'OK' : 'FAILED' }));
                          } catch {
                            setReplayStatus((prev) => ({ ...prev, [rec.matchId]: 'FAILED' }));
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg border border-white/[0.12] hover:border-teal-400/50 text-xs font-semibold text-white cursor-pointer whitespace-nowrap"
                      >
                        Replay & Verify
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Reward Summary Modal */}
      {rewardSummary && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-sm bg-[#121B2E] border border-teal-400/40 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-teal-300">
                <Trophy className="w-5 h-5" />
                <h4 className="font-display text-lg font-bold text-white">Match Reward</h4>
              </div>
              <button
                type="button"
                onClick={onDismissReward}
                aria-label="Dismiss reward"
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between bg-[#0B1220] px-3 py-2 rounded-lg">
                <span className="text-slate-400">Line Coins</span>
                <span className="font-mono font-bold text-amber-300">
                  +{rewardSummary.coinsEarned ?? 0}
                </span>
              </div>
              <div className="flex items-center justify-between bg-[#0B1220] px-3 py-2 rounded-lg">
                <span className="text-slate-400">Rating Change</span>
                <span className="font-mono font-bold text-teal-300">
                  {rewardSummary.ratingDelta != null
                    ? `${rewardSummary.ratingDelta >= 0 ? '+' : ''}${rewardSummary.ratingDelta}`
                    : '0'}
                </span>
              </div>
              {rewardSummary.newRating != null && (
                <div className="flex items-center justify-between bg-[#0B1220] px-3 py-2 rounded-lg">
                  <span className="text-slate-400">New Rating</span>
                  <span className="font-mono font-bold text-white">{rewardSummary.newRating}</span>
                </div>
              )}
              {rewardSummary.milestoneUnlocked && (
                <div className="rounded-lg bg-amber-500/10 border border-amber-400/35 px-3 py-2 text-[11px] text-amber-200">
                  Milestone unlocked: {String(rewardSummary.milestoneUnlocked)}
                </div>
              )}
            </div>
            <button
              type="button"
              onClick={onDismissReward}
              className="w-full py-2.5 rounded-lg bg-teal-400 hover:bg-teal-300 text-[#0B1220] text-xs font-bold cursor-pointer"
            >
              Continue
            </button>
          </div>
        </div>
      )}
    </div>
  );
}