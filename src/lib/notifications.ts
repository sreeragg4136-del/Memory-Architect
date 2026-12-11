import type { TopicCard } from '../types/topic';

const REMINDER_STORAGE_KEY = 'recallforge_reminder_v1';

export interface ReminderSettings {
  enabled: boolean;
  time: string; // 24-hour "HH:MM", e.g., "08:30"
  lastNotifiedDateKey: string | null;
}

export type NotificationPermissionState = NotificationPermission | 'unsupported';

export interface NotificationDispatchResult {
  sent: boolean;
  reason?: 'unsupported' | 'denied' | 'no-due-topics' | 'blocked';
  title?: string;
  body?: string;
  topicId?: string;
}

const DEFAULT_REMINDER_SETTINGS: ReminderSettings = {
  enabled: false,
  time: '08:30',
  lastNotifiedDateKey: null,
};

export function loadReminderSettings(): ReminderSettings {
  try {
    const raw = window.localStorage.getItem(REMINDER_STORAGE_KEY);
    if (!raw) return DEFAULT_REMINDER_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      enabled: Boolean(parsed?.enabled),
      time:
        typeof parsed?.time === 'string' && /^\d{2}:\d{2}$/.test(parsed.time)
          ? parsed.time
          : DEFAULT_REMINDER_SETTINGS.time,
      lastNotifiedDateKey:
        typeof parsed?.lastNotifiedDateKey === 'string' ? parsed.lastNotifiedDateKey : null,
    };
  } catch {
    return DEFAULT_REMINDER_SETTINGS;
  }
}

export function saveReminderSettings(settings: ReminderSettings): void {
  try {
    window.localStorage.setItem(REMINDER_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export function getNotificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return window.Notification.permission;
}

export async function requestNotificationPermission(): Promise<NotificationPermissionState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    return await window.Notification.requestPermission();
  } catch {
    return window.Notification.permission;
  }
}

export function formatTime12Hour(time24: string): string {
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  const m = Number(mStr);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return time24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${String(hour12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function isTimeReached(targetTime24: string, now: Date = new Date()): boolean {
  const [targetH, targetM] = targetTime24.split(':').map(Number);
  if (!Number.isFinite(targetH) || !Number.isFinite(targetM)) return false;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const targetMinutes = targetH * 60 + targetM;
  return nowMinutes >= targetMinutes;
}

export function triggerRecallNotification(
  targetTopic: TopicCard,
  dueCount: number,
  onOpenTopic: (topicId: string) => void
): NotificationDispatchResult {
  const title = `Due Today: ${targetTopic.title} — Tap to test your recall`;
  const body =
    dueCount > 1
      ? `${dueCount} topics waiting in your recall queue. Category: ${targetTopic.category}.`
      : `Category: ${targetTopic.category}. Type the definition and key points from memory.`;

  const permission = getNotificationPermission();
  if (permission === 'unsupported') {
    return { sent: false, reason: 'unsupported', title, body, topicId: targetTopic.id };
  }
  if (permission !== 'granted') {
    return { sent: false, reason: 'denied', title, body, topicId: targetTopic.id };
  }

  try {
    const notification = new window.Notification(title, {
      body,
      tag: `recallforge-due-${targetTopic.id}`,
      requireInteraction: false,
    });

    notification.onclick = () => {
      try {
        window.focus();
        const url = new URL(window.location.href);
        url.search = `?reviewId=${encodeURIComponent(targetTopic.id)}`;
        window.history.replaceState({}, '', url.toString());
      } catch {
        // Ignore history restrictions in embedded frames
      }
      onOpenTopic(targetTopic.id);
      notification.close();
    };

    return { sent: true, title, body, topicId: targetTopic.id };
  } catch {
    return { sent: false, reason: 'blocked', title, body, topicId: targetTopic.id };
  }
}
