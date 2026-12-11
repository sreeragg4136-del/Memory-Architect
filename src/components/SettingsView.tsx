import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowLeftRight,
  Bell,
  BellRing,
  Camera,
  Cloud,
  CloudOff,
  Database,
  Download,
  ExternalLink,
  HardDrive,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  Mic,
  MoreVertical,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { DueSummary } from '../lib/dueSummary';
import {
  formatTime12Hour,
  type NotificationPermissionState,
  type ReminderSettings,
} from '../lib/notifications';
import {
  formatBytesCompact,
  queryCameraPermission,
  queryMicrophonePermission,
  queryStoragePermission,
  requestCameraPermission,
  requestMicrophonePermission,
  requestStoragePermission,
  type DevicePermissionState,
  type StoragePermissionSnapshot,
} from '../lib/permissions';
import { playMilestoneUnlockSound } from '../lib/soundEffects';
import { toSupabaseRow } from '../lib/storage';
import type { LinkedAccountInfo, SyncQueueItem } from '../lib/syncEngine';
import type { TopicCard } from '../types/topic';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  topics: TopicCard[];
  activityLog: Record<string, number>;
  virtualToday: Date;
  reminder: ReminderSettings;
  soundEnabled: boolean;
  permission: NotificationPermissionState;
  dueSummary: DueSummary;
  liveBannerPreview: {
    title: string;
    body: string;
    topicId: string;
  } | null;
  linkedAccount: LinkedAccountInfo | null;
  googleOAuthAvailable: boolean;
  needsSessionUnlock: boolean;
  isAuthBusy: boolean;
  isOnline: boolean;
  isSyncing: boolean;
  syncQueue: SyncQueueItem[];
  lastSyncedAt: string | null;
  syncError: string | null;
  onLinkGoogle: () => void;
  onLinkEmail: (email: string, passphrase: string) => Promise<boolean>;
  onSignOut: () => void;
  onSyncNow: () => void;
  onToggleEnabled: (nextEnabled: boolean) => void;
  onToggleSound: (nextEnabled: boolean) => void;
  onChangeTime: (nextTime: string) => void;
  onTestNotification: () => void;
  onOpenReviewTopic: (topicId: string) => void;
  onDismissBannerPreview: () => void;
  onImportBackup: (topics: TopicCard[], activityLog?: Record<string, number>) => void;
  onClearDemoTopics: () => void;
}

type DbHealthState = 'checking' | 'connected' | 'unconfigured' | 'degraded' | 'offline';

const TIME_PRESETS = [
  { label: '05:30 AM', value: '05:30' },
  { label: '08:30 AM', value: '08:30' },
  { label: '08:00 PM', value: '20:00' },
] as const;

export function SettingsView({
  topics,
  activityLog,
  virtualToday,
  reminder,
  soundEnabled,
  permission,
  dueSummary,
  liveBannerPreview,
  linkedAccount,
  googleOAuthAvailable,
  needsSessionUnlock,
  isAuthBusy,
  isOnline,
  isSyncing,
  syncQueue,
  lastSyncedAt,
  syncError,
  onLinkGoogle,
  onLinkEmail,
  onSignOut,
  onSyncNow,
  onToggleEnabled,
  onToggleSound,
  onChangeTime,
  onTestNotification,
  onOpenReviewTopic,
  onDismissBannerPreview,
  onImportBackup,
  onClearDemoTopics,
}: SettingsViewProps) {
  const [dbHealth, setDbHealth] = useState<DbHealthState>(() =>
    isOnline ? 'checking' : 'offline'
  );
  const [serverGoogleOAuthReady, setServerGoogleOAuthReady] = useState<boolean>(
    googleOAuthAvailable
  );
  const [emailInput, setEmailInput] = useState(() => linkedAccount?.email ?? '');
  const [passphraseInput, setPassphraseInput] = useState('');
  const [emailFormError, setEmailFormError] = useState<string | null>(null);
  const [showSwitchForm, setShowSwitchForm] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [cameraPerm, setCameraPerm] = useState<DevicePermissionState>('prompt');
  const [micPerm, setMicPerm] = useState<DevicePermissionState>('prompt');
  const [storagePerm, setStoragePerm] = useState<StoragePermissionSnapshot>({
    state: 'prompt',
    localAvailable: true,
    usageBytes: null,
    quotaBytes: null,
  });
  const [permBusy, setPermBusy] = useState<'camera' | 'mic' | 'storage' | null>(null);
  const [permMessage, setPermMessage] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const refreshDevicePermissions = useCallback(async () => {
    const [cam, mic, store] = await Promise.all([
      queryCameraPermission(),
      queryMicrophonePermission(),
      queryStoragePermission(),
    ]);
    setCameraPerm(cam);
    setMicPerm(mic);
    setStoragePerm(store);
  }, []);

  useEffect(() => {
    void refreshDevicePermissions();
  }, [refreshDevicePermissions]);

  const handleRequestCamera = async () => {
    setPermBusy('camera');
    setPermMessage(null);
    const res = await requestCameraPermission();
    setCameraPerm(res.state);
    if (res.error) setPermMessage(res.error);
    setPermBusy(null);
  };

  const handleRequestMic = async () => {
    setPermBusy('mic');
    setPermMessage(null);
    const res = await requestMicrophonePermission();
    setMicPerm(res.state);
    if (res.error) setPermMessage(res.error);
    setPermBusy(null);
  };

  const handleRequestStorage = async () => {
    setPermBusy('storage');
    setPermMessage(null);
    const res = await requestStoragePermission();
    setStoragePerm(res);
    if (res.error) setPermMessage(res.error);
    setPermBusy(null);
  };

  const checkDbHealth = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setDbHealth('offline');
      return;
    }
    setDbHealth('checking');
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      if (!response.ok) {
        setDbHealth('degraded');
        return;
      }
      const data = (await response.json()) as {
        database?: string;
        googleOAuthConfigured?: boolean;
      };
      if (data.database === 'connected') {
        setDbHealth('connected');
      } else if (data.database === 'degraded') {
        setDbHealth('degraded');
      } else {
        setDbHealth('unconfigured');
      }
      if (typeof data.googleOAuthConfigured === 'boolean') {
        setServerGoogleOAuthReady(googleOAuthAvailable && data.googleOAuthConfigured);
      }
    } catch {
      setDbHealth(navigator.onLine ? 'degraded' : 'offline');
    }
  }, [googleOAuthAvailable]);

  useEffect(() => {
    void checkDbHealth();
  }, [checkDbHealth, isOnline]);

  useEffect(() => {
    if (linkedAccount?.email && !showSwitchForm) {
      setEmailInput(linkedAccount.email);
    }
  }, [linkedAccount?.email, showSwitchForm]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [menuOpen]);

  const queuedCount = syncQueue.filter((q) => q.status !== 'synced').length;
  const failedCount = syncQueue.filter((q) => q.status === 'failed').length;
  const isLinkedClean = Boolean(linkedAccount) && !needsSessionUnlock && !showSwitchForm;
  const showAuthForms = !isLinkedClean;

  const connectedSyncSummary = (() => {
    const dbPrefix =
      dbHealth === 'connected'
        ? 'PostgreSQL Connected'
        : dbHealth === 'checking'
          ? 'Connecting DB'
          : !isOnline
            ? 'Offline'
            : 'Local Mode';

    if (isSyncing) return `${dbPrefix} • Syncing…`;
    if (!isOnline) {
      return queuedCount > 0 ? `Offline • Queued (${queuedCount})` : 'Offline • Saved locally';
    }
    if (queuedCount > 0) {
      return `${dbPrefix} • Queued (${queuedCount})${failedCount > 0 ? ' retrying' : ''}`;
    }
    return `${dbPrefix} • Synced`;
  })();

  const dbStatusBadge = (() => {
    switch (dbHealth) {
      case 'connected':
        return {
          label: 'PostgreSQL Connected',
          dot: 'bg-[var(--secondary)]',
          classes:
            'bg-[var(--secondary-soft)] border-[var(--secondary-border)] text-[var(--secondary)]',
        };
      case 'checking':
        return {
          label: 'Checking Database…',
          dot: 'bg-[var(--accent)] animate-pulse',
          classes: 'bg-[#0A0A0C] border-[#1C1C22] text-[#C7C7CC]',
        };
      case 'degraded':
        return {
          label: 'Database Reconnecting',
          dot: 'bg-[#8E8E93] animate-pulse',
          classes: 'bg-[#0A0A0C] border-[#1C1C22] text-[#8E8E93]',
        };
      default:
        return {
          label: 'Local Mode Only',
          dot: 'bg-[#8E8E93]',
          classes: 'bg-[#0A0A0C] border-[#1C1C22] text-[#8E8E93]',
        };
    }
  })();

  const permissionText =
    permission === 'granted'
      ? 'Notifications permitted'
      : permission === 'denied'
        ? 'Blocked in browser settings'
        : permission === 'unsupported'
          ? 'Browser notifications unavailable'
          : 'Permission requested on enable';

  const handleSubmitEmailLink = async (event: React.FormEvent) => {
    event.preventDefault();
    const cleanEmail = emailInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleanEmail)) {
      setEmailFormError('Enter a valid Gmail or email address.');
      return;
    }
    if (isOnline && passphraseInput.length < 6) {
      setEmailFormError('Enter a sync passphrase (at least 6 characters).');
      return;
    }
    setEmailFormError(null);
    const ok = await onLinkEmail(cleanEmail, passphraseInput);
    if (ok) {
      setPassphraseInput('');
      setShowSwitchForm(false);
      void checkDbHealth();
    }
  };

  const handleExportJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      schemaVersion: 1,
      userEmail: linkedAccount?.email ?? null,
      topics,
      activityLog,
      dueSummary,
      supabaseRows: topics.map((t) => toSupabaseRow(t, linkedAccount?.uid ?? null)),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `recallforge-backup-${virtualToday.toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const list = Array.isArray(parsed) ? parsed : parsed?.topics;
        if (!Array.isArray(list)) return;
        const valid = list.filter(
          (item) =>
            item &&
            typeof item.id === 'string' &&
            typeof item.title === 'string' &&
            typeof item.definition === 'string'
        ) as TopicCard[];
        if (valid.length > 0) {
          const importedLog =
            parsed && typeof parsed.activityLog === 'object' && parsed.activityLog
              ? (parsed.activityLog as Record<string, number>)
              : undefined;
          onImportBackup(valid, importedLog);
        }
      } catch {
        // Ignore invalid JSON
      } finally {
        if (importInputRef.current) importInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const canUseGoogleOAuth = googleOAuthAvailable && serverGoogleOAuthReady;
  const accountInitial = (
    linkedAccount?.displayName?.[0] ||
    linkedAccount?.email?.[0] ||
    'U'
  ).toUpperCase();

  return (
    <div className="space-y-5">
      {/* Page Heading */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-xl font-bold tracking-tight text-[#F4F4F6]">Settings</h1>

        {!isLinkedClean && (
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <span
              className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-mono whitespace-nowrap ${dbStatusBadge.classes}`}
            >
              <span className={`w-2 h-2 rounded-full ${dbStatusBadge.dot}`} />
              <Database className="w-3.5 h-3.5 shrink-0" />
              <span>{dbStatusBadge.label}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                void checkDbHealth();
              }}
              className="h-8 w-8 rounded-lg bg-[#0A0A0C] border border-[#1C1C22] hover:border-[var(--accent-border)] text-[#8E8E93] hover:text-[var(--accent)] inline-flex items-center justify-center transition-all active:scale-95 cursor-pointer"
              aria-label="Re-check database connection"
              title="Re-check database health"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${dbHealth === 'checking' ? 'animate-spin' : ''}`}
              />
            </button>
          </div>
        )}
      </div>

      {/* 1. CLEAN CONNECTED ACCOUNT PILL (when linked) OR LINK ACCOUNT SECTION */}
      {isLinkedClean && linkedAccount ? (
        <section className="space-y-3">
          <div className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl px-4 py-3.5 sm:px-5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                <div className="w-9 h-9 rounded-full bg-[#141418] border border-[var(--secondary-border)] flex items-center justify-center text-sm font-display font-bold text-[#F4F4F6]">
                  {accountInitial}
                </div>
                <span
                  className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-[#0A0A0C] ${
                    !isOnline
                      ? 'bg-[#8E8E93]'
                      : isSyncing
                        ? 'bg-[var(--accent)] animate-pulse'
                        : 'bg-[var(--secondary)]'
                  }`}
                />
              </div>

              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#F4F4F6] font-mono truncate">
                  {linkedAccount.email}
                </p>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                  <span
                    className={`inline-flex items-center gap-1.5 text-[11px] font-mono tabular-nums ${
                      !isOnline ? 'text-[#8E8E93]' : 'text-[var(--secondary)]'
                    }`}
                  >
                    {!isOnline ? (
                      <CloudOff className="w-3 h-3 shrink-0" />
                    ) : (
                      <Cloud className="w-3 h-3 shrink-0" />
                    )}
                    <span>{connectedSyncSummary}</span>
                  </span>
                  {lastSyncedAt && isOnline && !isSyncing && queuedCount === 0 && (
                    <span className="text-[11px] font-mono text-[#6E6E76] hidden sm:inline">
                      ·{' '}
                      {new Date(lastSyncedAt).toLocaleTimeString([], {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => {
                  void checkDbHealth();
                  onSyncNow();
                }}
                disabled={isSyncing || !isOnline}
                aria-label="Sync Now"
                title="Sync Now"
                className="h-9 min-w-[36px] px-2.5 sm:px-3 rounded-lg bg-[#141418] border border-[#1C1C22] hover:border-[var(--accent-border)] text-[var(--accent)] inline-flex items-center justify-center gap-1.5 text-xs font-semibold transition-all active:scale-95 cursor-pointer disabled:opacity-45"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                <span className="hidden sm:inline">{isSyncing ? 'Syncing…' : 'Sync'}</span>
              </button>

              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-label="Account options"
                  aria-expanded={menuOpen}
                  title="Switch or unlink account"
                  className="h-9 w-9 rounded-lg bg-[#141418] border border-[#1C1C22] hover:border-[#2A2A34] text-[#8E8E93] hover:text-[#F4F4F6] inline-flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>

                <AnimatePresence>
                  {menuOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: -6, scale: 0.96 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: -6, scale: 0.96 }}
                      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
                      className="absolute right-0 mt-2 w-48 bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-1.5 shadow-2xl z-30"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          setShowSwitchForm(true);
                          setEmailInput('');
                          setPassphraseInput('');
                        }}
                        className="w-full min-h-[36px] px-3 rounded-lg text-left text-xs font-medium text-[#F4F4F6] hover:bg-[#141418] inline-flex items-center gap-2 transition-colors cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5 opacity-75" />
                        <span>Switch Account</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false);
                          onSignOut();
                        }}
                        disabled={isAuthBusy}
                        className="w-full min-h-[36px] px-3 rounded-lg text-left text-xs font-medium text-[#FF4D6D] hover:bg-[#1D0D12] inline-flex items-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Unlink Account</span>
                      </button>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </div>

          {syncError && (
            <div className="text-xs text-[#FF8097] bg-[#140B0E] border border-[#3E1B26] rounded-xl px-3.5 py-2.5">
              {syncError}
            </div>
          )}

          <PWAInstallButton />
        </section>
      ) : (
        <section className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-[#1C1C22]">
            <div className="flex items-center gap-2.5">
              <Cloud className="w-4 h-4 text-[#8E8E93] shrink-0" />
              <div>
                <h2 className="text-sm sm:text-base font-semibold text-[#F4F4F6]">
                  {showSwitchForm
                    ? 'Switch Linked Account'
                    : needsSessionUnlock
                      ? 'Resume Cloud Sync Session'
                      : 'Link Account for Cloud Sync'}
                </h2>
                <p className="text-xs text-[#8E8E93]">
                  Topics, streaks, XP, achievements, and reminder settings sync across devices.
                </p>
              </div>
            </div>

            {showSwitchForm && linkedAccount && (
              <button
                type="button"
                onClick={() => {
                  setShowSwitchForm(false);
                  setEmailInput(linkedAccount.email);
                  setPassphraseInput('');
                  setEmailFormError(null);
                }}
                className="h-8 px-3 rounded-lg bg-[#141418] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#C7C7CC] hover:text-[#F4F4F6] transition-colors cursor-pointer whitespace-nowrap"
              >
                Cancel
              </button>
            )}
          </div>

          {showAuthForms && (
            <>
              <form
                onSubmit={handleSubmitEmailLink}
                className="bg-black border border-[#1C1C22] rounded-xl p-4 space-y-3.5"
              >
                <div>
                  <h3 className="text-sm font-semibold text-[#F4F4F6] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#8E8E93]" />
                    <span>
                      {needsSessionUnlock && !showSwitchForm
                        ? 'Unlock Your Email Sync Session'
                        : 'Link Gmail / Email to PostgreSQL'}
                    </span>
                  </h3>
                  <p className="text-xs text-[#8E8E93] mt-1">
                    Stays signed in for 30 days via persistent session cookie. Use the same email
                    and passphrase on any device to sync.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="settings-sync-email"
                      className="block text-xs font-medium text-[#8E8E93] mb-1.5"
                    >
                      Gmail / Email Address
                    </label>
                    <div className="relative">
                      <Mail className="w-4 h-4 text-[#6E6E76] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="settings-sync-email"
                        type="email"
                        value={emailInput}
                        onChange={(e) => {
                          setEmailInput(e.target.value);
                          if (emailFormError) setEmailFormError(null);
                        }}
                        placeholder="you@gmail.com"
                        disabled={Boolean(needsSessionUnlock && linkedAccount && !showSwitchForm)}
                        className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0A0A0C] border border-[#1C1C22] focus:border-[var(--accent)] text-sm text-[#F4F4F6] placeholder:text-[#5A5A63] outline-none transition-colors disabled:opacity-70"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="settings-sync-passphrase"
                      className="block text-xs font-medium text-[#8E8E93] mb-1.5"
                    >
                      Sync Passphrase
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-[#6E6E76] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        id="settings-sync-passphrase"
                        type="password"
                        value={passphraseInput}
                        onChange={(e) => {
                          setPassphraseInput(e.target.value);
                          if (emailFormError) setEmailFormError(null);
                        }}
                        placeholder={isOnline ? 'Min 6 characters' : 'Optional offline passphrase'}
                        className="w-full h-10 pl-9 pr-3 rounded-lg bg-[#0A0A0C] border border-[#1C1C22] focus:border-[var(--accent)] text-sm text-[#F4F4F6] placeholder:text-[#5A5A63] outline-none transition-colors"
                      />
                    </div>
                  </div>
                </div>

                {emailFormError && <p className="text-xs text-[#FF4D6D]">{emailFormError}</p>}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <p className="text-[11px] text-[#8E8E93]">
                    {dbHealth === 'connected'
                      ? 'PostgreSQL is connected — linking syncs your full workspace immediately.'
                      : 'Offline or Local Mode — saves locally and auto-uploads once connected.'}
                  </p>

                  <button
                    type="submit"
                    disabled={isAuthBusy}
                    className="h-10 px-4 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-xs sm:text-sm inline-flex items-center justify-center gap-2 hover:bg-[var(--accent-hover)] shadow-[0_0_16px_var(--accent-glow)] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Cloud className="w-4 h-4" />
                    <span>
                      {isAuthBusy
                        ? 'Linking...'
                        : needsSessionUnlock && !showSwitchForm
                          ? 'Unlock & Sync Account'
                          : 'Link & Sync Account'}
                    </span>
                  </button>
                </div>
              </form>

              {syncError && (
                <div className="text-xs text-[#FF8097] bg-[#140B0E] border border-[#3E1B26] rounded-xl px-3.5 py-2.5">
                  {syncError}
                </div>
              )}

              {/* Google Sign-In Option (only shown while unlinked or switching) */}
              <div className="pt-3.5 border-t border-[#1C1C22] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#F4F4F6]">Google OAuth Sign-In</p>
                  <p className="text-xs text-[#8E8E93] mt-0.5">
                    {canUseGoogleOAuth
                      ? 'One-click Gmail sign-in is active for this environment.'
                      : 'Optional: set VITE_FIREBASE_* and FIREBASE_PROJECT_ID env vars to enable Google OAuth.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={onLinkGoogle}
                  disabled={!canUseGoogleOAuth || isAuthBusy || !isOnline}
                  className="h-9 px-4 rounded-lg bg-[#141418] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-semibold text-[#F4F4F6] hover:text-[var(--accent)] inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-45 disabled:cursor-not-allowed"
                >
                  <LogIn className="w-3.5 h-3.5 opacity-80" />
                  <span>
                    {canUseGoogleOAuth ? 'Sign in with Google' : 'Google OAuth Not Configured'}
                  </span>
                </button>
              </div>
            </>
          )}

          <PWAInstallButton />
        </section>
      )}

      {/* 2. REMINDER & DATA SETTINGS CARDS */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Daily Reminder Card */}
        <section className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-[#8E8E93]" />
                <h2 className="text-sm sm:text-base font-semibold text-[#F4F4F6]">Daily Reminder</h2>
              </div>
              <p className="text-xs text-[#8E8E93] mt-0.5">
                {reminder.enabled ? (
                  <>
                    <span className="text-[var(--accent)] font-mono tabular-nums">
                      {formatTime12Hour(reminder.time)}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{permissionText}</span>
                  </>
                ) : (
                  <span>Off · {permissionText}</span>
                )}
              </p>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={reminder.enabled}
              aria-label="Toggle daily reminder"
              onClick={() => onToggleEnabled(!reminder.enabled)}
              className="min-h-[40px] min-w-[52px] inline-flex items-center justify-end cursor-pointer shrink-0 active:scale-95 transition-transform"
            >
              <span
                className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                  reminder.enabled ? 'bg-[var(--accent)]' : 'bg-[#1C1C22]'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full transition-transform duration-200 ${
                    reminder.enabled
                      ? 'translate-x-5 bg-[var(--accent-ink)]'
                      : 'translate-x-0 bg-[#8E8E93]'
                  }`}
                />
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="settings-reminder-time" className="sr-only">
              Preferred reminder time
            </label>
            <input
              id="settings-reminder-time"
              type="time"
              value={reminder.time}
              onChange={(e) => onChangeTime(e.target.value)}
              className="h-10 px-3 rounded-lg bg-[#141418] border border-[#1C1C22] focus:border-[var(--accent)] text-xs sm:text-sm font-mono tabular-nums text-[#F4F4F6] outline-none transition-colors"
            />
            {TIME_PRESETS.map((preset) => (
              <button
                key={preset.value}
                type="button"
                onClick={() => onChangeTime(preset.value)}
                className={`h-9 px-2.5 rounded-lg text-[11px] font-mono tabular-nums transition-all active:scale-95 cursor-pointer whitespace-nowrap border ${
                  reminder.time === preset.value
                    ? 'bg-[var(--accent-soft)] border-[var(--accent-border)] text-[var(--accent)]'
                    : 'bg-[#141418] border-[#1C1C22] text-[#8E8E93] hover:text-[#F4F4F6]'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onTestNotification}
            className="w-full h-10 px-4 rounded-lg bg-[#141418] hover:bg-[#191920] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-semibold text-[#F4F4F6] hover:text-[var(--accent)] inline-flex items-center justify-center gap-2 transition-all active:scale-[0.98] cursor-pointer"
          >
            <BellRing className="w-3.5 h-3.5 opacity-80" />
            <span>Send Live Test Notification</span>
          </button>

          {liveBannerPreview && (
            <div className="bg-[#141418] border border-[var(--accent-border)] rounded-lg p-3 flex items-start justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  onDismissBannerPreview();
                  onOpenReviewTopic(liveBannerPreview.topicId);
                }}
                className="flex-1 min-w-0 text-left cursor-pointer group"
              >
                <p className="text-xs font-semibold text-[var(--accent)] group-hover:underline flex items-center gap-1.5">
                  <span>{liveBannerPreview.title}</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </p>
                <p className="text-xs text-[#8E8E93] mt-0.5">{liveBannerPreview.body}</p>
                <p className="text-[11px] font-mono text-[#C7C7CC] mt-1">
                  Tap to open ?reviewId={liveBannerPreview.topicId}
                </p>
              </button>
              <button
                type="button"
                onClick={onDismissBannerPreview}
                className="text-xs text-[#8E8E93] hover:text-[#F4F4F6] px-1.5 py-1 cursor-pointer shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Subtle Web Audio Sound Effects Toggle */}
          <div className="pt-4 border-t border-[#1C1C22] flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {soundEnabled ? (
                  <Volume2 className="w-4 h-4 text-[var(--accent)] shrink-0" />
                ) : (
                  <VolumeX className="w-4 h-4 text-[#8E8E93] shrink-0" />
                )}
                <h3 className="text-sm font-semibold text-[#F4F4F6]">Sound Effects</h3>
              </div>
              <p className="text-xs text-[#8E8E93] mt-0.5">
                {soundEnabled
                  ? 'Soft tap, recall completion chime & milestone tones.'
                  : 'Muted · all Web Audio effects silenced.'}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => playMilestoneUnlockSound(true)}
                className="h-8 px-2.5 rounded-lg bg-[#141418] border border-[#1C1C22] hover:border-[var(--accent-border)] text-[11px] font-mono text-[#C7C7CC] hover:text-[var(--accent)] transition-all active:scale-95 cursor-pointer whitespace-nowrap"
                title="Preview chime"
              >
                Preview
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={soundEnabled}
                aria-label="Toggle sound effects"
                onClick={() => onToggleSound(!soundEnabled)}
                className="min-h-[40px] min-w-[52px] inline-flex items-center justify-end cursor-pointer shrink-0 active:scale-95 transition-transform"
              >
                <span
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center ${
                    soundEnabled ? 'bg-[var(--accent)]' : 'bg-[#1C1C22]'
                  }`}
                >
                  <span
                    className={`w-5 h-5 rounded-full transition-transform duration-200 ${
                      soundEnabled
                        ? 'translate-x-5 bg-[var(--accent-ink)]'
                        : 'translate-x-0 bg-[#8E8E93]'
                    }`}
                  />
                </span>
              </button>
            </div>
          </div>
        </section>

        {/* Data Backup & Controls Card */}
        <section className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-4 sm:p-5 space-y-4">
          <h2 className="text-sm font-semibold text-[#F4F4F6]">Backup &amp; Data</h2>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="h-9 px-3 rounded-lg bg-[#141418] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#F4F4F6] hover:text-[var(--accent)] inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>Export JSON</span>
            </button>

            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="h-9 px-3 rounded-lg bg-[#141418] border border-[#1C1C22] hover:border-[var(--accent-border)] text-xs font-medium text-[#F4F4F6] hover:text-[var(--accent)] inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>Import JSON</span>
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="hidden"
            />
          </div>

          <div className="pt-3 border-t border-[#1C1C22]">
            <button
              type="button"
              onClick={onClearDemoTopics}
              className="w-full h-9 px-3 rounded-lg bg-[#141418] border border-[#1C1C22] hover:border-[#FF4D6D]/60 text-xs font-medium text-[#C7C7CC] hover:text-[#FF8097] inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5 opacity-80 shrink-0" />
              <span>Clear Sample / Demo Topics</span>
            </button>
          </div>
        </section>
      </div>

      {/* 3. DEVICE PERMISSIONS (CAMERA, MICROPHONE, PERSISTENT STORAGE) */}
      <section className="bg-[#0A0A0C] border border-[#1C1C22] rounded-xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0" />
            <h2 className="text-sm font-semibold text-[#F4F4F6]">Device Permissions</h2>
          </div>
          <button
            type="button"
            onClick={() => {
              void refreshDevicePermissions();
            }}
            className="h-8 px-2.5 rounded-lg bg-[#141418] border border-[#1C1C22] hover:border-[var(--accent-border)] text-[11px] font-mono text-[#8E8E93] hover:text-[var(--accent)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Refresh</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {[
            {
              key: 'camera' as const,
              label: 'Camera',
              sub: 'Scan notes (OCR)',
              state: cameraPerm,
              icon: Camera,
              onRequest: handleRequestCamera,
            },
            {
              key: 'mic' as const,
              label: 'Microphone',
              sub: 'Voice recall dictation',
              state: micPerm,
              icon: Mic,
              onRequest: handleRequestMic,
            },
            {
              key: 'storage' as const,
              label: 'Storage',
              sub:
                storagePerm.usageBytes !== null
                  ? `Offline cache · ${formatBytesCompact(storagePerm.usageBytes)}`
                  : 'Persistent local cache',
              state: storagePerm.state,
              icon: HardDrive,
              onRequest: handleRequestStorage,
            },
          ].map((item) => {
            const Icon = item.icon;
            const isBusy = permBusy === item.key;
            const badgeStyle =
              item.state === 'granted'
                ? 'bg-[var(--secondary-soft)] border-[var(--secondary-border)] text-[var(--secondary)]'
                : item.state === 'denied'
                  ? 'bg-[#1D0D12] border-[#3E1B26] text-[#FF8097]'
                  : 'bg-[#141418] border-[#1C1C22] text-[#8E8E93]';
            const stateLabel =
              item.state === 'granted'
                ? 'Granted'
                : item.state === 'denied'
                  ? 'Blocked'
                  : item.state === 'unsupported'
                    ? 'Unavailable'
                    : 'Not Asked';
            return (
              <div
                key={item.key}
                className="bg-black border border-[#1C1C22] rounded-xl p-3 flex items-center justify-between gap-2.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-[#141418] border border-[#1C1C22] flex items-center justify-center shrink-0">
                    <Icon className="w-4 h-4 text-[var(--accent)]" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <p className="text-xs font-semibold text-[#F4F4F6] truncate">{item.label}</p>
                      <span
                        className={`px-1.5 py-0.5 rounded border text-[10px] font-mono leading-none whitespace-nowrap ${badgeStyle}`}
                      >
                        {stateLabel}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#8E8E93] truncate mt-0.5">{item.sub}</p>
                  </div>
                </div>

                {item.state !== 'granted' && (
                  <button
                    type="button"
                    onClick={() => {
                      void item.onRequest();
                    }}
                    disabled={isBusy}
                    className="h-8 px-2.5 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] font-semibold text-[11px] hover:bg-[var(--accent-hover)] transition-all active:scale-95 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    {isBusy ? '…' : item.state === 'denied' ? 'Retry' : 'Allow'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {permMessage && (
          <p className="text-xs text-[#C7C7CC] bg-black border border-[#1C1C22] rounded-lg px-3 py-2">
            {permMessage}
          </p>
        )}
      </section>
    </div>
  );
}
