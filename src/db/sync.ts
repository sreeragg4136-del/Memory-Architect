import { and, eq, inArray } from 'drizzle-orm';
import { getDb } from './index.ts';
import { ensureDatabaseSchema } from './init.ts';
import { topics, users } from './schema.ts';
import {
  calculateGradeXp,
  DEFAULT_PRIMARY_COLOR,
  DEFAULT_SECONDARY_COLOR,
  evaluateAchievements,
  evaluateInactivityReset,
  hasAchievementGapOrInvalidIds,
  isValidColorValue,
  parseAppPreferences,
  reconcileAchievementsWithProgress,
  sanitizeCustomColorPairs,
  sanitizeSequentialAchievements,
  VALID_ACHIEVEMENT_IDS,
  VALID_AVATAR_IDS,
  VALID_THEME_IDS,
  VALID_TITLES,
} from '../lib/achievements.ts';
import {
  deriveRealActivitySnapshot,
  hasPhantomActivity,
  isBuiltInSampleTopic,
  mergeRealActivityIntoLog,
  type ActivitySourceTopic,
} from '../lib/sampleFilter.ts';
import type { GradeRating, ReviewHistoryEntry, TopicCard } from '../types/topic.ts';

export class DatabaseUnavailableError extends Error {
  constructor(message = 'Cloud database is not configured yet. Changes remain saved locally.') {
    super(message);
    this.name = 'DatabaseUnavailableError';
  }
}

export interface ReminderPayload {
  enabled: boolean;
  time: string;
  lastNotifiedDateKey: string | null;
}

export interface UpsertTopicOperation {
  opId: string;
  type: 'upsert_topic';
  id: string;
  updatedAt: string;
  payload: TopicCard;
}

export interface DeleteTopicOperation {
  opId: string;
  type: 'delete_topic';
  id: string;
  updatedAt: string;
}

export interface UpsertMetaOperation {
  opId: string;
  type: 'upsert_meta';
  id: 'user_meta';
  updatedAt: string;
  payload: {
    activityLog: Record<string, number>;
    reminder: ReminderPayload;
    xp?: number;
    xpSpent?: number;
    xpBalance?: number;
    streakShields?: number;
    inactivityBufferDays?: number;
    recallSurgeCharges?: number;
    soundEnabled?: boolean;
    streakDays?: number;
    streakBest?: number;
    lastActivityDate?: string | null;
    equippedTheme?: string;
    equippedAvatar?: string;
    equippedTitle?: string;
    primaryColor?: string;
    secondaryColor?: string;
    unlockedMilestones?: string[];
    achievements?: Record<string, string>;
    appPreferences?: Record<string, unknown>;
    forceReplaceActivityLog?: boolean;
    isExplicitReset?: boolean;
  };
}

export type SyncOperationInput =
  | UpsertTopicOperation
  | DeleteTopicOperation
  | UpsertMetaOperation;

export interface ServerSyncState {
  user: {
    uid: string;
    email: string;
    displayName: string | null;
  };
  topics: TopicCard[];
  deletedTopicIds: Array<{ id: string; updatedAt: string }>;
  activityLog: Record<string, number>;
  reminder: ReminderPayload;
  xp: number;
  xpSpent: number;
  xpBalance: number;
  streakShields: number;
  inactivityBufferDays: number;
  recallSurgeCharges: number;
  soundEnabled: boolean;
  streakDays: number;
  streakBest: number;
  lastActivityDate: string | null;
  equippedTheme: string;
  equippedAvatar: string;
  equippedTitle: string;
  primaryColor: string;
  secondaryColor: string;
  unlockedMilestones: string[];
  achievements: Record<string, string>;
  appPreferences: Record<string, unknown>;
  settingsUpdatedAt: string;
  serverTime: string;
}

const VALID_RATINGS = new Set<GradeRating>(['again', 'hard', 'good', 'easy']);

async function requireReadyDb() {
  const db = getDb();
  if (!db) {
    throw new DatabaseUnavailableError();
  }
  await ensureDatabaseSchema();
  return db;
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

function sanitizeHistory(raw: unknown): ReviewHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 200)
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) => {
      const ratingRaw = String(entry.rating ?? 'good') as GradeRating;
      const rating: GradeRating = VALID_RATINGS.has(ratingRaw) ? ratingRaw : 'good';
      return {
        id: String(entry.id ?? `rev-${Date.now()}`).slice(0, 80),
        reviewedAt: String(entry.reviewedAt ?? new Date().toISOString()).slice(0, 40),
        rating,
        previousStage: Math.max(0, Math.min(50, Number(entry.previousStage) || 0)),
        newStage: Math.max(0, Math.min(50, Number(entry.newStage) || 0)),
        previousIntervalDays: Math.max(0, Math.min(3650, Number(entry.previousIntervalDays) || 0)),
        newIntervalDays: Math.max(0, Math.min(3650, Number(entry.newIntervalDays) || 0)),
        typedAttempt: String(entry.typedAttempt ?? '').slice(0, 8000),
        matchedKeywords: Math.max(0, Number(entry.matchedKeywords) || 0),
        totalKeywords: Math.max(0, Number(entry.totalKeywords) || 0),
        matchPercent: Math.max(0, Math.min(100, Number(entry.matchPercent) || 0)),
      };
    });
}

function sanitizeActivityLog(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, number> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
    const count = Math.max(0, Math.min(500, Math.floor(Number(val) || 0)));
    if (count > 0) result[key] = count;
  }
  return result;
}

function sanitizeAchievements(raw: unknown): Record<string, string> {
  return sanitizeSequentialAchievements(raw);
}

function sanitizeAppPreferences(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(raw as Record<string, unknown>).slice(0, 24)) {
    if (key.length > 40) continue;
    if (key === 'coveredTopicIds' && Array.isArray(val)) {
      result[key] = val
        .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
        .map((item) => item.trim().slice(0, 120))
        .slice(0, 500);
    } else if (key === 'customColorPairs' && Array.isArray(val)) {
      result[key] = sanitizeCustomColorPairs(val);
    } else if (typeof val === 'boolean' || typeof val === 'number') {
      result[key] = val;
    } else if (typeof val === 'string') {
      result[key] = val.slice(0, 120);
    }
  }
  return result;
}

function sanitizeDateKey(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : null;
}

export async function getOrCreateUser(uid: string, email: string, displayName?: string | null) {
  const db = await requireReadyDb();
  const normalizedEmail = email.trim().toLowerCase();
  const nowIso = new Date().toISOString();
  try {
    // 1. Check exact UID first
    const byUid = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (byUid[0]) {
      const existing = byUid[0];
      if (
        (normalizedEmail && existing.email !== normalizedEmail) ||
        (displayName !== undefined && displayName !== null && existing.displayName !== displayName)
      ) {
        const updated = await db
          .update(users)
          .set({
            ...(normalizedEmail ? { email: normalizedEmail } : {}),
            ...(displayName !== undefined && displayName !== null ? { displayName } : {}),
            updatedAt: new Date(nowIso),
          })
          .where(eq(users.uid, existing.uid))
          .returning();
        return updated[0] ?? existing;
      }
      return existing;
    }

    // 2. Fall back to matching verified email so Google Sign-In and Email Link share the same cloud account
    if (normalizedEmail) {
      const byEmail = await db
        .select()
        .from(users)
        .where(eq(users.email, normalizedEmail))
        .limit(1);
      if (byEmail[0]) {
        return byEmail[0];
      }
    }

    const result = await db
      .insert(users)
      .values({
        uid,
        email: normalizedEmail,
        displayName: displayName ?? null,
        activityLog: {},
        reminderEnabled: false,
        reminderTime: '08:30',
        lastNotifiedDateKey: null,
        xp: 0,
        xpSpent: 0,
        streakShields: 0,
        inactivityBufferDays: 0,
        recallSurgeCharges: 0,
        soundEnabled: true,
        streakDays: 0,
        streakBest: 0,
        lastActivityDate: null,
        equippedTheme: 'default',
        equippedAvatar: 'default',
        equippedTitle: 'Recall Learner',
        primaryColor: DEFAULT_PRIMARY_COLOR,
        secondaryColor: DEFAULT_SECONDARY_COLOR,
        achievements: {},
        appPreferences: {},
        settingsUpdatedAt: '1970-01-01T00:00:00.000Z',
        updatedAt: new Date(nowIso),
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email: normalizedEmail,
          ...(displayName !== undefined ? { displayName: displayName ?? null } : {}),
          updatedAt: new Date(nowIso),
        },
      })
      .returning();
    return result[0];
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) throw error;
    console.error('Database user upsert failed:', error);
    throw new Error('Database operation failed. Please try again later.', { cause: error });
  }
}

export async function getUserSyncState(
  uid: string,
  email: string,
  displayName?: string | null,
  todayDateKey?: string
): Promise<ServerSyncState> {
  const db = await requireReadyDb();
  try {
    const userRow = await getOrCreateUser(uid, email, displayName);
    const canonicalUid = userRow.uid;
    const topicRows = await db.select().from(topics).where(eq(topics.userUid, canonicalUid));

    const activeTopics: TopicCard[] = [];
    const allRealTopicsForHistory: ActivitySourceTopic[] = [];
    const deletedTopicIds: Array<{ id: string; updatedAt: string }> = [];
    const sampleIdsToPurge: string[] = [];
    const purgeNowIso = new Date().toISOString();

    for (const row of topicRows) {
      const isSampleRow = isBuiltInSampleTopic({
        id: row.id,
        title: row.title,
        isSample: row.isSample,
      });

      if (row.isDeleted) {
        deletedTopicIds.push({ id: row.id, updatedAt: row.updatedAt });
        if (!isSampleRow && Array.isArray(row.history) && row.history.length > 0) {
          allRealTopicsForHistory.push({
            id: row.id,
            title: row.title,
            isSample: false,
            history: row.history,
            createdAt: row.createdAt,
          });
        }
      } else if (isSampleRow) {
        sampleIdsToPurge.push(row.id);
        deletedTopicIds.push({ id: row.id, updatedAt: purgeNowIso });
      } else {
        const activeCard: TopicCard = {
          id: row.id,
          isSample: false,
          title: row.title,
          category: row.category,
          definition: row.definition,
          keyPoints: Array.isArray(row.keyPoints) ? row.keyPoints : [],
          stage: row.stage,
          intervalDays: row.intervalDays,
          nextReviewDate: row.nextReviewDate,
          lastReviewedAt: row.lastReviewedAt ?? null,
          history: Array.isArray(row.history) ? row.history : [],
          createdAt: row.createdAt,
          updatedAt: row.updatedAt,
        };
        activeTopics.push(activeCard);
        allRealTopicsForHistory.push(activeCard);
      }
    }

    if (sampleIdsToPurge.length > 0) {
      await db
        .update(topics)
        .set({ isDeleted: true, isSample: true, updatedAt: purgeNowIso })
        .where(and(eq(topics.userUid, canonicalUid), inArray(topics.id, sampleIdsToPurge)));
    }

    const effectiveToday =
      todayDateKey && /^\d{4}-\d{2}-\d{2}$/.test(todayDateKey)
        ? todayDateKey
        : new Date().toISOString().slice(0, 10);

    const hadInvalidAchievementGap = hasAchievementGapOrInvalidIds(userRow.achievements);
    let cleanAchievements = sanitizeAchievements(userRow.achievements);
    let currentXp = Math.max(0, Math.floor(Number(userRow.xp) || 0));
    let currentActivityLog = sanitizeActivityLog(userRow.activityLog);
    let currentStreakDays = Math.max(0, Math.floor(Number(userRow.streakDays) || 0));
    let currentStreakBest = Math.max(0, Math.floor(Number(userRow.streakBest) || 0));
    let currentLastActivityDate = sanitizeDateKey(userRow.lastActivityDate);
    const rawPrefs = sanitizeAppPreferences(userRow.appPreferences);

    // Derive exact real activity from all non-sample topic review histories
    const realSnapshot = deriveRealActivitySnapshot(
      allRealTopicsForHistory,
      effectiveToday,
      'utc'
    );
    const needsDemoActivityScrub =
      rawPrefs.demoActivityScrubbedV1 !== true ||
      sampleIdsToPurge.length > 0 ||
      hasPhantomActivity({
        storedActivityLog: currentActivityLog,
        storedStreakDays: currentStreakDays,
        storedStreakBest: currentStreakBest,
        realSnapshot,
      });

    let healedMissingRealProgress = false;

    if (needsDemoActivityScrub) {
      currentActivityLog = realSnapshot.activityLog;
      currentStreakDays = realSnapshot.streakDays;
      currentStreakBest = realSnapshot.streakBest;
      currentLastActivityDate = realSnapshot.lastActivityDate;
    } else {
      // Self-heal any missing 90-day heatmap tiles, streak, or XP backed by real topic review history
      const mergedReal = mergeRealActivityIntoLog(currentActivityLog, realSnapshot);
      if (mergedReal.changed) {
        currentActivityLog = mergedReal.activityLog;
        healedMissingRealProgress = true;
      }
      if (realSnapshot.streakDays > currentStreakDays) {
        currentStreakDays = realSnapshot.streakDays;
        healedMissingRealProgress = true;
      }
      if (realSnapshot.streakBest > currentStreakBest) {
        currentStreakBest = realSnapshot.streakBest;
        healedMissingRealProgress = true;
      }
      if (
        realSnapshot.lastActivityDate &&
        (!currentLastActivityDate || realSnapshot.lastActivityDate > currentLastActivityDate)
      ) {
        currentLastActivityDate = realSnapshot.lastActivityDate;
        healedMissingRealProgress = true;
      }
    }

    // Recover baseline earned XP if XP was accidentally zeroed while real review history exists
    if (currentXp === 0 && realSnapshot.totalReviews > 0) {
      let recoveredXp = 0;
      for (const t of allRealTopicsForHistory) {
        for (const h of t.history || []) {
          recoveredXp += calculateGradeXp(h.rating, h.matchPercent);
        }
      }
      if (recoveredXp > 0) {
        currentXp = recoveredXp;
        healedMissingRealProgress = true;
      }
    }

    const mergedPrefsInput: Record<string, unknown> = {
      ...rawPrefs,
      demoActivityScrubbedV1: true,
      equippedTheme:
        typeof userRow.equippedTheme === 'string' && VALID_THEME_IDS.has(userRow.equippedTheme)
          ? userRow.equippedTheme
          : rawPrefs.equippedTheme,
      equippedAvatar:
        typeof userRow.equippedAvatar === 'string' && VALID_AVATAR_IDS.has(userRow.equippedAvatar)
          ? userRow.equippedAvatar
          : rawPrefs.equippedAvatar,
      equippedTitle:
        typeof userRow.equippedTitle === 'string' && VALID_TITLES.has(userRow.equippedTitle)
          ? userRow.equippedTitle
          : rawPrefs.equippedTitle,
      primaryColor: isValidColorValue(userRow.primaryColor, true)
        ? userRow.primaryColor
        : rawPrefs.primaryColor,
      secondaryColor: isValidColorValue(userRow.secondaryColor, true)
        ? userRow.secondaryColor
        : rawPrefs.secondaryColor,
      xpSpent: Math.min(currentXp, Math.max(0, Math.floor(Number(userRow.xpSpent) || 0))),
      streakShields: Math.max(0, Math.floor(Number(userRow.streakShields) || 0)),
      inactivityBufferDays: Math.max(0, Math.floor(Number(userRow.inactivityBufferDays) || 0)),
      recallSurgeCharges: Math.max(0, Math.floor(Number(userRow.recallSurgeCharges) || 0)),
      soundEnabled: typeof userRow.soundEnabled === 'boolean' ? userRow.soundEnabled : true,
    };

    const virtualTodayDate = new Date(`${effectiveToday}T12:00:00Z`);

    // Reconcile unlocked milestones against real topics + real streak (strict 1 -> 6)
    const { reconciled: reconciledAch, changed: hadUnmetMilestones } =
      reconcileAchievementsWithProgress({
        achievements: cleanAchievements,
        topics: activeTopics,
        activityLog: currentActivityLog,
        virtualToday: virtualTodayDate,
        activeStreakDays: currentStreakDays,
        bestStreakDays: currentStreakBest,
      });
    cleanAchievements = reconciledAch;

    // Enforce 5-day inactivity reset server-side (honoring any purchased Grace Buffer days)
    const serverReset = evaluateInactivityReset({
      lastActivityDate: currentLastActivityDate,
      todayDateKey: effectiveToday,
      streakDays: currentStreakDays,
      achievements: cleanAchievements,
      appPreferences: mergedPrefsInput,
      inactivityBufferDays: Number(mergedPrefsInput.inactivityBufferDays) || 0,
    });

    let effectiveSettingsUpdatedAt = userRow.settingsUpdatedAt;
    let prefsForParsing = mergedPrefsInput;

    if (serverReset.didReset) {
      cleanAchievements = serverReset.nextAchievements;
      currentStreakDays = serverReset.nextStreakDays;
      prefsForParsing = serverReset.nextAppPreferences;
    } else if (realSnapshot.totalReviews > 0) {
      // Restore any sequential milestones legitimately earned by real review history & active streak
      const evaluated = evaluateAchievements(
        activeTopics,
        currentActivityLog,
        virtualTodayDate,
        cleanAchievements,
        undefined,
        currentStreakDays
      );
      if (evaluated.newlyUnlocked.length > 0) {
        cleanAchievements = evaluated.unlockedMap;
        if (healedMissingRealProgress && evaluated.bonusXp > 0) {
          currentXp += evaluated.bonusXp;
        }
        healedMissingRealProgress = true;
      }
    }

    const validatedEquipped = parseAppPreferences(prefsForParsing, cleanAchievements);
    const clampedXpSpent = Math.min(currentXp, validatedEquipped.xpSpent);
    const computedXpBalance = Math.max(0, currentXp - clampedXpSpent);
    const hydratedPrefs: Record<string, unknown> = {
      ...rawPrefs,
      demoActivityScrubbedV1: true,
      equippedTheme: validatedEquipped.equippedTheme,
      equippedAvatar: validatedEquipped.equippedAvatar,
      equippedTitle: validatedEquipped.equippedTitle,
      primaryColor: validatedEquipped.primaryColor,
      secondaryColor: validatedEquipped.secondaryColor,
      customColorPairs: validatedEquipped.customColorPairs,
      xpSpent: clampedXpSpent,
      streakShields: validatedEquipped.streakShields,
      inactivityBufferDays: validatedEquipped.inactivityBufferDays,
      recallSurgeCharges: validatedEquipped.recallSurgeCharges,
      soundEnabled: validatedEquipped.soundEnabled,
    };

    const hadInvalidEquippedReward =
      userRow.equippedTheme !== validatedEquipped.equippedTheme ||
      userRow.equippedAvatar !== validatedEquipped.equippedAvatar ||
      userRow.equippedTitle !== validatedEquipped.equippedTitle ||
      userRow.primaryColor !== validatedEquipped.primaryColor ||
      userRow.secondaryColor !== validatedEquipped.secondaryColor ||
      userRow.inactivityBufferDays !== validatedEquipped.inactivityBufferDays;

    const needsDbHeal =
      needsDemoActivityScrub ||
      healedMissingRealProgress ||
      hadUnmetMilestones ||
      serverReset.didReset ||
      hadInvalidAchievementGap ||
      hadInvalidEquippedReward;

    if (needsDbHeal) {
      effectiveSettingsUpdatedAt = new Date(
        Math.max(Date.now(), parseTimestampMs(userRow.settingsUpdatedAt) + 1)
      ).toISOString();
      await db
        .update(users)
        .set({
          activityLog: currentActivityLog,
          xp: currentXp,
          streakDays: currentStreakDays,
          streakBest: currentStreakBest,
          lastActivityDate: currentLastActivityDate,
          xpSpent: clampedXpSpent,
          streakShields: validatedEquipped.streakShields,
          inactivityBufferDays: validatedEquipped.inactivityBufferDays,
          recallSurgeCharges: validatedEquipped.recallSurgeCharges,
          soundEnabled: validatedEquipped.soundEnabled,
          achievements: cleanAchievements,
          equippedTheme: validatedEquipped.equippedTheme,
          equippedAvatar: validatedEquipped.equippedAvatar,
          equippedTitle: validatedEquipped.equippedTitle,
          primaryColor: validatedEquipped.primaryColor,
          secondaryColor: validatedEquipped.secondaryColor,
          appPreferences: hydratedPrefs,
          settingsUpdatedAt: effectiveSettingsUpdatedAt,
          updatedAt: new Date(),
        })
        .where(eq(users.uid, canonicalUid));
    }

    return {
      user: {
        uid: userRow.uid,
        email: userRow.email,
        displayName: userRow.displayName ?? null,
      },
      topics: activeTopics,
      deletedTopicIds,
      activityLog: currentActivityLog,
      reminder: {
        enabled: userRow.reminderEnabled,
        time: userRow.reminderTime,
        lastNotifiedDateKey: userRow.lastNotifiedDateKey ?? null,
      },
      xp: currentXp,
      xpSpent: clampedXpSpent,
      xpBalance: computedXpBalance,
      streakShields: validatedEquipped.streakShields,
      inactivityBufferDays: validatedEquipped.inactivityBufferDays,
      recallSurgeCharges: validatedEquipped.recallSurgeCharges,
      soundEnabled: validatedEquipped.soundEnabled,
      streakDays: currentStreakDays,
      streakBest: currentStreakBest,
      lastActivityDate: currentLastActivityDate,
      equippedTheme: validatedEquipped.equippedTheme,
      equippedAvatar: validatedEquipped.equippedAvatar,
      equippedTitle: validatedEquipped.equippedTitle,
      primaryColor: validatedEquipped.primaryColor,
      secondaryColor: validatedEquipped.secondaryColor,
      unlockedMilestones: Object.keys(cleanAchievements),
      achievements: cleanAchievements,
      appPreferences: hydratedPrefs,
      settingsUpdatedAt: effectiveSettingsUpdatedAt,
      serverTime: new Date().toISOString(),
    };
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) throw error;
    console.error('Database getUserSyncState failed:', error);
    throw new Error('Failed to load synced account state.', { cause: error });
  }
}

export async function applySyncOperations(
  uid: string,
  email: string,
  displayName: string | null | undefined,
  operations: SyncOperationInput[],
  todayDateKey?: string
): Promise<{
  results: Array<{ opId: string; status: 'synced' | 'ignored_stale' }>;
  state: ServerSyncState;
}> {
  const db = await requireReadyDb();
  const normalizedEmail = email.trim().toLowerCase();

  try {
    const userRow = await getOrCreateUser(uid, normalizedEmail, displayName);
    const canonicalUid = userRow.uid;
    let currentActivityLog = sanitizeActivityLog(userRow.activityLog);
    let currentSettingsUpdatedAt = userRow.settingsUpdatedAt;
    let currentReminder: ReminderPayload = {
      enabled: userRow.reminderEnabled,
      time: userRow.reminderTime,
      lastNotifiedDateKey: userRow.lastNotifiedDateKey ?? null,
    };
    let currentXp = Math.max(0, Math.floor(Number(userRow.xp) || 0));
    let currentXpSpent = Math.min(currentXp, Math.max(0, Math.floor(Number(userRow.xpSpent) || 0)));
    let currentStreakShields = Math.max(0, Math.floor(Number(userRow.streakShields) || 0));
    let currentInactivityBufferDays = Math.max(
      0,
      Math.floor(Number(userRow.inactivityBufferDays) || 0)
    );
    let currentRecallSurgeCharges = Math.max(
      0,
      Math.floor(Number(userRow.recallSurgeCharges) || 0)
    );
    let currentSoundEnabled =
      typeof userRow.soundEnabled === 'boolean' ? userRow.soundEnabled : true;
    let currentStreakDays = Math.max(0, Math.floor(Number(userRow.streakDays) || 0));
    let currentStreakBest = Math.max(0, Math.floor(Number(userRow.streakBest) || 0));
    let currentLastActivityDate = sanitizeDateKey(userRow.lastActivityDate);
    let currentEquippedTheme =
      typeof userRow.equippedTheme === 'string' && VALID_THEME_IDS.has(userRow.equippedTheme)
        ? userRow.equippedTheme
        : 'default';
    let currentEquippedAvatar =
      typeof userRow.equippedAvatar === 'string' && VALID_AVATAR_IDS.has(userRow.equippedAvatar)
        ? userRow.equippedAvatar
        : 'default';
    let currentEquippedTitle =
      typeof userRow.equippedTitle === 'string' && VALID_TITLES.has(userRow.equippedTitle)
        ? userRow.equippedTitle
        : 'Recall Learner';
    let currentAchievements = sanitizeAchievements(userRow.achievements);
    let currentPrimaryColor = isValidColorValue(userRow.primaryColor, true)
      ? userRow.primaryColor
      : DEFAULT_PRIMARY_COLOR;
    let currentSecondaryColor = isValidColorValue(userRow.secondaryColor, true)
      ? userRow.secondaryColor
      : DEFAULT_SECONDARY_COLOR;
    let currentAppPreferences = sanitizeAppPreferences(userRow.appPreferences);

    const results: Array<{ opId: string; status: 'synced' | 'ignored_stale' }> = [];

    for (const op of operations.slice(0, 200)) {
      const opId = String(op.opId || '').slice(0, 120);
      const incomingUpdatedAt =
        typeof op.updatedAt === 'string' && Number.isFinite(Date.parse(op.updatedAt))
          ? op.updatedAt
          : new Date().toISOString();
      const incomingMs = parseTimestampMs(incomingUpdatedAt);

      if (op.type === 'upsert_topic' && op.payload && typeof op.id === 'string') {
        const topicId = op.id.trim().slice(0, 120);
        if (!topicId) continue;

        const existingRows = await db
          .select({ updatedAt: topics.updatedAt })
          .from(topics)
          .where(and(eq(topics.userUid, canonicalUid), eq(topics.id, topicId)))
          .limit(1);

        const existing = existingRows[0];
        if (existing && parseTimestampMs(existing.updatedAt) > incomingMs) {
          results.push({ opId, status: 'ignored_stale' });
          continue;
        }

        const p = op.payload;
        const cleanTitle = String(p.title ?? '').trim().slice(0, 240);
        const cleanCategory = String(p.category ?? 'General').trim().slice(0, 120) || 'General';
        const cleanDefinition = String(p.definition ?? '').trim().slice(0, 5000);
        const cleanKeyPoints = Array.isArray(p.keyPoints)
          ? p.keyPoints
              .map((kp) => String(kp ?? '').trim().slice(0, 1000))
              .filter(Boolean)
              .slice(0, 50)
          : [];

        if (!cleanTitle || !cleanDefinition) {
          results.push({ opId, status: 'ignored_stale' });
          continue;
        }

        if (
          isBuiltInSampleTopic({
            id: topicId,
            title: cleanTitle,
            isSample: Boolean(p.isSample),
          })
        ) {
          await db
            .update(topics)
            .set({ isDeleted: true, isSample: true, updatedAt: incomingUpdatedAt })
            .where(and(eq(topics.userUid, canonicalUid), eq(topics.id, topicId)));
          results.push({ opId, status: 'synced' });
          continue;
        }

        const values = {
          id: topicId,
          userUid: canonicalUid,
          userEmail: normalizedEmail,
          title: cleanTitle,
          category: cleanCategory,
          definition: cleanDefinition,
          keyPoints: cleanKeyPoints,
          stage: Math.max(0, Math.min(50, Math.floor(Number(p.stage) || 0))),
          intervalDays: Math.max(0, Math.min(3650, Math.floor(Number(p.intervalDays) || 0))),
          nextReviewDate: String(p.nextReviewDate ?? incomingUpdatedAt).slice(0, 40),
          lastReviewedAt: p.lastReviewedAt ? String(p.lastReviewedAt).slice(0, 40) : null,
          history: sanitizeHistory(p.history),
          isSample: false,
          isDeleted: false,
          createdAt: String(p.createdAt ?? incomingUpdatedAt).slice(0, 40),
          updatedAt: incomingUpdatedAt,
        };

        await db
          .insert(topics)
          .values(values)
          .onConflictDoUpdate({
            target: [topics.userUid, topics.id],
            set: {
              userEmail: normalizedEmail,
              title: values.title,
              category: values.category,
              definition: values.definition,
              keyPoints: values.keyPoints,
              stage: values.stage,
              intervalDays: values.intervalDays,
              nextReviewDate: values.nextReviewDate,
              lastReviewedAt: values.lastReviewedAt,
              history: values.history,
              isSample: values.isSample,
              isDeleted: false,
              updatedAt: values.updatedAt,
            },
          });

        results.push({ opId, status: 'synced' });
      } else if (op.type === 'delete_topic' && typeof op.id === 'string') {
        const topicId = op.id.trim().slice(0, 120);
        if (!topicId) continue;

        const existingRows = await db
          .select({ updatedAt: topics.updatedAt })
          .from(topics)
          .where(and(eq(topics.userUid, canonicalUid), eq(topics.id, topicId)))
          .limit(1);

        const existing = existingRows[0];
        if (existing && parseTimestampMs(existing.updatedAt) > incomingMs) {
          results.push({ opId, status: 'ignored_stale' });
          continue;
        }

        if (existing) {
          await db
            .update(topics)
            .set({ isDeleted: true, updatedAt: incomingUpdatedAt })
            .where(and(eq(topics.userUid, canonicalUid), eq(topics.id, topicId)));
        } else {
          await db
            .insert(topics)
            .values({
              id: topicId,
              userUid: canonicalUid,
              userEmail: normalizedEmail,
              title: 'Deleted',
              category: 'Deleted',
              definition: '',
              keyPoints: [],
              stage: 0,
              intervalDays: 0,
              nextReviewDate: incomingUpdatedAt,
              lastReviewedAt: null,
              history: [],
              isSample: false,
              isDeleted: true,
              createdAt: incomingUpdatedAt,
              updatedAt: incomingUpdatedAt,
            })
            .onConflictDoUpdate({
              target: [topics.userUid, topics.id],
              set: { isDeleted: true, updatedAt: incomingUpdatedAt },
            });
        }

        results.push({ opId, status: 'synced' });
      } else if (op.type === 'upsert_meta' && op.payload) {
        const incomingLog = sanitizeActivityLog(op.payload.activityLog);
        const existingSettingsMs = parseTimestampMs(currentSettingsUpdatedAt);
        const forceReplaceLog = Boolean(op.payload.forceReplaceActivityLog);
        const isExplicitReset = Boolean(op.payload.isExplicitReset);
        const incomingXpVal =
          typeof op.payload.xp === 'number' && Number.isFinite(op.payload.xp)
            ? Math.max(0, Math.min(10000000, Math.floor(op.payload.xp)))
            : null;
        const incomingStreakVal =
          typeof op.payload.streakDays === 'number' && Number.isFinite(op.payload.streakDays)
            ? Math.max(0, Math.min(36500, Math.floor(op.payload.streakDays)))
            : null;
        const incomingAchCount =
          op.payload.achievements && typeof op.payload.achievements === 'object'
            ? Object.keys(op.payload.achievements).length
            : Array.isArray(op.payload.unlockedMilestones)
              ? op.payload.unlockedMilestones.length
              : 0;

        // Guard: Never allow a fresh/empty second browser login to wipe existing cloud progress
        const incomingIsEmptyWipe =
          !forceReplaceLog &&
          !isExplicitReset &&
          Object.keys(incomingLog).length === 0 &&
          (incomingXpVal === null || incomingXpVal === 0) &&
          (incomingStreakVal === null || incomingStreakVal === 0) &&
          incomingAchCount === 0;
        const serverHasRealProgress =
          Object.keys(currentActivityLog).length > 0 ||
          currentXp > 0 ||
          currentStreakDays > 0 ||
          Object.keys(currentAchievements).length > 0;

        if (incomingIsEmptyWipe && serverHasRealProgress) {
          results.push({ opId, status: 'ignored_stale' });
          continue;
        }

        let settingsChanged = false;

        if (incomingMs >= existingSettingsMs) {
          if (forceReplaceLog) {
            currentActivityLog = incomingLog;
          } else if (currentAppPreferences.demoActivityScrubbedV1 === true) {
            // Merge 90-day activity counts additively per day so multi-device recalls never erase each other
            const mergedLog: Record<string, number> = { ...currentActivityLog };
            for (const [dateKey, count] of Object.entries(incomingLog)) {
              mergedLog[dateKey] = Math.max(mergedLog[dateKey] || 0, count);
            }
            currentActivityLog = mergedLog;
          } else {
            currentActivityLog = incomingLog;
          }

          // Authoritative LWW update for achievements, streak, inactivity date, XP & equipped gifts
          if (incomingXpVal !== null) {
            currentXp =
              forceReplaceLog || isExplicitReset
                ? incomingXpVal
                : Math.max(currentXp, incomingXpVal);
            settingsChanged = true;
          }
          if (incomingStreakVal !== null) {
            currentStreakDays = incomingStreakVal;
            settingsChanged = true;
          }
          if (typeof op.payload.streakBest === 'number' && Number.isFinite(op.payload.streakBest)) {
            const incomingBest = Math.max(0, Math.min(36500, Math.floor(op.payload.streakBest)));
            currentStreakBest = forceReplaceLog
              ? incomingBest
              : Math.max(currentStreakBest, incomingBest, currentStreakDays);
            settingsChanged = true;
          }
          if ('lastActivityDate' in op.payload) {
            const incomingLastDate = sanitizeDateKey(op.payload.lastActivityDate);
            if (forceReplaceLog || isExplicitReset) {
              currentLastActivityDate = incomingLastDate;
            } else if (
              incomingLastDate &&
              (!currentLastActivityDate || incomingLastDate >= currentLastActivityDate)
            ) {
              currentLastActivityDate = incomingLastDate;
            }
            settingsChanged = true;
          }
          if ('achievements' in op.payload && op.payload.achievements && typeof op.payload.achievements === 'object') {
            const incomingSanitized = sanitizeAchievements(op.payload.achievements);
            currentAchievements =
              forceReplaceLog || isExplicitReset
                ? incomingSanitized
                : sanitizeAchievements({ ...currentAchievements, ...incomingSanitized });
            settingsChanged = true;
          } else if (Array.isArray(op.payload.unlockedMilestones)) {
            const rawFromArray: Record<string, string> = {};
            for (const id of op.payload.unlockedMilestones) {
              if (typeof id === 'string' && VALID_ACHIEVEMENT_IDS.has(id)) {
                rawFromArray[id] = currentAchievements[id] || incomingUpdatedAt;
              }
            }
            const incomingSanitized = sanitizeAchievements(rawFromArray);
            currentAchievements =
              forceReplaceLog || isExplicitReset
                ? incomingSanitized
                : sanitizeAchievements({ ...currentAchievements, ...incomingSanitized });
            settingsChanged = true;
          }
          if (op.payload.reminder) {
            const r = op.payload.reminder;
            const validTime =
              typeof r.time === 'string' && /^\d{2}:\d{2}$/.test(r.time) ? r.time : '08:30';
            currentReminder = {
              enabled: Boolean(r.enabled),
              time: validTime,
              lastNotifiedDateKey:
                typeof r.lastNotifiedDateKey === 'string'
                  ? r.lastNotifiedDateKey.slice(0, 20)
                  : null,
            };
            settingsChanged = true;
          }
          if (op.payload.appPreferences) {
            currentAppPreferences = sanitizeAppPreferences(op.payload.appPreferences);
            settingsChanged = true;
          }

          if (
            typeof op.payload.equippedTheme === 'string' ||
            typeof op.payload.equippedAvatar === 'string' ||
            typeof op.payload.equippedTitle === 'string' ||
            typeof op.payload.primaryColor === 'string' ||
            typeof op.payload.secondaryColor === 'string' ||
            typeof op.payload.xpSpent === 'number' ||
            typeof op.payload.xpBalance === 'number' ||
            typeof op.payload.streakShields === 'number' ||
            typeof op.payload.inactivityBufferDays === 'number' ||
            typeof op.payload.recallSurgeCharges === 'number' ||
            typeof op.payload.soundEnabled === 'boolean'
          ) {
            settingsChanged = true;
          }

          const rawTheme = op.payload.equippedTheme ?? currentAppPreferences.equippedTheme;
          const rawAvatar = op.payload.equippedAvatar ?? currentAppPreferences.equippedAvatar;
          const rawTitle = op.payload.equippedTitle ?? currentAppPreferences.equippedTitle;
          const rawPrimary = op.payload.primaryColor ?? currentAppPreferences.primaryColor;
          const rawSecondary = op.payload.secondaryColor ?? currentAppPreferences.secondaryColor;
          const rawXpSpent =
            typeof op.payload.xpSpent === 'number' && Number.isFinite(op.payload.xpSpent)
              ? op.payload.xpSpent
              : typeof op.payload.xpBalance === 'number' && Number.isFinite(op.payload.xpBalance)
                ? Math.max(0, currentXp - Math.floor(op.payload.xpBalance))
                : currentAppPreferences.xpSpent ?? currentXpSpent;
          const rawShields =
            op.payload.streakShields ??
            currentAppPreferences.streakShields ??
            currentStreakShields;
          const rawBuffer =
            op.payload.inactivityBufferDays ??
            currentAppPreferences.inactivityBufferDays ??
            currentInactivityBufferDays;
          const rawSurge =
            op.payload.recallSurgeCharges ??
            currentAppPreferences.recallSurgeCharges ??
            currentRecallSurgeCharges;
          const rawSound =
            typeof op.payload.soundEnabled === 'boolean'
              ? op.payload.soundEnabled
              : typeof currentAppPreferences.soundEnabled === 'boolean'
                ? currentAppPreferences.soundEnabled
                : currentSoundEnabled;

          const validated = parseAppPreferences(
            {
              ...currentAppPreferences,
              equippedTheme: typeof rawTheme === 'string' ? rawTheme : currentEquippedTheme,
              equippedAvatar: typeof rawAvatar === 'string' ? rawAvatar : currentEquippedAvatar,
              equippedTitle: typeof rawTitle === 'string' ? rawTitle : currentEquippedTitle,
              primaryColor: typeof rawPrimary === 'string' ? rawPrimary : currentPrimaryColor,
              secondaryColor:
                typeof rawSecondary === 'string' ? rawSecondary : currentSecondaryColor,
              xpSpent: rawXpSpent,
              streakShields: rawShields,
              inactivityBufferDays: rawBuffer,
              recallSurgeCharges: rawSurge,
              soundEnabled: rawSound,
            },
            currentAchievements
          );
          currentEquippedTheme = validated.equippedTheme;
          currentEquippedAvatar = validated.equippedAvatar;
          currentEquippedTitle = validated.equippedTitle;
          currentPrimaryColor = validated.primaryColor;
          currentSecondaryColor = validated.secondaryColor;
          currentXpSpent = Math.min(currentXp, validated.xpSpent);
          currentStreakShields = validated.streakShields;
          currentInactivityBufferDays = validated.inactivityBufferDays;
          currentRecallSurgeCharges = validated.recallSurgeCharges;
          currentSoundEnabled = validated.soundEnabled;
          currentAppPreferences = {
            ...currentAppPreferences,
            equippedTheme: currentEquippedTheme,
            equippedAvatar: currentEquippedAvatar,
            equippedTitle: currentEquippedTitle,
            primaryColor: currentPrimaryColor,
            secondaryColor: currentSecondaryColor,
            customColorPairs: validated.customColorPairs,
            xpSpent: currentXpSpent,
            streakShields: currentStreakShields,
            inactivityBufferDays: currentInactivityBufferDays,
            recallSurgeCharges: currentRecallSurgeCharges,
            soundEnabled: currentSoundEnabled,
          };

          if (settingsChanged) {
            currentSettingsUpdatedAt = incomingUpdatedAt;
          }
        }
        // Stale meta ops (incomingMs < existingSettingsMs) only merge activityLog above
        // and NEVER resurrect achievements or overwrite newer resets/color changes.

        await db
          .update(users)
          .set({
            activityLog: currentActivityLog,
            xp: currentXp,
            xpSpent: currentXpSpent,
            streakShields: currentStreakShields,
            inactivityBufferDays: currentInactivityBufferDays,
            recallSurgeCharges: currentRecallSurgeCharges,
            soundEnabled: currentSoundEnabled,
            streakDays: currentStreakDays,
            streakBest: currentStreakBest,
            lastActivityDate: currentLastActivityDate,
            equippedTheme: currentEquippedTheme,
            equippedAvatar: currentEquippedAvatar,
            equippedTitle: currentEquippedTitle,
            primaryColor: currentPrimaryColor,
            secondaryColor: currentSecondaryColor,
            achievements: currentAchievements,
            ...(settingsChanged
              ? {
                  reminderEnabled: currentReminder.enabled,
                  reminderTime: currentReminder.time,
                  lastNotifiedDateKey: currentReminder.lastNotifiedDateKey,
                  appPreferences: currentAppPreferences,
                  settingsUpdatedAt: currentSettingsUpdatedAt,
                }
              : {}),
            updatedAt: new Date(),
          })
          .where(eq(users.uid, canonicalUid));

        results.push({ opId, status: 'synced' });
      }
    }

    const state = await getUserSyncState(canonicalUid, normalizedEmail, displayName, todayDateKey);
    return { results, state };
  } catch (error) {
    if (error instanceof DatabaseUnavailableError) throw error;
    console.error('Database applySyncOperations failed:', error);
    throw new Error('Failed to sync changes to database.', { cause: error });
  }
}
