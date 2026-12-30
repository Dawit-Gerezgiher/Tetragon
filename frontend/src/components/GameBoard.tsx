import { useMemo, useState } from 'react';
import { ArrowLeftRight, Bomb, Hammer, Shield, X } from 'lucide-react';
import {
  countPlacedEdgesForHome,
  detectChains,
  getRemovableBombEdges,
  isEdgeAllowed,
} from '../game/engine';
import {
  PLAYER_PALETTE,
  type CosmeticItem,
  type GameRoomState,
  type PlayerId,
  type PowerUpType,
} from '../game/types';
import { getBoardThemeColors } from '../domain/cosmetics';

interface GameBoardProps {
  state: GameRoomState;
  activePowerUp: PowerUpType | null;
  swapOwnHomeId: string | null;
  pendingEdgeId: string | null;
  rejectedEdgeId: string | null;
  showChainHints: boolean;
  disabled: boolean;
  p1LineColor?: string;
  p1HomeColor?: string;
  playerLineSkins?: Partial<Record<PlayerId, CosmeticItem>>;
  playerHomeEffects?: Partial<Record<PlayerId, CosmeticItem>>;
  boardTheme?: CosmeticItem;
  playerNames?: Partial<Record<PlayerId, string>>;
  onEdgeClick: (edgeId: string) => void;
  onHomeClick: (homeId: string) => void;
  onCancelPowerUp?: () => void;
  fitViewport?: boolean;
}

const GOLD_HEX = '#F59E0B';
const REJECT_HEX = '#EF4444';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function getSeatBadgeText(seat: PlayerId, state: GameRoomState, names?: Partial<Record<PlayerId, string>>): string {
  if (state.mode === 'AI' && seat === 'P2') return 'AI';
  const raw = names?.[seat] ?? state.playerNames?.[seat];
  if (raw && raw.trim().length > 0 && raw !== 'Open Slot' && raw !== 'Waiting…') {
    const clean = raw.trim().replace(/\s+/g, '');
    if (clean.length <= 2) return clean.toUpperCase();
    const parts = raw.trim().split(/\s+/);
    if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
    return clean.slice(0, 2).toUpperCase();
  }
  return seat;
}

export function GameBoard({
  state,
  activePowerUp,
  swapOwnHomeId,
  pendingEdgeId,
  rejectedEdgeId,
  showChainHints,
  disabled,
  p1LineColor,
  p1HomeColor,
  playerLineSkins,
  playerHomeEffects,
  boardTheme,
  playerNames,
  onEdgeClick,
  onHomeClick,
  onCancelPowerUp,
  fitViewport = false,
}: GameBoardProps) {
  const [hoverEdge, setHoverEdge] = useState<string | null>(null);
  const [hoverHome, setHoverHome] = useState<string | null>(null);

  const n = state.gridSize;
  const viewSize = n >= 15 ? 960 : n >= 11 ? 780 : n >= 8 ? 640 : 560;
  // Tighter internal margins so the playable grid fills ~96% of the board frame.
  const pad = n >= 15 ? 12 : n >= 11 ? 14 : n >= 8 ? 16 : n >= 6 ? 18 : 20;
  const frameInset = Math.max(4, pad - 10);
  const step = (viewSize - pad * 2) / n;
  // Bigger, bolder dots for clearer intersections at every grid size.
  const dotRadius = n >= 16 ? 3.1 : n >= 12 ? 4.2 : n >= 8 ? 5.6 : n >= 6 ? 6.6 : 8.2;
  // Wider lines — claimed lines stay crisp even at dense grids.
  const lineWidth = n >= 16 ? 4.4 : n >= 12 ? 5.4 : n >= 8 ? 7.0 : n >= 6 ? 8.2 : 10.0;
  // Shorten invisible hit zones slightly away from corner dots so players don't mis-tap perpendicular lines
  const hitEndTrim = Math.min(step * 0.16, Math.max(dotRadius * 1.1, step * 0.12));

  const chains = useMemo(() => (showChainHints ? detectChains(state) : []), [state, showChainHints]);
  const chainHomeSet = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const c of chains) {
      for (const hid of c.homeIds) map.set(hid, c.isCapturableNow);
    }
    return map;
  }, [chains]);

  const bombEdges = useMemo(
    () => (activePowerUp === 'BOMB' ? new Set(getRemovableBombEdges(state)) : null),
    [activePowerUp, state]
  );

  const getPlayerSkin = (seat: PlayerId): CosmeticItem | undefined => playerLineSkins?.[seat];
  const getPlayerHomeFx = (seat: PlayerId): CosmeticItem | undefined => playerHomeEffects?.[seat];

  const getPlayerHex = (seat: PlayerId): string => {
    const skin = getPlayerSkin(seat);
    if (skin?.colorHex) return skin.colorHex;
    if (seat === 'P1' && p1LineColor) return p1LineColor;
    return PLAYER_PALETTE[seat].hex;
  };

  const getHomeHex = (seat: PlayerId): string => {
    const fx = getPlayerHomeFx(seat);
    if (fx?.colorHex) return fx.colorHex;
    if (seat === 'P1' && p1HomeColor) return p1HomeColor;
    return PLAYER_PALETTE[seat].hex;
  };

  const theme = getBoardThemeColors(boardTheme);
  const activePlayer: PlayerId = state.activePlayer;
  const activeColor = getPlayerHex(activePlayer);

  const isHomeInteractive = (hid: string): boolean => {
    if (disabled || state.phase === 'ENDED') return false;
    const h = state.homes[hid];
    if (activePowerUp === 'SHIELD') {
      return h.isPremium && h.ownerId === null;
    }
    if (activePowerUp === 'SWAP') {
      if (!swapOwnHomeId) return h.ownerId === activePlayer;
      const own = state.homes[swapOwnHomeId];
      // Strict beneficial swap check against ANY opponent home
      return Boolean(own && h.ownerId !== null && h.ownerId !== activePlayer && own.value < h.value);
    }
    return false;
  };

  const containerMaxW = n >= 14 ? 'max-w-[920px]' : n >= 10 ? 'max-w-[760px]' : 'max-w-[680px]';
  const minSvgWidth = n >= 16 ? 640 : n >= 12 ? 520 : undefined;

  const boardRingColor =
    state.phase === 'ENDED'
      ? 'rgba(148,163,184,0.2)'
      : state.phase === 'SUDDEN_DEATH'
      ? '#F59E0B'
      : hexToRgba(activeColor, 0.72);

  return (
    <div
      className={
        fitViewport
          ? 'relative w-full h-full min-w-0 min-h-0 flex items-center justify-center select-none'
          : `relative w-full ${containerMaxW} mx-auto select-none overflow-x-auto`
      }
    >
      <svg
        viewBox={`0 0 ${viewSize} ${viewSize}`}
        preserveAspectRatio="xMidYMid meet"
        className={
          fitViewport
            ? 'w-full h-full block touch-manipulation'
            : 'w-full h-auto block touch-manipulation rounded-xl'
        }
        style={!fitViewport && minSvgWidth ? { minWidth: `${minSvgWidth}px` } : undefined}
        role="img"
        aria-label={`Tetragon ${n} by ${n} game board`}
      >
        <rect
          x={frameInset}
          y={frameInset}
          width={viewSize - frameInset * 2}
          height={viewSize - frameInset * 2}
          rx={12}
          fill={theme.bg}
          stroke={boardRingColor}
          strokeWidth={n >= 12 ? 3 : 2.5}
        />
        {theme.style !== 'default' && (
          <rect
            x={frameInset + 5}
            y={frameInset + 5}
            width={viewSize - (frameInset + 5) * 2}
            height={viewSize - (frameInset + 5) * 2}
            rx={9}
            fill="none"
            stroke={theme.accent}
            strokeWidth={1}
            opacity={0.32}
            strokeDasharray={theme.style === 'carbon' ? '8 5' : undefined}
            style={{ pointerEvents: 'none' }}
          />
        )}

          {/* Layer 1: Homes */}
          {Object.keys(state.homes).map((hid) => {
            const home = state.homes[hid];
            const x = pad + home.col * step;
            const y = pad + home.row * step;
            const inset = Math.max(4, step * 0.065);
            const w = step - inset * 2;
            const isShieldActive =
              home.ownerId === null &&
              home.shieldedUntilTurn !== null &&
              state.turnNumber <= home.shieldedUntilTurn;
            const turnsLeft =
              isShieldActive && home.shieldedUntilTurn !== null
                ? home.shieldedUntilTurn - state.turnNumber + 1
                : 0;
            const interactive = isHomeInteractive(hid);
            const isSwapSelected = swapOwnHomeId === hid;
            const isHovered = hoverHome === hid && interactive;
            const inChain = chainHomeSet.has(hid);
            const chainCapturable = chainHomeSet.get(hid) ?? false;
            const justClaimed = state.lastClaimedHomeIds.includes(hid);

            // Fill contrast: claimed boxes are noticeably tinted; empty boxes stay clear.
            let fill = 'transparent';
            if (home.ownerId !== null) fill = hexToRgba(getHomeHex(home.ownerId), 0.34);
            else if (home.isPremium) fill = 'rgba(245, 158, 11, 0.16)';

            // Outlines: every box now has a visible frame — empty boxes get a faint
            // slate outline so the grid reads as a grid, claimed boxes get a bold
            // player-colored outline that pops against the board background.
            const strokeColor = isSwapSelected
              ? '#38BDF8'
              : isHovered
              ? GOLD_HEX
              : isShieldActive
              ? GOLD_HEX
              : home.ownerId !== null
              ? hexToRgba(getHomeHex(home.ownerId), 0.88)
              : inChain
              ? chainCapturable
                ? 'rgba(251, 191, 36, 0.85)'
                : 'rgba(148, 163, 184, 0.55)'
              : home.isPremium && home.ownerId === null
              ? 'rgba(245, 158, 11, 0.62)'
              : 'rgba(148, 163, 184, 0.34)';

            const fontSize = n >= 16 ? 10 : n >= 12 ? 12 : n >= 8 ? 13 : n >= 6 ? 16 : n >= 5 ? 18 : 22;
            const ownerLabel = home.ownerId ? getSeatBadgeText(home.ownerId, state, playerNames) : '';

            // Stroke width: claimed boxes get a solid outline, empty boxes a hairline.
            const strokeWidth = isSwapSelected || isShieldActive || isHovered
              ? 2.4
              : home.ownerId !== null
              ? 1.8
              : inChain
              ? 1.6
              : home.isPremium
              ? 1.4
              : 1.1;

            return (
              <g
                key={hid}
                className={interactive ? 'cursor-pointer' : undefined}
                onMouseEnter={() => interactive && setHoverHome(hid)}
                onMouseLeave={() => hoverHome === hid && setHoverHome(null)}
                onClick={() => interactive && onHomeClick(hid)}
              >
                <rect
                  x={x + inset}
                  y={y + inset}
                  width={w}
                  height={w}
                  rx={6}
                  fill={isHovered ? 'rgba(245, 158, 11, 0.28)' : fill}
                  stroke={strokeColor}
                  strokeWidth={strokeWidth}
                  strokeDasharray={inChain && !isShieldActive && !isSwapSelected ? '5 4' : undefined}
                  className={justClaimed ? 'animate-claim-pop' : undefined}
                />

                {/* Distinct Equipped Home Effect Overlays */}
                {home.ownerId !== null && (() => {
                  const fx = getPlayerHomeFx(home.ownerId);
                  const fxColor = fx?.secondaryHex ?? getHomeHex(home.ownerId);
                  const rx = x + inset;
                  const ry = y + inset;
                  const corner = Math.max(5, w * 0.22);
                  if (fx?.style === 'inlay') {
                    return (
                      <rect
                        x={rx + 4}
                        y={ry + 4}
                        width={Math.max(4, w - 8)}
                        height={Math.max(4, w - 8)}
                        rx={4}
                        fill="none"
                        stroke={fxColor}
                        strokeWidth={1.5}
                        opacity={0.72}
                        style={{ pointerEvents: 'none' }}
                      />
                    );
                  }
                  if (fx?.style === 'corners') {
                    return (
                      <g stroke={fxColor} strokeWidth={2} strokeLinecap="round" opacity={0.85} style={{ pointerEvents: 'none' }}>
                        <path d={`M ${rx + 3} ${ry + corner} V ${ry + 3} H ${rx + corner}`} fill="none" />
                        <path d={`M ${rx + w - corner} ${ry + 3} H ${rx + w - 3} V ${ry + corner}`} fill="none" />
                        <path d={`M ${rx + 3} ${ry + w - corner} V ${ry + w - 3} H ${rx + corner}`} fill="none" />
                        <path d={`M ${rx + w - corner} ${ry + w - 3} H ${rx + w - 3} V ${ry + w - corner}`} fill="none" />
                      </g>
                    );
                  }
                  if (fx?.style === 'diagonal') {
                    return (
                      <g stroke={fxColor} strokeWidth={1.3} opacity={0.42} style={{ pointerEvents: 'none' }}>
                        <line x1={rx + 4} y1={ry + w * 0.4} x2={rx + w * 0.4} y2={ry + 4} />
                        <line x1={rx + 4} y1={ry + w - 4} x2={rx + w - 4} y2={ry + 4} />
                        <line x1={rx + w * 0.6} y1={ry + w - 4} x2={rx + w - 4} y2={ry + w * 0.6} />
                      </g>
                    );
                  }
                  if (fx?.style === 'crown') {
                    return (
                      <g style={{ pointerEvents: 'none' }}>
                        <rect
                          x={rx + 3}
                          y={ry + 3}
                          width={Math.max(4, w - 6)}
                          height={Math.max(4, w - 6)}
                          rx={5}
                          fill="none"
                          stroke={fxColor}
                          strokeWidth={1.8}
                          opacity={0.78}
                        />
                        {w >= 34 && (
                          <path
                            d={`M ${x + step / 2 - 7} ${ry + 11} L ${x + step / 2 - 5} ${ry + 6} L ${x + step / 2} ${ry + 9.5} L ${x + step / 2 + 5} ${ry + 6} L ${x + step / 2 + 7} ${ry + 11} Z`}
                            fill="#FBBF24"
                            opacity={0.95}
                          />
                        )}
                      </g>
                    );
                  }
                  return null;
                })()}

                {(home.isPremium || home.ownerId !== null) && (
                  <text
                    x={x + step / 2}
                    y={y + step / 2 + (isShieldActive ? -4 : 1)}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={
                      home.ownerId !== null
                        ? home.isPremium
                          ? '#FDE68A'
                          : PLAYER_PALETTE[home.ownerId].lightHex
                        : GOLD_HEX
                    }
                    fontSize={fontSize}
                    fontWeight={700}
                    fontFamily="var(--font-mono)"
                    style={{ pointerEvents: 'none' }}
                  >
                    {home.isPremium ? `${home.value}×` : ownerLabel}
                  </text>
                )}

                {home.ownerId === null && !home.isPremium && countPlacedEdgesForHome(state, hid) === 3 && (
                  <text
                    x={x + step / 2}
                    y={y + step / 2 + 1}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="rgba(251, 191, 36, 0.85)"
                    fontSize={Math.max(10, fontSize - 6)}
                    fontWeight={600}
                    fontFamily="var(--font-mono)"
                    style={{ pointerEvents: 'none' }}
                  >
                    +1
                  </text>
                )}

                {isShieldActive && (
                  <text
                    x={x + step / 2}
                    y={y + step - inset - Math.max(7, step * 0.14)}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill="#FCD34D"
                    fontSize={Math.max(9, fontSize - 9)}
                    fontWeight={600}
                    fontFamily="var(--font-mono)"
                    style={{ pointerEvents: 'none' }}
                  >
                    SHIELD {turnsLeft}T
                  </text>
                )}

                {interactive && !isShieldActive && (
                  <rect
                    x={x + inset + 2}
                    y={y + inset + 2}
                    width={w - 4}
                    height={w - 4}
                    rx={5}
                    fill="none"
                    stroke={activePowerUp === 'SWAP' ? '#38BDF8' : GOLD_HEX}
                    strokeWidth={2}
                    strokeDasharray="4 3"
                    opacity={0.9}
                    style={{ pointerEvents: 'none' }}
                  />
                )}
              </g>
            );
          })}

          {/* Layer 2: Edges */}
          {Object.keys(state.lines).map((eid) => {
            const owner = state.lines[eid];
            const [kind, rStr, cStr] = eid.split(':');
            const r = Number(rStr);
            const c = Number(cStr);
            const x1 = pad + c * step;
            const y1 = pad + r * step;
            const x2 = kind === 'H' ? x1 + step : x1;
            const y2 = kind === 'V' ? y1 + step : y1;

            const isBombTarget = bombEdges?.has(eid) ?? false;
            const isEdgeMode = activePowerUp === null || activePowerUp === 'HAMMER';
            const canDraw = !disabled && state.phase !== 'ENDED' && isEdgeMode && owner === null;
            const allowedCheck = canDraw ? isEdgeAllowed(state, eid, activePlayer) : { ok: false };
            const isHovered = hoverEdge === eid && (isBombTarget || canDraw);
            const isLast = state.lastEdgeId === eid;
            const isPending = pendingEdgeId === eid;
            const isRejected = rejectedEdgeId === eid;

            // Empty lines are now a clearly visible slate rail instead of a ghost.
            let stroke = 'rgba(148, 163, 184, 0.38)';
            let width = n >= 8 ? 2.6 : 3.0;
            let opacity = 1;
            let dashed: string | undefined;

            if (isRejected) {
              stroke = REJECT_HEX;
              width = lineWidth + 2;
            } else if (isPending) {
              stroke = activeColor;
              width = lineWidth;
              opacity = 0.65;
              dashed = '6 4';
            } else if (isBombTarget) {
              stroke = isHovered ? '#F87171' : '#FB923C';
              width = isHovered ? lineWidth + 2 : lineWidth;
            } else if (owner !== null) {
              stroke = getPlayerHex(owner);
              width = isLast ? lineWidth + 1.5 : lineWidth;
            } else if (isHovered && allowedCheck.ok) {
              stroke = activePowerUp === 'HAMMER' ? GOLD_HEX : activeColor;
              width = lineWidth;
              opacity = 0.78;
            } else if (isHovered && !allowedCheck.ok) {
              stroke = REJECT_HEX;
              width = lineWidth - 1;
              opacity = 0.65;
            }

            const ownerSkin = owner ? getPlayerSkin(owner) : undefined;
            return (
              <g key={eid}>
                {owner && (ownerSkin?.style === 'glow' || ownerSkin?.style === 'champion') && !isRejected && (
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={ownerSkin.colorHex}
                    strokeWidth={width + (ownerSkin.style === 'champion' ? 6 : 7)}
                    strokeLinecap="round"
                    opacity={ownerSkin.style === 'champion' ? 0.34 : 0.28}
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                <line
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={stroke}
                  strokeWidth={width}
                  strokeLinecap="round"
                  strokeDasharray={dashed}
                  opacity={opacity}
                  className={owner ? 'animate-line-draw' : undefined}
                  style={{ pointerEvents: 'none' }}
                />
                {owner && ownerSkin?.style === 'double' && !isRejected && (
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={ownerSkin.secondaryHex ?? '#E0F2FE'}
                    strokeWidth={Math.max(1.5, width * 0.32)}
                    strokeLinecap="round"
                    opacity={0.85}
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                {owner && ownerSkin?.style === 'stitched' && !isRejected && (
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={ownerSkin.secondaryHex ?? '#E0E7FF'}
                    strokeWidth={Math.max(1.2, width * 0.25)}
                    strokeDasharray="4 4"
                    strokeLinecap="round"
                    opacity={0.82}
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                {owner && ownerSkin?.style === 'champion' && !isRejected && (
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke={ownerSkin.secondaryHex ?? '#FEF3C7'}
                    strokeWidth={Math.max(1.6, width * 0.3)}
                    strokeLinecap="round"
                    opacity={0.9}
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                {isLast && owner && !isRejected && (
                  <line
                    x1={x1}
                    y1={y1}
                    x2={x2}
                    y2={y2}
                    stroke="#FFFFFF"
                    strokeWidth={2}
                    strokeLinecap="round"
                    opacity={0.55}
                    style={{ pointerEvents: 'none' }}
                  />
                )}
                <line
                  x1={kind === 'H' ? x1 + hitEndTrim : x1}
                  y1={kind === 'V' ? y1 + hitEndTrim : y1}
                  x2={kind === 'H' ? x2 - hitEndTrim : x2}
                  y2={kind === 'V' ? y2 - hitEndTrim : y2}
                  stroke="transparent"
                  strokeWidth={Math.max(18, step * 0.42)}
                  strokeLinecap="butt"
                  pointerEvents="stroke"
                  className={isBombTarget || canDraw ? 'cursor-pointer' : undefined}
                  onMouseEnter={() => setHoverEdge(eid)}
                  onMouseLeave={() => hoverEdge === eid && setHoverEdge(null)}
                  onClick={() => {
                    if (disabled || state.phase === 'ENDED') return;
                    if (activePowerUp === 'BOMB' || isEdgeMode) onEdgeClick(eid);
                  }}
                />
              </g>
            );
          })}

          {/* Layer 3: Dots */}
          {Array.from({ length: n + 1 }).map((_, r) =>
            Array.from({ length: n + 1 }).map((__, c) => (
              <circle
                key={`dot-${r}-${c}`}
                cx={pad + c * step}
                cy={pad + r * step}
                r={dotRadius}
                fill={theme.dotFill}
                stroke={theme.bg}
                strokeWidth={2.2}
                style={{ pointerEvents: 'none' }}
              />
            ))
          )}
      </svg>

      {!fitViewport && activePowerUp && (
        <div className="mt-3 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-between gap-2 text-xs text-amber-200 font-medium">
          <div className="flex items-center gap-2 min-w-0">
            {activePowerUp === 'HAMMER' && <Hammer className="w-3.5 h-3.5 shrink-0" />}
            {activePowerUp === 'BOMB' && <Bomb className="w-3.5 h-3.5 shrink-0" />}
            {activePowerUp === 'SHIELD' && <Shield className="w-3.5 h-3.5 shrink-0" />}
            {activePowerUp === 'SWAP' && <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />}
            <span className="truncate">
              {activePowerUp === 'HAMMER' && 'Hammer armed — tap any open line (no extra turn granted).'}
              {activePowerUp === 'SHIELD' && 'Shield armed — tap an unclaimed premium home (2×, 3×, or 5×).'}
              {activePowerUp === 'BOMB' && 'Bomb armed — tap a highlighted line between unclaimed homes.'}
              {activePowerUp === 'SWAP' &&
                (!swapOwnHomeId
                  ? 'Swap step 1/2 — tap one of your claimed homes.'
                  : 'Swap step 2/2 — tap any opponent home with a higher value.')}
            </span>
          </div>
          {onCancelPowerUp && (
            <button
              type="button"
              onClick={onCancelPowerUp}
              className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] font-semibold text-white shrink-0 cursor-pointer"
            >
              <X className="w-3 h-3" /> Cancel
            </button>
          )}
        </div>
      )}
    </div>
  );
}