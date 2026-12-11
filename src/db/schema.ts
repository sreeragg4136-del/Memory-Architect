import { relations } from 'drizzle-orm';
import {
  boolean,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';
import type { ReviewHistoryEntry } from '../types/topic.ts';

export const users = pgTable('users', {
  uid: text('uid').primaryKey(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  passphraseHash: text('passphrase_hash'),
  activityLog: jsonb('activity_log').$type<Record<string, number>>().notNull().default({}),
  reminderEnabled: boolean('reminder_enabled').notNull().default(false),
  reminderTime: text('reminder_time').notNull().default('08:30'),
  lastNotifiedDateKey: text('last_notified_date_key'),
  xp: integer('xp').notNull().default(0),
  xpSpent: integer('xp_spent').notNull().default(0),
  streakShields: integer('streak_shields').notNull().default(0),
  inactivityBufferDays: integer('inactivity_buffer_days').notNull().default(0),
  recallSurgeCharges: integer('recall_surge_charges').notNull().default(0),
  soundEnabled: boolean('sound_enabled').notNull().default(true),
  streakDays: integer('streak_days').notNull().default(0),
  streakBest: integer('streak_best').notNull().default(0),
  lastActivityDate: text('last_activity_date'),
  equippedTheme: text('equipped_theme').notNull().default('default'),
  equippedAvatar: text('equipped_avatar').notNull().default('default'),
  equippedTitle: text('equipped_title').notNull().default('Recall Learner'),
  primaryColor: text('primary_color').notNull().default('cyan'),
  secondaryColor: text('secondary_color').notNull().default('emerald'),
  achievements: jsonb('achievements').$type<Record<string, string>>().notNull().default({}),
  appPreferences: jsonb('app_preferences').$type<Record<string, unknown>>().notNull().default({}),
  settingsUpdatedAt: text('settings_updated_at').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const topics = pgTable(
  'topics',
  {
    id: text('id').notNull(),
    userUid: text('user_uid')
      .notNull()
      .references(() => users.uid, { onDelete: 'cascade' }),
    userEmail: text('user_email').notNull(),
    title: text('title').notNull(),
    category: text('category').notNull(),
    definition: text('definition').notNull(),
    keyPoints: jsonb('key_points').$type<string[]>().notNull().default([]),
    stage: integer('stage').notNull().default(0),
    intervalDays: integer('interval_days').notNull().default(0),
    nextReviewDate: text('next_review_date').notNull(),
    lastReviewedAt: text('last_reviewed_at'),
    history: jsonb('history').$type<ReviewHistoryEntry[]>().notNull().default([]),
    isSample: boolean('is_sample').notNull().default(false),
    isDeleted: boolean('is_deleted').notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [primaryKey({ columns: [table.userUid, table.id] })]
);

export const usersRelations = relations(users, ({ many }) => ({
  topics: many(topics),
}));

export const topicsRelations = relations(topics, ({ one }) => ({
  owner: one(users, {
    fields: [topics.userUid],
    references: [users.uid],
  }),
}));
