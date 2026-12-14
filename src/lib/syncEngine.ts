import {
  deriveLatestActivityDate,
  evaluateAchievements,
  hasAchievementGapOrInvalidIds,
  parseAppPreferences,
  reconcileAchievementsWithProgress,
  sanitizeSequentialAchievements,
} from './achievements';
import type { ReminderSettings } from './notifications';
import {
  deriveRealActivitySnapshot,
  hasPhantomActivity,
  isBuiltInSampleTopic,
  mergeRealActivityIntoLog,
} from './sampleFilter';
import { formatLocalDateKey } from './srs';
import type { AppStorageState, TopicCard } from '../types/topic';

export type SyncQueueStatus = 'pending' | 'failed' | 'synced';

export interface SyncQueueItem {
  opId: string;
  id: string;
  type: 'upsert_topic' | 'delete_topic' | 'upsert_meta';
  status: SyncQueueStatus;
  updatedAt: string;
  payload?: unknown;
  retryCount: number;
  lastError?: string;
}

export interface LinkedAccountInfo {
  uid: string;
  email: string;
  displayName: string | null;
  authMethod?: 'google' | 'email' | 'offline_email';
}

export interface ScopedCacheBundle {
  appState: AppStorageState;
  reminder: ReminderSettings;
  xp: number;
  streakDays: number;
  streakBest: number;
  lastActivityDate: string | null;
  achievements: Record<string, string>;
  appPreferences: Record<string, unknown>;
  settingsUpdatedAt: string;
  syncQueue: SyncQueueItem[];
  lastSyncedAt: string | null;
}

export interface RemoteSyncState {
  user: LinkedAccountInfo;
  topics: TopicCard[];
  deletedTopicIds: Array<{ id: string; updatedAt: string }>;
  activityLog: Record<string, number>;
  reminder: ReminderSettings;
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
  settingsUpdatedAt: string;
  serverTime: string;
}

const SCOPE_PREFIX = 'recallforge_scope_v2_';
const LAST_ACCOUNT_KEY = 'recallforge_last_account_v1';
const LEGACY_TOPICS_KEY = 'mnemo_topics_v1';
const LEGACY_REMINDER_KEY = 'recallforge_reminder_v1';

const IDB_NAME = 'recallforge_offline_db';
const IDB_STORE = 'scoped_snapshots';

const DEFAULT_REMINDER: ReminderSettings = {
  enabled: false,
  time: '08:30',
  lastNotifiedDateKey: null,
};

function getScopeStorageKey(scopeId: string): string {
  return `${SCOPE_PREFIX}${scopeId}`;
}

export function loadLastLinkedAccount(): LinkedAccountInfo | null {
  try {
    const raw = window.localStorage.getItem(LAST_ACCOUNT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.uid === 'string' && typeof parsed.email === 'string') {
      const method =
        parsed.authMethod === 'google' ||
        parsed.authMethod === 'email' ||
        parsed.authMethod === 'offline_email'
          ? parsed.authMethod
          : undefined;
      return {
        uid: parsed.uid,
        email: parsed.email,
        displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
        authMethod: method,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastLinkedAccount(account: LinkedAccountInfo | null): void {
  try {
    if (!account) {
      window.localStorage.removeItem(LAST_ACCOUNT_KEY);
    } else {
      window.localStorage.setItem(LAST_ACCOUNT_KEY, JSON.stringify(account));
    }
  } catch {
    // Ignore storage errors
  }
}

function createFreshBundle(): ScopedCacheBundle {
  return {
    appState: {
      topics: [],
      activityLog: {},
      dayOffset: 0,
    },
    reminder: { ...DEFAULT_REMINDER },
    xp: 0,
    streakDays: 0,
    streakBest: 0,
    lastActivityDate: null,
    achievements: {},
    appPreferences: {},
    settingsUpdatedAt: '1970-01-01T00:00:00.000Z',
    syncQueue: [],
    lastSyncedAt: null,
  };
}

function loadLegacyGuestBundle(): ScopedCacheBundle | null {
  try {
    const rawTopics = window.localStorage.getItem(LEGACY_TOPICS_KEY);
    if (!rawTopics) return null;
    const parsedTopics = JSON.parse(rawTopics);
    if (!Array.isArray(parsedTopics)) return null;

    let reminder = { ...DEFAULT_REMINDER };
    const rawReminder = window.localStorage.getItem(LEGACY_REMINDER_KEY);
    if (rawReminder) {
      const rem = JSON.parse(rawReminder);
      reminder = {
        enabled: Boolean(rem?.enabled),
        time: typeof rem?.time === 'string' ? rem.time : '08:30',
        lastNotifiedDateKey:
          typeof rem?.lastNotifiedDateKey === 'string' ? rem.lastNotifiedDateKey : null,
      };
    }

    const cleanTopics = (parsedTopics as TopicCard[]).filter((t) => !isBuiltInSampleTopic(t));
    const todayKey = formatLocalDateKey(new Date());
    const realSnapshot = deriveRealActivitySnapshot(cleanTopics, todayKey, 'local');
    return {
      appState: {
        topics: cleanTopics,
        activityLog: realSnapshot.activityLog,
        dayOffset: 0,
      },
      reminder,
      xp: 0,
      streakDays: realSnapshot.streakDays,
      streakBest: realSnapshot.streakBest,
      lastActivityDate: realSnapshot.lastActivityDate,
      achievements: {},
      appPreferences: { demoActivityScrubbedV1: true },
      settingsUpdatedAt: new Date().toISOString(),
      syncQueue: [],
      lastSyncedAt: null,
    };
  } catch {
    return null;
  }
}

export function loadScopedBundle(scopeId: string): ScopedCacheBundle {
  try {
    const raw = window.localStorage.getItem(getScopeStorageKey(scopeId));
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ScopedCacheBundle>;
      if (parsed && parsed.appState && Array.isArray(parsed.appState.topics)) {
        const now = new Date();
        const todayKey = formatLocalDateKey(now);
        const rawTopics = parsed.appState.topics;
        const purgedSampleIds: string[] = [];
        const cleanTopics: TopicCard[] = [];
        for (const t of rawTopics) {
          if (isBuiltInSampleTopic(t)) {
            purgedSampleIds.push(t.id);
          } else {
            cleanTopics.push(t);
          }
        }

        const rawPrefs =
          parsed.appPreferences && typeof parsed.appPreferences === 'object'
            ? parsed.appPreferences
            : {};

        let effectiveActivityLog = parsed.appState.activityLog || {};
        const realSnapshot = deriveRealActivitySnapshot(cleanTopics, todayKey, 'local');

        let effectiveStreakDays =
          typeof parsed.streakDays === 'number' && Number.isFinite(parsed.streakDays)
            ? Math.max(0, Math.floor(parsed.streakDays))
            : realSnapshot.streakDays;
        let effectiveStreakBest = Math.max(
          effectiveStreakDays,
          Math.floor(Number(parsed.streakBest) || 0)
        );
        let effectiveLastActivity =
          typeof parsed.lastActivityDate === 'string' &&
          /^\d{4}-\d{2}-\d{2}$/.test(parsed.lastActivityDate)
            ? parsed.lastActivityDate
            : parsed.lastActivityDate === null
              ? null
              : deriveLatestActivityDate(effectiveActivityLog);

        const needsDemoActivityScrub =
          rawPrefs.demoActivityScrubbedV1 !== true ||
          purgedSampleIds.length > 0 ||
          hasPhantomActivity({
            storedActivityLog: effectiveActivityLog,
            storedStreakDays: effectiveStreakDays,
            storedStreakBest: effectiveStreakBest,
            realSnapshot,
          });

        if (needsDemoActivityScrub) {
          effectiveActivityLog = realSnapshot.activityLog;
          effectiveStreakDays = realSnapshot.streakDays;
          effectiveStreakBest = realSnapshot.streakBest;
          effectiveLastActivity = realSnapshot.lastActivityDate;
        }

        const rawAchievements =
          parsed.achievements && typeof parsed.achievements === 'object' ? parsed.achievements : {};
        const seqAchievements = sanitizeSequentialAchievements(rawAchievements);
        const { reconciled: cleanAchievements, changed: hadUnmetAchievements } =
          reconcileAchievementsWithProgress({
            achievements: seqAchievements,
            topics: cleanTopics,
            activityLog: effectiveActivityLog,
            virtualToday: now,
            activeStreakDays: effectiveStreakDays,
            bestStreakDays: effectiveStreakBest,
          });

        const validatedPrefs = parseAppPreferences(rawPrefs, cleanAchievements);
        const cleanPrefs: Record<string, unknown> = {
          ...rawPrefs,
          demoActivityScrubbedV1: true,
          equippedTheme: validatedPrefs.equippedTheme,
          equippedAvatar: validatedPrefs.equippedAvatar,
          equippedTitle: validatedPrefs.equippedTitle,
          primaryColor: validatedPrefs.primaryColor,
          secondaryColor: validatedPrefs.secondaryColor,
          customColorPairs: validatedPrefs.customColorPairs,
        };

        const hadGap = hasAchievementGapOrInvalidIds(rawAchievements) || hadUnmetAchievements;
        const hadInvalidEquipped =
          (typeof rawPrefs.equippedTheme === 'string' &&
            rawPrefs.equippedTheme !== validatedPrefs.equippedTheme) ||
          (typeof rawPrefs.equippedAvatar === 'string' &&
            rawPrefs.equippedAvatar !== validatedPrefs.equippedAvatar) ||
          (typeof rawPrefs.equippedTitle === 'string' &&
            rawPrefs.equippedTitle !== validatedPrefs.equippedTitle) ||
          (typeof rawPrefs.primaryColor === 'string' &&
            rawPrefs.primaryColor !== validatedPrefs.primaryColor) ||
          (typeof rawPrefs.secondaryColor === 'string' &&
            rawPrefs.secondaryColor !== validatedPrefs.secondaryColor);

        const baseReminder = parsed.reminder
          ? {
              enabled: Boolean(parsed.reminder.enabled),
              time:
                typeof parsed.reminder.time === 'string' &&
                /^\d{2}:\d{2}$/.test(parsed.reminder.time)
                  ? parsed.reminder.time
                  : '08:30',
              lastNotifiedDateKey:
                typeof parsed.reminder.lastNotifiedDateKey === 'string'
                  ? parsed.reminder.lastNotifiedDateKey
                  : null,
            }
          : { ...DEFAULT_REMINDER };

        const baseXp = Math.max(0, Math.floor(Number(parsed.xp) || 0));
        const baseSettingsUpdatedAt =
          typeof parsed.settingsUpdatedAt === 'string'
            ? parsed.settingsUpdatedAt
            : '1970-01-01T00:00:00.000Z';
        let nextSettingsUpdatedAt = baseSettingsUpdatedAt;
        let nextSyncQueue = Array.isArray(parsed.syncQueue) ? parsed.syncQueue : [];

        // Remove any queued upsert_topic ops for built-in samples and enqueue tombstones
        const sampleIdSet = new Set(purgedSampleIds);
        nextSyncQueue = nextSyncQueue.filter((item) => {
          if (item.type === 'upsert_topic' && item.payload && typeof item.payload === 'object') {
            const p = item.payload as Partial<TopicCard>;
            if (isBuiltInSampleTopic({ id: item.id, title: String(p.title ?? ''), isSample: p.isSample })) {
              sampleIdSet.add(item.id);
              return false;
            }
          }
          if (item.type === 'upsert_topic' && sampleIdSet.has(item.id)) {
            return false;
          }
          return true;
        });

        if (sampleIdSet.size > 0) {
          const purgeIso = new Date().toISOString();
          for (const sampleId of sampleIdSet) {
            nextSyncQueue = enqueueSyncOperation(nextSyncQueue, {
              id: sampleId,
              type: 'delete_topic',
              updatedAt: purgeIso,
            });
          }
        }

        if (hadGap || hadInvalidEquipped || needsDemoActivityScrub) {
          const prevMs = Date.parse(baseSettingsUpdatedAt);
          nextSettingsUpdatedAt = new Date(
            Math.max(Date.now(), (Number.isFinite(prevMs) ? prevMs : 0) + 1)
          ).toISOString();
          nextSyncQueue = enqueueSyncOperation(nextSyncQueue, {
            id: 'user_meta',
            type: 'upsert_meta',
            updatedAt: nextSettingsUpdatedAt,
            payload: {
              activityLog: effectiveActivityLog,
              reminder: baseReminder,
              xp: baseXp,
              streakDays: effectiveStreakDays,
              streakBest: effectiveStreakBest,
              lastActivityDate: effectiveLastActivity,
              equippedTheme: validatedPrefs.equippedTheme,
              equippedAvatar: validatedPrefs.equippedAvatar,
              equippedTitle: validatedPrefs.equippedTitle,
              primaryColor: validatedPrefs.primaryColor,
              secondaryColor: validatedPrefs.secondaryColor,
              unlockedMilestones: Object.keys(cleanAchievements),
              achievements: cleanAchievements,
              appPreferences: cleanPrefs,
            },
          });
        }

        const loadedBundle: ScopedCacheBundle = {
          appState: {
            topics: cleanTopics,
            activityLog: effectiveActivityLog,
            dayOffset: 0,
          },
          reminder: baseReminder,
          xp: baseXp,
          streakDays: effectiveStreakDays,
          streakBest: effectiveStreakBest,
          lastActivityDate: effectiveLastActivity,
          achievements: cleanAchievements,
          appPreferences: cleanPrefs,
          settingsUpdatedAt: nextSettingsUpdatedAt,
          syncQueue: nextSyncQueue,
          lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
        };

        if (hadGap || hadInvalidEquipped || needsDemoActivityScrub || sampleIdSet.size > 0) {
          saveScopedBundle(scopeId, loadedBundle);
        }

        return loadedBundle;
      }
    }

    if (scopeId === 'guest') {
      const migrated = loadLegacyGuestBundle();
      if (migrated) {
        saveScopedBundle(scopeId, migrated);
        return migrated;
      }
    }

    const fresh = createFreshBundle();
    saveScopedBundle(scopeId, fresh);
    return fresh;
  } catch {
    return createFreshBundle();
  }
}

export function hasScopedCache(scopeId: string): boolean {
  try {
    return window.localStorage.getItem(getScopeStorageKey(scopeId)) !== null;
  } catch {
    return false;
  }
}

function mirrorToIndexedDb(scopeId: string, bundle: ScopedCacheBundle): void {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return;
  try {
    const openReq = window.indexedDB.open(IDB_NAME, 1);
    openReq.onupgradeneeded = () => {
      const db = openReq.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    openReq.onsuccess = () => {
      try {
        const db = openReq.result;
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(bundle, scopeId);
      } catch {
        // Ignore IDB transaction errors
      }
    };
  } catch {
    // Ignore IDB restrictions
  }
}

export function saveScopedBundle(scopeId: string, bundle: ScopedCacheBundle): void {
  try {
    window.localStorage.setItem(getScopeStorageKey(scopeId), JSON.stringify(bundle));
  } catch {
    // Ignore storage quota errors
  }
  mirrorToIndexedDb(scopeId, bundle);
}

export function createSyncOpId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

/**
 * Coalesces a new mutation into the persistent syncQueue by entity id
 * so repeated offline edits produce a single idempotent upsert/delete.
 */
export function enqueueSyncOperation(
  queue: SyncQueueItem[],
  nextOp: Omit<SyncQueueItem, 'opId' | 'status' | 'retryCount'>
): SyncQueueItem[] {
  const isTopicOp = nextOp.type === 'upsert_topic' || nextOp.type === 'delete_topic';
  const filtered = queue.filter((item) => {
    if (item.status === 'synced') return false;
    if (isTopicOp && (item.type === 'upsert_topic' || item.type === 'delete_topic')) {
      return item.id !== nextOp.id;
    }
    if (nextOp.type === 'upsert_meta' && item.type === 'upsert_meta') {
      return false;
    }
    return true;
  });

  return [
    ...filtered,
    {
      ...nextOp,
      opId: createSyncOpId(nextOp.type),
      status: 'pending',
      retryCount: 0,
    },
  ];
}

function toMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const parsed = Date.parse(iso);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Merges remote PostgreSQL state with the local cached bundle using
 * last-write-wins (updatedAt) conflict resolution while preserving
 * any unconfirmed local pending queue mutations.
 */
export function mergeRemoteIntoLocalBundle(
  local: ScopedCacheBundle,
  remote: RemoteSyncState,
  remainingQueue: SyncQueueItem[]
): { merged: ScopedCacheBundle; bootstrapOps: SyncQueueItem[] } {
  const pendingTopicIds = new Set(
    remainingQueue
      .filter((item) => item.type === 'upsert_topic' || item.type === 'delete_topic')
      .map((item) => item.id)
  );
  const hasPendingMeta = remainingQueue.some((item) => item.type === 'upsert_meta');

  const deletedMap = new Map<string, number>();
  for (const d of remote.deletedTopicIds || []) {
    deletedMap.set(d.id, toMs(d.updatedAt));
  }

  const mergedMap = new Map<string, TopicCard>();
  const bootstrapOps: SyncQueueItem[] = [];
  const sampleTombstones = new Set<string>();

  // Start with remote topics (never re-inject legacy built-in sample topics)
  for (const remoteTopic of remote.topics) {
    if (isBuiltInSampleTopic(remoteTopic)) {
      sampleTombstones.add(remoteTopic.id);
      continue;
    }
    mergedMap.set(remoteTopic.id, remoteTopic);
  }

  // Reconcile local topics
  for (const localTopic of local.appState.topics) {
    if (isBuiltInSampleTopic(localTopic)) {
      sampleTombstones.add(localTopic.id);
      mergedMap.delete(localTopic.id);
      continue;
    }
    if (pendingTopicIds.has(localTopic.id)) {
      // Pending local mutation has not been confirmed yet; keep local
      const isPendingDelete = remainingQueue.some(
        (item) => item.type === 'delete_topic' && item.id === localTopic.id
      );
      if (isPendingDelete) {
        mergedMap.delete(localTopic.id);
      } else {
        mergedMap.set(localTopic.id, localTopic);
      }
      continue;
    }

    const deletedAtMs = deletedMap.get(localTopic.id);
    const localMs = toMs(localTopic.updatedAt);
    if (deletedAtMs && deletedAtMs >= localMs) {
      mergedMap.delete(localTopic.id);
      continue;
    }

    const remoteMatch = mergedMap.get(localTopic.id);
    if (!remoteMatch) {
      // Exists locally (e.g. initial starter or offline guest deck), not yet in cloud
      mergedMap.set(localTopic.id, localTopic);
      bootstrapOps.push({
        opId: createSyncOpId('upsert_topic'),
        id: localTopic.id,
        type: 'upsert_topic',
        status: 'pending',
        updatedAt: localTopic.updatedAt || new Date().toISOString(),
        payload: localTopic,
        retryCount: 0,
      });
    } else if (localMs > toMs(remoteMatch.updatedAt)) {
      mergedMap.set(localTopic.id, localTopic);
      bootstrapOps.push({
        opId: createSyncOpId('upsert_topic'),
        id: localTopic.id,
        type: 'upsert_topic',
        status: 'pending',
        updatedAt: localTopic.updatedAt,
        payload: localTopic,
        retryCount: 0,
      });
    }
  }

  // Preserve stable ordering (most recently updated / created first)
  const mergedTopics = Array.from(mergedMap.values()).sort(
    (a, b) => toMs(b.createdAt) - toMs(a.createdAt)
  );

  // Reconcile progress, milestones, streak, lastActivityDate, reminder & equipped gifts via LWW
  const localSettingsMs = toMs(local.settingsUpdatedAt);
  const remoteSettingsMs = toMs(remote.settingsUpdatedAt);
  const localIsPristineEmpty =
    !hasPendingMeta &&
    local.appState.topics.length === 0 &&
    Object.keys(local.appState.activityLog || {}).length === 0 &&
    (local.xp || 0) === 0 &&
    (local.streakDays || 0) === 0 &&
    Object.keys(local.achievements || {}).length === 0;
  const useLocalSettings = !localIsPristineEmpty && (hasPendingMeta || localSettingsMs > remoteSettingsMs);

  const remoteXp = Math.max(0, Math.floor(Number(remote.xp) || 0));
  const remoteStreakDays = Math.max(0, Math.floor(Number(remote.streakDays) || 0));
  const remoteStreakBest = Math.max(0, Math.floor(Number(remote.streakBest) || 0));
  const remoteLastActivityDate =
    typeof remote.lastActivityDate === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(remote.lastActivityDate)
      ? remote.lastActivityDate
      : remote.lastActivityDate === null
        ? null
        : deriveLatestActivityDate(remote.activityLog || {});
  const remoteAchievements = remote.achievements || {};
  const remotePrefsHydrated: Record<string, unknown> = {
    ...(remote.appPreferences || {}),
    ...(remote.equippedTheme ? { equippedTheme: remote.equippedTheme } : {}),
    ...(remote.equippedAvatar ? { equippedAvatar: remote.equippedAvatar } : {}),
    ...(remote.equippedTitle ? { equippedTitle: remote.equippedTitle } : {}),
    ...(remote.primaryColor ? { primaryColor: remote.primaryColor } : {}),
    ...(remote.secondaryColor ? { secondaryColor: remote.secondaryColor } : {}),
    ...(typeof remote.xpSpent === 'number' ? { xpSpent: remote.xpSpent } : {}),
    ...(typeof remote.streakShields === 'number' ? { streakShields: remote.streakShields } : {}),
    ...(typeof remote.inactivityBufferDays === 'number'
      ? { inactivityBufferDays: remote.inactivityBufferDays }
      : {}),
    ...(typeof remote.recallSurgeCharges === 'number'
      ? { recallSurgeCharges: remote.recallSurgeCharges }
      : {}),
    ...(typeof remote.soundEnabled === 'boolean' ? { soundEnabled: remote.soundEnabled } : {}),
  };

  // Combine real per-day activity across remote and local when both sides are post-scrub
  const baseActivityLog: Record<string, number> = { ...(remote.activityLog || {}) };
  if (!localIsPristineEmpty && local.appPreferences?.demoActivityScrubbedV1 === true) {
    for (const [dateKey, count] of Object.entries(local.appState.activityLog || {})) {
      if (count > (baseActivityLog[dateKey] || 0)) {
        baseActivityLog[dateKey] = count;
      }
    }
  }
  let mergedActivityLog: Record<string, number> =
    hasPendingMeta && local.appPreferences?.demoActivityScrubbedV1 === true
      ? { ...baseActivityLog, ...local.appState.activityLog }
      : baseActivityLog;

  const mergedXp = useLocalSettings
    ? Math.max(remoteXp, local.xp || 0)
    : Math.max(remoteXp, localIsPristineEmpty ? 0 : local.xp || 0);
  let mergedStreakDays = useLocalSettings ? Math.max(0, local.streakDays || 0) : remoteStreakDays;
  let mergedStreakBest = Math.max(
    remoteStreakBest,
    localIsPristineEmpty ? 0 : Math.max(0, local.streakBest || 0),
    mergedStreakDays
  );
  let mergedLastActivityDate = useLocalSettings
    ? local.lastActivityDate || remoteLastActivityDate
    : remoteLastActivityDate || (localIsPristineEmpty ? null : local.lastActivityDate);
  const rawMergedAchievements = useLocalSettings
    ? local.achievements || {}
    : remoteAchievements;
  const rawMergedPrefs = useLocalSettings ? local.appPreferences || {} : remotePrefsHydrated;

  const now = new Date();
  const todayKey = formatLocalDateKey(now);
  const realSnapshot = deriveRealActivitySnapshot(mergedTopics, todayKey, 'local');
  const needsMergeScrub =
    sampleTombstones.size > 0 ||
    rawMergedPrefs.demoActivityScrubbedV1 !== true ||
    hasPhantomActivity({
      storedActivityLog: mergedActivityLog,
      storedStreakDays: mergedStreakDays,
      storedStreakBest: mergedStreakBest,
      realSnapshot,
    });

  let healedMissingOnMerge = false;
  if (needsMergeScrub) {
    mergedActivityLog = realSnapshot.activityLog;
    mergedStreakDays = realSnapshot.streakDays;
    mergedStreakBest = realSnapshot.streakBest;
    mergedLastActivityDate = realSnapshot.lastActivityDate;
  } else {
    // Always guarantee every real topic review date is represented on the 90-day heatmap
    const realCovered = mergeRealActivityIntoLog(mergedActivityLog, realSnapshot);
    if (realCovered.changed) {
      mergedActivityLog = realCovered.activityLog;
      healedMissingOnMerge = true;
    }
    if (realSnapshot.streakDays > mergedStreakDays) {
      mergedStreakDays = realSnapshot.streakDays;
      healedMissingOnMerge = true;
    }
    if (realSnapshot.streakBest > mergedStreakBest) {
      mergedStreakBest = realSnapshot.streakBest;
      healedMissingOnMerge = true;
    }
    if (
      realSnapshot.lastActivityDate &&
      (!mergedLastActivityDate || realSnapshot.lastActivityDate > mergedLastActivityDate)
    ) {
      mergedLastActivityDate = realSnapshot.lastActivityDate;
      healedMissingOnMerge = true;
    }
  }

  const seqAchievements = sanitizeSequentialAchievements(rawMergedAchievements);
  const { reconciled: reconciledMergedAch, changed: achChangedOnMerge } =
    reconcileAchievementsWithProgress({
      achievements: seqAchievements,
      topics: mergedTopics,
      activityLog: mergedActivityLog,
      virtualToday: now,
      activeStreakDays: mergedStreakDays,
      bestStreakDays: mergedStreakBest,
    });
  let mergedAchievements = reconciledMergedAch;
  if (realSnapshot.totalReviews > 0) {
    const evalRes = evaluateAchievements(
      mergedTopics,
      mergedActivityLog,
      now,
      mergedAchievements,
      undefined,
      mergedStreakDays
    );
    if (evalRes.newlyUnlocked.length > 0) {
      mergedAchievements = evalRes.unlockedMap;
      healedMissingOnMerge = true;
    }
  }

  const mergedReminder = useLocalSettings ? local.reminder : remote.reminder;
  const validatedMergedPrefs = parseAppPreferences(rawMergedPrefs, mergedAchievements);
  const mergedAppPreferences: Record<string, unknown> = {
    ...rawMergedPrefs,
    demoActivityScrubbedV1: true,
    equippedTheme: validatedMergedPrefs.equippedTheme,
    equippedAvatar: validatedMergedPrefs.equippedAvatar,
    equippedTitle: validatedMergedPrefs.equippedTitle,
    primaryColor: validatedMergedPrefs.primaryColor,
    secondaryColor: validatedMergedPrefs.secondaryColor,
    customColorPairs: validatedMergedPrefs.customColorPairs,
    xpSpent: Math.min(mergedXp, validatedMergedPrefs.xpSpent),
    streakShields: validatedMergedPrefs.streakShields,
    inactivityBufferDays: validatedMergedPrefs.inactivityBufferDays,
    recallSurgeCharges: validatedMergedPrefs.recallSurgeCharges,
    soundEnabled: validatedMergedPrefs.soundEnabled,
  };
  const mergedSettingsUpdatedAt =
    needsMergeScrub || achChangedOnMerge || healedMissingOnMerge
      ? new Date(
          Math.max(Date.now(), Math.max(localSettingsMs, remoteSettingsMs) + 1)
        ).toISOString()
      : useLocalSettings
        ? local.settingsUpdatedAt
        : remote.settingsUpdatedAt;

  if (
    !hasPendingMeta &&
    !localIsPristineEmpty &&
    (localSettingsMs > remoteSettingsMs || needsMergeScrub || achChangedOnMerge || healedMissingOnMerge)
  ) {
    bootstrapOps.push({
      opId: createSyncOpId('upsert_meta'),
      id: 'user_meta',
      type: 'upsert_meta',
      status: 'pending',
      updatedAt: mergedSettingsUpdatedAt,
      payload: {
        activityLog: mergedActivityLog,
        reminder: mergedReminder,
        xp: mergedXp,
        streakDays: mergedStreakDays,
        streakBest: mergedStreakBest,
        lastActivityDate: mergedLastActivityDate,
        equippedTheme:
          typeof mergedAppPreferences.equippedTheme === 'string'
            ? mergedAppPreferences.equippedTheme
            : 'default',
        equippedAvatar:
          typeof mergedAppPreferences.equippedAvatar === 'string'
            ? mergedAppPreferences.equippedAvatar
            : 'default',
        equippedTitle:
          typeof mergedAppPreferences.equippedTitle === 'string'
            ? mergedAppPreferences.equippedTitle
            : 'Recall Learner',
        primaryColor:
          typeof mergedAppPreferences.primaryColor === 'string'
            ? mergedAppPreferences.primaryColor
            : 'cyan',
        secondaryColor:
          typeof mergedAppPreferences.secondaryColor === 'string'
            ? mergedAppPreferences.secondaryColor
            : 'emerald',
        unlockedMilestones: Object.keys(mergedAchievements),
        achievements: mergedAchievements,
        appPreferences: mergedAppPreferences,
      },
      retryCount: 0,
    });
  }

  if (sampleTombstones.size > 0) {
    const purgeIso = new Date().toISOString();
    for (const sampleId of sampleTombstones) {
      if (!pendingTopicIds.has(sampleId)) {
        bootstrapOps.push({
          opId: createSyncOpId('delete_topic'),
          id: sampleId,
          type: 'delete_topic',
          status: 'pending',
          updatedAt: purgeIso,
          retryCount: 0,
        });
      }
    }
  }

  return {
    merged: {
      appState: {
        topics: mergedTopics,
        activityLog: mergedActivityLog,
        dayOffset: 0,
      },
      reminder: mergedReminder,
      xp: mergedXp,
      streakDays: mergedStreakDays,
      streakBest: mergedStreakBest,
      lastActivityDate: mergedLastActivityDate,
      achievements: mergedAchievements,
      appPreferences: mergedAppPreferences,
      settingsUpdatedAt: mergedSettingsUpdatedAt,
      syncQueue: [...remainingQueue, ...bootstrapOps],
      lastSyncedAt: remote.serverTime || new Date().toISOString(),
    },
    bootstrapOps,
  };
}
