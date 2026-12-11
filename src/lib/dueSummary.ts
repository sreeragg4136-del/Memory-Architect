import { calculateStreak, sortDueTopics } from './srs';
import type { TopicCard } from '../types/topic';

export const DUE_SUMMARY_STORAGE_KEY = 'recallforge_due_summary';

export interface DueSummary {
  dueCount: number;
  nextTopicId: string | null;
  nextTopicTitle: string | null;
  nextReviewUrl: string | null;
  streakDays: number;
  updatedAt: string;
}

declare global {
  interface Window {
    getDueSummary?: () => DueSummary;
  }
}

export function buildDueSummary(
  topics: TopicCard[],
  activityLog: Record<string, number>,
  virtualToday: Date = new Date()
): DueSummary {
  const dueTopics = sortDueTopics(topics, virtualToday);
  const nextTopic = dueTopics[0] ?? null;

  let nextReviewUrl: string | null = null;
  if (nextTopic && typeof window !== 'undefined') {
    const url = new URL(window.location.href);
    url.search = `?reviewId=${encodeURIComponent(nextTopic.id)}`;
    nextReviewUrl = url.toString();
  }

  return {
    dueCount: dueTopics.length,
    nextTopicId: nextTopic?.id ?? null,
    nextTopicTitle: nextTopic?.title ?? null,
    nextReviewUrl,
    streakDays: calculateStreak(activityLog, virtualToday),
    updatedAt: new Date().toISOString(),
  };
}

export function syncDueSummaryBridge(summary: DueSummary): void {
  if (typeof window === 'undefined') return;

  try {
    window.localStorage.setItem(DUE_SUMMARY_STORAGE_KEY, JSON.stringify(summary));
  } catch {
    // Ignore storage quota errors
  }

  window.getDueSummary = () => ({ ...summary });
}
