import type { AppStorageState, SupabaseTopicRow, TopicCard } from '../types/topic';

const STORAGE_KEY = 'mnemo_topics_v1';
const META_STORAGE_KEY = 'mnemo_meta_v1';

export interface TopicRepository {
  loadState(): AppStorageState;
  saveState(state: AppStorageState): void;
  clearAll(): AppStorageState;
}

export function toSupabaseRow(card: TopicCard, userId?: string | null): SupabaseTopicRow {
  return {
    id: card.id,
    user_id: userId ?? null,
    title: card.title,
    category: card.category,
    definition: card.definition,
    key_points: card.keyPoints,
    stage: card.stage,
    interval_days: card.intervalDays,
    next_review_date: card.nextReviewDate,
    last_reviewed_at: card.lastReviewedAt,
    history: card.history,
    created_at: card.createdAt,
    updated_at: card.updatedAt,
  };
}

export function fromSupabaseRow(row: SupabaseTopicRow): TopicCard {
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    definition: row.definition,
    keyPoints: Array.isArray(row.key_points) ? row.key_points : [],
    stage: Number.isFinite(row.stage) ? row.stage : 0,
    intervalDays: Number.isFinite(row.interval_days) ? row.interval_days : 0,
    nextReviewDate: row.next_review_date,
    lastReviewedAt: row.last_reviewed_at ?? null,
    history: Array.isArray(row.history) ? row.history : [],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function generateTopicId(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  const suffix = Math.random().toString(36).slice(2, 7);
  return slug ? `u-${slug}-${suffix}` : `u-topic-${suffix}`;
}

export const localTopicRepository: TopicRepository = {
  loadState(): AppStorageState {
    try {
      const rawTopics = window.localStorage.getItem(STORAGE_KEY);
      const rawMeta = window.localStorage.getItem(META_STORAGE_KEY);

      if (!rawTopics) {
        return { topics: [], activityLog: {}, dayOffset: 0 };
      }

      const parsedTopics = JSON.parse(rawTopics);
      const topics = Array.isArray(parsedTopics) ? (parsedTopics as TopicCard[]) : [];

      let activityLog: Record<string, number> = {};
      if (rawMeta) {
        const parsedMeta = JSON.parse(rawMeta);
        if (parsedMeta && typeof parsedMeta.activityLog === 'object' && parsedMeta.activityLog) {
          activityLog = parsedMeta.activityLog as Record<string, number>;
        }
      }

      return { topics, activityLog, dayOffset: 0 };
    } catch {
      return {
        topics: [],
        activityLog: {},
        dayOffset: 0,
      };
    }
  },

  saveState(state: AppStorageState): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.topics));
      window.localStorage.setItem(
        META_STORAGE_KEY,
        JSON.stringify({
          activityLog: state.activityLog,
          dayOffset: 0,
        })
      );
    } catch {
      // Gracefully ignore storage quota errors
    }
  },

  clearAll(): AppStorageState {
    const empty: AppStorageState = {
      topics: [],
      activityLog: {},
      dayOffset: 0,
    };
    this.saveState(empty);
    return empty;
  },
};
