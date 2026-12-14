import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CalendarDays,
  Clock,
  CloudOff,
  Home,
  Lock,
  Plus,
  Settings,
  Trophy,
  Undo2,
  X,
} from 'lucide-react';
import { AchievementsView } from './components/AchievementsView';
import { ActiveRecallModal } from './components/ActiveRecallModal';
import { AvatarBadge } from './components/AvatarBadge';
import { GiftUnlockModal } from './components/GiftUnlockModal';
import { HistoryView } from './components/HistoryView';
import { HomeDashboard } from './components/HomeDashboard';
import { ScheduleView } from './components/ScheduleView';
import { SettingsView } from './components/SettingsView';
import { SyllabusModal } from './components/SyllabusModal';
import { TopicEditorModal } from './components/TopicEditorModal';
import { WelcomeSplash } from './components/WelcomeSplash';
import {
  AVATAR_OPTIONS,
  calculateGradeXp,
  daysBetweenDateKeys,
  DEFAULT_PRIMARY_COLOR,
  DEFAULT_SECONDARY_COLOR,
  evaluateAchievements,
  evaluateInactivityReset,
  FINAL_MILESTONE_ID,
  getLockedRequirementMessage,
  getMasteryLevelInfo,
  hasAchievementGapOrInvalidIds,
  INACTIVITY_RESET_DAYS,
  MAX_INACTIVITY_BUFFER_DAYS,
  MAX_RECALL_SURGE_CHARGES,
  MAX_STREAK_SHIELDS,
  parseAppPreferences,
  RECALL_SURGE_BONUS_XP,
  reconcileAchievementsWithProgress,
  sanitizeSequentialAchievements,
  THEME_OPTIONS,
  THEME_TO_COLOR_PAIR,
  TITLE_OPTIONS,
  XP_SHOP_ITEMS,
  type AchievementDefinition,
  type AvatarId,
  type ColorValue,
  type CustomColorPair,
  type MilestoneThemeId,
  type RankTitleValue,
  type XpBenefitId,
} from './lib/achievements';
import {
  playMilestoneUnlockSound,
  playPurchaseSound,
  playRecallCompleteSound,
  playTapSound,
  setSoundEffectsEnabled,
} from './lib/soundEffects';
import { applyLiveThemeVariables } from './lib/themeColors';
import { buildDueSummary, syncDueSummaryBridge } from './lib/dueSummary';
import {
  authFetch,
  checkServerSession,
  clearMemorySessionToken,
  establishGoogleSessionCookie,
  flushSyncKeepalive,
  getMemorySessionToken,
  isGoogleOAuthConfigured,
  logOut,
  logoutServerSession,
  setMemorySessionToken,
  signInWithGoogle,
  subscribeAuthState,
} from './lib/firebase';
import {
  formatTime12Hour,
  getNotificationPermission,
  isTimeReached,
  requestNotificationPermission,
  triggerRecallNotification,
  type NotificationPermissionState,
} from './lib/notifications';
import {
  addDaysFromTodayIso,
  computeSchedulePreview,
  formatLocalDateKey,
  getVirtualToday,
  sortDueTopics,
  sortUpcomingTopics,
} from './lib/srs';
import {
  deriveRealActivitySnapshot,
  hasPhantomActivity,
  isBuiltInSampleTopic,
} from './lib/sampleFilter';
import { generateTopicId } from './lib/storage';
import {
  enqueueSyncOperation,
  hasScopedCache,
  loadLastLinkedAccount,
  loadScopedBundle,
  mergeRemoteIntoLocalBundle,
  saveLastLinkedAccount,
  saveScopedBundle,
  type LinkedAccountInfo,
  type RemoteSyncState,
  type ScopedCacheBundle,
  type SyncQueueItem,
} from './lib/syncEngine';
import type {
  GradeRating,
  ReviewHistoryEntry,
  TopicCard,
  TopicDraft,
} from './types/topic';

type NavTab = 'home' | 'schedule' | 'history' | 'achievements' | 'settings';

interface RecallSessionState {
  mode: 'single' | 'due';
  queueIds: string[];
  currentIndex: number;
}

interface ToastState {
  id: number;
  message: string;
  undoSnapshot?: ScopedCacheBundle;
  tone?: 'default' | 'locked';
}

interface LiveBannerPreview {
  title: string;
  body: string;
  topicId: string;
}

function syncUrlParam(params: { reviewId?: string; mode?: 'due' } | null) {
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete('reviewId');
    url.searchParams.delete('mode');
    if (params?.reviewId) {
      url.searchParams.set('reviewId', params.reviewId);
    } else if (params?.mode) {
      url.searchParams.set('mode', params.mode);
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API restrictions in embedded contexts
  }
}

function deriveLocalOfflineUid(email: string): string {
  const clean = email.trim().toLowerCase().replace(/[^a-z0-9]/g, '_').slice(0, 32);
  return `offline_${clean}`;
}

function nextMonotonicIso(prevIso?: string | null): string {
  const prevMs = prevIso ? Date.parse(prevIso) : 0;
  const safePrev = Number.isFinite(prevMs) ? prevMs : 0;
  return new Date(Math.max(Date.now(), safePrev + 1)).toISOString();
}

function buildMetaSyncPayload(params: {
  activityLog: Record<string, number>;
  reminder: ScopedCacheBundle['reminder'];
  xp: number;
  streakDays: number;
  streakBest: number;
  lastActivityDate: string | null;
  achievements: Record<string, string>;
  appPreferences: Record<string, unknown>;
  forceReplaceActivityLog?: boolean;
  isExplicitReset?: boolean;
}) {
  const cleanAchievements = sanitizeSequentialAchievements(params.achievements);
  const parsed = parseAppPreferences(params.appPreferences, cleanAchievements);
  const safeXp = Math.max(0, Math.floor(params.xp || 0));
  const clampedXpSpent = Math.min(safeXp, parsed.xpSpent);
  const xpBalance = Math.max(0, safeXp - clampedXpSpent);
  const syncedPrefs: Record<string, unknown> = {
    ...params.appPreferences,
    equippedTheme: parsed.equippedTheme,
    equippedAvatar: parsed.equippedAvatar,
    equippedTitle: parsed.equippedTitle,
    primaryColor: parsed.primaryColor,
    secondaryColor: parsed.secondaryColor,
    customColorPairs: parsed.customColorPairs,
    xpSpent: clampedXpSpent,
    streakShields: parsed.streakShields,
    inactivityBufferDays: parsed.inactivityBufferDays,
    recallSurgeCharges: parsed.recallSurgeCharges,
    soundEnabled: parsed.soundEnabled,
  };
  return {
    activityLog: params.activityLog,
    reminder: params.reminder,
    xp: safeXp,
    xpSpent: clampedXpSpent,
    xpBalance,
    streakShields: parsed.streakShields,
    inactivityBufferDays: parsed.inactivityBufferDays,
    recallSurgeCharges: parsed.recallSurgeCharges,
    soundEnabled: parsed.soundEnabled,
    streakDays: params.streakDays,
    streakBest: params.streakBest,
    lastActivityDate: params.lastActivityDate,
    equippedTheme: parsed.equippedTheme,
    equippedAvatar: parsed.equippedAvatar,
    equippedTitle: parsed.equippedTitle,
    primaryColor: parsed.primaryColor,
    secondaryColor: parsed.secondaryColor,
    unlockedMilestones: Object.keys(cleanAchievements),
    achievements: cleanAchievements,
    appPreferences: syncedPrefs,
    ...(params.forceReplaceActivityLog ? { forceReplaceActivityLog: true } : {}),
    ...(params.isExplicitReset ? { isExplicitReset: true } : {}),
  };
}

function computeNextStreakAfterActivity(
  prevStreakDays: number,
  prevLastActivityDate: string | null,
  todayKey: string,
  streakShields = 0,
  effectiveResetDays = INACTIVITY_RESET_DAYS
): {
  nextStreakDays: number;
  shieldsConsumed: number;
  protectedByShield: boolean;
  gap: number;
} {
  if (!prevLastActivityDate) {
    return {
      nextStreakDays: Math.max(1, prevStreakDays || 1),
      shieldsConsumed: 0,
      protectedByShield: false,
      gap: 0,
    };
  }
  const gap = daysBetweenDateKeys(prevLastActivityDate, todayKey);
  if (gap <= 0) {
    return {
      nextStreakDays: Math.max(1, prevStreakDays),
      shieldsConsumed: 0,
      protectedByShield: false,
      gap,
    };
  }
  if (gap === 1) {
    return {
      nextStreakDays: Math.max(1, prevStreakDays) + 1,
      shieldsConsumed: 0,
      protectedByShield: false,
      gap,
    };
  }
  const missedDays = gap - 1;
  if (
    gap < effectiveResetDays &&
    prevStreakDays > 0 &&
    missedDays > 0 &&
    streakShields >= missedDays
  ) {
    return {
      nextStreakDays: prevStreakDays + 1,
      shieldsConsumed: missedDays,
      protectedByShield: true,
      gap,
    };
  }
  return {
    nextStreakDays: 1,
    shieldsConsumed: 0,
    protectedByShield: false,
    gap,
  };
}

export default function App() {
  // Instant local-first startup from cached account scope (never blocks offline or on cold start)
  const [linkedAccount, setLinkedAccount] = useState<LinkedAccountInfo | null>(() =>
    loadLastLinkedAccount()
  );
  const activeScopeId = linkedAccount?.uid ?? 'guest';

  const [bundle, setBundle] = useState<ScopedCacheBundle>(() =>
    loadScopedBundle(loadLastLinkedAccount()?.uid ?? 'guest')
  );
  const {
    appState,
    reminder,
    xp,
    streakDays,
    streakBest,
    lastActivityDate,
    achievements,
    appPreferences,
    syncQueue,
    lastSyncedAt,
  } = bundle;
  const { topics, activityLog, dayOffset } = appState;

  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [isSyncing, setIsSyncing] = useState(false);
  const [isAuthBusy, setIsAuthBusy] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [firebaseUserUid, setFirebaseUserUid] = useState<string | null>(null);
  // Only flips true when server explicitly rejects with 401 or an offline_email needs online linking
  const [sessionExpired, setSessionExpired] = useState<boolean>(false);

  const [notificationPermission, setNotificationPermission] =
    useState<NotificationPermissionState>(() => getNotificationPermission());
  const [liveBannerPreview, setLiveBannerPreview] = useState<LiveBannerPreview | null>(null);
  const [syllabusModalOpen, setSyllabusModalOpen] = useState(false);
  const [showWelcomeSplash, setShowWelcomeSplash] = useState(true);
  const [celebrationMilestone, setCelebrationMilestone] = useState<AchievementDefinition | null>(
    null
  );
  const [inactivityResetNotice, setInactivityResetNotice] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [recallSession, setRecallSession] = useState<RecallSessionState | null>(null);
  const [deepLinkNotice, setDeepLinkNotice] = useState<string | null>(null);
  const [editorState, setEditorState] = useState<{
    open: boolean;
    topic: TopicCard | null;
  }>({ open: false, topic: null });
  const [toast, setToast] = useState<ToastState | null>(null);

  const bundleRef = useRef(bundle);
  bundleRef.current = bundle;

  const activeScopeRef = useRef(activeScopeId);
  activeScopeRef.current = activeScopeId;

  const linkedAccountRef = useRef(linkedAccount);
  linkedAccountRef.current = linkedAccount;

  const syncInFlightRef = useRef(false);
  const urgentFlushRef = useRef(false);
  const autoFlushTimerRef = useRef<number | null>(null);

  const virtualToday = useMemo(() => getVirtualToday(dayOffset), [dayOffset]);

  const parsedPrefs = useMemo(
    () => parseAppPreferences(appPreferences, achievements),
    [achievements, appPreferences]
  );

  const levelInfo = useMemo(() => getMasteryLevelInfo(xp), [xp]);
  const xpBalance = useMemo(() => Math.max(0, xp - parsedPrefs.xpSpent), [xp, parsedPrefs.xpSpent]);

  useEffect(() => {
    setSoundEffectsEnabled(parsedPrefs.soundEnabled);
  }, [parsedPrefs.soundEnabled]);

  // Apply live CSS custom properties (--primary-accent, --secondary-accent, --accent-glow, etc.) immediately across all views
  useLayoutEffect(() => {
    applyLiveThemeVariables({
      primaryColor: parsedPrefs.primaryColor,
      secondaryColor: parsedPrefs.secondaryColor,
      equippedTheme: parsedPrefs.equippedTheme,
    });
  }, [parsedPrefs.equippedTheme, parsedPrefs.primaryColor, parsedPrefs.secondaryColor]);

  const dueSummary = useMemo(
    () => buildDueSummary(topics, activityLog, virtualToday),
    [topics, activityLog, virtualToday]
  );

  const coveredCount = useMemo(() => {
    const validIds = new Set(topics.map((t) => t.id));
    return parsedPrefs.coveredTopicIds.filter((id) => validIds.has(id)).length;
  }, [parsedPrefs.coveredTopicIds, topics]);

  const pendingQueueCount = useMemo(
    () => syncQueue.filter((item) => item.status !== 'synced').length,
    [syncQueue]
  );

  const pendingQueueSignature = useMemo(
    () =>
      syncQueue
        .filter((item) => item.status !== 'synced')
        .map((item) => item.opId)
        .join('|'),
    [syncQueue]
  );

  const needsSessionUnlock = useMemo(() => {
    if (!linkedAccount) return false;
    if (linkedAccount.authMethod === 'offline_email' && isOnline) return true;
    return sessionExpired;
  }, [isOnline, linkedAccount, sessionExpired]);

  const showToast = useCallback(
    (
      message: string,
      undoSnapshot?: ScopedCacheBundle,
      tone: 'default' | 'locked' = 'default'
    ) => {
      setToast({ id: Date.now() + Math.random(), message, undoSnapshot, tone });
    },
    []
  );

  const handleLockedItemClick = useCallback(
    (message: string) => {
      playTapSound();
      showToast(message, undefined, 'locked');
    },
    [showToast]
  );

  // Persist scoped bundle immediately to LocalStorage + IndexedDB on every mutation
  useEffect(() => {
    saveScopedBundle(activeScopeId, bundle);
  }, [activeScopeId, bundle]);

  // Sync window.getDueSummary() and localStorage['recallforge_due_summary']
  useEffect(() => {
    syncDueSummaryBridge(dueSummary);
  }, [dueSummary]);

  // Auto-dismiss toast after 5.5 seconds
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // Track online/offline state
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Enforce 5-Day Inactivity Milestone Reset and strict real-data milestone reconciliation on startup/sync
  const enforceInactivityCheck = useCallback(
    (sourceBundle: ScopedCacheBundle, referenceDate: Date): ScopedCacheBundle | null => {
      const { reconciled: verifiedAchievements, changed: hadUnmetOrGap } =
        reconcileAchievementsWithProgress({
          achievements: sourceBundle.achievements,
          topics: sourceBundle.appState.topics,
          activityLog: sourceBundle.appState.activityLog,
          virtualToday: referenceDate,
          activeStreakDays: sourceBundle.streakDays,
          bestStreakDays: sourceBundle.streakBest,
        });
      const hadGap = hadUnmetOrGap || hasAchievementGapOrInvalidIds(sourceBundle.achievements);
      const rawPrefs = sourceBundle.appPreferences || {};
      const validatedPrefs = parseAppPreferences(rawPrefs, verifiedAchievements);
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

      const todayKey = formatLocalDateKey(referenceDate);
      const evaluation = evaluateInactivityReset({
        lastActivityDate: sourceBundle.lastActivityDate,
        todayDateKey: todayKey,
        streakDays: sourceBundle.streakDays,
        achievements: verifiedAchievements,
        appPreferences: rawPrefs,
        inactivityBufferDays: validatedPrefs.inactivityBufferDays,
      });

      if (!evaluation.didReset && !hadGap && !hadInvalidEquipped) {
        return null;
      }

      const nowIso = nextMonotonicIso(sourceBundle.settingsUpdatedAt);
      if (evaluation.didReset) {
        const message = `${evaluation.inactiveDays} days inactive — streak, milestones, and theme reset to defaults.`;
        setInactivityResetNotice(message);
        showToast(message);
      }

      const nextAchievements = evaluation.didReset
        ? evaluation.nextAchievements
        : verifiedAchievements;
      const nextPrefsInput = evaluation.didReset ? evaluation.nextAppPreferences : rawPrefs;
      const nextStreakDays = evaluation.didReset ? evaluation.nextStreakDays : sourceBundle.streakDays;

      const metaPayload = buildMetaSyncPayload({
        activityLog: sourceBundle.appState.activityLog,
        reminder: sourceBundle.reminder,
        xp: sourceBundle.xp,
        streakDays: nextStreakDays,
        streakBest: sourceBundle.streakBest,
        lastActivityDate: sourceBundle.lastActivityDate,
        achievements: nextAchievements,
        appPreferences: nextPrefsInput,
        isExplicitReset: evaluation.didReset,
      });

      applyLiveThemeVariables({
        primaryColor: metaPayload.primaryColor,
        secondaryColor: metaPayload.secondaryColor,
        equippedTheme: metaPayload.equippedTheme,
      });

      return {
        ...sourceBundle,
        streakDays: nextStreakDays,
        achievements: metaPayload.achievements,
        appPreferences: metaPayload.appPreferences,
        settingsUpdatedAt: nowIso,
        syncQueue: enqueueSyncOperation(sourceBundle.syncQueue, {
          id: 'user_meta',
          type: 'upsert_meta',
          updatedAt: nowIso,
          payload: metaPayload,
        }),
      };
    },
    [showToast]
  );

  // Run 5-day inactivity check on startup and when clock dayOffset advances
  useEffect(() => {
    const resetBundle = enforceInactivityCheck(bundleRef.current, virtualToday);
    if (resetBundle) {
      bundleRef.current = resetBundle;
      saveScopedBundle(activeScopeRef.current, resetBundle);
      setBundle(resetBundle);
    }
  }, [activeScopeId, dayOffset, enforceInactivityCheck, virtualToday]);

  // Switch active user scope cleanly, migrating real guest topics without ever overwriting cloud progress
  const switchToAccountScope = useCallback((account: LinkedAccountInfo) => {
    const prevScope = activeScopeRef.current;
    const prevBundle = bundleRef.current;
    saveLastLinkedAccount(account);
    linkedAccountRef.current = account;
    activeScopeRef.current = account.uid;
    setLinkedAccount(account);

    if (prevScope === account.uid) {
      return;
    }

    if (hasScopedCache(account.uid)) {
      const existing = loadScopedBundle(account.uid);
      bundleRef.current = existing;
      setBundle(existing);
      return;
    }

    // Carry over ONLY genuine user-authored guest topics (never push empty guest meta over cloud data!)
    const guestCustomTopics =
      prevScope === 'guest'
        ? prevBundle.appState.topics.filter((t) => !isBuiltInSampleTopic(t))
        : [];
    const guestHasRealActivity =
      prevScope === 'guest' &&
      (guestCustomTopics.length > 0 ||
        Object.values(prevBundle.appState.activityLog).some((count) => Number(count) > 0) ||
        prevBundle.xp > 0);

    const initialTopics = guestCustomTopics;
    const initialActivityLog = guestHasRealActivity ? prevBundle.appState.activityLog : {};

    const nowIso = new Date().toISOString();
    let initialQueue: SyncQueueItem[] = [];
    for (const topic of guestCustomTopics) {
      initialQueue = enqueueSyncOperation(initialQueue, {
        id: topic.id,
        type: 'upsert_topic',
        updatedAt: topic.updatedAt || nowIso,
        payload: topic,
      });
    }

    // Always start settingsUpdatedAt at epoch on a fresh device login so remote cloud
    // streaks, 90-day heatmap tiles, XP, achievements, and themes win during the initial pull.
    const freshBundle: ScopedCacheBundle = {
      appState: {
        topics: initialTopics,
        activityLog: initialActivityLog,
        dayOffset: 0,
      },
      reminder: { enabled: false, time: '08:30', lastNotifiedDateKey: null },
      xp: guestHasRealActivity ? prevBundle.xp : 0,
      streakDays: guestHasRealActivity ? prevBundle.streakDays : 0,
      streakBest: guestHasRealActivity ? prevBundle.streakBest : 0,
      lastActivityDate: guestHasRealActivity ? prevBundle.lastActivityDate : null,
      achievements: guestHasRealActivity ? prevBundle.achievements : {},
      appPreferences: {},
      settingsUpdatedAt: '1970-01-01T00:00:00.000Z',
      syncQueue: initialQueue,
      lastSyncedAt: null,
    };

    bundleRef.current = freshBundle;
    saveScopedBundle(account.uid, freshBundle);
    setBundle(freshBundle);
  }, []);

  // Core Sync Routine: Flushes pending/failed syncQueue via last-write-wins & pulls remote state
  const runSyncNow = useCallback(
    async (options?: { manual?: boolean }) => {
      if (syncInFlightRef.current) {
        urgentFlushRef.current = true;
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (options?.manual) {
          showToast('Offline — queued changes will upload automatically when online.');
        }
        return;
      }

      const currentAccount = linkedAccountRef.current;
      if (!currentAccount) return;

      if (currentAccount.authMethod === 'offline_email') {
        if (options?.manual) {
          setActiveTab('settings');
          showToast('Enter your sync passphrase to link your offline account to PostgreSQL.');
        }
        return;
      }

      syncInFlightRef.current = true;
      setIsSyncing(true);
      setSyncError(null);

      const scopeAtStart = activeScopeRef.current;
      const snapshotAtStart = bundleRef.current;
      const opsToFlush = snapshotAtStart.syncQueue.filter((item) => item.status !== 'synced');
      const attemptedOpIds = new Set(opsToFlush.map((item) => item.opId));

      const localTodayKey = formatLocalDateKey(
        getVirtualToday(snapshotAtStart.appState.dayOffset)
      );

      try {
        let remoteState: RemoteSyncState;

        if (opsToFlush.length > 0) {
          const flushBody = JSON.stringify({
            today: localTodayKey,
            operations: opsToFlush.map((item) => ({
              opId: item.opId,
              id: item.id,
              type: item.type,
              updatedAt: item.updatedAt,
              payload: item.payload,
            })),
          });
          const response = await authFetch('/api/sync', {
            method: 'POST',
            keepalive: flushBody.length < 55000,
            body: flushBody,
          });

          if (!response.ok) {
            if (response.status === 401) {
              setSessionExpired(true);
            }
            const errJson = await response.json().catch(() => ({}));
            throw new Error(
              typeof errJson?.error === 'string'
                ? errJson.error
                : `Sync request failed (${response.status})`
            );
          }

          setSessionExpired(false);
          const data = (await response.json()) as { state: RemoteSyncState };
          remoteState = data.state;
        } else {
          const response = await authFetch(
            `/api/sync/state?today=${encodeURIComponent(localTodayKey)}`,
            { method: 'GET' }
          );
          if (!response.ok) {
            if (response.status === 401) {
              setSessionExpired(true);
            }
            const errJson = await response.json().catch(() => ({}));
            throw new Error(
              typeof errJson?.error === 'string'
                ? errJson.error
                : `Sync fetch failed (${response.status})`
            );
          }
          setSessionExpired(false);
          remoteState = (await response.json()) as RemoteSyncState;
        }

        if (activeScopeRef.current !== scopeAtStart) return;

        // Keep any new edits made while the network request was in flight
        const latestLocal = bundleRef.current;
        const remainingQueue = latestLocal.syncQueue.filter(
          (item) => !attemptedOpIds.has(item.opId) && item.status !== 'synced'
        );

        const { merged, bootstrapOps } = mergeRemoteIntoLocalBundle(
          latestLocal,
          remoteState,
          remainingQueue
        );

        // Enforce 5-day inactivity reset against the freshly synced remote state too
        const afterInactivityReset = enforceInactivityCheck(
          merged,
          getVirtualToday(merged.appState.dayOffset)
        );
        const finalBundle = afterInactivityReset ?? merged;
        bundleRef.current = finalBundle;
        saveScopedBundle(scopeAtStart, finalBundle);
        setBundle(finalBundle);

        // If first-time link discovered local topics not yet in Postgres, push them immediately once
        if (bootstrapOps.length > 0 && opsToFlush.length === 0) {
          const bootstrapIds = new Set(bootstrapOps.map((op) => op.opId));
          const pushRes = await authFetch('/api/sync', {
            method: 'POST',
            body: JSON.stringify({
              today: localTodayKey,
              operations: bootstrapOps.map((item) => ({
                opId: item.opId,
                id: item.id,
                type: item.type,
                updatedAt: item.updatedAt,
                payload: item.payload,
              })),
            }),
          });
          if (pushRes.ok && activeScopeRef.current === scopeAtStart) {
            const pushData = (await pushRes.json()) as { state: RemoteSyncState };
            setBundle((prev) => ({
              ...prev,
              syncQueue: prev.syncQueue.filter((item) => !bootstrapIds.has(item.opId)),
              lastSyncedAt: pushData.state.serverTime || new Date().toISOString(),
            }));
          }
        }

        if (options?.manual) {
          showToast('Synced with cloud database');
        }
      } catch (error) {
        const message =
          error instanceof Error ? error.message : 'Unable to reach sync server right now.';
        setSyncError(message);

        if (opsToFlush.length > 0 && activeScopeRef.current === scopeAtStart) {
          setBundle((prev) => ({
            ...prev,
            syncQueue: prev.syncQueue.map((item) =>
              attemptedOpIds.has(item.opId)
                ? {
                    ...item,
                    status: 'failed',
                    retryCount: item.retryCount + 1,
                    lastError: message,
                  }
                : item
            ),
          }));
        }

        if (options?.manual) {
          showToast('Sync deferred — changes remain safely queued offline.');
        }
      } finally {
        syncInFlightRef.current = false;
        setIsSyncing(false);

        const shouldFlushImmediately = urgentFlushRef.current;
        urgentFlushRef.current = false;

        // If any new pending mutations arrived while in flight (e.g. inactivity reset or theme change), flush right away
        if (
          typeof navigator !== 'undefined' &&
          navigator.onLine &&
          linkedAccountRef.current &&
          linkedAccountRef.current.authMethod !== 'offline_email' &&
          (shouldFlushImmediately ||
            bundleRef.current.syncQueue.some((item) => item.status === 'pending'))
        ) {
          window.setTimeout(
            () => {
              void runSyncNow();
            },
            shouldFlushImmediately ? 0 : 80
          );
        }
      }
    },
    [enforceInactivityCheck, showToast]
  );

  // Helper to commit any local mutation immediately to storage + trigger cloud sync without delay
  const commitBundleMutation = useCallback(
    (updater: (prev: ScopedCacheBundle) => ScopedCacheBundle) => {
      const next = updater(bundleRef.current);
      bundleRef.current = next;
      saveScopedBundle(activeScopeRef.current, next);
      setBundle(next);

      if (
        typeof navigator !== 'undefined' &&
        navigator.onLine &&
        linkedAccountRef.current &&
        linkedAccountRef.current.authMethod !== 'offline_email'
      ) {
        if (syncInFlightRef.current) {
          urgentFlushRef.current = true;
        } else {
          void runSyncNow();
        }
      }
      return next;
    },
    [runSyncNow]
  );

  // Restore persistent 30-day HttpOnly cookie session on browser refresh (zero re-login flash)
  useEffect(() => {
    if (!isOnline) return;
    let cancelled = false;
    (async () => {
      const session = await checkServerSession();
      if (cancelled || !session) return;
      if (session.authenticated && session.user) {
        setSessionExpired(false);
        const restored: LinkedAccountInfo = {
          uid: session.user.uid,
          email: session.user.email,
          displayName: session.user.displayName,
          authMethod: session.user.authMethod,
        };
        switchToAccountScope(restored);
        window.setTimeout(() => {
          void runSyncNow();
        }, 40);
      } else if (
        linkedAccountRef.current?.authMethod === 'email' &&
        !getMemorySessionToken()
      ) {
        // Cookie is missing or expired for a cached email account
        setSessionExpired(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOnline, runSyncNow, switchToAccountScope]);

  // Subscribe to Firebase Google OAuth session changes (safe offline fallback)
  useEffect(() => {
    const unsubscribe = subscribeAuthState((user) => {
      if (user) {
        setFirebaseUserUid(user.uid);
        setSessionExpired(false);
        const fallbackInfo: LinkedAccountInfo = {
          uid: user.uid,
          email: (user.email || '').toLowerCase(),
          displayName: user.displayName ?? null,
          authMethod: 'google',
        };
        if (navigator.onLine) {
          user
            .getIdToken()
            .then((idToken) => establishGoogleSessionCookie(idToken))
            .then((serverUser) => {
              const resolvedInfo: LinkedAccountInfo = serverUser
                ? {
                    uid: serverUser.uid,
                    email: serverUser.email,
                    displayName: serverUser.displayName ?? user.displayName ?? null,
                    authMethod: 'google',
                  }
                : fallbackInfo;
              switchToAccountScope(resolvedInfo);
              window.setTimeout(() => {
                void runSyncNow();
              }, 30);
            })
            .catch(() => {
              switchToAccountScope(fallbackInfo);
              window.setTimeout(() => {
                void runSyncNow();
              }, 40);
            });
        } else {
          switchToAccountScope(fallbackInfo);
        }
      } else {
        setFirebaseUserUid(null);
      }
    });
    return () => unsubscribe();
  }, [runSyncNow, switchToAccountScope]);

  // Automatic background upload when internet returns, tab hides/closes, becomes visible, or every 30s
  useEffect(() => {
    const flushPendingWithKeepalive = () => {
      const account = linkedAccountRef.current;
      if (
        typeof navigator === 'undefined' ||
        !navigator.onLine ||
        !account ||
        account.authMethod === 'offline_email'
      ) {
        return;
      }
      const snapshot = bundleRef.current;
      const pendingOps = snapshot.syncQueue.filter((item) => item.status !== 'synced');
      if (pendingOps.length === 0) return;
      const localTodayKey = formatLocalDateKey(getVirtualToday(snapshot.appState.dayOffset));
      const payload = JSON.stringify({
        today: localTodayKey,
        operations: pendingOps.map((item) => ({
          opId: item.opId,
          id: item.id,
          type: item.type,
          updatedAt: item.updatedAt,
          payload: item.payload,
        })),
      });
      flushSyncKeepalive(payload);
    };

    const handleOnlineSync = () => {
      void runSyncNow();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPendingWithKeepalive();
      } else if (document.visibilityState === 'visible' && navigator.onLine) {
        void runSyncNow();
      }
    };
    const handlePageHide = () => {
      flushPendingWithKeepalive();
    };

    window.addEventListener('online', handleOnlineSync);
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const retryInterval = window.setInterval(() => {
      if (
        navigator.onLine &&
        linkedAccountRef.current &&
        linkedAccountRef.current.authMethod !== 'offline_email' &&
        bundleRef.current.syncQueue.some((item) => item.status !== 'synced')
      ) {
        void runSyncNow();
      }
    }, 30000);

    return () => {
      window.removeEventListener('online', handleOnlineSync);
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.clearInterval(retryInterval);
    };
  }, [runSyncNow]);

  // Fast auto-flush whenever any new pending operation enters syncQueue while online
  useEffect(() => {
    if (!isOnline || !linkedAccount || !pendingQueueSignature || needsSessionUnlock) {
      return;
    }
    if (syncInFlightRef.current) {
      urgentFlushRef.current = true;
      return;
    }
    if (autoFlushTimerRef.current) {
      window.clearTimeout(autoFlushTimerRef.current);
    }
    autoFlushTimerRef.current = window.setTimeout(() => {
      void runSyncNow();
    }, 25);

    return () => {
      if (autoFlushTimerRef.current) {
        window.clearTimeout(autoFlushTimerRef.current);
      }
    };
  }, [isOnline, linkedAccount, needsSessionUnlock, pendingQueueSignature, runSyncNow]);

  const handleLinkGoogle = useCallback(async () => {
    if (!navigator.onLine) {
      showToast('Go online to sign in with Google, or use Email Link offline.');
      return;
    }
    setIsAuthBusy(true);
    setSyncError(null);
    try {
      const result = await signInWithGoogle();
      const user = result.user;
      const idToken = await user.getIdToken();
      const serverUser = await establishGoogleSessionCookie(idToken);
      const info: LinkedAccountInfo = {
        uid: serverUser?.uid || user.uid,
        email: serverUser?.email || (user.email || '').toLowerCase(),
        displayName: serverUser?.displayName ?? user.displayName ?? null,
        authMethod: 'google',
      };
      clearMemorySessionToken();
      setSessionExpired(false);
      switchToAccountScope(info);
      showToast(`Linked ${info.email || 'Google account'}`);
      window.setTimeout(() => {
        void runSyncNow();
      }, 30);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Google sign-in was cancelled or unavailable.';
      setSyncError(message);
    } finally {
      setIsAuthBusy(false);
    }
  }, [runSyncNow, showToast, switchToAccountScope]);

  const handleLinkEmail = useCallback(
    async (email: string, passphrase: string): Promise<boolean> => {
      const cleanEmail = email.trim().toLowerCase();
      setIsAuthBusy(true);
      setSyncError(null);

      // Offline fallback: scope local storage/queue under the user's Gmail identity immediately
      if (!navigator.onLine) {
        const offlineAccount: LinkedAccountInfo = {
          uid: linkedAccountRef.current?.email === cleanEmail
            ? linkedAccountRef.current.uid
            : deriveLocalOfflineUid(cleanEmail),
          email: cleanEmail,
          displayName: cleanEmail.split('@')[0],
          authMethod: 'offline_email',
        };
        switchToAccountScope(offlineAccount);
        setIsAuthBusy(false);
        showToast(`Saved locally for ${cleanEmail} — unlock to sync when online`);
        return true;
      }

      try {
        const response = await fetch('/api/auth/email-link', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'RecallForge',
          },
          body: JSON.stringify({
            email: cleanEmail,
            passphrase,
          }),
        });

        const data = (await response.json().catch(() => ({}))) as {
          token?: string;
          user?: LinkedAccountInfo;
          error?: string;
        };

        if (!response.ok || !data.token || !data.user) {
          if (response.status === 503) {
            const offlineAccount: LinkedAccountInfo = {
              uid:
                linkedAccountRef.current?.email === cleanEmail
                  ? linkedAccountRef.current.uid
                  : deriveLocalOfflineUid(cleanEmail),
              email: cleanEmail,
              displayName: cleanEmail.split('@')[0],
              authMethod: 'offline_email',
            };
            switchToAccountScope(offlineAccount);
            setSyncError(
              data.error ||
                'Cloud database (DATABASE_URL) not connected yet — saved locally and queued.'
            );
            showToast(`Linked ${cleanEmail} locally — queued for cloud sync`);
            return true;
          }
          setSyncError(data.error || 'Could not link email account.');
          return false;
        }

        setMemorySessionToken(data.token);
        setSessionExpired(false);

        const account: LinkedAccountInfo = {
          uid: data.user.uid,
          email: data.user.email,
          displayName: data.user.displayName ?? null,
          authMethod: 'email',
        };

        // If user had queued offline work under an offline_email scope for the same email, carry it over
        const prevAcc = linkedAccountRef.current;
        if (
          prevAcc &&
          prevAcc.authMethod === 'offline_email' &&
          prevAcc.email === cleanEmail &&
          prevAcc.uid !== account.uid
        ) {
          const offlineBundle = bundleRef.current;
          saveScopedBundle(account.uid, offlineBundle);
        }

        switchToAccountScope(account);
        showToast(`Synced account linked: ${account.email}`);
        window.setTimeout(() => {
          void runSyncNow();
        }, 30);
        return true;
      } catch {
        const offlineAccount: LinkedAccountInfo = {
          uid:
            linkedAccountRef.current?.email === cleanEmail
              ? linkedAccountRef.current.uid
              : deriveLocalOfflineUid(cleanEmail),
          email: cleanEmail,
          displayName: cleanEmail.split('@')[0],
          authMethod: 'offline_email',
        };
        switchToAccountScope(offlineAccount);
        setSyncError('Server unreachable or waking up — linked locally and queued for sync.');
        showToast(`Saved locally for ${cleanEmail} — will sync once online`);
        return true;
      } finally {
        setIsAuthBusy(false);
      }
    },
    [runSyncNow, showToast, switchToAccountScope]
  );

  const handleSignOut = useCallback(async () => {
    setIsAuthBusy(true);
    setSyncError(null);
    try {
      await Promise.allSettled([logOut(), logoutServerSession()]);
    } catch {
      // Proceed cleanly even if offline
    } finally {
      clearMemorySessionToken();
      setSessionExpired(false);
      setFirebaseUserUid(null);
      saveLastLinkedAccount(null);
      linkedAccountRef.current = null;
      activeScopeRef.current = 'guest';
      const guestBundle = loadScopedBundle('guest');
      bundleRef.current = guestBundle;
      setLinkedAccount(null);
      setBundle(guestBundle);
      setIsAuthBusy(false);
      showToast('Unlinked — switched to local guest mode');
    }
  }, [showToast]);

  const handleSelectTab = useCallback((nextTab: NavTab) => {
    setActiveTab((prev) => {
      if (prev !== nextTab) {
        playTapSound();
      }
      return nextTab;
    });
  }, []);

  const handleReviewTopic = useCallback((topicId: string) => {
    playTapSound();
    setDeepLinkNotice(null);
    setRecallSession({
      mode: 'single',
      queueIds: [topicId],
      currentIndex: 0,
    });
    syncUrlParam({ reviewId: topicId });
  }, []);

  const handleStartDueSession = useCallback(() => {
    const due = sortDueTopics(topics, virtualToday);
    if (due.length === 0) {
      showToast('All caught up for today.');
      return;
    }
    playTapSound();
    setDeepLinkNotice(null);
    setRecallSession({
      mode: 'due',
      queueIds: due.map((t) => t.id),
      currentIndex: 0,
    });
    syncUrlParam({ mode: 'due' });
  }, [showToast, topics, virtualToday]);

  // Resolve URL deep links (?reviewId=<topicId> or ?mode=due)
  const applyDeepLinkFromUrl = useCallback(
    (currentTopics: TopicCard[], currentVirtualToday: Date) => {
      const searchParams = new URLSearchParams(window.location.search);
      const reviewId = searchParams.get('reviewId');
      const mode = searchParams.get('mode');

      if (reviewId) {
        const target = currentTopics.find((t) => t.id === reviewId);
        if (target) {
          setRecallSession({
            mode: 'single',
            queueIds: [target.id],
            currentIndex: 0,
          });
          setDeepLinkNotice(null);
        } else {
          setDeepLinkNotice(`Deep-link topic "${reviewId}" was not found in your local library.`);
        }
        return;
      }

      if (mode === 'due') {
        const due = sortDueTopics(currentTopics, currentVirtualToday);
        if (due.length > 0) {
          setRecallSession({
            mode: 'due',
            queueIds: due.map((t) => t.id),
            currentIndex: 0,
          });
          setDeepLinkNotice(null);
        } else {
          const upcoming = sortUpcomingTopics(currentTopics, currentVirtualToday);
          if (upcoming.length > 0) {
            setDeepLinkNotice(
              'All due topics are already complete. Pick any card below to practice early.'
            );
          } else {
            setDeepLinkNotice(
              'No topics in your library yet. Click + New Topic to start active recall.'
            );
          }
        }
      }
    },
    []
  );

  useEffect(() => {
    applyDeepLinkFromUrl(topics, virtualToday);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      applyDeepLinkFromUrl(topics, virtualToday);
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [applyDeepLinkFromUrl, topics, virtualToday]);

  // Scheduled Daily Browser Notification Checker (runs every 30s while open)
  useEffect(() => {
    if (!reminder.enabled) return;

    const checkSchedule = () => {
      const currentPerm = getNotificationPermission();
      setNotificationPermission(currentPerm);
      if (currentPerm !== 'granted') return;

      const dueTopics = sortDueTopics(topics, virtualToday);
      if (dueTopics.length === 0) return;

      const todayKey = formatLocalDateKey(virtualToday);
      if (reminder.lastNotifiedDateKey === todayKey) return;
      if (!isTimeReached(reminder.time, new Date())) return;

      const target = dueTopics[0];
      const result = triggerRecallNotification(target, dueTopics.length, handleReviewTopic);
      if (result.sent) {
        const nowIso = new Date().toISOString();
        setBundle((prev) => {
          const nextReminder = { ...prev.reminder, lastNotifiedDateKey: todayKey };
          return {
            ...prev,
            reminder: nextReminder,
            settingsUpdatedAt: nowIso,
            syncQueue: enqueueSyncOperation(prev.syncQueue, {
              id: 'user_meta',
              type: 'upsert_meta',
              updatedAt: nowIso,
              payload: buildMetaSyncPayload({
                activityLog: prev.appState.activityLog,
                reminder: nextReminder,
                xp: prev.xp,
                streakDays: prev.streakDays,
                streakBest: prev.streakBest,
                lastActivityDate: prev.lastActivityDate,
                achievements: prev.achievements,
                appPreferences: prev.appPreferences,
              }),
            }),
          };
        });
        if (result.title && result.body && result.topicId) {
          setLiveBannerPreview({
            title: result.title,
            body: result.body,
            topicId: result.topicId,
          });
        }
      }
    };

    checkSchedule();
    const intervalId = window.setInterval(checkSchedule, 30000);
    return () => window.clearInterval(intervalId);
  }, [
    handleReviewTopic,
    reminder.enabled,
    reminder.lastNotifiedDateKey,
    reminder.time,
    topics,
    virtualToday,
  ]);

  const handleToggleReminder = useCallback(
    async (nextEnabled: boolean) => {
      const nowIso = nextMonotonicIso(bundleRef.current.settingsUpdatedAt);
      if (!nextEnabled) {
        commitBundleMutation((prev) => {
          const nextReminder = { ...prev.reminder, enabled: false };
          return {
            ...prev,
            reminder: nextReminder,
            settingsUpdatedAt: nowIso,
            syncQueue: enqueueSyncOperation(prev.syncQueue, {
              id: 'user_meta',
              type: 'upsert_meta',
              updatedAt: nowIso,
              payload: buildMetaSyncPayload({
                activityLog: prev.appState.activityLog,
                reminder: nextReminder,
                xp: prev.xp,
                streakDays: prev.streakDays,
                streakBest: prev.streakBest,
                lastActivityDate: prev.lastActivityDate,
                achievements: prev.achievements,
                appPreferences: prev.appPreferences,
              }),
            }),
          };
        });
        showToast('Daily reminder paused');
        return;
      }

      let perm = getNotificationPermission();
      if (perm === 'default') {
        perm = await requestNotificationPermission();
      }
      setNotificationPermission(perm);

      if (perm === 'denied') {
        commitBundleMutation((prev) => ({
          ...prev,
          reminder: { ...prev.reminder, enabled: false },
        }));
        showToast('Browser notifications are blocked. Allow them in site settings to enable.');
        return;
      }

      commitBundleMutation((prev) => {
        const nextReminder = {
          ...prev.reminder,
          enabled: true,
          lastNotifiedDateKey: null,
        };
        return {
          ...prev,
          reminder: nextReminder,
          settingsUpdatedAt: nowIso,
          syncQueue: enqueueSyncOperation(prev.syncQueue, {
            id: 'user_meta',
            type: 'upsert_meta',
            updatedAt: nowIso,
            payload: buildMetaSyncPayload({
              activityLog: prev.appState.activityLog,
              reminder: nextReminder,
              xp: prev.xp,
              streakDays: prev.streakDays,
              streakBest: prev.streakBest,
              lastActivityDate: prev.lastActivityDate,
              achievements: prev.achievements,
              appPreferences: prev.appPreferences,
            }),
          }),
        };
      });

      showToast(
        perm === 'granted'
          ? `Daily reminder enabled for ${formatTime12Hour(reminder.time)}`
          : `Daily reminder time saved (${formatTime12Hour(reminder.time)})`
      );
    },
    [commitBundleMutation, reminder.time, showToast]
  );

  const handleChangeReminderTime = useCallback(
    (nextTime: string) => {
      if (!/^\d{2}:\d{2}$/.test(nextTime)) return;
      const nowIso = nextMonotonicIso(bundleRef.current.settingsUpdatedAt);
      commitBundleMutation((prev) => {
        const nextReminder = {
          ...prev.reminder,
          time: nextTime,
          lastNotifiedDateKey: null,
        };
        return {
          ...prev,
          reminder: nextReminder,
          settingsUpdatedAt: nowIso,
          syncQueue: enqueueSyncOperation(prev.syncQueue, {
            id: 'user_meta',
            type: 'upsert_meta',
            updatedAt: nowIso,
            payload: buildMetaSyncPayload({
              activityLog: prev.appState.activityLog,
              reminder: nextReminder,
              xp: prev.xp,
              streakDays: prev.streakDays,
              streakBest: prev.streakBest,
              lastActivityDate: prev.lastActivityDate,
              achievements: prev.achievements,
              appPreferences: prev.appPreferences,
            }),
          }),
        };
      });
    },
    [commitBundleMutation]
  );

  const handleTestNotification = useCallback(async () => {
    const dueTopics = sortDueTopics(topics, virtualToday);
    const target = dueTopics[0] ?? topics[0];

    if (!target) {
      showToast('Add a topic first to test a recall notification.');
      return;
    }

    let perm = getNotificationPermission();
    if (perm === 'default') {
      perm = await requestNotificationPermission();
    }
    setNotificationPermission(perm);

    const result = triggerRecallNotification(
      target,
      Math.max(1, dueTopics.length),
      handleReviewTopic
    );

    if (result.title && result.body && result.topicId) {
      setLiveBannerPreview({
        title: result.title,
        body: result.body,
        topicId: result.topicId,
      });
    }

    if (result.sent) {
      showToast(`Notification sent for "${target.title}" — click it to jump straight to recall`);
    } else if (result.reason === 'denied') {
      showToast('Browser blocked native popups — tap the live preview banner to test deep link');
    } else {
      showToast('Preview notification ready — tap it to open ?reviewId directly');
    }
  }, [handleReviewTopic, showToast, topics, virtualToday]);

  const dueCount = useMemo(
    () => sortDueTopics(topics, virtualToday).length,
    [topics, virtualToday]
  );

  const existingCategories = useMemo(() => {
    return Array.from(new Set(topics.map((t) => t.category))).sort((a, b) =>
      a.localeCompare(b)
    );
  }, [topics]);

  const activeRecallTopic = useMemo(() => {
    if (!recallSession) return null;
    const currentId = recallSession.queueIds[recallSession.currentIndex];
    if (!currentId) return null;
    return topics.find((t) => t.id === currentId) ?? null;
  }, [recallSession, topics]);

  const handleCloseRecall = useCallback(() => {
    setRecallSession(null);
    syncUrlParam(null);
  }, []);

  const handleGradeTopic = useCallback(
    (
      topicId: string,
      rating: GradeRating,
      typedAttempt: string,
      matchedKeywords: number,
      totalKeywords: number,
      matchPercent: number
    ) => {
      const now = virtualToday;
      const reviewedAtIso =
        dayOffset === 0 ? new Date().toISOString() : now.toISOString();
      const previousSnapshot = bundleRef.current;
      const syncTimestamp = nextMonotonicIso(previousSnapshot.settingsUpdatedAt);
      const todayKey = formatLocalDateKey(now);
      const target = topics.find((t) => t.id === topicId);
      if (!target) return;

      const schedule = computeSchedulePreview(target, rating, now);
      const historyEntry: ReviewHistoryEntry = {
        id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        reviewedAt: reviewedAtIso,
        rating,
        previousStage: target.stage,
        newStage: schedule.newStage,
        previousIntervalDays: target.intervalDays,
        newIntervalDays: schedule.newIntervalDays,
        typedAttempt,
        matchedKeywords,
        totalKeywords,
        matchPercent,
      };

      const updatedCard: TopicCard = {
        ...target,
        stage: schedule.newStage,
        intervalDays: schedule.newIntervalDays,
        nextReviewDate: schedule.nextReviewDate,
        lastReviewedAt: reviewedAtIso,
        updatedAt: syncTimestamp,
        history: [historyEntry, ...target.history],
      };

      const updatedTopics = topics.map((card) => (card.id === topicId ? updatedCard : card));
      const updatedActivityLog = {
        ...activityLog,
        [todayKey]: (activityLog[todayKey] || 0) + 1,
      };

      const prevParsedPrefs = parseAppPreferences(
        previousSnapshot.appPreferences,
        previousSnapshot.achievements
      );
      const effectiveResetDays = INACTIVITY_RESET_DAYS + prevParsedPrefs.inactivityBufferDays;
      const streakOutcome = computeNextStreakAfterActivity(
        previousSnapshot.streakDays,
        previousSnapshot.lastActivityDate,
        todayKey,
        prevParsedPrefs.streakShields,
        effectiveResetDays
      );
      const nextStreakDays = streakOutcome.nextStreakDays;
      const nextStreakShields = Math.max(
        0,
        prevParsedPrefs.streakShields - streakOutcome.shieldsConsumed
      );
      const bufferUsedOnResume =
        prevParsedPrefs.inactivityBufferDays > 0 &&
        streakOutcome.gap >= INACTIVITY_RESET_DAYS &&
        streakOutcome.gap < effectiveResetDays;
      const nextInactivityBufferDays = bufferUsedOnResume
        ? 0
        : prevParsedPrefs.inactivityBufferDays;

      const surgeTriggered =
        prevParsedPrefs.recallSurgeCharges > 0 && (rating === 'good' || rating === 'easy');
      const surgeBonusXp = surgeTriggered ? RECALL_SURGE_BONUS_XP : 0;
      const nextRecallSurgeCharges = Math.max(
        0,
        prevParsedPrefs.recallSurgeCharges - (surgeTriggered ? 1 : 0)
      );

      const gradeXp = calculateGradeXp(rating, matchPercent);
      const { unlockedMap, newlyUnlocked, bonusXp } = evaluateAchievements(
        updatedTopics,
        updatedActivityLog,
        now,
        previousSnapshot.achievements,
        matchPercent,
        nextStreakDays
      );
      const totalXpEarned = gradeXp + surgeBonusXp + bonusXp;
      const nextXp = previousSnapshot.xp + totalXpEarned;
      const nextStreakBest = Math.max(previousSnapshot.streakBest, nextStreakDays);

      setInactivityResetNotice(null);

      commitBundleMutation((prev) => {
        const prevCovered = Array.isArray(prev.appPreferences?.coveredTopicIds)
          ? (prev.appPreferences.coveredTopicIds as string[])
          : [];
        const nextCovered = prevCovered.includes(topicId)
          ? prevCovered
          : [...prevCovered, topicId];
        const nextPrefs = {
          ...prev.appPreferences,
          coveredTopicIds: nextCovered,
          streakShields: nextStreakShields,
          inactivityBufferDays: nextInactivityBufferDays,
          recallSurgeCharges: nextRecallSurgeCharges,
        };
        const metaPayload = buildMetaSyncPayload({
          activityLog: updatedActivityLog,
          reminder: prev.reminder,
          xp: nextXp,
          streakDays: nextStreakDays,
          streakBest: nextStreakBest,
          lastActivityDate: todayKey,
          achievements: unlockedMap,
          appPreferences: nextPrefs,
        });

        let nextQueue = enqueueSyncOperation(prev.syncQueue, {
          id: updatedCard.id,
          type: 'upsert_topic',
          updatedAt: syncTimestamp,
          payload: updatedCard,
        });
        nextQueue = enqueueSyncOperation(nextQueue, {
          id: 'user_meta',
          type: 'upsert_meta',
          updatedAt: syncTimestamp,
          payload: metaPayload,
        });
        return {
          ...prev,
          appState: {
            ...prev.appState,
            topics: updatedTopics,
            activityLog: updatedActivityLog,
          },
          xp: nextXp,
          streakDays: nextStreakDays,
          streakBest: nextStreakBest,
          lastActivityDate: todayKey,
          achievements: unlockedMap,
          appPreferences: metaPayload.appPreferences,
          settingsUpdatedAt: syncTimestamp,
          syncQueue: nextQueue,
        };
      });

      if (newlyUnlocked.length > 0) {
        playMilestoneUnlockSound();
        setCelebrationMilestone(newlyUnlocked[0]);
      } else {
        playRecallCompleteSound();
      }

      const surgeSuffix = surgeTriggered ? ` · ⚡ +${RECALL_SURGE_BONUS_XP} XP Surge` : '';
      const shieldSuffix = streakOutcome.protectedByShield
        ? ` · 🛡️ Shield saved streak`
        : '';
      const achievementSuffix =
        newlyUnlocked.length > 0 ? ` · Gift Unlocked: ${newlyUnlocked[0].title}!` : '';

      if (recallSession && recallSession.mode === 'due') {
        const nextIndex = recallSession.currentIndex + 1;
        if (nextIndex < recallSession.queueIds.length) {
          setRecallSession({
            ...recallSession,
            currentIndex: nextIndex,
          });
          showToast(
            `+${totalXpEarned} XP · ${target.title} → Stage ${schedule.newStage}${surgeSuffix}${shieldSuffix}${achievementSuffix}`,
            previousSnapshot
          );
          return;
        }
        setRecallSession(null);
        syncUrlParam(null);
        showToast(
          `Session complete · +${totalXpEarned} XP (${recallSession.queueIds.length} ${
            recallSession.queueIds.length === 1 ? 'topic' : 'topics'
          })${surgeSuffix}${shieldSuffix}${achievementSuffix}`,
          previousSnapshot
        );
        return;
      }

      if (recallSession) {
        setRecallSession(null);
        syncUrlParam(null);
      }

      showToast(
        `+${totalXpEarned} XP · ${target.title} → Stage ${schedule.newStage} (${schedule.intervalLabel})${surgeSuffix}${shieldSuffix}${achievementSuffix}`,
        previousSnapshot
      );
    },
    [activityLog, commitBundleMutation, dayOffset, recallSession, showToast, topics, virtualToday]
  );

  const handleSaveTopic = useCallback(
    (draft: TopicDraft, existingId?: string) => {
      const nowIso = nextMonotonicIso(bundleRef.current.settingsUpdatedAt);
      const todayKey = formatLocalDateKey(virtualToday);
      if (existingId) {
        commitBundleMutation((prev) => {
          let updatedCard: TopicCard | null = null;
          const nextTopics = prev.appState.topics.map((card) => {
            if (card.id !== existingId) return card;
            updatedCard = {
              ...card,
              title: draft.title,
              category: draft.category,
              definition: draft.definition,
              keyPoints: draft.keyPoints,
              updatedAt: nowIso,
            };
            return updatedCard;
          });
          return {
            ...prev,
            appState: { ...prev.appState, topics: nextTopics },
            syncQueue: updatedCard
              ? enqueueSyncOperation(prev.syncQueue, {
                  id: existingId,
                  type: 'upsert_topic',
                  updatedAt: nowIso,
                  payload: updatedCard,
                })
              : prev.syncQueue,
          };
        });
        showToast(`Updated "${draft.title}"`);
      } else {
        const newTopic: TopicCard = {
          id: generateTopicId(draft.title),
          isSample: false,
          title: draft.title,
          category: draft.category,
          definition: draft.definition,
          keyPoints: draft.keyPoints,
          stage: 0,
          intervalDays: 0,
          nextReviewDate: addDaysFromTodayIso(0, virtualToday),
          lastReviewedAt: null,
          history: [],
          createdAt: nowIso,
          updatedAt: nowIso,
        };
        setInactivityResetNotice(null);
        commitBundleMutation((prev) => {
          const prevPrefs = parseAppPreferences(prev.appPreferences, prev.achievements);
          const effectiveResetDays = INACTIVITY_RESET_DAYS + prevPrefs.inactivityBufferDays;
          const streakOutcome = computeNextStreakAfterActivity(
            prev.streakDays,
            prev.lastActivityDate,
            todayKey,
            prevPrefs.streakShields,
            effectiveResetDays
          );
          const nextStreakDays = streakOutcome.nextStreakDays;
          const nextStreakBest = Math.max(prev.streakBest, nextStreakDays);
          const nextTopics = [newTopic, ...prev.appState.topics];
          const nextPrefs = {
            ...prev.appPreferences,
            streakShields: Math.max(0, prevPrefs.streakShields - streakOutcome.shieldsConsumed),
            inactivityBufferDays:
              prevPrefs.inactivityBufferDays > 0 &&
              streakOutcome.gap >= INACTIVITY_RESET_DAYS &&
              streakOutcome.gap < effectiveResetDays
                ? 0
                : prevPrefs.inactivityBufferDays,
          };
          const metaPayload = buildMetaSyncPayload({
            activityLog: prev.appState.activityLog,
            reminder: prev.reminder,
            xp: prev.xp,
            streakDays: nextStreakDays,
            streakBest: nextStreakBest,
            lastActivityDate: todayKey,
            achievements: prev.achievements,
            appPreferences: nextPrefs,
          });
          let nextQueue = enqueueSyncOperation(prev.syncQueue, {
            id: newTopic.id,
            type: 'upsert_topic',
            updatedAt: nowIso,
            payload: newTopic,
          });
          nextQueue = enqueueSyncOperation(nextQueue, {
            id: 'user_meta',
            type: 'upsert_meta',
            updatedAt: nowIso,
            payload: metaPayload,
          });
          return {
            ...prev,
            appState: {
              ...prev.appState,
              topics: nextTopics,
            },
            streakDays: nextStreakDays,
            streakBest: nextStreakBest,
            lastActivityDate: todayKey,
            appPreferences: metaPayload.appPreferences,
            settingsUpdatedAt: nowIso,
            syncQueue: nextQueue,
          };
        });
        playTapSound();
        showToast(`Added "${draft.title}" to today's recall queue`);
      }
      setEditorState({ open: false, topic: null });
    },
    [commitBundleMutation, showToast, virtualToday]
  );

  const handleDeleteTopic = useCallback(
    (topicId: string) => {
      const target = topics.find((t) => t.id === topicId);
      const snapshot = bundleRef.current;
      const nowIso = nextMonotonicIso(snapshot.settingsUpdatedAt);
      commitBundleMutation((prev) => ({
        ...prev,
        appState: {
          ...prev.appState,
          topics: prev.appState.topics.filter((t) => t.id !== topicId),
        },
        syncQueue: enqueueSyncOperation(prev.syncQueue, {
          id: topicId,
          type: 'delete_topic',
          updatedAt: nowIso,
        }),
      }));
      if (target) {
        showToast(`Deleted "${target.title}"`, snapshot);
      }
    },
    [commitBundleMutation, showToast, topics]
  );

  const handleUndoToast = useCallback(() => {
    if (!toast?.undoSnapshot) return;
    const restored = toast.undoSnapshot;
    const nowIso = nextMonotonicIso(bundleRef.current.settingsUpdatedAt);

    // Enqueue restored topic states & meta so undo syncs cleanly across devices
    let nextQueue = restored.syncQueue;
    const currentById = new Map(bundleRef.current.appState.topics.map((t) => [t.id, t]));
    const restoredById = new Map(restored.appState.topics.map((t) => [t.id, t]));

    for (const [id, restoredTopic] of restoredById.entries()) {
      const cur = currentById.get(id);
      if (!cur || cur.updatedAt !== restoredTopic.updatedAt) {
        const stamped = { ...restoredTopic, updatedAt: nowIso };
        nextQueue = enqueueSyncOperation(nextQueue, {
          id,
          type: 'upsert_topic',
          updatedAt: nowIso,
          payload: stamped,
        });
      }
    }
    for (const id of currentById.keys()) {
      if (!restoredById.has(id)) {
        nextQueue = enqueueSyncOperation(nextQueue, {
          id,
          type: 'delete_topic',
          updatedAt: nowIso,
        });
      }
    }

    nextQueue = enqueueSyncOperation(nextQueue, {
      id: 'user_meta',
      type: 'upsert_meta',
      updatedAt: nowIso,
      payload: buildMetaSyncPayload({
        activityLog: restored.appState.activityLog,
        reminder: restored.reminder,
        xp: restored.xp,
        streakDays: restored.streakDays,
        streakBest: restored.streakBest,
        lastActivityDate: restored.lastActivityDate,
        achievements: restored.achievements,
        appPreferences: restored.appPreferences,
      }),
    });

    commitBundleMutation(() => ({
      ...restored,
      settingsUpdatedAt: nowIso,
      syncQueue: nextQueue,
    }));
    setToast(null);
  }, [commitBundleMutation, toast]);

  const handleCopyDeepLink = useCallback(
    (topicId: string) => {
      const url = new URL(window.location.href);
      url.search = `?reviewId=${encodeURIComponent(topicId)}`;
      navigator.clipboard?.writeText(url.toString()).catch(() => {});
      showToast(`Copied deep link (?reviewId=${topicId})`);
    },
    [showToast]
  );

  const handleImportBackup = useCallback(
    (importedTopics: TopicCard[], importedActivityLog?: Record<string, number>) => {
      const snapshot = bundleRef.current;
      const nowIso = nextMonotonicIso(snapshot.settingsUpdatedAt);
      const stampedTopics = importedTopics.map((t) => ({ ...t, updatedAt: nowIso }));

      commitBundleMutation((prev) => {
        const nextActivityLog = importedActivityLog ?? prev.appState.activityLog;
        let nextQueue = prev.syncQueue;
        for (const topic of stampedTopics) {
          nextQueue = enqueueSyncOperation(nextQueue, {
            id: topic.id,
            type: 'upsert_topic',
            updatedAt: nowIso,
            payload: topic,
          });
        }
        nextQueue = enqueueSyncOperation(nextQueue, {
          id: 'user_meta',
          type: 'upsert_meta',
          updatedAt: nowIso,
          payload: buildMetaSyncPayload({
            activityLog: nextActivityLog,
            reminder: prev.reminder,
            xp: prev.xp,
            streakDays: prev.streakDays,
            streakBest: prev.streakBest,
            lastActivityDate: prev.lastActivityDate,
            achievements: prev.achievements,
            appPreferences: prev.appPreferences,
          }),
        });
        return {
          ...prev,
          appState: {
            topics: stampedTopics,
            activityLog: nextActivityLog,
            dayOffset: 0,
          },
          settingsUpdatedAt: nowIso,
          syncQueue: nextQueue,
        };
      });
      showToast(`Imported ${importedTopics.length} topics`, snapshot);
    },
    [commitBundleMutation, showToast]
  );

  const handleClearDemoTopics = useCallback(() => {
    const prev = bundleRef.current;
    const removedSamples = prev.appState.topics.filter((t) => isBuiltInSampleTopic(t));
    const remaining = prev.appState.topics.filter((t) => !isBuiltInSampleTopic(t));
    const todayKey = formatLocalDateKey(virtualToday);
    const realSnapshot = deriveRealActivitySnapshot(remaining, todayKey, 'local');
    const phantomDetected = hasPhantomActivity({
      storedActivityLog: prev.appState.activityLog,
      storedStreakDays: prev.streakDays,
      storedStreakBest: prev.streakBest,
      realSnapshot,
    });
    const achCheck = reconcileAchievementsWithProgress({
      achievements: prev.achievements,
      topics: remaining,
      activityLog: realSnapshot.activityLog,
      virtualToday,
      activeStreakDays: realSnapshot.streakDays,
      bestStreakDays: realSnapshot.streakBest,
    });

    if (
      removedSamples.length === 0 &&
      !phantomDetected &&
      !achCheck.changed &&
      prev.appPreferences?.demoActivityScrubbedV1 === true
    ) {
      if (
        linkedAccountRef.current &&
        linkedAccountRef.current.authMethod !== 'offline_email' &&
        typeof navigator !== 'undefined' &&
        navigator.onLine &&
        !syncInFlightRef.current
      ) {
        void runSyncNow();
      }
      showToast('No sample topics or demo streaks found.');
      return;
    }

    const nowIso = nextMonotonicIso(prev.settingsUpdatedAt);
    let nextQueue = prev.syncQueue.filter(
      (op) => !(op.type === 'upsert_topic' && removedSamples.some((s) => s.id === op.id))
    );
    for (const sample of removedSamples) {
      nextQueue = enqueueSyncOperation(nextQueue, {
        id: sample.id,
        type: 'delete_topic',
        updatedAt: nowIso,
      });
    }

    const nextPrefs = {
      ...prev.appPreferences,
      demoActivityScrubbedV1: true,
    };
    const metaPayload = buildMetaSyncPayload({
      activityLog: realSnapshot.activityLog,
      reminder: prev.reminder,
      xp: prev.xp,
      streakDays: realSnapshot.streakDays,
      streakBest: realSnapshot.streakBest,
      lastActivityDate: realSnapshot.lastActivityDate,
      achievements: achCheck.reconciled,
      appPreferences: nextPrefs,
      forceReplaceActivityLog: true,
    });
    nextQueue = enqueueSyncOperation(nextQueue, {
      id: 'user_meta',
      type: 'upsert_meta',
      updatedAt: nowIso,
      payload: metaPayload,
    });

    applyLiveThemeVariables({
      primaryColor: metaPayload.primaryColor,
      secondaryColor: metaPayload.secondaryColor,
      equippedTheme: metaPayload.equippedTheme,
    });

    const nextBundle: ScopedCacheBundle = {
      ...prev,
      appState: {
        ...prev.appState,
        topics: remaining,
        activityLog: realSnapshot.activityLog,
        dayOffset: 0,
      },
      streakDays: realSnapshot.streakDays,
      streakBest: realSnapshot.streakBest,
      lastActivityDate: realSnapshot.lastActivityDate,
      achievements: achCheck.reconciled,
      appPreferences: metaPayload.appPreferences,
      settingsUpdatedAt: nowIso,
      syncQueue: nextQueue,
    };

    bundleRef.current = nextBundle;
    saveScopedBundle(activeScopeRef.current, nextBundle);
    setBundle(nextBundle);

    if (
      linkedAccountRef.current &&
      linkedAccountRef.current.authMethod !== 'offline_email' &&
      typeof navigator !== 'undefined' &&
      navigator.onLine
    ) {
      if (syncInFlightRef.current) {
        urgentFlushRef.current = true;
      } else {
        void runSyncNow();
      }
    }

    showToast(
      removedSamples.length > 0
        ? `Cleared ${removedSamples.length} sample ${removedSamples.length === 1 ? 'topic' : 'topics'} & synced real streaks.`
        : 'Cleared leftover demo streaks & activity.'
    );
  }, [runSyncNow, showToast, virtualToday]);

  const updateAppPreferences = useCallback(
    (patch: Record<string, unknown>, toastMessage?: string) => {
      const prev = bundleRef.current;
      const nowIso = nextMonotonicIso(prev.settingsUpdatedAt);
      const nextPrefs = {
        ...prev.appPreferences,
        ...patch,
      };
      const metaPayload = buildMetaSyncPayload({
        activityLog: prev.appState.activityLog,
        reminder: prev.reminder,
        xp: prev.xp,
        streakDays: prev.streakDays,
        streakBest: prev.streakBest,
        lastActivityDate: prev.lastActivityDate,
        achievements: prev.achievements,
        appPreferences: nextPrefs,
      });
      applyLiveThemeVariables({
        primaryColor: metaPayload.primaryColor,
        secondaryColor: metaPayload.secondaryColor,
        equippedTheme: metaPayload.equippedTheme,
      });
      const nextBundle: ScopedCacheBundle = {
        ...prev,
        appPreferences: metaPayload.appPreferences,
        settingsUpdatedAt: nowIso,
        syncQueue: enqueueSyncOperation(prev.syncQueue, {
          id: 'user_meta',
          type: 'upsert_meta',
          updatedAt: nowIso,
          payload: metaPayload,
        }),
      };
      bundleRef.current = nextBundle;
      saveScopedBundle(activeScopeRef.current, nextBundle);
      setBundle(nextBundle);

      if (toastMessage) {
        showToast(toastMessage);
      }

      if (
        linkedAccountRef.current &&
        linkedAccountRef.current.authMethod !== 'offline_email' &&
        typeof navigator !== 'undefined' &&
        navigator.onLine
      ) {
        if (syncInFlightRef.current) {
          urgentFlushRef.current = true;
        } else {
          void runSyncNow();
        }
      }
    },
    [runSyncNow, showToast]
  );

  const getVerifiedUnlocked = useCallback(() => {
    const cur = bundleRef.current;
    return reconcileAchievementsWithProgress({
      achievements: cur.achievements,
      topics: cur.appState.topics,
      activityLog: cur.appState.activityLog,
      virtualToday,
      activeStreakDays: cur.streakDays,
      bestStreakDays: cur.streakBest,
    }).reconciled;
  }, [virtualToday]);

  const handleEquipTheme = useCallback(
    (themeId: MilestoneThemeId) => {
      const option = THEME_OPTIONS.find((t) => t.id === themeId);
      if (!option) return;
      const validUnlocked = getVerifiedUnlocked();
      if (option.requiredAchievement && !validUnlocked[option.requiredAchievement]) {
        handleLockedItemClick(
          getLockedRequirementMessage(option.requiredAchievement, validUnlocked)
        );
        return;
      }
      const pair = THEME_TO_COLOR_PAIR[themeId];
      applyLiveThemeVariables({
        primaryColor: pair.primary,
        secondaryColor: pair.secondary,
        equippedTheme: themeId,
      });
      updateAppPreferences(
        {
          equippedTheme: themeId,
          primaryColor: pair.primary,
          secondaryColor: pair.secondary,
        },
        `Equipped theme: ${option.name}`
      );
    },
    [getVerifiedUnlocked, handleLockedItemClick, updateAppPreferences]
  );

  const handleChangePrimaryColor = useCallback(
    (primaryColor: ColorValue) => {
      if (!parsedPrefs.customColorMixUnlocked) {
        handleLockedItemClick(
          getLockedRequirementMessage(FINAL_MILESTONE_ID, getVerifiedUnlocked(), {
            forCustomColorMix: true,
          })
        );
        return;
      }
      applyLiveThemeVariables({
        primaryColor,
        secondaryColor: parsedPrefs.secondaryColor,
        equippedTheme: 'custom',
      });
      updateAppPreferences(
        { equippedTheme: 'custom', primaryColor, secondaryColor: parsedPrefs.secondaryColor },
        'Updated primary color'
      );
    },
    [
      getVerifiedUnlocked,
      handleLockedItemClick,
      parsedPrefs.customColorMixUnlocked,
      parsedPrefs.secondaryColor,
      updateAppPreferences,
    ]
  );

  const handleChangeSecondaryColor = useCallback(
    (secondaryColor: ColorValue) => {
      if (!parsedPrefs.customColorMixUnlocked) {
        handleLockedItemClick(
          getLockedRequirementMessage(FINAL_MILESTONE_ID, getVerifiedUnlocked(), {
            forCustomColorMix: true,
          })
        );
        return;
      }
      applyLiveThemeVariables({
        primaryColor: parsedPrefs.primaryColor,
        secondaryColor,
        equippedTheme: 'custom',
      });
      updateAppPreferences(
        { equippedTheme: 'custom', primaryColor: parsedPrefs.primaryColor, secondaryColor },
        'Updated secondary color'
      );
    },
    [
      getVerifiedUnlocked,
      handleLockedItemClick,
      parsedPrefs.customColorMixUnlocked,
      parsedPrefs.primaryColor,
      updateAppPreferences,
    ]
  );

  const handleApplyColorPair = useCallback(
    (primaryColor: ColorValue, secondaryColor: ColorValue, label?: string) => {
      if (!parsedPrefs.customColorMixUnlocked) {
        handleLockedItemClick(
          getLockedRequirementMessage(FINAL_MILESTONE_ID, getVerifiedUnlocked(), {
            forCustomColorMix: true,
          })
        );
        return;
      }
      applyLiveThemeVariables({
        primaryColor,
        secondaryColor,
        equippedTheme: 'custom',
      });
      updateAppPreferences(
        { equippedTheme: 'custom', primaryColor, secondaryColor },
        label ? `Applied ${label} palette` : 'Updated theme colors'
      );
    },
    [getVerifiedUnlocked, handleLockedItemClick, parsedPrefs.customColorMixUnlocked, updateAppPreferences]
  );

  const handleSaveCustomColorPair = useCallback(
    (name: string, primaryHex: string, secondaryHex: string) => {
      if (!parsedPrefs.customColorMixUnlocked) {
        handleLockedItemClick(
          getLockedRequirementMessage(FINAL_MILESTONE_ID, getVerifiedUnlocked(), {
            forCustomColorMix: true,
          })
        );
        return;
      }
      const cleanName = name.trim().slice(0, 28) || 'Custom Mix';
      const newPair: CustomColorPair = {
        id: `mix-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: cleanName,
        primaryHex: primaryHex.toUpperCase(),
        secondaryHex: secondaryHex.toUpperCase(),
      };
      const existing = parsedPrefs.customColorPairs;
      const nextPairs = [newPair, ...existing].slice(0, 6);
      applyLiveThemeVariables({
        primaryColor: newPair.primaryHex,
        secondaryColor: newPair.secondaryHex,
        equippedTheme: 'custom',
      });
      updateAppPreferences(
        {
          equippedTheme: 'custom',
          primaryColor: newPair.primaryHex,
          secondaryColor: newPair.secondaryHex,
          customColorPairs: nextPairs,
        },
        `Saved custom pair "${cleanName}"`
      );
    },
    [
      getVerifiedUnlocked,
      handleLockedItemClick,
      parsedPrefs.customColorMixUnlocked,
      parsedPrefs.customColorPairs,
      updateAppPreferences,
    ]
  );

  const handleDeleteCustomColorPair = useCallback(
    (pairId: string) => {
      if (!parsedPrefs.customColorMixUnlocked) return;
      const nextPairs = parsedPrefs.customColorPairs.filter((p) => p.id !== pairId);
      updateAppPreferences({ customColorPairs: nextPairs }, 'Removed custom color pair');
    },
    [parsedPrefs.customColorMixUnlocked, parsedPrefs.customColorPairs, updateAppPreferences]
  );

  const handleEquipAvatar = useCallback(
    (avatarId: AvatarId) => {
      const option = AVATAR_OPTIONS.find((a) => a.id === avatarId);
      const validUnlocked = getVerifiedUnlocked();
      if (option?.requiredAchievement && !validUnlocked[option.requiredAchievement]) {
        handleLockedItemClick(
          getLockedRequirementMessage(option.requiredAchievement, validUnlocked)
        );
        return;
      }
      updateAppPreferences({ equippedAvatar: avatarId }, 'Equipped avatar badge');
    },
    [getVerifiedUnlocked, handleLockedItemClick, updateAppPreferences]
  );

  const handleEquipTitle = useCallback(
    (title: RankTitleValue) => {
      const option = TITLE_OPTIONS.find((t) => t.value === title);
      const validUnlocked = getVerifiedUnlocked();
      if (option?.requiredAchievement && !validUnlocked[option.requiredAchievement]) {
        handleLockedItemClick(
          getLockedRequirementMessage(option.requiredAchievement, validUnlocked)
        );
        return;
      }
      updateAppPreferences({ equippedTitle: title }, `Equipped rank: ${title}`);
    },
    [getVerifiedUnlocked, handleLockedItemClick, updateAppPreferences]
  );

  const handleEquipMilestoneGift = useCallback(
    (milestone: AchievementDefinition) => {
      const validUnlocked = getVerifiedUnlocked();
      if (!validUnlocked[milestone.id]) {
        handleLockedItemClick(getLockedRequirementMessage(milestone.id, validUnlocked));
        return;
      }
      const patch: Record<string, unknown> = {};
      if (milestone.gift.themeId) {
        const pair = THEME_TO_COLOR_PAIR[milestone.gift.themeId];
        patch.equippedTheme = milestone.gift.themeId;
        patch.primaryColor = pair.primary;
        patch.secondaryColor = pair.secondary;
      }
      if (milestone.gift.avatarId) patch.equippedAvatar = milestone.gift.avatarId;
      if (milestone.gift.rankTitle) patch.equippedTitle = milestone.gift.rankTitle;
      if (Object.keys(patch).length > 0) {
        playTapSound();
        updateAppPreferences(patch, `Equipped ${milestone.title} rewards!`);
      }
    },
    [handleLockedItemClick, updateAppPreferences, virtualToday]
  );

  const handlePurchaseXpBenefit = useCallback(
    (benefitId: XpBenefitId) => {
      const item = XP_SHOP_ITEMS.find((entry) => entry.id === benefitId);
      if (!item) return;

      const prev = bundleRef.current;
      const parsed = parseAppPreferences(prev.appPreferences, prev.achievements);
      const availableBalance = Math.max(0, prev.xp - parsed.xpSpent);

      if (availableBalance < item.cost) {
        showToast(`Need ${item.cost - availableBalance} more XP for ${item.title}.`);
        return;
      }

      if (benefitId === 'streak_shield') {
        if (parsed.streakShields >= MAX_STREAK_SHIELDS) {
          showToast(`Maximum ${MAX_STREAK_SHIELDS} Streak Shields already active.`);
          return;
        }
        playPurchaseSound();
        updateAppPreferences(
          {
            xpSpent: parsed.xpSpent + item.cost,
            streakShields: parsed.streakShields + 1,
          },
          `🛡️ Equipped 1-Day Streak Shield (${parsed.streakShields + 1} active · -${item.cost} XP)`
        );
        return;
      }

      if (benefitId === 'inactivity_buffer') {
        if (parsed.inactivityBufferDays >= MAX_INACTIVITY_BUFFER_DAYS) {
          showToast(`Maximum +${MAX_INACTIVITY_BUFFER_DAYS}d Grace Buffer already active.`);
          return;
        }
        const nextBuffer = Math.min(MAX_INACTIVITY_BUFFER_DAYS, parsed.inactivityBufferDays + 2);
        playPurchaseSound();
        updateAppPreferences(
          {
            xpSpent: parsed.xpSpent + item.cost,
            inactivityBufferDays: nextBuffer,
          },
          `⏳ Grace Buffer extended to +${nextBuffer}d (${INACTIVITY_RESET_DAYS + nextBuffer}d limit · -${item.cost} XP)`
        );
        return;
      }

      if (parsed.recallSurgeCharges >= MAX_RECALL_SURGE_CHARGES) {
        showToast(`Maximum ${MAX_RECALL_SURGE_CHARGES} Recall Surge charges already armed.`);
        return;
      }
      playPurchaseSound();
      updateAppPreferences(
        {
          xpSpent: parsed.xpSpent + item.cost,
          recallSurgeCharges: parsed.recallSurgeCharges + 1,
        },
        `⚡ +${RECALL_SURGE_BONUS_XP} XP Recall Surge armed for your next Good/Easy recall (-${item.cost} XP)`
      );
    },
    [showToast, updateAppPreferences]
  );

  const handleToggleSound = useCallback(
    (enabled: boolean) => {
      setSoundEffectsEnabled(enabled);
      if (enabled) {
        playTapSound();
      }
      updateAppPreferences(
        { soundEnabled: enabled },
        enabled ? 'Sound effects enabled' : 'Sound effects muted'
      );
    },
    [updateAppPreferences]
  );

  const handleToggleCoveredTopic = useCallback(
    (topicId: string) => {
      const nowIso = nextMonotonicIso(bundleRef.current.settingsUpdatedAt);
      commitBundleMutation((prev) => {
        const current = Array.isArray(prev.appPreferences?.coveredTopicIds)
          ? (prev.appPreferences.coveredTopicIds as string[])
          : [];
        const exists = current.includes(topicId);
        const nextCovered = exists
          ? current.filter((id) => id !== topicId)
          : [...current, topicId];
        const nextPrefs = {
          ...prev.appPreferences,
          coveredTopicIds: nextCovered,
        };
        const metaPayload = buildMetaSyncPayload({
          activityLog: prev.appState.activityLog,
          reminder: prev.reminder,
          xp: prev.xp,
          streakDays: prev.streakDays,
          streakBest: prev.streakBest,
          lastActivityDate: prev.lastActivityDate,
          achievements: prev.achievements,
          appPreferences: nextPrefs,
        });
        return {
          ...prev,
          appPreferences: metaPayload.appPreferences,
          settingsUpdatedAt: nowIso,
          syncQueue: enqueueSyncOperation(prev.syncQueue, {
            id: 'user_meta',
            type: 'upsert_meta',
            updatedAt: nowIso,
            payload: metaPayload,
          }),
        };
      });
    },
    [commitBundleMutation]
  );

  const navItems: { id: NavTab; label: string; icon: React.ReactNode }[] = [
    { id: 'home', label: 'Home', icon: <Home className="w-5 h-5" /> },
    { id: 'schedule', label: 'Schedule', icon: <CalendarDays className="w-5 h-5" /> },
    { id: 'history', label: 'History', icon: <Clock className="w-5 h-5" /> },
    { id: 'achievements', label: 'Achievements', icon: <Trophy className="w-5 h-5" /> },
  ];

  return (
    <div className="min-h-screen bg-black text-[#F4F4F6] flex flex-col">
      {/* Fast 1.2s Animated App-Open Welcome Splash */}
      <AnimatePresence>
        {showWelcomeSplash && (
          <WelcomeSplash
            key="welcome-splash"
            equippedAvatar={parsedPrefs.equippedAvatar}
            equippedTitle={parsedPrefs.equippedTitle}
            streakDays={streakDays}
            xp={xp}
            onComplete={() => setShowWelcomeSplash(false)}
          />
        )}
      </AnimatePresence>

      {/* Minimal Integrated Top Bar (Identity Strip + Nav + Settings & + Add) */}
      <header className="sticky top-0 z-30 h-12 md:h-13 border-b border-[#1C1C22] bg-black/95 backdrop-blur-md">
        <div className="max-w-5xl mx-auto h-full px-3.5 sm:px-6 flex items-center justify-between gap-3">
          {/* Zone 1: Integrated User Rank / Avatar Identity Strip */}
          <button
            type="button"
            onClick={() => handleSelectTab(activeTab === 'home' ? 'achievements' : 'home')}
            className="flex items-center gap-2 min-w-0 group text-left cursor-pointer"
            aria-label={`${parsedPrefs.equippedTitle}, Level ${levelInfo.level}`}
          >
            <AvatarBadge avatarId={parsedPrefs.equippedAvatar} size="sm" />
            <div className="flex items-baseline gap-1.5 min-w-0">
              <span className="font-display text-xs sm:text-sm font-semibold tracking-tight text-[#F4F4F6] group-hover:text-[var(--accent)] transition-colors truncate">
                {parsedPrefs.equippedTitle}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-[var(--secondary)] font-semibold whitespace-nowrap shrink-0">
                · Lv.{levelInfo.level}
              </span>
              {parsedPrefs.streakShields > 0 && (
                <span
                  className="hidden sm:inline-flex items-center gap-0.5 text-[10px] font-mono text-[#C7C7CC] whitespace-nowrap shrink-0"
                  title={`${parsedPrefs.streakShields} Streak Shield${parsedPrefs.streakShields === 1 ? '' : 's'} active`}
                >
                  <span className="emoji-natural text-[11px] leading-none" aria-hidden="true">
                    🛡️
                  </span>
                  <span>x{parsedPrefs.streakShields}</span>
                </span>
              )}
            </div>
          </button>

          {/* Zone 2: Clean Single-Line Nav Links (Desktop) */}
          <nav
            className="hidden md:flex items-center gap-6 text-xs sm:text-sm font-medium"
            aria-label="Primary navigation"
          >
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTab(item.id)}
                  className={`relative py-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'text-[var(--accent)]' : 'text-[#8E8E93] hover:text-[#F4F4F6]'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-indicator"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      className="absolute left-0 right-0 -bottom-[11px] h-[2px] bg-[var(--accent)] rounded-full shadow-[0_0_8px_var(--accent-glow)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Settings Gear Icon + Compact "+ Add" Button */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectTab(activeTab === 'settings' ? 'home' : 'settings')}
              className={`h-8 w-8 rounded-lg border transition-all active:scale-95 inline-flex items-center justify-center cursor-pointer ${
                activeTab === 'settings'
                  ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                  : 'bg-[#0A0A0C] border-[#1C1C22] text-[#8E8E93] hover:text-[#F4F4F6] hover:border-[#2A2A34]'
              }`}
              aria-label="Open Settings"
              title="Account, Sync & Settings"
            >
              <Settings className="w-3.5 h-3.5 shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => {
                playTapSound();
                setEditorState({ open: true, topic: null });
              }}
              className="h-8 px-3 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-semibold inline-flex items-center gap-1 hover:bg-[var(--accent-hover)] shadow-[0_0_14px_var(--accent-glow)] active:scale-[0.97] transition-all whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-3.5 sm:px-6 pt-3 sm:pt-4 pb-20 md:pb-10">
        {/* Non-blocking Offline Mode Indicator */}
        {!isOnline && (
          <div className="mb-3 bg-[#0A0A0C] border border-[#1C1C22] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0 text-[#C7C7CC]">
              <CloudOff className="w-3.5 h-3.5 opacity-70 shrink-0" />
              <p className="text-xs truncate">
                Offline Mode — edits save locally
                {pendingQueueCount > 0 ? ` (${pendingQueueCount} queued)` : ''}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('settings')}
              className="text-xs font-mono text-[var(--accent)] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Sync
            </button>
          </div>
        )}

        {/* Motivating 5-Day Inactivity Reset Banner */}
        {inactivityResetNotice && (
          <div className="mb-3 bg-[#140B0E] border border-[#3E1B26] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0 text-[#F4F4F6]">
              <span className="emoji-natural text-sm shrink-0" aria-hidden="true">
                🔥
              </span>
              <p className="text-xs">{inactivityResetNotice}</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleStartDueSession}
                className="h-7 px-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-[11px] font-semibold whitespace-nowrap cursor-pointer"
              >
                Rebuild
              </button>
              <button
                type="button"
                onClick={() => setInactivityResetNotice(null)}
                className="h-7 w-7 inline-flex items-center justify-center text-[#8E8E93] hover:text-[#F4F4F6] cursor-pointer"
                aria-label="Dismiss reset banner"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {deepLinkNotice && (
          <div className="mb-3 bg-[#0A0A0C] border border-[#1C1C22] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3">
            <p className="text-xs text-[#C7C7CC]">{deepLinkNotice}</p>
            <button
              type="button"
              onClick={() => {
                setDeepLinkNotice(null);
                syncUrlParam(null);
              }}
              className="h-8 w-8 inline-flex items-center justify-center text-[#8E8E93] hover:text-[#F4F4F6] cursor-pointer shrink-0"
              aria-label="Dismiss notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            {activeTab === 'home' && (
              <HomeDashboard
                topics={topics}
                activityLog={activityLog}
                streakDays={streakDays}
                coveredCount={coveredCount}
                virtualToday={virtualToday}
                onStartRecallSession={handleStartDueSession}
                onRecallTopic={handleReviewTopic}
                onOpenNewTopic={() => setEditorState({ open: true, topic: null })}
                onEditTopic={(topic) => setEditorState({ open: true, topic })}
                onDeleteTopic={handleDeleteTopic}
                onOpenSyllabus={() => setSyllabusModalOpen(true)}
              />
            )}

            {activeTab === 'schedule' && (
              <ScheduleView
                topics={topics}
                virtualToday={virtualToday}
                onReviewTopic={handleReviewTopic}
                onImportTopics={(imported) => handleImportBackup(imported)}
              />
            )}

            {activeTab === 'history' && (
              <HistoryView topics={topics} onReviewTopic={handleReviewTopic} />
            )}

            {activeTab === 'achievements' && (
              <AchievementsView
                topics={topics}
                activityLog={activityLog}
                xp={xp}
                xpBalance={xpBalance}
                streakShields={parsedPrefs.streakShields}
                inactivityBufferDays={parsedPrefs.inactivityBufferDays}
                recallSurgeCharges={parsedPrefs.recallSurgeCharges}
                streakDays={streakDays}
                streakBest={streakBest}
                lastActivityDate={lastActivityDate}
                achievements={achievements}
                equippedTheme={parsedPrefs.equippedTheme}
                equippedAvatar={parsedPrefs.equippedAvatar}
                equippedTitle={parsedPrefs.equippedTitle}
                primaryColor={parsedPrefs.primaryColor}
                secondaryColor={parsedPrefs.secondaryColor}
                customColorMixUnlocked={parsedPrefs.customColorMixUnlocked}
                customColorPairs={parsedPrefs.customColorPairs}
                virtualToday={virtualToday}
                isLinked={Boolean(linkedAccount)}
                isSyncing={isSyncing}
                pendingQueueCount={pendingQueueCount}
                onPurchaseXpBenefit={handlePurchaseXpBenefit}
                onEquipTheme={handleEquipTheme}
                onEquipAvatar={handleEquipAvatar}
                onEquipTitle={handleEquipTitle}
                onLockedItemClick={handleLockedItemClick}
                onChangePrimaryColor={handleChangePrimaryColor}
                onChangeSecondaryColor={handleChangeSecondaryColor}
                onApplyColorPair={handleApplyColorPair}
                onSaveCustomColorPair={handleSaveCustomColorPair}
                onDeleteCustomColorPair={handleDeleteCustomColorPair}
              />
            )}

            {activeTab === 'settings' && (
              <SettingsView
                topics={topics}
                activityLog={activityLog}
                virtualToday={virtualToday}
                reminder={reminder}
                soundEnabled={parsedPrefs.soundEnabled}
                permission={notificationPermission}
                dueSummary={dueSummary}
                liveBannerPreview={liveBannerPreview}
                linkedAccount={linkedAccount}
                googleOAuthAvailable={isGoogleOAuthConfigured || Boolean(firebaseUserUid)}
                needsSessionUnlock={needsSessionUnlock}
                isAuthBusy={isAuthBusy}
                isOnline={isOnline}
                isSyncing={isSyncing}
                syncQueue={syncQueue}
                lastSyncedAt={lastSyncedAt}
                syncError={syncError}
                onLinkGoogle={() => {
                  void handleLinkGoogle();
                }}
                onLinkEmail={handleLinkEmail}
                onSignOut={() => {
                  void handleSignOut();
                }}
                onSyncNow={() => {
                  void runSyncNow({ manual: true });
                }}
                onToggleEnabled={handleToggleReminder}
                onToggleSound={handleToggleSound}
                onChangeTime={handleChangeReminderTime}
                onTestNotification={handleTestNotification}
                onOpenReviewTopic={handleReviewTopic}
                onDismissBannerPreview={() => setLiveBannerPreview(null)}
                onImportBackup={handleImportBackup}
                onClearDemoTopics={handleClearDemoTopics}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Mobile Fixed Bottom Tab Bar (4 Tabs: Home, Schedule, History, Achievements) */}
      <nav
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-black/95 backdrop-blur-md border-t border-[#1C1C22] pb-safe"
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-4 h-14">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleSelectTab(item.id)}
                className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 cursor-pointer ${
                  active ? 'text-[var(--accent)]' : 'text-[#8E8E93] hover:text-[#F4F4F6]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-nav-indicator"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    className="absolute top-0 left-5 right-5 h-[2px] bg-[var(--accent)] rounded-full shadow-[0_0_8px_var(--accent-glow)]"
                  />
                )}
                {item.icon}
                <span className="text-[10px] font-medium tracking-tight leading-none whitespace-nowrap">
                  {item.label}
                  {item.id === 'home' && dueCount > 0 ? ` · ${dueCount}` : ''}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Active Recall Pop-Up Modal (Type + Voice Speech-to-Text + Written Note OCR) */}
      <AnimatePresence>
        {activeRecallTopic && (
          <ActiveRecallModal
            key="active-recall-modal"
            topic={activeRecallTopic}
            queuePosition={
              recallSession && recallSession.mode === 'due'
                ? {
                    current: recallSession.currentIndex + 1,
                    total: recallSession.queueIds.length,
                  }
                : null
            }
            virtualToday={virtualToday}
            particleBurstUnlocked={Boolean(achievements.precision_100)}
            recallSurgeCharges={parsedPrefs.recallSurgeCharges}
            onGrade={handleGradeTopic}
            onClose={handleCloseRecall}
            onCopyDeepLink={handleCopyDeepLink}
          />
        )}
      </AnimatePresence>

      {/* Add / Edit Topic Pop-Up Modal (Manual Input + Scan Note Photo OCR) */}
      <AnimatePresence>
        {editorState.open && (
          <TopicEditorModal
            key="topic-editor-modal"
            initialTopic={editorState.topic}
            existingCategories={existingCategories}
            onSave={handleSaveTopic}
            onClose={() => setEditorState({ open: false, topic: null })}
          />
        )}
      </AnimatePresence>

      {/* Syllabus / Covered Topics Checklist Modal */}
      <AnimatePresence>
        {syllabusModalOpen && (
          <SyllabusModal
            key="syllabus-modal"
            topics={topics}
            coveredTopicIds={parsedPrefs.coveredTopicIds}
            virtualToday={virtualToday}
            onToggleCovered={handleToggleCoveredTopic}
            onRecallTopic={handleReviewTopic}
            onClose={() => setSyllabusModalOpen(false)}
          />
        )}
      </AnimatePresence>

      {/* Milestone Gift Unlock Celebration Modal */}
      <AnimatePresence>
        {celebrationMilestone && (
          <GiftUnlockModal
            key={celebrationMilestone.id}
            milestone={celebrationMilestone}
            onEquipNow={handleEquipMilestoneGift}
            onClose={() => setCelebrationMilestone(null)}
          />
        )}
      </AnimatePresence>

      {/* Non-Blocking Theme-Accented Toast with Undo */}
      <AnimatePresence mode="wait">
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            className={`fixed z-50 left-4 right-4 sm:left-auto sm:right-6 bottom-20 md:bottom-6 sm:max-w-md bg-[#0A0A0C]/95 backdrop-blur-md border rounded-xl px-3.5 py-3 flex items-start justify-between gap-3 ${
              toast.tone === 'locked'
                ? 'border-[var(--accent-border)] shadow-[0_14px_34px_rgba(0,0,0,0.85),0_0_20px_var(--accent-glow)]'
                : 'border-[#24242E] shadow-2xl'
            }`}
            role="status"
            aria-live="polite"
          >
            <div className="flex items-start gap-2.5 min-w-0 flex-1 pt-0.5">
              {toast.tone === 'locked' && (
                <span className="w-6 h-6 rounded-lg bg-[var(--accent-soft)] border border-[var(--accent-border)] inline-flex items-center justify-center shrink-0 mt-0.5">
                  <Lock className="w-3.5 h-3.5 text-[var(--accent)]" />
                </span>
              )}
              <p className="text-xs sm:text-[13px] text-[#F4F4F6] leading-snug break-words">
                {toast.message}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {toast.undoSnapshot && (
                <button
                  type="button"
                  onClick={handleUndoToast}
                  className="min-h-[32px] px-2.5 rounded-lg text-xs font-semibold text-[var(--accent)] hover:bg-[var(--accent-soft)] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                  <span>Undo</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setToast(null)}
                className="min-h-[32px] min-w-[32px] inline-flex items-center justify-center rounded-lg text-[#8E8E93] hover:text-[#F4F4F6] hover:bg-[#141418] transition-colors cursor-pointer"
                aria-label="Dismiss toast"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
