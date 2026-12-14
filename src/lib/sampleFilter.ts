import type { ReviewHistoryEntry } from '../types/topic';

export interface SampleCheckTopic {
  id: string;
  title: string;
  isSample?: boolean;
}

export interface ActivitySourceTopic extends SampleCheckTopic {
  history?: ReviewHistoryEntry[];
  createdAt?: string;
}

export interface RealActivitySnapshot {
  activityLog: Record<string, number>;
  totalReviews: number;
  streakDays: number;
  streakBest: number;
  lastActivityDate: string | null;
}

const BUILTIN_SAMPLE_TITLES = new Set<string>([
  'consistent hashing',
  'cap theorem',
  'b-tree vs lsm-tree storage engines',
  "bayes' theorem",
  'bayes’ theorem',
  'bayes theorem',
  'testing effect',
  'raft consensus algorithm',
  'javascript event loop',
]);

const BUILTIN_SAMPLE_ID_EXACT = new Set<string>([
  'consistent-hashing',
  'cap-theorem',
  'btree-vs-lsm',
  'b-tree-vs-lsm',
  'b-tree-vs-lsm-tree-storage-engines',
  'btree-lsm',
  'bayes-theorem',
  'testing-effect',
  'raft-consensus',
  'raft-consensus-algorithm',
  'js-event-loop',
  'javascript-event-loop',
  'topic-consistent-hashing',
  'topic-cap-theorem',
  'topic-btree-lsm',
  'topic-bayes-theorem',
  'topic-testing-effect',
  'topic-raft-consensus',
  'topic-js-event-loop',
]);

function normalizeTitle(title: string): string {
  return title
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/**
 * Returns true if a topic is one of the legacy built-in demo/sample topics.
 * Newly user-created topics receive `u-` prefixed IDs and `isSample: false`,
 * so a user can still manually author their own topic with a similar title later.
 */
export function isBuiltInSampleTopic(topic: SampleCheckTopic): boolean {
  if (!topic) return false;
  if (topic.isSample === true) return true;

  const cleanId = typeof topic.id === 'string' ? topic.id.trim().toLowerCase() : '';
  if (cleanId.startsWith('u-')) {
    return false;
  }

  if (
    BUILTIN_SAMPLE_ID_EXACT.has(cleanId) ||
    cleanId.startsWith('seed-') ||
    cleanId.startsWith('sample-') ||
    cleanId.startsWith('demo-')
  ) {
    return true;
  }

  const normTitle = typeof topic.title === 'string' ? normalizeTitle(topic.title) : '';
  return BUILTIN_SAMPLE_TITLES.has(normTitle);
}

function shiftUtcDateKey(dateKey: string, deltaDays: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return dateKey;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function extractDateKey(iso: string | undefined | null, mode: 'local' | 'utc'): string | null {
  if (!iso || typeof iso !== 'string') return null;
  const trimmed = iso.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    const prefix = trimmed.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(prefix) ? prefix : null;
  }
  if (mode === 'local') {
    const y = parsed.getFullYear();
    const m = String(parsed.getMonth() + 1).padStart(2, '0');
    const d = String(parsed.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const y = parsed.getUTCFullYear();
  const m = String(parsed.getUTCMonth() + 1).padStart(2, '0');
  const d = String(parsed.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeStreakFromActivityLog(
  activityLog: Record<string, number>,
  todayKey: string
): number {
  let cursor = todayKey;
  if (!activityLog[cursor] || activityLog[cursor] <= 0) {
    cursor = shiftUtcDateKey(todayKey, -1);
  }
  let streak = 0;
  while (activityLog[cursor] && activityLog[cursor] > 0) {
    streak += 1;
    cursor = shiftUtcDateKey(cursor, -1);
  }
  return streak;
}

export function computeLongestStreakFromActivityLog(activityLog: Record<string, number>): number {
  const activeDates = Object.entries(activityLog)
    .filter(([key, count]) => /^\d{4}-\d{2}-\d{2}$/.test(key) && count > 0)
    .map(([key]) => key)
    .sort();

  if (activeDates.length === 0) return 0;

  let best = 1;
  let current = 1;
  for (let i = 1; i < activeDates.length; i += 1) {
    if (shiftUtcDateKey(activeDates[i - 1], 1) === activeDates[i]) {
      current += 1;
      if (current > best) best = current;
    } else if (activeDates[i - 1] !== activeDates[i]) {
      current = 1;
    }
  }
  return best;
}

/**
 * Derives the exact, real activity log, current streak, best streak, and latest activity date
 * strictly from non-sample topics' actual review histories (and today's topic creation if no recalls yet).
 */
export function deriveRealActivitySnapshot(
  topics: ActivitySourceTopic[],
  todayKey: string,
  dateMode: 'local' | 'utc' = 'local'
): RealActivitySnapshot {
  const activityLog: Record<string, number> = {};
  let totalReviews = 0;
  let latestReviewDate: string | null = null;
  let latestCreatedDate: string | null = null;

  for (const topic of topics) {
    if (isBuiltInSampleTopic(topic)) continue;

    const createdKey = extractDateKey(topic.createdAt, dateMode);
    if (createdKey) {
      const clampedCreated = createdKey > todayKey ? todayKey : createdKey;
      if (!latestCreatedDate || clampedCreated > latestCreatedDate) {
        latestCreatedDate = clampedCreated;
      }
    }

    const history = Array.isArray(topic.history) ? topic.history : [];
    for (const entry of history) {
      const rawKey = extractDateKey(entry?.reviewedAt, dateMode);
      if (!rawKey) continue;
      // Clamp UTC/local timezone boundary reviews so a review done today never lands on tomorrow
      const dateKey = rawKey > todayKey ? todayKey : rawKey;
      activityLog[dateKey] = (activityLog[dateKey] || 0) + 1;
      totalReviews += 1;
      if (!latestReviewDate || dateKey > latestReviewDate) {
        latestReviewDate = dateKey;
      }
    }
  }

  let streakDays = computeStreakFromActivityLog(activityLog, todayKey);
  let streakBest = Math.max(streakDays, computeLongestStreakFromActivityLog(activityLog));
  let lastActivityDate: string | null = latestReviewDate;

  // If the user created a real topic today (or yesterday) without a recall yet, allow at most a 1-day active start
  if (totalReviews === 0 && latestCreatedDate) {
    const yesterdayKey = shiftUtcDateKey(todayKey, -1);
    if (latestCreatedDate === todayKey || latestCreatedDate === yesterdayKey) {
      streakDays = 1;
      streakBest = 1;
      lastActivityDate = latestCreatedDate;
    }
  }

  return {
    activityLog,
    totalReviews,
    streakDays,
    streakBest,
    lastActivityDate,
  };
}

/**
 * Returns true if stored activity/streak fields contain leftover dummy/seeded recalls or inflated streak counts
 * that exceed the user's real topic history.
 */
export function hasPhantomActivity(params: {
  storedActivityLog: Record<string, number>;
  storedStreakDays: number;
  storedStreakBest: number;
  realSnapshot: RealActivitySnapshot;
}): boolean {
  const { storedActivityLog, storedStreakDays, storedStreakBest, realSnapshot } = params;

  for (const [dateKey, rawCount] of Object.entries(storedActivityLog || {})) {
    const count = Math.max(0, Math.floor(Number(rawCount) || 0));
    if (count > (realSnapshot.activityLog[dateKey] || 0)) {
      return true;
    }
  }

  if (storedStreakDays > realSnapshot.streakDays) {
    return true;
  }

  if (storedStreakBest > realSnapshot.streakBest) {
    return true;
  }

  return false;
}

/**
 * Guarantees every real review date present in non-sample topic histories is reflected in activityLog.
 * Restores any missing 90-day heatmap tiles caused by an interrupted sync or cross-device overwrite.
 */
export function mergeRealActivityIntoLog(
  storedActivityLog: Record<string, number>,
  realSnapshot: RealActivitySnapshot
): { activityLog: Record<string, number>; changed: boolean } {
  const merged: Record<string, number> = {};
  for (const [dateKey, rawCount] of Object.entries(storedActivityLog || {})) {
    const count = Math.max(0, Math.floor(Number(rawCount) || 0));
    if (count > 0 && /^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
      merged[dateKey] = count;
    }
  }

  let changed = false;
  for (const [dateKey, realCount] of Object.entries(realSnapshot.activityLog)) {
    const prev = merged[dateKey] || 0;
    if (realCount > prev) {
      merged[dateKey] = realCount;
      changed = true;
    }
  }

  return { activityLog: merged, changed };
}

