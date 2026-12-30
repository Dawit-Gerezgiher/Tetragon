import { COSMETICS_CATALOG } from './catalog.ts';
import type { CosmeticItem, CosmeticType } from '../game/types.ts';

export function getCosmeticById(id?: string | null): CosmeticItem | undefined {
  if (!id) return undefined;
  return COSMETICS_CATALOG.find((c) => c.id === id);
}

export function getEquippedCosmetic(
  equipped: Partial<Record<CosmeticType, string>> | undefined,
  type: CosmeticType
): CosmeticItem | undefined {
  return getCosmeticById(equipped?.[type]);
}

export function getPlayerEmotes(equipped?: Partial<Record<CosmeticType, string>>): string[] {
  const pack = getEquippedCosmetic(equipped, 'EMOTE_PACK');
  return pack?.emotes && pack.emotes.length > 0
    ? pack.emotes
    : ['Good luck', 'Well played', 'Nice chain', 'GG'];
}

export function getFrameStyle(frame?: CosmeticItem): {
  borderColor: string;
  boxShadow?: string;
  outline?: string;
} {
  if (!frame) return { borderColor: '#64748B' };
  if (frame.style === 'crown') {
    return {
      borderColor: frame.colorHex,
      boxShadow: `0 0 0 2px ${frame.secondaryHex ?? '#FEF08A'}55, 0 0 12px ${frame.colorHex}55`,
    };
  }
  if (frame.style === 'gradient') {
    return {
      borderColor: frame.colorHex,
      boxShadow: `0 0 10px ${frame.colorHex}66`,
    };
  }
  if (frame.style === 'double') {
    return {
      borderColor: frame.colorHex,
      outline: `1px solid ${frame.colorHex}77`,
      boxShadow: `0 0 0 2px #0B1220`,
    };
  }
  if (frame.style === 'glow') {
    return {
      borderColor: frame.colorHex,
      boxShadow: `0 0 8px ${frame.colorHex}55`,
    };
  }
  return { borderColor: frame.colorHex };
}

export function getBannerBackground(banner?: CosmeticItem): string | undefined {
  if (!banner || banner.style === 'flat') return undefined;
  if (banner.style === 'legend') {
    return `linear-gradient(120deg, ${banner.colorHex}66 0%, ${banner.secondaryHex ?? '#171717'}EE 65%, ${banner.colorHex}33 100%)`;
  }
  if (banner.style === 'shimmer') {
    return `linear-gradient(125deg, ${banner.colorHex}55 0%, ${banner.secondaryHex ?? '#1E1B4B'}EE 100%)`;
  }
  return `linear-gradient(120deg, ${banner.colorHex}55 0%, ${banner.secondaryHex ?? '#0B1220'}EE 100%)`;
}

export function getBoardThemeColors(theme?: CosmeticItem): {
  bg: string;
  accent: string;
  dotFill: string;
  style: string;
} {
  if (!theme) {
    return { bg: '#0F1829', accent: '#334155', dotFill: '#E6EDF7', style: 'default' };
  }
  return {
    bg: theme.colorHex,
    accent: theme.secondaryHex ?? '#334155',
    dotFill: theme.style === 'carbon' ? '#FEF3C7' : theme.style === 'velvet' ? '#D1FAE5' : '#E6EDF7',
    style: theme.style ?? 'default',
  };
}

export const COSMETIC_CATEGORY_TABS: Array<{ id: CosmeticType; label: string }> = [
  { id: 'LINE_SKIN', label: 'Line Skins' },
  { id: 'HOME_EFFECT', label: 'Home Effects' },
  { id: 'EMOTE_PACK', label: 'Emote Packs' },
  { id: 'BADGE_FRAME', label: 'Badge Frames' },
  { id: 'TITLE', label: 'Titles' },
  { id: 'BOARD_THEME', label: 'Board Themes' },
  { id: 'VICTORY_BANNER', label: 'Victory Banners' },
];
