import { calculateStreak } from './srs.ts';
import type { GradeRating, TopicCard } from '../types/topic.ts';

export type AchievementId =
  | 'first_recall'
  | 'streak_3'
  | 'precision_100'
  | 'streak_7'
  | 'memory_lock_30'
  | 'mythic_architect';

export type MilestoneThemeId =
  | 'default'
  | 'glacier_cyan'
  | 'emerald_matrix'
  | 'electric_blue'
  | 'royal_gold'
  | 'obsidian_violet';

export type AccentThemeId = MilestoneThemeId | 'custom';

export type AvatarId = 'default' | 'flame' | 'sharp_mind' | 'neural_crown' | 'mythic_core';

export type RankTitleValue =
  | 'Recall Learner'
  | 'Apprentice Learner'
  | 'Recall Explorer'
  | 'Recall Master'
  | 'Memory Guardian'
  | 'Memory Architect'
  | 'Grandmaster'
  | 'Mythic Architect'
  | 'Apex Sovereign';

export const FINAL_MILESTONE_ID: AchievementId = 'mythic_architect';
export const ALL_MILESTONE_IDS: AchievementId[] = [
  'first_recall',
  'streak_3',
  'precision_100',
  'streak_7',
  'memory_lock_30',
  'mythic_architect',
];
export const INACTIVITY_RESET_DAYS = 5;
export const MAX_STREAK_SHIELDS = 5;
export const MAX_INACTIVITY_BUFFER_DAYS = 6;
export const MAX_RECALL_SURGE_CHARGES = 5;
export const RECALL_SURGE_BONUS_XP = 50;

export type XpBenefitId = 'streak_shield' | 'inactivity_buffer' | 'recall_surge';

export interface XpShopItem {
  id: XpBenefitId;
  title: string;
  cost: number;
  emoji: string;
  shortTag: string;
  description: string;
  maxStack: number;
}

export const XP_SHOP_ITEMS: XpShopItem[] = [
  {
    id: 'streak_shield',
    title: '1-Day Streak Shield',
    cost: 250,
    emoji: '🛡️',
    shortTag: 'Auto-protects missed day',
    description: 'Absorbs one missed day so your streak stays intact.',
    maxStack: MAX_STREAK_SHIELDS,
  },
  {
    id: 'inactivity_buffer',
    title: 'Grace Buffer (+2d)',
    cost: 400,
    emoji: '⏳',
    shortTag: '+2d milestone buffer',
    description: 'Extends the 5-day inactivity reset threshold by 2 days.',
    maxStack: MAX_INACTIVITY_BUFFER_DAYS / 2,
  },
  {
    id: 'recall_surge',
    title: '+50 XP Recall Surge',
    cost: 200,
    emoji: '⚡',
    shortTag: 'Next Good/Easy recall',
    description: 'Adds +50 bonus XP to your next Good or Easy recall.',
    maxStack: MAX_RECALL_SURGE_CHARGES,
  },
];

export type AccentColorId =
  | 'cyan'
  | 'emerald'
  | 'violet'
  | 'amber'
  | 'blue'
  | 'coral'
  | 'aqua'
  | 'rose';

/** Accepts either a built-in swatch id or a validated #RRGGBB custom hex color */
export type ColorValue = AccentColorId | `#${string}`;

export interface AccentColorOption {
  id: AccentColorId;
  name: string;
  hex: string;
  swatchClass: string;
}

export interface ColorPairPreset {
  id: string;
  name: string;
  primary: AccentColorId;
  secondary: AccentColorId;
}

export interface CustomColorPair {
  id: string;
  name: string;
  primaryHex: string;
  secondaryHex: string;
}

export const ACCENT_COLOR_OPTIONS: AccentColorOption[] = [
  { id: 'cyan', name: 'Electric Cyan', hex: '#00E5FF', swatchClass: 'bg-[#00E5FF]' },
  { id: 'emerald', name: 'Neon Emerald', hex: '#00E676', swatchClass: 'bg-[#00E676]' },
  { id: 'violet', name: 'Vivid Violet', hex: '#9D3DFF', swatchClass: 'bg-[#9D3DFF]' },
  { id: 'amber', name: 'Vivid Amber', hex: '#FF9F0A', swatchClass: 'bg-[#FF9F0A]' },
  { id: 'blue', name: 'Electric Blue', hex: '#2E8BFF', swatchClass: 'bg-[#2E8BFF]' },
  { id: 'coral', name: 'Vibrant Coral', hex: '#FF5A36', swatchClass: 'bg-[#FF5A36]' },
  { id: 'aqua', name: 'Hyper Aqua', hex: '#00FFC8', swatchClass: 'bg-[#00FFC8]' },
  { id: 'rose', name: 'Electric Rose', hex: '#FF3B8D', swatchClass: 'bg-[#FF3B8D]' },
];

export const COLOR_PAIR_PRESETS: ColorPairPreset[] = [
  { id: 'cyan_emerald', name: 'Cyan + Emerald', primary: 'cyan', secondary: 'emerald' },
  { id: 'violet_amber', name: 'Violet + Amber', primary: 'violet', secondary: 'amber' },
  { id: 'blue_coral', name: 'Electric Blue + Coral', primary: 'blue', secondary: 'coral' },
  { id: 'emerald_cyan', name: 'Emerald + Cyan', primary: 'emerald', secondary: 'cyan' },
];

export const DEFAULT_PRIMARY_COLOR: AccentColorId = 'cyan';
export const DEFAULT_SECONDARY_COLOR: AccentColorId = 'emerald';

export const VALID_COLOR_IDS = new Set<string>(ACCENT_COLOR_OPTIONS.map((c) => c.id));

export function isValidHexColor(value: unknown): value is `#${string}` {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value.trim());
}

export function normalizeHexColor(value: unknown, fallback: string): string {
  if (isValidHexColor(value)) {
    return value.trim().toUpperCase();
  }
  return fallback;
}

export function isValidColorValue(value: unknown, allowCustomHex: boolean): value is ColorValue {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (VALID_COLOR_IDS.has(trimmed)) return true;
  if (allowCustomHex && isValidHexColor(trimmed)) return true;
  return false;
}

export function sanitizeCustomColorPairs(raw: unknown): CustomColorPair[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const clean: CustomColorPair[] = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim().slice(0, 64) : '';
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 32) : '';
    const primaryHex = isValidHexColor(rec.primaryHex) ? rec.primaryHex.trim().toUpperCase() : '';
    const secondaryHex = isValidHexColor(rec.secondaryHex)
      ? rec.secondaryHex.trim().toUpperCase()
      : '';
    if (!id || !name || !primaryHex || !secondaryHex || seen.has(id)) continue;
    seen.add(id);
    clean.push({ id, name, primaryHex, secondaryHex });
    if (clean.length >= 6) break;
  }
  return clean;
}

export const THEME_TO_COLOR_PAIR: Record<
  MilestoneThemeId,
  { primary: ColorValue; secondary: ColorValue }
> = {
  default: { primary: DEFAULT_PRIMARY_COLOR, secondary: DEFAULT_SECONDARY_COLOR },
  glacier_cyan: { primary: '#38E8FF', secondary: '#94A3B8' },
  emerald_matrix: { primary: '#00E676', secondary: '#5EEAD4' },
  electric_blue: { primary: '#2E8BFF', secondary: '#38BDF8' },
  royal_gold: { primary: '#FF9F0A', secondary: '#FACC15' },
  obsidian_violet: { primary: '#9D3DFF', secondary: '#E879F9' },
};

export interface ThemeOption {
  id: MilestoneThemeId;
  name: string;
  milestoneLabel: string;
  primaryHex: string;
  secondaryHex: string;
  requiredAchievement: AchievementId | null;
}

export interface AvatarOption {
  id: AvatarId;
  name: string;
  requiredAchievement: AchievementId | null;
}

export interface TitleOption {
  value: RankTitleValue;
  requiredAchievement: AchievementId | null;
}

export interface AchievementGift {
  themeId?: MilestoneThemeId;
  themeLabel?: string;
  avatarId?: AvatarId;
  rankTitle?: RankTitleValue;
  bonusRankTitle?: RankTitleValue;
  effectLabel?: string;
  unlocksCustomColorMix?: boolean;
  summary: string;
  mysteryHint: string;
}

export interface AchievementDefinition {
  id: AchievementId;
  milestoneNumber: number;
  title: string;
  description: string;
  xpBonus: number;
  accent: 'cyan' | 'emerald' | 'amber' | 'violet';
  gift: AchievementGift;
}

export const THEME_OPTIONS: ThemeOption[] = [
  {
    id: 'default',
    name: 'Obsidian Cyan',
    milestoneLabel: 'Starter Default',
    primaryHex: '#00E5FF',
    secondaryHex: '#00E676',
    requiredAchievement: null,
  },
  {
    id: 'glacier_cyan',
    name: 'Glacier Cyan & Slate',
    milestoneLabel: 'Milestone 1',
    primaryHex: '#38E8FF',
    secondaryHex: '#94A3B8',
    requiredAchievement: 'first_recall',
  },
  {
    id: 'emerald_matrix',
    name: 'Neon Emerald & Mint',
    milestoneLabel: 'Milestone 2',
    primaryHex: '#00E676',
    secondaryHex: '#5EEAD4',
    requiredAchievement: 'streak_3',
  },
  {
    id: 'electric_blue',
    name: 'Electric Blue & Sky',
    milestoneLabel: 'Milestone 3',
    primaryHex: '#2E8BFF',
    secondaryHex: '#38BDF8',
    requiredAchievement: 'precision_100',
  },
  {
    id: 'royal_gold',
    name: 'Royal Amber & Gold',
    milestoneLabel: 'Milestone 4',
    primaryHex: '#FF9F0A',
    secondaryHex: '#FACC15',
    requiredAchievement: 'streak_7',
  },
  {
    id: 'obsidian_violet',
    name: 'Ultraviolet & Orchid',
    milestoneLabel: 'Milestone 5',
    primaryHex: '#9D3DFF',
    secondaryHex: '#E879F9',
    requiredAchievement: 'memory_lock_30',
  },
];

export const AVATAR_OPTIONS: AvatarOption[] = [
  { id: 'default', name: 'Forge Crest', requiredAchievement: null },
  { id: 'flame', name: 'Animated Flame', requiredAchievement: 'streak_3' },
  { id: 'sharp_mind', name: 'Sharp Mind', requiredAchievement: 'precision_100' },
  { id: 'neural_crown', name: 'Neural Crown', requiredAchievement: 'memory_lock_30' },
  { id: 'mythic_core', name: 'Mythic Core', requiredAchievement: 'mythic_architect' },
];

export const TITLE_OPTIONS: TitleOption[] = [
  { value: 'Recall Learner', requiredAchievement: null },
  { value: 'Apprentice Learner', requiredAchievement: 'first_recall' },
  { value: 'Recall Explorer', requiredAchievement: 'streak_3' },
  { value: 'Recall Master', requiredAchievement: 'precision_100' },
  { value: 'Memory Guardian', requiredAchievement: 'streak_7' },
  { value: 'Memory Architect', requiredAchievement: 'streak_7' },
  { value: 'Grandmaster', requiredAchievement: 'memory_lock_30' },
  { value: 'Mythic Architect', requiredAchievement: 'mythic_architect' },
  { value: 'Apex Sovereign', requiredAchievement: 'mythic_architect' },
];

export const ACHIEVEMENTS: AchievementDefinition[] = [
  {
    id: 'first_recall',
    milestoneNumber: 1,
    title: 'First Recall',
    description: 'Complete your first active recall session',
    xpBonus: 25,
    accent: 'cyan',
    gift: {
      rankTitle: 'Apprentice Learner',
      themeId: 'glacier_cyan',
      themeLabel: 'Glacier Cyan & Slate',
      summary: 'Title: Apprentice Learner + Theme: Glacier Cyan & Slate',
      mysteryHint: 'Apprentice Rank Title + Glacier Cyan Theme Pair',
    },
  },
  {
    id: 'streak_3',
    milestoneNumber: 2,
    title: '3-Day Streak',
    description: 'Review consistently for 3 consecutive days',
    xpBonus: 50,
    accent: 'emerald',
    gift: {
      rankTitle: 'Recall Explorer',
      avatarId: 'flame',
      themeId: 'emerald_matrix',
      themeLabel: 'Neon Emerald & Mint',
      summary: 'Title: Recall Explorer + Avatar: Animated Flame (🔥) + Theme: Neon Emerald & Mint',
      mysteryHint: 'Recall Explorer Title + Animated Flame Avatar + Neon Emerald Theme',
    },
  },
  {
    id: 'precision_100',
    milestoneNumber: 3,
    title: '100% Keyword Precision',
    description: 'Match every keyword in a single recall check',
    xpBonus: 75,
    accent: 'cyan',
    gift: {
      rankTitle: 'Recall Master',
      avatarId: 'sharp_mind',
      themeId: 'electric_blue',
      themeLabel: 'Electric Blue & Sky',
      effectLabel: 'Perfect Recall Particle Burst',
      summary: 'Title: Recall Master + Avatar: Sharp Mind + Theme: Electric Blue & Sky + Particle Burst',
      mysteryHint: 'Recall Master Title + Sharp Mind Avatar + Electric Blue Theme',
    },
  },
  {
    id: 'streak_7',
    milestoneNumber: 4,
    title: '7-Day Unbroken Streak',
    description: 'Maintain an active recall streak for 7 straight days',
    xpBonus: 100,
    accent: 'amber',
    gift: {
      rankTitle: 'Memory Architect',
      bonusRankTitle: 'Memory Guardian',
      themeId: 'royal_gold',
      themeLabel: 'Royal Amber & Gold',
      summary: 'Titles: Memory Guardian & Memory Architect + Theme: Royal Amber & Gold',
      mysteryHint: 'Streak Guardian & Architect Titles + Royal Amber Theme',
    },
  },
  {
    id: 'memory_lock_30',
    milestoneNumber: 5,
    title: '5 Topics Mastered / 30-Day Memory Lock',
    description: 'Master 5 topics (Stage 5+) or lock any topic into a 30+ day interval',
    xpBonus: 200,
    accent: 'violet',
    gift: {
      rankTitle: 'Grandmaster',
      avatarId: 'neural_crown',
      themeId: 'obsidian_violet',
      themeLabel: 'Ultraviolet & Orchid',
      summary: 'Title: Grandmaster + Avatar: Neural Crown + Theme: Ultraviolet & Orchid',
      mysteryHint: 'Grandmaster Rank + Neural Crown Avatar + Ultraviolet Theme',
    },
  },
  {
    id: 'mythic_architect',
    milestoneNumber: 6,
    title: '25 Recalls Forged',
    description: 'Complete 25 active recall sessions across your topics',
    xpBonus: 300,
    accent: 'violet',
    gift: {
      rankTitle: 'Mythic Architect',
      bonusRankTitle: 'Apex Sovereign',
      avatarId: 'mythic_core',
      unlocksCustomColorMix: true,
      summary:
        'Titles: Mythic Architect & Apex Sovereign + Avatar: Mythic Core + Custom Color Mixing Studio',
      mysteryHint: 'Mythic Architect & Apex Sovereign + Mythic Core Avatar + Custom Color Studio',
    },
  },
];

export const VALID_ACHIEVEMENT_IDS = new Set<string>(ACHIEVEMENTS.map((a) => a.id));

export const VALID_THEME_IDS = new Set<string>([
  ...THEME_OPTIONS.map((t) => t.id),
  'custom',
]);
export const VALID_AVATAR_IDS = new Set<string>(AVATAR_OPTIONS.map((a) => a.id));
export const VALID_TITLES = new Set<string>(TITLE_OPTIONS.map((t) => t.value));

export interface ParsedAppPreferences {
  equippedTheme: AccentThemeId;
  equippedAvatar: AvatarId;
  equippedTitle: RankTitleValue;
  primaryColor: ColorValue;
  secondaryColor: ColorValue;
  customColorPairs: CustomColorPair[];
  customColorMixUnlocked: boolean;
  coveredTopicIds: string[];
  xpSpent: number;
  streakShields: number;
  inactivityBufferDays: number;
  recallSurgeCharges: number;
  soundEnabled: boolean;
}

/**
 * Enforces the strict sequential milestone ladder (Milestone 1 -> 2 -> 3 -> 4 -> 5 -> 6).
 * Stops at the very first locked milestone so a higher milestone (e.g. Milestone 5 Grandmaster)
 * can NEVER appear unlocked while any lower milestone (e.g. Milestones 2, 3, or 4) is still locked.
 */
export function sanitizeSequentialAchievements(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const source = raw as Record<string, unknown>;
  const clean: Record<string, string> = {};

  for (const def of ACHIEVEMENTS) {
    const val = source[def.id];
    if (typeof val === 'string' && val.length <= 40 && Number.isFinite(Date.parse(val))) {
      clean[def.id] = val;
    } else {
      // Strict sequential rule: halt immediately at the first locked milestone
      break;
    }
  }

  return clean;
}

export function hasAchievementGapOrInvalidIds(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  const sourceKeys = Object.keys(raw as Record<string, unknown>);
  if (sourceKeys.length === 0) return false;
  const clean = sanitizeSequentialAchievements(raw);
  const cleanKeys = Object.keys(clean);
  if (sourceKeys.length !== cleanKeys.length) return true;
  return sourceKeys.some((k) => !(k in clean));
}

export function getHighestValidRewards(unlockedAchievements: Record<string, string>): {
  themeId: MilestoneThemeId;
  avatarId: AvatarId;
  title: RankTitleValue;
} {
  const clean = sanitizeSequentialAchievements(unlockedAchievements);

  let themeId: MilestoneThemeId = 'default';
  for (const opt of THEME_OPTIONS) {
    if (!opt.requiredAchievement || Boolean(clean[opt.requiredAchievement])) {
      themeId = opt.id;
    }
  }

  let avatarId: AvatarId = 'default';
  for (const opt of AVATAR_OPTIONS) {
    if (!opt.requiredAchievement || Boolean(clean[opt.requiredAchievement])) {
      avatarId = opt.id;
    }
  }

  let title: RankTitleValue = 'Recall Learner';
  for (const opt of TITLE_OPTIONS) {
    if (!opt.requiredAchievement || Boolean(clean[opt.requiredAchievement])) {
      title = opt.value;
    }
  }

  return { themeId, avatarId, title };
}

export function parseAppPreferences(
  raw: Record<string, unknown> | undefined | null,
  rawUnlockedAchievements: Record<string, string>
): ParsedAppPreferences {
  const safeRaw = raw && typeof raw === 'object' ? raw : {};
  const unlockedAchievements = sanitizeSequentialAchievements(rawUnlockedAchievements);
  const highestValid = getHighestValidRewards(unlockedAchievements);

  // Milestone 6 (Mythic Architect — 25 Recalls Forged) unlocks the Custom Color Mixing Studio
  const customColorMixUnlocked = Boolean(unlockedAchievements[FINAL_MILESTONE_ID]);

  const rawThemeInput =
    typeof safeRaw.equippedTheme === 'string' ? safeRaw.equippedTheme.trim() : '';
  // Gracefully map legacy cyber_cyan theme id to Milestone 1 glacier_cyan
  const normalizedThemeId = rawThemeInput === 'cyber_cyan' ? 'glacier_cyan' : rawThemeInput;

  const rawPrimary = typeof safeRaw.primaryColor === 'string' ? safeRaw.primaryColor.trim() : '';
  const rawSecondary =
    typeof safeRaw.secondaryColor === 'string' ? safeRaw.secondaryColor.trim() : '';

  let equippedTheme: AccentThemeId = 'default';
  let primaryColor: ColorValue = DEFAULT_PRIMARY_COLOR;
  let secondaryColor: ColorValue = DEFAULT_SECONDARY_COLOR;

  if (!normalizedThemeId) {
    equippedTheme = 'default';
    primaryColor = DEFAULT_PRIMARY_COLOR;
    secondaryColor = DEFAULT_SECONDARY_COLOR;
  } else if (normalizedThemeId === 'custom' && customColorMixUnlocked) {
    equippedTheme = 'custom';
    primaryColor = isValidColorValue(rawPrimary, true)
      ? isValidHexColor(rawPrimary)
        ? (rawPrimary.toUpperCase() as ColorValue)
        : (rawPrimary as AccentColorId)
      : DEFAULT_PRIMARY_COLOR;
    secondaryColor = isValidColorValue(rawSecondary, true)
      ? isValidHexColor(rawSecondary)
        ? (rawSecondary.toUpperCase() as ColorValue)
        : (rawSecondary as AccentColorId)
      : DEFAULT_SECONDARY_COLOR;
  } else {
    const themeOpt = THEME_OPTIONS.find((t) => t.id === normalizedThemeId);
    const isThemeUnlocked =
      Boolean(themeOpt) &&
      (!themeOpt!.requiredAchievement ||
        Boolean(unlockedAchievements[themeOpt!.requiredAchievement]));

    if (themeOpt && isThemeUnlocked) {
      equippedTheme = themeOpt.id;
      const pair = THEME_TO_COLOR_PAIR[themeOpt.id];
      primaryColor = pair.primary;
      secondaryColor = pair.secondary;
    } else {
      // Invalid/locked equipped theme reverts to the highest valid unlocked milestone theme
      equippedTheme = highestValid.themeId;
      const fallbackPair = THEME_TO_COLOR_PAIR[highestValid.themeId];
      primaryColor = fallbackPair.primary;
      secondaryColor = fallbackPair.secondary;
    }
  }

  const customColorPairs = sanitizeCustomColorPairs(safeRaw.customColorPairs);

  const rawAvatar = typeof safeRaw.equippedAvatar === 'string' ? safeRaw.equippedAvatar.trim() : '';
  const avatarOpt = AVATAR_OPTIONS.find((a) => a.id === rawAvatar);
  const equippedAvatar: AvatarId = !rawAvatar
    ? 'default'
    : avatarOpt &&
        (!avatarOpt.requiredAchievement || Boolean(unlockedAchievements[avatarOpt.requiredAchievement]))
      ? avatarOpt.id
      : highestValid.avatarId;

  const rawTitle = typeof safeRaw.equippedTitle === 'string' ? safeRaw.equippedTitle.trim() : '';
  const titleOpt = TITLE_OPTIONS.find((t) => t.value === rawTitle);
  // Strictly validate equippedTitle; locked titles revert to highest valid unlocked milestone title
  const equippedTitle: RankTitleValue = !rawTitle
    ? 'Recall Learner'
    : titleOpt &&
        (!titleOpt.requiredAchievement || Boolean(unlockedAchievements[titleOpt.requiredAchievement]))
      ? titleOpt.value
      : highestValid.title;

  const coveredTopicIds = Array.isArray(safeRaw.coveredTopicIds)
    ? safeRaw.coveredTopicIds
        .filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 120)
        .slice(0, 500)
    : [];

  const xpSpent = Math.max(0, Math.min(10_000_000, Math.floor(Number(safeRaw.xpSpent) || 0)));
  const streakShields = Math.max(
    0,
    Math.min(MAX_STREAK_SHIELDS, Math.floor(Number(safeRaw.streakShields) || 0))
  );
  const inactivityBufferDays = Math.max(
    0,
    Math.min(MAX_INACTIVITY_BUFFER_DAYS, Math.floor(Number(safeRaw.inactivityBufferDays) || 0))
  );
  const recallSurgeCharges = Math.max(
    0,
    Math.min(MAX_RECALL_SURGE_CHARGES, Math.floor(Number(safeRaw.recallSurgeCharges) || 0))
  );
  const soundEnabled =
    typeof safeRaw.soundEnabled === 'boolean' ? safeRaw.soundEnabled : true;

  return {
    equippedTheme,
    equippedAvatar,
    equippedTitle,
    primaryColor,
    secondaryColor,
    customColorPairs,
    customColorMixUnlocked,
    coveredTopicIds,
    xpSpent,
    streakShields,
    inactivityBufferDays,
    recallSurgeCharges,
    soundEnabled,
  };
}

/**
 * Calculates whole calendar days between two YYYY-MM-DD date keys (UTC-normalized to avoid DST drift).
 */
export function daysBetweenDateKeys(olderDateKey: string, newerDateKey: string): number {
  const parseKey = (key: string): number | null => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key);
    if (!match) return null;
    return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  };
  const olderMs = parseKey(olderDateKey);
  const newerMs = parseKey(newerDateKey);
  if (olderMs === null || newerMs === null) return 0;
  return Math.floor((newerMs - olderMs) / 86_400_000);
}

/**
 * Offsets a YYYY-MM-DD date key by deltaDays (negative for past dates).
 */
export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function deriveLatestActivityDate(activityLog: Record<string, number>): string | null {
  let latest: string | null = null;
  for (const [dateKey, count] of Object.entries(activityLog || {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) continue;
    if (count > 0 && (!latest || dateKey > latest)) {
      latest = dateKey;
    }
  }
  return latest;
}

export interface InactivityResetEvaluation {
  didReset: boolean;
  inactiveDays: number;
  effectiveResetDays: number;
  protectedByBuffer: boolean;
  relockedIds: AchievementId[];
  nextStreakDays: number;
  nextAchievements: Record<string, string>;
  nextAppPreferences: Record<string, unknown>;
}

/**
 * Enforces the strict 5-Day Inactivity Milestone Reset rule (extended by any purchased Grace Buffer):
 * - Resets streakDays to 0 and relocks ALL 6 milestones (including Grandmaster & Mythic Architect).
 * - Force-reverts equippedTheme, primaryColor, secondaryColor, equippedTitle, and equippedAvatar
 *   cleanly back to starter defaults (Obsidian Cyan, Forge Crest, Recall Learner).
 */
export function evaluateInactivityReset(params: {
  lastActivityDate: string | null;
  todayDateKey: string;
  streakDays: number;
  achievements: Record<string, string>;
  appPreferences: Record<string, unknown>;
  inactivityBufferDays?: number;
  forceCheckEquipped?: boolean;
}): InactivityResetEvaluation {
  const {
    lastActivityDate,
    todayDateKey,
    streakDays,
    achievements,
    appPreferences,
    inactivityBufferDays,
    forceCheckEquipped = false,
  } = params;

  const safePrefs = appPreferences && typeof appPreferences === 'object' ? appPreferences : {};
  const resolvedBufferDays = Math.max(
    0,
    Math.min(
      MAX_INACTIVITY_BUFFER_DAYS,
      Math.floor(
        typeof inactivityBufferDays === 'number'
          ? inactivityBufferDays
          : Number(safePrefs.inactivityBufferDays) || 0
      )
    )
  );
  const effectiveResetDays = INACTIVITY_RESET_DAYS + resolvedBufferDays;

  if (!lastActivityDate || !/^\d{4}-\d{2}-\d{2}$/.test(lastActivityDate)) {
    return {
      didReset: false,
      inactiveDays: 0,
      effectiveResetDays,
      protectedByBuffer: false,
      relockedIds: [],
      nextStreakDays: streakDays,
      nextAchievements: achievements,
      nextAppPreferences: appPreferences,
    };
  }

  const inactiveDays = daysBetweenDateKeys(lastActivityDate, todayDateKey);
  if (inactiveDays < effectiveResetDays) {
    return {
      didReset: false,
      inactiveDays: Math.max(0, inactiveDays),
      effectiveResetDays,
      protectedByBuffer: resolvedBufferDays > 0 && inactiveDays >= INACTIVITY_RESET_DAYS,
      relockedIds: [],
      nextStreakDays: streakDays,
      nextAchievements: achievements,
      nextAppPreferences: appPreferences,
    };
  }

  const relockedIds = ACHIEVEMENTS.map((a) => a.id).filter((id) => Boolean(achievements[id]));
  const hasAnyAchievement = Object.keys(achievements || {}).length > 0;

  const rawTheme = typeof safePrefs.equippedTheme === 'string' ? safePrefs.equippedTheme : 'default';
  const rawAvatar = typeof safePrefs.equippedAvatar === 'string' ? safePrefs.equippedAvatar : 'default';
  const rawTitle =
    typeof safePrefs.equippedTitle === 'string' ? safePrefs.equippedTitle : 'Recall Learner';
  const rawPrimary =
    typeof safePrefs.primaryColor === 'string' ? safePrefs.primaryColor.trim() : DEFAULT_PRIMARY_COLOR;
  const rawSecondary =
    typeof safePrefs.secondaryColor === 'string'
      ? safePrefs.secondaryColor.trim()
      : DEFAULT_SECONDARY_COLOR;

  const hasNonDefaultEquipped =
    rawTheme !== 'default' ||
    rawAvatar !== 'default' ||
    rawTitle !== 'Recall Learner' ||
    rawPrimary !== DEFAULT_PRIMARY_COLOR ||
    rawSecondary !== DEFAULT_SECONDARY_COLOR;

  const needsReset =
    streakDays > 0 ||
    hasAnyAchievement ||
    hasNonDefaultEquipped ||
    resolvedBufferDays > 0 ||
    forceCheckEquipped;

  if (!needsReset) {
    return {
      didReset: false,
      inactiveDays,
      effectiveResetDays,
      protectedByBuffer: false,
      relockedIds: [],
      nextStreakDays: 0,
      nextAchievements: {},
      nextAppPreferences: safePrefs,
    };
  }

  const nextAppPreferences: Record<string, unknown> = {
    ...safePrefs,
    equippedTheme: 'default',
    equippedAvatar: 'default',
    equippedTitle: 'Recall Learner',
    primaryColor: DEFAULT_PRIMARY_COLOR,
    secondaryColor: DEFAULT_SECONDARY_COLOR,
    inactivityBufferDays: 0,
  };

  return {
    didReset: true,
    inactiveDays,
    effectiveResetDays,
    protectedByBuffer: false,
    relockedIds,
    nextStreakDays: 0,
    nextAchievements: {},
    nextAppPreferences,
  };
}

export function getMilestoneProgress(
  id: AchievementId,
  topics: TopicCard[],
  activityLog: Record<string, number>,
  virtualToday: Date,
  activeStreakDays: number
): { current: number; target: number; label: string } {
  const totalHistoryReviews = topics.reduce((sum, t) => sum + t.history.length, 0);
  const currentStreak = Math.max(0, activeStreakDays);
  const masteredCount = topics.filter((t) => t.stage >= 5).length;
  const maxInterval = topics.reduce((max, t) => Math.max(max, t.intervalDays), 0);
  const has100 = topics.some((t) =>
    t.history.some((h) => h.matchPercent >= 100 && h.totalKeywords > 0)
  );
  void activityLog;
  void virtualToday;

  switch (id) {
    case 'first_recall':
      return {
        current: Math.min(1, totalHistoryReviews),
        target: 1,
        label: `${Math.min(1, totalHistoryReviews)}/1 recall`,
      };
    case 'streak_3':
      return {
        current: Math.min(3, currentStreak),
        target: 3,
        label: `${Math.min(3, currentStreak)}/3 days`,
      };
    case 'precision_100':
      return {
        current: has100 ? 1 : 0,
        target: 1,
        label: has100 ? '100% matched' : 'Hit 100% match',
      };
    case 'streak_7':
      return {
        current: Math.min(7, currentStreak),
        target: 7,
        label: `${Math.min(7, currentStreak)}/7 days`,
      };
    case 'memory_lock_30': {
      const masteredPct = Math.min(1, masteredCount / 5);
      const lockPct = Math.min(1, maxInterval / 30);
      const bestPct = Math.max(masteredPct, lockPct);
      return {
        current: Math.round(bestPct * 100),
        target: 100,
        label: `${Math.min(5, masteredCount)}/5 mastered · ${Math.min(30, maxInterval)}/30d lock`,
      };
    }
    case 'mythic_architect':
      return {
        current: Math.min(25, totalHistoryReviews),
        target: 25,
        label: `${Math.min(25, totalHistoryReviews)}/25 recalls`,
      };
  }
}

export function calculateGradeXp(rating: GradeRating, matchPercent: number): number {
  const base: Record<GradeRating, number> = {
    again: 5,
    hard: 10,
    good: 20,
    easy: 30,
  };
  const precisionBonus = matchPercent >= 90 ? 10 : 0;
  return base[rating] + precisionBonus;
}

export function getMasteryLevelInfo(xp: number): {
  level: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPercent: number;
} {
  const safeXp = Math.max(0, Math.floor(xp || 0));
  const xpPerLevel = 150;
  const level = Math.floor(safeXp / xpPerLevel) + 1;
  const currentLevelXp = safeXp % xpPerLevel;
  return {
    level,
    currentLevelXp,
    nextLevelXp: xpPerLevel,
    progressPercent: Math.round((currentLevelXp / xpPerLevel) * 100),
  };
}

export function evaluateAchievements(
  topics: TopicCard[],
  activityLog: Record<string, number>,
  virtualToday: Date,
  existingUnlocked: Record<string, string>,
  latestMatchPercent?: number,
  explicitStreakDays?: number
): {
  unlockedMap: Record<string, string>;
  newlyUnlocked: AchievementDefinition[];
  bonusXp: number;
  currentStreak: number;
} {
  const nowIso = new Date().toISOString();
  // Always start from strictly sequential existing unlocks (1 -> 2 -> 3 -> 4 -> 5 -> 6)
  const unlockedMap: Record<string, string> = sanitizeSequentialAchievements(existingUnlocked);
  const newlyUnlocked: AchievementDefinition[] = [];

  const totalHistoryReviews = topics.reduce((sum, t) => sum + t.history.length, 0);
  const computedLogStreak = calculateStreak(activityLog, virtualToday);
  const currentStreak =
    typeof explicitStreakDays === 'number'
      ? Math.max(0, Math.floor(explicitStreakDays))
      : computedLogStreak;
  const masteredCount = topics.filter((t) => t.stage >= 5).length;
  const has30DayLock = topics.some((t) => t.intervalDays >= 30);
  const has100Precision =
    (typeof latestMatchPercent === 'number' && latestMatchPercent >= 100) ||
    topics.some((t) => t.history.some((h) => h.matchPercent >= 100 && h.totalKeywords > 0));

  const conditions: Record<AchievementId, boolean> = {
    first_recall: totalHistoryReviews >= 1,
    streak_3: currentStreak >= 3,
    precision_100: has100Precision,
    streak_7: currentStreak >= 7,
    memory_lock_30: masteredCount >= 5 || has30DayLock,
    mythic_architect: totalHistoryReviews >= 25,
  };

  let bonusXp = 0;
  for (const def of ACHIEVEMENTS) {
    if (unlockedMap[def.id]) {
      continue;
    }
    if (conditions[def.id]) {
      unlockedMap[def.id] = nowIso;
      newlyUnlocked.push(def);
      bonusXp += def.xpBonus;
    } else {
      // Strict sequential progression: cannot unlock Milestone N+1 while Milestone N is still locked
      break;
    }
  }

  return {
    unlockedMap,
    newlyUnlocked,
    bonusXp,
    currentStreak,
  };
}

/**
 * Reconciles saved achievements against actual user data in strict sequential order (1 -> 6).
 * Prevents contradictory UI states (e.g. 14/25 recalls showing Unlocked / 100%) if an earlier
 * test unlock or deleted cards left a milestone unlocked without meeting its real target.
 */
export function reconcileAchievementsWithProgress(params: {
  achievements: Record<string, string>;
  topics: TopicCard[];
  activityLog: Record<string, number>;
  virtualToday: Date;
  activeStreakDays: number;
  bestStreakDays?: number;
}): {
  reconciled: Record<string, string>;
  changed: boolean;
} {
  const {
    achievements,
    topics,
    activityLog,
    virtualToday,
    activeStreakDays,
    bestStreakDays = 0,
  } = params;

  const sequential = sanitizeSequentialAchievements(achievements);
  const reconciled: Record<string, string> = {};
  const effectiveStreakForEarned = Math.max(activeStreakDays, bestStreakDays);

  for (const def of ACHIEVEMENTS) {
    const unlockedAt = sequential[def.id];
    if (!unlockedAt) {
      break;
    }
    const progress = getMilestoneProgress(
      def.id,
      topics,
      activityLog,
      virtualToday,
      effectiveStreakForEarned
    );
    if (progress.current < progress.target) {
      break;
    }
    reconciled[def.id] = unlockedAt;
  }

  const prevKeys = Object.keys(achievements || {});
  const nextKeys = Object.keys(reconciled);
  const changed =
    prevKeys.length !== nextKeys.length ||
    prevKeys.some((k) => !Object.prototype.hasOwnProperty.call(reconciled, k));

  return { reconciled, changed };
}

/**
 * Returns a concise, user-facing unlock requirement message for a locked milestone reward,
 * clearly reflecting both the milestone's exact target and the strict sequential ladder (1 -> 6).
 */
export function getLockedRequirementMessage(
  requiredAchievement: AchievementId | null | undefined,
  verifiedAchievements: Record<string, string>,
  options?: { forCustomColorMix?: boolean }
): string {
  if (!requiredAchievement) {
    return 'Locked — Complete earlier milestones to unlock.';
  }

  const idx = ACHIEVEMENTS.findIndex((a) => a.id === requiredAchievement);
  const previousUnlocked =
    idx <= 0 || Boolean(verifiedAchievements[ACHIEVEMENTS[idx - 1].id]);

  switch (requiredAchievement) {
    case 'first_recall':
      return 'Locked — Complete Milestone 1 (your first active recall session) first.';
    case 'streak_3':
      return previousUnlocked
        ? 'Locked — Reach a 3-day streak (Milestone 2) first.'
        : 'Locked — Reach a 3-day streak (Milestone 2) after completing Milestone 1.';
    case 'precision_100':
      return previousUnlocked
        ? 'Locked — Complete Milestone 3 (100% keyword precision) first.'
        : 'Locked — Complete Milestone 3 (100% keyword precision) after unlocking earlier stages.';
    case 'streak_7':
      return previousUnlocked
        ? 'Locked — Maintain a 7-day unbroken streak (Milestone 4) first.'
        : 'Locked — Maintain a 7-day unbroken streak (Milestone 4) after unlocking earlier stages.';
    case 'memory_lock_30':
      return previousUnlocked
        ? 'Locked — Master 5 topics or reach a 30-day interval (Milestone 5) first.'
        : 'Locked — Master 5 topics or reach a 30-day interval (Milestone 5) after unlocking earlier stages.';
    case 'mythic_architect':
      if (options?.forCustomColorMix) {
        return previousUnlocked
          ? 'Locked — Complete 25 recalls (Milestone 6) to unlock Custom Color Mixing.'
          : 'Locked — Complete 25 recalls (Milestone 6) after earlier milestones to unlock Custom Color Mixing.';
      }
      return previousUnlocked
        ? 'Locked — Complete 25 recalls (Milestone 6) first.'
        : 'Locked — Complete 25 recalls (Milestone 6) after earlier milestones to unlock.';
  }
}
