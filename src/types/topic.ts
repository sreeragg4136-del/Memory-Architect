export type GradeRating = 'again' | 'hard' | 'good' | 'easy';

export interface ReviewHistoryEntry {
  id: string;
  reviewedAt: string;
  rating: GradeRating;
  previousStage: number;
  newStage: number;
  previousIntervalDays: number;
  newIntervalDays: number;
  typedAttempt: string;
  matchedKeywords: number;
  totalKeywords: number;
  matchPercent: number;
}

export interface TopicCard {
  id: string;
  isSample?: boolean;
  title: string;
  category: string;
  definition: string;
  keyPoints: string[];
  stage: number;
  intervalDays: number;
  nextReviewDate: string;
  lastReviewedAt: string | null;
  history: ReviewHistoryEntry[];
  createdAt: string;
  updatedAt: string;
}

export interface AppStorageState {
  topics: TopicCard[];
  activityLog: Record<string, number>;
  dayOffset: number;
}

export interface TopicDraft {
  title: string;
  category: string;
  definition: string;
  keyPoints: string[];
}

/**
 * Snake-case row representation ready for future Supabase PostgreSQL sync.
 */
export interface SupabaseTopicRow {
  id: string;
  user_id?: string | null;
  title: string;
  category: string;
  definition: string;
  key_points: string[];
  stage: number;
  interval_days: number;
  next_review_date: string;
  last_reviewed_at: string | null;
  history: ReviewHistoryEntry[];
  created_at: string;
  updated_at: string;
}

export interface SchedulePreview {
  rating: GradeRating;
  label: string;
  actionTag: string;
  newStage: number;
  newIntervalDays: number;
  nextReviewDate: string;
  intervalLabel: string;
}
