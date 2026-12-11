import {
  ACCENT_COLOR_OPTIONS,
  DEFAULT_PRIMARY_COLOR,
  DEFAULT_SECONDARY_COLOR,
  isValidHexColor,
  type AccentColorId,
} from './achievements.ts';

const PRESET_HEX_MAP: Record<AccentColorId, string> = Object.fromEntries(
  ACCENT_COLOR_OPTIONS.map((opt) => [opt.id, opt.hex])
) as Record<AccentColorId, string>;

export function resolveColorToHex(value: string | null | undefined, fallbackId: AccentColorId): string {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed in PRESET_HEX_MAP) {
      return PRESET_HEX_MAP[trimmed as AccentColorId];
    }
    if (isValidHexColor(trimmed)) {
      return trimmed.toUpperCase();
    }
  }
  return PRESET_HEX_MAP[fallbackId];
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return {
    r: Number.isFinite(r) ? r : 0,
    g: Number.isFinite(g) ? g : 229,
    b: Number.isFinite(b) ? b : 255,
  };
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${clamp(r).toString(16).padStart(2, '0')}${clamp(g)
    .toString(16)
    .padStart(2, '0')}${clamp(b).toString(16).padStart(2, '0')}`.toUpperCase();
}

function lightenHex(hex: string, ratio = 0.2): string {
  const { r, g, b } = hexToRgb(hex);
  return rgbToHex(r + (255 - r) * ratio, g + (255 - g) * ratio, b + (255 - b) * ratio);
}

/**
 * Computes WCAG 2.1 relative luminance and picks pure black or white ink
 * for maximum AA/AAA readability on top of any primary/secondary accent color.
 */
function pickReadableInk(hex: string): '#000000' | '#FFFFFF' {
  const { r, g, b } = hexToRgb(hex);
  const linearize = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const luminance = 0.2126 * linearize(r) + 0.7152 * linearize(g) + 0.0722 * linearize(b);
  return luminance > 0.36 ? '#000000' : '#FFFFFF';
}

/**
 * Applies live two-tone AMOLED CSS custom properties directly onto :root so
 * every page, button, badge, progress bar, heatmap square, and modal updates immediately.
 */
export function applyLiveThemeVariables(params: {
  primaryColor: string;
  secondaryColor: string;
  equippedTheme?: string;
}): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  const primaryHex = resolveColorToHex(params.primaryColor, DEFAULT_PRIMARY_COLOR);
  const secondaryHex = resolveColorToHex(params.secondaryColor, DEFAULT_SECONDARY_COLOR);

  const pRgb = hexToRgb(primaryHex);
  const sRgb = hexToRgb(secondaryHex);
  const pHover = lightenHex(primaryHex, 0.18);
  const sHover = lightenHex(secondaryHex, 0.18);
  const pInk = pickReadableInk(primaryHex);
  const sInk = pickReadableInk(secondaryHex);

  const props: Record<string, string> = {
    '--primary-accent': primaryHex,
    '--accent': primaryHex,
    '--accent-hover': pHover,
    '--accent-ink': pInk,
    '--accent-soft': `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.17)`,
    '--accent-border': `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.54)`,
    '--accent-glow': `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.36)`,
    '--accent-heat-1': `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.28)`,
    '--accent-heat-2': `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.54)`,
    '--accent-heat-3': `rgba(${pRgb.r}, ${pRgb.g}, ${pRgb.b}, 0.80)`,
    '--accent-heat-4': primaryHex,

    '--secondary-accent': secondaryHex,
    '--secondary': secondaryHex,
    '--secondary-hover': sHover,
    '--secondary-ink': sInk,
    '--secondary-soft': `rgba(${sRgb.r}, ${sRgb.g}, ${sRgb.b}, 0.16)`,
    '--secondary-border': `rgba(${sRgb.r}, ${sRgb.g}, ${sRgb.b}, 0.50)`,
    '--secondary-glow': `rgba(${sRgb.r}, ${sRgb.g}, ${sRgb.b}, 0.32)`,
  };

  for (const [key, val] of Object.entries(props)) {
    root.style.setProperty(key, val);
  }

  root.setAttribute('data-rf-primary', params.primaryColor);
  root.setAttribute('data-rf-secondary', params.secondaryColor);
  if (params.equippedTheme) {
    root.setAttribute('data-rf-theme', params.equippedTheme);
  }
}
