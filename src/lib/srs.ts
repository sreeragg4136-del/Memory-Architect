import type { GradeRating, SchedulePreview, TopicCard } from '../types/topic';

/**
 * Core Good (Advance) progression ladder: 1d -> 3d -> 7d -> 14d -> 30d
 * Stage 0 -> 1: 1d
 * Stage 1 -> 2: 3d
 * Stage 2 -> 3: 7d
 * Stage 3 -> 4: 14d
 * Stage 4 -> 5: 30d
 * Stage 5+: scales by 1.6x per stage beyond 30d
 */
export const GOOD_INTERVAL_CYCLE = [1, 3, 7, 14, 30] as const;

export function getGoodIntervalForStage(targetStage: number): number {
  if (targetStage <= 1) return GOOD_INTERVAL_CYCLE[0];
  if (targetStage <= GOOD_INTERVAL_CYCLE.length) {
    return GOOD_INTERVAL_CYCLE[targetStage - 1];
  }
  const extraSteps = targetStage - GOOD_INTERVAL_CYCLE.length;
  return Math.round(GOOD_INTERVAL_CYCLE[GOOD_INTERVAL_CYCLE.length - 1] * Math.pow(1.6, extraSteps));
}

export function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function getVirtualToday(dayOffset: number = 0): Date {
  const base = startOfLocalDay(new Date());
  if (dayOffset !== 0) {
    base.setDate(base.getDate() + dayOffset);
  }
  return base;
}

export function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToDateKey(baseDateKey: string, daysToAdd: number): string {
  const [y, m, d] = baseDateKey.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + daysToAdd);
  return formatLocalDateKey(dt);
}

export function calculateStreak(
  activityLog: Record<string, number>,
  now: Date = new Date()
): number {
  const todayKey = formatLocalDateKey(now);
  let cursor = todayKey;
  if (!activityLog[cursor] || activityLog[cursor] <= 0) {
    cursor = addDaysToDateKey(todayKey, -1);
  }
  let streak = 0;
  while (activityLog[cursor] && activityLog[cursor] > 0) {
    streak += 1;
    cursor = addDaysToDateKey(cursor, -1);
  }
  return streak;
}

export function calculateMasteryPercent(topics: TopicCard[]): number {
  if (topics.length === 0) return 0;
  const maxScore = topics.length * 5;
  const totalScore = topics.reduce((sum, topic) => sum + Math.min(5, Math.max(0, topic.stage)), 0);
  return Math.round((totalScore / maxScore) * 100);
}

export function addDaysFromTodayIso(days: number, now: Date = new Date()): string {
  const base = startOfLocalDay(now);
  base.setDate(base.getDate() + days);
  return base.toISOString();
}

export function getDaysDeltaFromToday(isoDate: string, now: Date = new Date()): number {
  const todayStart = startOfLocalDay(now).getTime();
  const targetStart = startOfLocalDay(new Date(isoDate)).getTime();
  return Math.round((targetStart - todayStart) / (1000 * 60 * 60 * 24));
}

export function isTopicDue(card: TopicCard, now: Date = new Date()): boolean {
  return getDaysDeltaFromToday(card.nextReviewDate, now) <= 0;
}

export function formatIntervalLabel(days: number): string {
  if (days <= 0) return 'Now';
  if (days === 1) return '1d';
  return `${days}d`;
}

export function formatRelativeDueLabel(isoDate: string, now: Date = new Date()): string {
  const delta = getDaysDeltaFromToday(isoDate, now);
  if (delta < -1) return `${Math.abs(delta)}d overdue`;
  if (delta === -1) return '1d overdue';
  if (delta === 0) return 'Due today';
  if (delta === 1) return 'Tomorrow';
  if (delta <= 14) return `In ${delta}d`;
  const target = new Date(isoDate);
  return target.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function formatShortDate(isoDate: string | null): string {
  if (!isoDate) return 'Never';
  const date = new Date(isoDate);
  return date.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function computeSchedulePreview(
  card: TopicCard,
  rating: GradeRating,
  now: Date = new Date()
): SchedulePreview {
  if (rating === 'again') {
    return {
      rating,
      label: 'Again',
      actionTag: 'Reset',
      newStage: 0,
      newIntervalDays: 1,
      nextReviewDate: addDaysFromTodayIso(1, now),
      intervalLabel: '1d',
    };
  }

  if (rating === 'hard') {
    return {
      rating,
      label: 'Hard',
      actionTag: 'Hold',
      newStage: card.stage,
      newIntervalDays: 1,
      nextReviewDate: addDaysFromTodayIso(1, now),
      intervalLabel: '1d',
    };
  }

  const nextStage = card.stage + 1;
  const goodInterval = getGoodIntervalForStage(nextStage);

  if (rating === 'good') {
    return {
      rating,
      label: 'Good',
      actionTag: 'Advance',
      newStage: nextStage,
      newIntervalDays: goodInterval,
      nextReviewDate: addDaysFromTodayIso(goodInterval, now),
      intervalLabel: formatIntervalLabel(goodInterval),
    };
  }

  // Easy (Boost): Advances stage and adds extra buffer days (+2d early on, 1.5x later)
  const boostedInterval =
    goodInterval <= 7 ? goodInterval + 2 : Math.round(goodInterval * 1.5);

  return {
    rating,
    label: 'Easy',
    actionTag: 'Boost',
    newStage: nextStage,
    newIntervalDays: boostedInterval,
    nextReviewDate: addDaysFromTodayIso(boostedInterval, now),
    intervalLabel: formatIntervalLabel(boostedInterval),
  };
}

export function getAllSchedulePreviews(
  card: TopicCard,
  now: Date = new Date()
): SchedulePreview[] {
  return (['again', 'hard', 'good', 'easy'] as const).map((rating) =>
    computeSchedulePreview(card, rating, now)
  );
}

export function sortDueTopics(topics: TopicCard[], now: Date = new Date()): TopicCard[] {
  return topics
    .filter((topic) => isTopicDue(topic, now))
    .sort((a, b) => {
      const deltaA = getDaysDeltaFromToday(a.nextReviewDate, now);
      const deltaB = getDaysDeltaFromToday(b.nextReviewDate, now);
      if (deltaA !== deltaB) return deltaA - deltaB;
      if (a.stage !== b.stage) return a.stage - b.stage;
      return a.title.localeCompare(b.title);
    });
}

export function sortUpcomingTopics(topics: TopicCard[], now: Date = new Date()): TopicCard[] {
  return topics
    .filter((topic) => !isTopicDue(topic, now))
    .sort((a, b) => {
      const deltaA = getDaysDeltaFromToday(a.nextReviewDate, now);
      const deltaB = getDaysDeltaFromToday(b.nextReviewDate, now);
      if (deltaA !== deltaB) return deltaA - deltaB;
      return a.title.localeCompare(b.title);
    });
}

export function getStageLabel(stage: number): string {
  if (stage <= 0) return 'Stage 0 · New';
  if (stage >= 5) return `Stage ${stage} · Mastered`;
  return `Stage ${stage}`;
}

export function getStageDayLabel(stage: number): string {
  if (stage <= 0) return 'New';
  if (stage === 1) return 'Day 1';
  if (stage === 2) return 'Day 3';
  if (stage === 3) return 'Day 7';
  if (stage === 4) return 'Day 14';
  return 'Day 30+';
}
