import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Check,
  ChevronDown,
  Lock,
  Palette,
  Plus,
  Sliders,
  Trash2,
} from 'lucide-react';
import {
  ACCENT_COLOR_OPTIONS,
  ACHIEVEMENTS,
  AVATAR_OPTIONS,
  COLOR_PAIR_PRESETS,
  DEFAULT_PRIMARY_COLOR,
  DEFAULT_SECONDARY_COLOR,
  FINAL_MILESTONE_ID,
  getLockedRequirementMessage,
  getMasteryLevelInfo,
  getMilestoneProgress,
  INACTIVITY_RESET_DAYS,
  isValidHexColor,
  MAX_INACTIVITY_BUFFER_DAYS,
  MAX_RECALL_SURGE_CHARGES,
  MAX_STREAK_SHIELDS,
  reconcileAchievementsWithProgress,
  THEME_OPTIONS,
  TITLE_OPTIONS,
  XP_SHOP_ITEMS,
  type AccentColorId,
  type AccentThemeId,
  type AchievementDefinition,
  type AvatarId,
  type ColorValue,
  type CustomColorPair,
  type MilestoneThemeId,
  type RankTitleValue,
  type XpBenefitId,
} from '../lib/achievements';
import { resolveColorToHex } from '../lib/themeColors';
import type { TopicCard } from '../types/topic';
import { AvatarBadge } from './AvatarBadge';

const COLOR_SWATCH_BY_ID: Record<AccentColorId, string> = Object.fromEntries(
  ACCENT_COLOR_OPTIONS.map((opt) => [opt.id, opt.swatchClass])
) as Record<AccentColorId, string>;

function selectPreviewItems<T>(
  items: T[],
  isActive: (item: T) => boolean,
  isUnlocked: (item: T) => boolean,
  maxItems: number
): T[] {
  if (items.length <= maxItems) return items;
  const picked: T[] = [];
  const add = (item: T | undefined) => {
    if (item && !picked.includes(item) && picked.length < maxItems) {
      picked.push(item);
    }
  };

  // 1. Always show the currently equipped item first
  add(items.find(isActive));

  // 2. Prioritize the immediate next locked milestone reward so users see what's next
  add(items.find((item) => !isUnlocked(item)));

  // 3. Fill remaining preview slots with next unlocked or sequential items
  for (const item of items) {
    if (picked.length >= maxItems) break;
    add(item);
  }

  return picked;
}

interface AchievementsViewProps {
  topics: TopicCard[];
  activityLog: Record<string, number>;
  xp: number;
  xpBalance: number;
  streakShields: number;
  inactivityBufferDays: number;
  recallSurgeCharges: number;
  streakDays: number;
  streakBest: number;
  lastActivityDate: string | null;
  achievements: Record<string, string>;
  equippedTheme: AccentThemeId;
  equippedAvatar: AvatarId;
  equippedTitle: RankTitleValue;
  primaryColor: ColorValue;
  secondaryColor: ColorValue;
  customColorMixUnlocked: boolean;
  customColorPairs: CustomColorPair[];
  virtualToday: Date;
  isLinked: boolean;
  isSyncing: boolean;
  pendingQueueCount: number;
  onPurchaseXpBenefit: (benefitId: XpBenefitId) => void;
  onEquipTheme: (themeId: MilestoneThemeId) => void;
  onEquipAvatar: (avatarId: AvatarId) => void;
  onEquipTitle: (title: RankTitleValue) => void;
  onLockedItemClick: (message: string) => void;
  onChangePrimaryColor: (color: ColorValue) => void;
  onChangeSecondaryColor: (color: ColorValue) => void;
  onApplyColorPair: (primary: ColorValue, secondary: ColorValue, label?: string) => void;
  onSaveCustomColorPair: (name: string, primaryHex: string, secondaryHex: string) => void;
  onDeleteCustomColorPair: (pairId: string) => void;
}

export function AchievementsView({
  topics,
  activityLog,
  xp,
  xpBalance,
  streakShields,
  inactivityBufferDays,
  recallSurgeCharges,
  streakDays,
  streakBest,
  lastActivityDate,
  achievements,
  equippedTheme,
  equippedAvatar,
  equippedTitle,
  primaryColor,
  secondaryColor,
  customColorMixUnlocked,
  customColorPairs,
  virtualToday,
  isLinked,
  isSyncing,
  pendingQueueCount,
  onPurchaseXpBenefit,
  onEquipTheme,
  onEquipAvatar,
  onEquipTitle,
  onLockedItemClick,
  onChangePrimaryColor,
  onChangeSecondaryColor,
  onApplyColorPair,
  onSaveCustomColorPair,
  onDeleteCustomColorPair,
}: AchievementsViewProps) {
  const [showAllBenefits, setShowAllBenefits] = useState(false);
  const [showAllThemes, setShowAllThemes] = useState(false);
  const [showAllAvatars, setShowAllAvatars] = useState(false);
  const [showAllTitles, setShowAllTitles] = useState(false);
  const [showCompletedMilestones, setShowCompletedMilestones] = useState(false);
  const [showUpcomingMilestones, setShowUpcomingMilestones] = useState(false);

  const [customPrimaryHex, setCustomPrimaryHex] = useState(() =>
    resolveColorToHex(primaryColor, DEFAULT_PRIMARY_COLOR)
  );
  const [customSecondaryHex, setCustomSecondaryHex] = useState(() =>
    resolveColorToHex(secondaryColor, DEFAULT_SECONDARY_COLOR)
  );
  const [customPairName, setCustomPairName] = useState('');
  const colorStudioRef = useRef<HTMLElement>(null);

  useEffect(() => {
    setCustomPrimaryHex(resolveColorToHex(primaryColor, DEFAULT_PRIMARY_COLOR));
  }, [primaryColor]);

  useEffect(() => {
    setCustomSecondaryHex(resolveColorToHex(secondaryColor, DEFAULT_SECONDARY_COLOR));
  }, [secondaryColor]);

  const verifiedAchievements = useMemo(
    () =>
      reconcileAchievementsWithProgress({
        achievements,
        topics,
        activityLog,
        virtualToday,
        activeStreakDays: streakDays,
        bestStreakDays: streakBest,
      }).reconciled,
    [achievements, activityLog, streakBest, streakDays, topics, virtualToday]
  );

  const isColorStudioUnlocked =
    customColorMixUnlocked && Boolean(verifiedAchievements[FINAL_MILESTONE_ID]);

  const levelInfo = useMemo(() => getMasteryLevelInfo(xp), [xp]);
  const bestStreak = Math.max(streakBest, streakDays);
  const effectiveResetDays = INACTIVITY_RESET_DAYS + inactivityBufferDays;

  const unlockedCount = useMemo(
    () => ACHIEVEMENTS.filter((a) => Boolean(verifiedAchievements[a.id])).length,
    [verifiedAchievements]
  );

  // Enriched XP Benefits data for compact prioritization
  const benefitEntries = useMemo(
    () =>
      XP_SHOP_ITEMS.map((item) => {
        const isMaxed =
          item.id === 'streak_shield'
            ? streakShields >= MAX_STREAK_SHIELDS
            : item.id === 'inactivity_buffer'
              ? inactivityBufferDays >= MAX_INACTIVITY_BUFFER_DAYS
              : recallSurgeCharges >= MAX_RECALL_SURGE_CHARGES;

        const hasActiveBenefit =
          item.id === 'streak_shield'
            ? streakShields > 0
            : item.id === 'inactivity_buffer'
              ? inactivityBufferDays > 0
              : recallSurgeCharges > 0;

        const activeLabel =
          item.id === 'streak_shield'
            ? streakShields > 0
              ? `x${streakShields}/${MAX_STREAK_SHIELDS}`
              : `0/${MAX_STREAK_SHIELDS}`
            : item.id === 'inactivity_buffer'
              ? inactivityBufferDays > 0
                ? `+${inactivityBufferDays}d`
                : `${INACTIVITY_RESET_DAYS}d base`
              : recallSurgeCharges > 0
                ? `x${recallSurgeCharges}/${MAX_RECALL_SURGE_CHARGES}`
                : `0/${MAX_RECALL_SURGE_CHARGES}`;

        const compactPill =
          item.id === 'streak_shield'
            ? `x${streakShields}`
            : item.id === 'inactivity_buffer'
              ? `+${inactivityBufferDays}d`
              : `x${recallSurgeCharges}`;

        const canAfford = xpBalance >= item.cost;

        return {
          item,
          isMaxed,
          hasActiveBenefit,
          activeLabel,
          compactPill,
          canAfford,
          disabled: isMaxed || !canAfford,
        };
      }),
    [inactivityBufferDays, recallSurgeCharges, streakShields, xpBalance]
  );

  const unmaxedBenefits = useMemo(
    () => benefitEntries.filter((entry) => !entry.isMaxed),
    [benefitEntries]
  );
  const maxedBenefits = useMemo(
    () => benefitEntries.filter((entry) => entry.isMaxed),
    [benefitEntries]
  );
  const visibleBenefits = useMemo(() => {
    if (showAllBenefits) return benefitEntries;
    if (unmaxedBenefits.length === 0) return [];
    return unmaxedBenefits.slice(0, 2);
  }, [benefitEntries, showAllBenefits, unmaxedBenefits]);

  // Compact preview slices for Rewards subsections
  const visibleThemes = useMemo(() => {
    if (showAllThemes) return THEME_OPTIONS;
    return selectPreviewItems(
      THEME_OPTIONS,
      (t) => equippedTheme === t.id,
      (t) => !t.requiredAchievement || Boolean(verifiedAchievements[t.requiredAchievement]),
      2
    );
  }, [equippedTheme, showAllThemes, verifiedAchievements]);

  const visibleAvatars = useMemo(() => {
    if (showAllAvatars) return AVATAR_OPTIONS;
    return selectPreviewItems(
      AVATAR_OPTIONS,
      (a) => equippedAvatar === a.id,
      (a) => !a.requiredAchievement || Boolean(verifiedAchievements[a.requiredAchievement]),
      2
    );
  }, [equippedAvatar, showAllAvatars, verifiedAchievements]);

  const visibleTitles = useMemo(() => {
    if (showAllTitles) return TITLE_OPTIONS;
    return selectPreviewItems(
      TITLE_OPTIONS,
      (t) => equippedTitle === t.value,
      (t) => !t.requiredAchievement || Boolean(verifiedAchievements[t.requiredAchievement]),
      3
    );
  }, [equippedTitle, showAllTitles, verifiedAchievements]);

  // Partition milestones: active/next milestone at top, completed & later upcoming collapsed
  const { primaryMilestone, completedMilestones, upcomingMilestones } = useMemo(() => {
    const completed: AchievementDefinition[] = [];
    const locked: AchievementDefinition[] = [];
    for (const m of ACHIEVEMENTS) {
      if (verifiedAchievements[m.id]) {
        completed.push(m);
      } else {
        locked.push(m);
      }
    }
    if (locked.length > 0) {
      return {
        primaryMilestone: locked[0],
        completedMilestones: completed,
        upcomingMilestones: locked.slice(1),
      };
    }
    // All 6 unlocked: feature Milestone 6 at top, collapse earlier 5 completed
    return {
      primaryMilestone: completed[completed.length - 1] ?? ACHIEVEMENTS[0],
      completedMilestones: completed.slice(0, -1),
      upcomingMilestones: [] as AchievementDefinition[],
    };
  }, [verifiedAchievements]);

  const scrollToColorStudio = () => {
    colorStudioRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const renderMilestoneCard = (milestone: AchievementDefinition) => {
    const idx = ACHIEVEMENTS.findIndex((a) => a.id === milestone.id);
    const unlocked = Boolean(verifiedAchievements[milestone.id]);
    const prerequisiteMet =
      idx <= 0 || Boolean(verifiedAchievements[ACHIEVEMENTS[idx - 1].id]);
    const streakForDisplay = unlocked ? bestStreak : streakDays;
    const progress = getMilestoneProgress(
      milestone.id,
      topics,
      activityLog,
      virtualToday,
      streakForDisplay
    );
    const pct = Math.min(100, Math.round((progress.current / progress.target) * 100));

    return (
      <div
        key={milestone.id}
        className={`rounded-xl border p-4 flex flex-col justify-between gap-3 bg-[#0A0A0C] min-w-0 overflow-hidden transition-colors ${
          unlocked ? 'border-[var(--secondary-border)]' : 'border-[#1C1C22]'
        }`}
      >
        <div className="space-y-2.5 min-w-0">
          <div className="flex items-start justify-between gap-3 min-w-0">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] font-mono tabular-nums text-[#8E8E93]">
                <span className={unlocked ? 'text-[var(--secondary)] font-medium' : 'text-[var(--accent)] font-medium'}>
                  Milestone {milestone.milestoneNumber}
                </span>
                <span aria-hidden="true" className="text-[#3C3C44]">·</span>
                <span>+{milestone.xpBonus} XP</span>
              </div>
              <h3 className="text-sm font-bold text-[#F4F4F6] mt-0.5 leading-snug break-words">
                {milestone.title}
              </h3>
              <p className="text-xs text-[#8E8E93] mt-0.5 leading-snug break-words">
                {milestone.description}
              </p>
            </div>

            {unlocked ? (
              <span className="text-[11px] font-mono font-semibold text-[var(--secondary)] inline-flex items-center gap-1 shrink-0 pt-0.5">
                <Check className="w-3.5 h-3.5" />
                <span>Unlocked</span>
              </span>
            ) : (
              <Lock className="w-3.5 h-3.5 text-[#5A5A63] shrink-0 mt-1" />
            )}
          </div>

          {/* Accurate Progress Meter */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
              <span className="text-[#8E8E93] break-words min-w-0">{progress.label}</span>
              <span className={`shrink-0 ${unlocked ? 'text-[var(--secondary)]' : 'text-[#C7C7CC]'}`}>
                {pct}%
              </span>
            </div>
            <div className="h-1.5 w-full bg-[#141418] rounded-full overflow-hidden">
              <motion.div
                className="h-full rounded-full bg-[var(--accent)]"
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(pct, pct > 0 ? 3 : 0)}%` }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          </div>
        </div>

        {/* Reward Footer (clean wrap, zero horizontal clipping) */}
        {unlocked ? (
          <div className="pt-2.5 border-t border-[#1C1C22] space-y-2 min-w-0">
            <p className="text-xs text-[#C7C7CC] flex items-start gap-1.5 min-w-0 leading-snug">
              <span className="emoji-natural text-xs leading-none shrink-0 mt-0.5" aria-hidden="true">
                🎁
              </span>
              <span className="break-words whitespace-normal flex-1 min-w-0">
                {milestone.gift.summary}
              </span>
            </p>

            <div className="flex flex-wrap items-center gap-1.5">
              {milestone.gift.themeId && (
                <button
                  type="button"
                  onClick={() => onEquipTheme(milestone.gift.themeId!)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                    equippedTheme === milestone.gift.themeId
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'bg-[#141418] border border-[#24242C] text-[#F4F4F6] hover:border-[var(--accent)]'
                  }`}
                >
                  {equippedTheme === milestone.gift.themeId ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Theme</span>
                    </>
                  ) : (
                    <span>Equip Theme</span>
                  )}
                </button>
              )}

              {milestone.gift.avatarId && (
                <button
                  type="button"
                  onClick={() => onEquipAvatar(milestone.gift.avatarId!)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                    equippedAvatar === milestone.gift.avatarId
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'bg-[#141418] border border-[#24242C] text-[#F4F4F6] hover:border-[var(--accent)]'
                  }`}
                >
                  {equippedAvatar === milestone.gift.avatarId ? (
                    <>
                      <Check className="w-3 h-3" />
                      <span>Avatar</span>
                    </>
                  ) : (
                    <span>Equip Avatar</span>
                  )}
                </button>
              )}

              {milestone.gift.rankTitle && (
                <button
                  type="button"
                  onClick={() => onEquipTitle(milestone.gift.rankTitle!)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                    equippedTitle === milestone.gift.rankTitle
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'bg-[#141418] border border-[#24242C] text-[#F4F4F6] hover:border-[var(--accent)]'
                  }`}
                >
                  {equippedTitle === milestone.gift.rankTitle && <Check className="w-3 h-3" />}
                  <span>{milestone.gift.rankTitle}</span>
                </button>
              )}

              {milestone.gift.bonusRankTitle && (
                <button
                  type="button"
                  onClick={() => onEquipTitle(milestone.gift.bonusRankTitle!)}
                  className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition-all cursor-pointer whitespace-nowrap ${
                    equippedTitle === milestone.gift.bonusRankTitle
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'bg-[#141418] border border-[#24242C] text-[#F4F4F6] hover:border-[var(--accent)]'
                  }`}
                >
                  {equippedTitle === milestone.gift.bonusRankTitle && <Check className="w-3 h-3" />}
                  <span>{milestone.gift.bonusRankTitle}</span>
                </button>
              )}

              {milestone.gift.unlocksCustomColorMix && (
                <button
                  type="button"
                  onClick={scrollToColorStudio}
                  className="h-7 px-2.5 rounded-lg bg-[var(--secondary-soft)] border border-[var(--secondary-border)] text-[var(--secondary)] text-[11px] font-semibold inline-flex items-center gap-1 hover:bg-[var(--secondary)] hover:text-[var(--secondary-ink)] transition-all cursor-pointer whitespace-nowrap"
                >
                  <Sliders className="w-3 h-3" />
                  <span>Color Studio</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="pt-2.5 border-t border-[#16161B] text-[11px] text-[#8E8E93] min-w-0">
            <p className="flex items-start gap-1.5 min-w-0 leading-snug">
              <span className="emoji-natural text-xs leading-none shrink-0 mt-0.5" aria-hidden="true">
                🎁
              </span>
              <span className="break-words whitespace-normal flex-1 min-w-0">
                {prerequisiteMet
                  ? milestone.gift.mysteryHint
                  : `Requires Milestone ${milestone.milestoneNumber - 1}`}
              </span>
            </p>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4">
      {/* 1. Profile Identity & Mastery Progress */}
      <section
        aria-label="Mastery overview"
        className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <AvatarBadge avatarId={equippedAvatar} size="lg" />
            <div className="min-w-0">
              <h1 className="text-xl font-bold text-[#F4F4F6] tracking-tight truncate">
                {equippedTitle}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-mono tabular-nums text-[#8E8E93] mt-1">
                <span className="inline-flex items-center gap-1 text-[#F4F4F6]">
                  <span className="emoji-natural text-sm leading-none" aria-hidden="true">
                    🔥
                  </span>
                  {streakDays}d
                </span>
                <span aria-hidden="true" className="text-[#3C3C44]">·</span>
                <span>Best {bestStreak}d</span>
                <span aria-hidden="true" className="text-[#3C3C44]">·</span>
                <span className="text-[var(--secondary)]">
                  {unlockedCount}/{ACHIEVEMENTS.length} unlocked
                </span>
                {streakShields > 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#3C3C44]">·</span>
                    <span className="inline-flex items-center gap-1 text-[#F4F4F6]">
                      <span className="emoji-natural text-xs leading-none" aria-hidden="true">
                        🛡️
                      </span>
                      x{streakShields}
                    </span>
                  </>
                )}
                {inactivityBufferDays > 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#3C3C44]">·</span>
                    <span className="inline-flex items-center gap-1 text-[var(--secondary)]">
                      <span className="emoji-natural text-xs leading-none" aria-hidden="true">
                        ⏳
                      </span>
                      +{inactivityBufferDays}d
                    </span>
                  </>
                )}
                {recallSurgeCharges > 0 && (
                  <>
                    <span aria-hidden="true" className="text-[#3C3C44]">·</span>
                    <span className="inline-flex items-center gap-1 text-[var(--accent)]">
                      <span className="emoji-natural text-xs leading-none" aria-hidden="true">
                        ⚡
                      </span>
                      x{recallSurgeCharges}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="sm:text-right shrink-0">
            <p className="text-xl font-bold font-mono tabular-nums text-[#F4F4F6] leading-tight">
              Lv.{levelInfo.level}
            </p>
            <p className="text-xs font-mono tabular-nums text-[var(--secondary)] mt-0.5">
              {xpBalance} XP available · {xp} total
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#8E8E93]">
            <span>Level {levelInfo.level + 1}</span>
            <span>
              {levelInfo.currentLevelXp}/{levelInfo.nextLevelXp} XP ({levelInfo.progressPercent}%)
            </span>
          </div>
          <div className="h-1.5 w-full bg-[#141418] rounded-full overflow-hidden">
            <motion.div
              className="h-full bg-[var(--accent)] rounded-full shadow-[0_0_10px_var(--accent-glow)]"
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(4, levelInfo.progressPercent)}%` }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
        </div>

        <div className="pt-2.5 border-t border-[#1C1C22] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-[#8E8E93]">
          <span>Last active: {lastActivityDate ?? 'None'}</span>
          <span>
            {effectiveResetDays}d reset limit
            {inactivityBufferDays > 0 ? ` (${INACTIVITY_RESET_DAYS}d + ${inactivityBufferDays}d)` : ''}
          </span>
        </div>
      </section>

      {/* 2. Compact XP Benefits (1–2 Actionable Rows or Maxed Summary + See All) */}
      <section
        aria-label="XP Benefits"
        className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-4 space-y-2.5"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold text-[#F4F4F6]">XP Benefits</h2>
            <span className="text-xs font-mono tabular-nums text-[var(--secondary)]">
              {xpBalance} XP
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowAllBenefits((prev) => !prev)}
            aria-expanded={showAllBenefits}
            className="text-xs font-medium text-[var(--accent)] hover:opacity-85 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
          >
            <span>{showAllBenefits ? 'Show Less' : `See All (${XP_SHOP_ITEMS.length})`}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-200 ${
                showAllBenefits ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        {/* Compact summary pill when collapsed and all or most items are maxed */}
        {!showAllBenefits && maxedBenefits.length >= 2 && (
          <div className="rounded-lg border border-[var(--secondary-border)] bg-black/70 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[#F4F4F6]">
              {maxedBenefits.map((entry, i) => (
                <React.Fragment key={entry.item.id}>
                  {i > 0 && <span aria-hidden="true" className="text-[#3C3C44]">•</span>}
                  <span className="inline-flex items-center gap-1">
                    <span className="emoji-natural text-sm leading-none" aria-hidden="true">
                      {entry.item.emoji}
                    </span>
                    <span>{entry.compactPill}</span>
                  </span>
                </React.Fragment>
              ))}
            </div>
            <span className="text-[11px] text-[var(--secondary)]">
              {unmaxedBenefits.length === 0 ? 'All Maxed' : 'Maxed'}
            </span>
          </div>
        )}

        {/* Single-Row Benefit Items */}
        {visibleBenefits.length > 0 && (
          <div className="space-y-2">
            {visibleBenefits.map(({ item, isMaxed, hasActiveBenefit, activeLabel, disabled }) => (
              <div
                key={item.id}
                className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-3 bg-black/60 transition-colors ${
                  hasActiveBenefit ? 'border-[var(--secondary-border)]' : 'border-[#1C1C22]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <span className="emoji-natural text-base leading-none shrink-0" aria-hidden="true">
                    {item.emoji}
                  </span>
                  <span className="text-xs sm:text-sm font-medium text-[#F4F4F6] truncate">
                    {item.title}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-[var(--secondary)] shrink-0">
                    {activeLabel}
                  </span>
                </div>

                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => onPurchaseXpBenefit(item.id)}
                  className={`h-8 px-3 rounded-lg text-xs font-semibold font-mono tabular-nums inline-flex items-center justify-center transition-all whitespace-nowrap shrink-0 ${
                    !disabled
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] shadow-[0_0_12px_var(--accent-glow)] active:scale-[0.97] cursor-pointer'
                      : 'bg-[#141418] border border-[#1C1C22] text-[#6E6E76] cursor-not-allowed'
                  }`}
                >
                  {isMaxed ? 'Maxed' : `${item.cost} XP`}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Collapsible Rewards (Themes, Avatars, Titles) */}
      <section
        aria-label="Unlocked rewards"
        className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-[#F4F4F6]">Rewards</h2>
          <span className="text-[11px] font-mono text-[#8E8E93]">
            {isSyncing
              ? 'Syncing…'
              : isLinked
                ? pendingQueueCount > 0
                  ? `Queued (${pendingQueueCount})`
                  : 'Synced'
                : 'Local'}
          </span>
        </div>

        {/* Themes */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium text-[#8E8E93]">Themes</p>
            <button
              type="button"
              onClick={() => setShowAllThemes((prev) => !prev)}
              aria-expanded={showAllThemes}
              className="text-[11px] font-medium text-[var(--accent)] hover:opacity-85 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>{showAllThemes ? 'Show Less' : `Show All (${THEME_OPTIONS.length})`}</span>
              <ChevronDown
                className={`w-3 h-3 transition-transform duration-200 ${
                  showAllThemes ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>
          <div
            className={`grid grid-cols-1 sm:grid-cols-2 gap-2 ${
              showAllThemes ? 'lg:grid-cols-3' : ''
            }`}
          >
            {visibleThemes.map((theme) => {
              const unlocked =
                !theme.requiredAchievement ||
                Boolean(verifiedAchievements[theme.requiredAchievement]);
              const active = equippedTheme === theme.id;

              return (
                <button
                  key={theme.id}
                  type="button"
                  aria-disabled={!unlocked}
                  onClick={() => {
                    if (unlocked) {
                      onEquipTheme(theme.id);
                    } else {
                      onLockedItemClick(
                        getLockedRequirementMessage(theme.requiredAchievement, verifiedAchievements)
                      );
                    }
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[#F4F4F6]'
                      : unlocked
                        ? 'bg-[#141418] border-[#1C1C22] hover:border-[#2A2A34] text-[#C7C7CC] active:scale-[0.98]'
                        : 'bg-[#070709] border-[#16161B] hover:border-[var(--accent-border)]/50 text-[#5A5A63] opacity-70 active:scale-[0.99]'
                  }`}
                >
                  <svg
                    width="26"
                    height="16"
                    viewBox="0 0 26 16"
                    className="shrink-0"
                    aria-hidden="true"
                  >
                    <circle cx="8" cy="8" r="6.5" fill={unlocked ? theme.primaryHex : '#26262E'} />
                    <circle
                      cx="18"
                      cy="8"
                      r="6.5"
                      fill={unlocked ? theme.secondaryHex : '#1C1C22'}
                    />
                  </svg>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium truncate">{theme.name}</p>
                    <p className="text-[10px] font-mono text-[#8E8E93] inline-flex items-center gap-1">
                      {active ? (
                        <>
                          <Check className="w-2.5 h-2.5 text-[var(--accent)] shrink-0" />
                          <span className="text-[var(--accent)]">Active</span>
                        </>
                      ) : unlocked ? (
                        <span>Equip</span>
                      ) : (
                        <>
                          <Lock className="w-2.5 h-2.5 shrink-0" />
                          <span>{theme.milestoneLabel}</span>
                        </>
                      )}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Avatars */}
        <div className="space-y-2 pt-1 border-t border-[#16161B]">
          <div className="flex items-center justify-between gap-2 pt-2">
            <p className="text-xs font-medium text-[#8E8E93]">Avatars</p>
            <button
              type="button"
              onClick={() => setShowAllAvatars((prev) => !prev)}
              aria-expanded={showAllAvatars}
              className="text-[11px] font-medium text-[var(--accent)] hover:opacity-85 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>{showAllAvatars ? 'Show Less' : `Show All (${AVATAR_OPTIONS.length})`}</span>
              <ChevronDown
                className={`w-3 h-3 transition-transform duration-200 ${
                  showAllAvatars ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>
          <div
            className={`grid grid-cols-2 gap-2 ${
              showAllAvatars ? 'sm:grid-cols-3 lg:grid-cols-5' : ''
            }`}
          >
            {visibleAvatars.map((avatar) => {
              const unlocked =
                !avatar.requiredAchievement ||
                Boolean(verifiedAchievements[avatar.requiredAchievement]);
              const active = equippedAvatar === avatar.id;

              return (
                <button
                  key={avatar.id}
                  type="button"
                  aria-disabled={!unlocked}
                  onClick={() => {
                    if (unlocked) {
                      onEquipAvatar(avatar.id);
                    } else {
                      onLockedItemClick(
                        getLockedRequirementMessage(avatar.requiredAchievement, verifiedAchievements)
                      );
                    }
                  }}
                  className={`p-2.5 rounded-xl border text-left transition-all flex items-center gap-2.5 cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[#F4F4F6]'
                      : unlocked
                        ? 'bg-[#141418] border-[#1C1C22] hover:border-[#2A2A34] text-[#C7C7CC] active:scale-[0.98]'
                        : 'bg-[#070709] border-[#16161B] hover:border-[var(--accent-border)]/50 text-[#5A5A63] opacity-70 active:scale-[0.99]'
                  }`}
                >
                  <AvatarBadge avatarId={avatar.id} size="sm" locked={!unlocked} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium truncate">{avatar.name}</p>
                    <p className="text-[10px] font-mono text-[#8E8E93] inline-flex items-center gap-1">
                      {!unlocked && <Lock className="w-2.5 h-2.5 shrink-0" />}
                      <span>{active ? 'Active' : unlocked ? 'Equip' : 'Locked'}</span>
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Rank Titles */}
        <div className="space-y-2 pt-1 border-t border-[#16161B]">
          <div className="flex items-center justify-between gap-2 pt-2">
            <p className="text-xs font-medium text-[#8E8E93]">Titles</p>
            <button
              type="button"
              onClick={() => setShowAllTitles((prev) => !prev)}
              aria-expanded={showAllTitles}
              className="text-[11px] font-medium text-[var(--accent)] hover:opacity-85 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <span>{showAllTitles ? 'Show Less' : `Show All (${TITLE_OPTIONS.length})`}</span>
              <ChevronDown
                className={`w-3 h-3 transition-transform duration-200 ${
                  showAllTitles ? 'rotate-180' : ''
                }`}
              />
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {visibleTitles.map((option) => {
              const unlocked =
                !option.requiredAchievement ||
                Boolean(verifiedAchievements[option.requiredAchievement]);
              const active = equippedTitle === option.value;

              return (
                <button
                  key={option.value}
                  type="button"
                  aria-disabled={!unlocked}
                  onClick={() => {
                    if (unlocked) {
                      onEquipTitle(option.value);
                    } else {
                      onLockedItemClick(
                        getLockedRequirementMessage(option.requiredAchievement, verifiedAchievements)
                      );
                    }
                  }}
                  className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 transition-all whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                      : unlocked
                        ? 'bg-[#141418] border-[#1C1C22] hover:border-[#2A2A34] text-[#C7C7CC] active:scale-95'
                        : 'bg-[#070709] border-[#16161B] hover:border-[var(--accent-border)]/50 text-[#5A5A63] opacity-70 active:scale-[0.98]'
                  }`}
                >
                  {active ? (
                    <Check className="w-3 h-3 shrink-0" />
                  ) : !unlocked ? (
                    <Lock className="w-3 h-3 shrink-0" />
                  ) : null}
                  <span>{option.value}</span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. Color Studio (Locked until Milestone 6) */}
      <section
        ref={colorStudioRef}
        aria-label="Color Studio"
        className={`bg-[#0A0A0C] border rounded-xl p-4 sm:p-5 space-y-4 transition-colors ${
          isColorStudioUnlocked ? 'border-[var(--secondary-border)]' : 'border-[#1C1C22]'
        }`}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {isColorStudioUnlocked ? (
              <Palette className="w-4 h-4 text-[var(--secondary)] shrink-0" />
            ) : (
              <Lock className="w-4 h-4 text-[#6E6E76] shrink-0" />
            )}
            <h2 className="text-sm font-semibold text-[#F4F4F6] truncate">Color Studio</h2>
          </div>

          <span
            className={`text-[11px] font-mono whitespace-nowrap ${
              isColorStudioUnlocked ? 'text-[var(--secondary)]' : 'text-[#8E8E93]'
            }`}
          >
            {isColorStudioUnlocked ? 'Unlocked' : 'Milestone 6'}
          </span>
        </div>

        {!isColorStudioUnlocked ? (
          <button
            type="button"
            aria-disabled="true"
            onClick={() =>
              onLockedItemClick(
                getLockedRequirementMessage(FINAL_MILESTONE_ID, verifiedAchievements, {
                  forCustomColorMix: true,
                })
              )
            }
            className="w-full text-left rounded-lg border border-[#16161B] bg-[#070709] hover:border-[var(--accent-border)]/50 px-3 py-2.5 text-xs text-[#8E8E93] transition-colors cursor-pointer leading-snug"
          >
            Unlock Milestone 6 (Mythic Architect) to mix custom primary and secondary colors.
          </button>
        ) : (
          <div className="space-y-4 pt-1 border-t border-[#1C1C22]">
            {/* Curated Preset Pairs */}
            <div className="space-y-2 pt-2">
              <p className="text-xs font-medium text-[#8E8E93]">Presets</p>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
                {COLOR_PAIR_PRESETS.map((preset) => {
                  const isActive =
                    primaryColor === preset.primary && secondaryColor === preset.secondary;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onApplyColorPair(preset.primary, preset.secondary, preset.name)}
                      className={`px-3 py-2 rounded-xl border text-left transition-all flex items-center justify-between gap-2 cursor-pointer active:scale-[0.98] ${
                        isActive
                          ? 'bg-[#141418] border-[var(--accent-border)] text-[#F4F4F6]'
                          : 'bg-black border-[#1C1C22] hover:border-[#2A2A34] text-[#C7C7CC]'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2 min-w-0">
                        <span className="inline-flex items-center -space-x-1 shrink-0">
                          <span
                            className={`w-3.5 h-3.5 rounded-full ring-2 ring-[#0A0A0C] ${COLOR_SWATCH_BY_ID[preset.primary]}`}
                          />
                          <span
                            className={`w-3.5 h-3.5 rounded-full ring-2 ring-[#0A0A0C] ${COLOR_SWATCH_BY_ID[preset.secondary]}`}
                          />
                        </span>
                        <span className="text-xs font-medium truncate">{preset.name}</span>
                      </span>
                      {isActive && <Check className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Primary & Secondary Swatches */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-2">
                <p className="text-xs font-medium text-[#8E8E93]">Primary</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {ACCENT_COLOR_OPTIONS.map((opt) => {
                    const active = primaryColor === opt.id;
                    return (
                      <button
                        key={`primary-${opt.id}`}
                        type="button"
                        onClick={() => onChangePrimaryColor(opt.id)}
                        aria-pressed={active}
                        className={`h-9 px-2 rounded-lg border text-left transition-all flex items-center gap-1.5 cursor-pointer active:scale-[0.97] ${
                          active
                            ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[#F4F4F6]'
                            : 'bg-[#141418] border-[#1C1C22] hover:border-[#2A2A34] text-[#C7C7CC]'
                        }`}
                      >
                        <span className={`w-3 h-3 rounded-full shrink-0 ${opt.swatchClass}`} />
                        <span className="text-[11px] font-medium truncate flex-1">
                          {opt.name.split(' ').pop()}
                        </span>
                        {active && <Check className="w-3 h-3 text-[var(--accent)] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <p className="text-xs font-medium text-[#8E8E93]">Secondary</p>
                <div className="grid grid-cols-4 gap-1.5">
                  {ACCENT_COLOR_OPTIONS.map((opt) => {
                    const active = secondaryColor === opt.id;
                    return (
                      <button
                        key={`secondary-${opt.id}`}
                        type="button"
                        onClick={() => onChangeSecondaryColor(opt.id)}
                        aria-pressed={active}
                        className={`h-9 px-2 rounded-lg border text-left transition-all flex items-center gap-1.5 cursor-pointer active:scale-[0.97] ${
                          active
                            ? 'bg-[var(--secondary-soft)] border-[var(--secondary-border)] text-[#F4F4F6]'
                            : 'bg-[#141418] border-[#1C1C22] hover:border-[#2A2A34] text-[#C7C7CC]'
                        }`}
                      >
                        <span className={`w-3 h-3 rounded-full shrink-0 ${opt.swatchClass}`} />
                        <span className="text-[11px] font-medium truncate flex-1">
                          {opt.name.split(' ').pop()}
                        </span>
                        {active && <Check className="w-3 h-3 text-[var(--secondary)] shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Custom Hex Mix */}
            <div className="pt-3 border-t border-[#1C1C22] space-y-3">
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#8E8E93]">
                <span className="inline-flex items-center gap-1.5">
                  <Sliders className="w-3 h-3 text-[var(--secondary)]" />
                  <span>Custom Hex</span>
                </span>
                <span>
                  {customPrimaryHex} → {customSecondaryHex}
                </span>
              </div>
              <div className="h-2 w-full rounded-full bg-[linear-gradient(90deg,var(--primary-accent),var(--secondary-accent))]" />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Pick custom primary color"
                    value={
                      isValidHexColor(customPrimaryHex)
                        ? customPrimaryHex
                        : resolveColorToHex(primaryColor, DEFAULT_PRIMARY_COLOR)
                    }
                    onChange={(e) => {
                      const hex = e.target.value.toUpperCase() as ColorValue;
                      setCustomPrimaryHex(hex);
                      onChangePrimaryColor(hex);
                    }}
                    className="h-9 w-10 rounded-lg bg-[#141418] border border-[#1C1C22] p-1 cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    aria-label="Custom primary hex"
                    value={customPrimaryHex}
                    maxLength={7}
                    onChange={(e) => {
                      const raw = e.target.value.toUpperCase();
                      setCustomPrimaryHex(raw);
                      if (isValidHexColor(raw)) {
                        onChangePrimaryColor(raw);
                      }
                    }}
                    placeholder="#00E5FF"
                    className="flex-1 h-9 px-3 rounded-lg bg-black border border-[#1C1C22] focus:border-[var(--accent)] text-xs font-mono uppercase text-[#F4F4F6] outline-none"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="color"
                    aria-label="Pick custom secondary color"
                    value={
                      isValidHexColor(customSecondaryHex)
                        ? customSecondaryHex
                        : resolveColorToHex(secondaryColor, DEFAULT_SECONDARY_COLOR)
                    }
                    onChange={(e) => {
                      const hex = e.target.value.toUpperCase() as ColorValue;
                      setCustomSecondaryHex(hex);
                      onChangeSecondaryColor(hex);
                    }}
                    className="h-9 w-10 rounded-lg bg-[#141418] border border-[#1C1C22] p-1 cursor-pointer shrink-0"
                  />
                  <input
                    type="text"
                    aria-label="Custom secondary hex"
                    value={customSecondaryHex}
                    maxLength={7}
                    onChange={(e) => {
                      const raw = e.target.value.toUpperCase();
                      setCustomSecondaryHex(raw);
                      if (isValidHexColor(raw)) {
                        onChangeSecondaryColor(raw);
                      }
                    }}
                    placeholder="#00E676"
                    className="flex-1 h-9 px-3 rounded-lg bg-black border border-[#1C1C22] focus:border-[var(--secondary)] text-xs font-mono uppercase text-[#F4F4F6] outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  value={customPairName}
                  maxLength={28}
                  onChange={(e) => setCustomPairName(e.target.value)}
                  placeholder="Save palette name..."
                  className="flex-1 h-9 px-3 rounded-lg bg-black border border-[#1C1C22] focus:border-[var(--accent)] text-xs text-[#F4F4F6] placeholder:text-[#5A5A63] outline-none"
                />
                <button
                  type="button"
                  disabled={!isValidHexColor(customPrimaryHex) || !isValidHexColor(customSecondaryHex)}
                  onClick={() => {
                    const pHex = resolveColorToHex(customPrimaryHex, DEFAULT_PRIMARY_COLOR);
                    const sHex = resolveColorToHex(customSecondaryHex, DEFAULT_SECONDARY_COLOR);
                    const label = customPairName.trim() || `Mix ${customColorPairs.length + 1}`;
                    onSaveCustomColorPair(label, pHex, sHex);
                    setCustomPairName('');
                  }}
                  className="h-9 px-3.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] hover:bg-[var(--accent-hover)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap disabled:opacity-45"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Save Pair</span>
                </button>
              </div>

              {customColorPairs.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {customColorPairs.map((pair) => {
                    const active =
                      resolveColorToHex(primaryColor, DEFAULT_PRIMARY_COLOR) === pair.primaryHex &&
                      resolveColorToHex(secondaryColor, DEFAULT_SECONDARY_COLOR) ===
                        pair.secondaryHex;
                    return (
                      <div
                        key={pair.id}
                        className={`rounded-lg border px-2.5 py-2 flex items-center justify-between gap-2 transition-colors ${
                          active
                            ? 'bg-[#141418] border-[var(--accent-border)]'
                            : 'bg-black border-[#1C1C22] hover:border-[#2A2A34]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            onApplyColorPair(
                              pair.primaryHex as ColorValue,
                              pair.secondaryHex as ColorValue,
                              pair.name
                            )
                          }
                          className="flex items-center gap-2 min-w-0 flex-1 text-left cursor-pointer"
                        >
                          <svg
                            width="22"
                            height="12"
                            viewBox="0 0 22 12"
                            className="shrink-0"
                            aria-hidden="true"
                          >
                            <circle cx="6" cy="6" r="5" fill={pair.primaryHex} />
                            <circle cx="16" cy="6" r="5" fill={pair.secondaryHex} />
                          </svg>
                          <span className="text-xs font-medium text-[#F4F4F6] truncate">
                            {pair.name}
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteCustomColorPair(pair.id)}
                          aria-label={`Delete ${pair.name}`}
                          className="p-1 text-[#6E6E76] hover:text-[#FF4D6D] transition-colors cursor-pointer shrink-0"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* 5. Focused Milestones Section (Active/Next Milestone First + Collapsible Completed/Upcoming) */}
      <section aria-label="Milestones" className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="inline-flex items-center gap-2">
            <h2 className="text-sm font-semibold text-[#F4F4F6] inline-flex items-center gap-1.5">
              <span className="emoji-natural text-sm leading-none" aria-hidden="true">
                🏆
              </span>
              <span>Milestones</span>
            </h2>
            <span className="text-xs font-mono tabular-nums text-[#8E8E93]">
              {unlockedCount}/{ACHIEVEMENTS.length}
            </span>
          </div>

          <div className="flex items-center gap-3">
            {completedMilestones.length > 0 && (
              <button
                type="button"
                onClick={() => setShowCompletedMilestones((prev) => !prev)}
                aria-expanded={showCompletedMilestones}
                className="text-xs font-medium text-[var(--accent)] hover:opacity-85 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>
                  {showCompletedMilestones
                    ? `Hide Completed (${completedMilestones.length})`
                    : `View Completed (${completedMilestones.length})`}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    showCompletedMilestones ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}

            {upcomingMilestones.length > 0 && (
              <button
                type="button"
                onClick={() => setShowUpcomingMilestones((prev) => !prev)}
                aria-expanded={showUpcomingMilestones}
                className="text-xs font-medium text-[#8E8E93] hover:text-[#F4F4F6] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <span>
                  {showUpcomingMilestones
                    ? `Hide Upcoming (${upcomingMilestones.length})`
                    : `Upcoming (${upcomingMilestones.length})`}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-200 ${
                    showUpcomingMilestones ? 'rotate-180' : ''
                  }`}
                />
              </button>
            )}
          </div>
        </div>

        {/* Active / Next Milestone (Always Visible) */}
        <div className="grid grid-cols-1 gap-3">{renderMilestoneCard(primaryMilestone)}</div>

        {/* Collapsible Upcoming Locked Milestones */}
        <AnimatePresence initial={false}>
          {showUpcomingMilestones && upcomingMilestones.length > 0 && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {upcomingMilestones.map(renderMilestoneCard)}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Collapsible Completed Milestones */}
        <AnimatePresence initial={false}>
          {showCompletedMilestones && completedMilestones.length > 0 && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                {completedMilestones.map(renderMilestoneCard)}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
