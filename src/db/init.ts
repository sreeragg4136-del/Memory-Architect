import { getPool } from './index.ts';

let schemaInitPromise: Promise<boolean> | null = null;

const INIT_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS users (
  uid TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  display_name TEXT,
  passphrase_hash TEXT,
  activity_log JSONB NOT NULL DEFAULT '{}'::jsonb,
  reminder_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  reminder_time TEXT NOT NULL DEFAULT '08:30',
  last_notified_date_key TEXT,
  xp INTEGER NOT NULL DEFAULT 0,
  streak_days INTEGER NOT NULL DEFAULT 0,
  streak_best INTEGER NOT NULL DEFAULT 0,
  last_activity_date TEXT,
  equipped_theme TEXT NOT NULL DEFAULT 'default',
  equipped_avatar TEXT NOT NULL DEFAULT 'default',
  equipped_title TEXT NOT NULL DEFAULT 'Recall Learner',
  primary_color TEXT NOT NULL DEFAULT 'cyan',
  secondary_color TEXT NOT NULL DEFAULT 'emerald',
  achievements JSONB NOT NULL DEFAULT '{}'::jsonb,
  app_preferences JSONB NOT NULL DEFAULT '{}'::jsonb,
  settings_updated_at TEXT NOT NULL DEFAULT '1970-01-01T00:00:00.000Z',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS passphrase_hash TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS xp INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS xp_spent INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS streak_shields INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS inactivity_buffer_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS recall_surge_charges INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS sound_enabled BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE users ADD COLUMN IF NOT EXISTS streak_days INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS streak_best INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_activity_date TEXT;
ALTER TABLE users ADD COLUMN IF NOT EXISTS equipped_theme TEXT NOT NULL DEFAULT 'default';
ALTER TABLE users ADD COLUMN IF NOT EXISTS equipped_avatar TEXT NOT NULL DEFAULT 'default';
ALTER TABLE users ADD COLUMN IF NOT EXISTS equipped_title TEXT NOT NULL DEFAULT 'Recall Learner';
ALTER TABLE users ADD COLUMN IF NOT EXISTS primary_color TEXT NOT NULL DEFAULT 'cyan';
ALTER TABLE users ADD COLUMN IF NOT EXISTS secondary_color TEXT NOT NULL DEFAULT 'emerald';
ALTER TABLE users ADD COLUMN IF NOT EXISTS achievements JSONB NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE users ADD COLUMN IF NOT EXISTS app_preferences JSONB NOT NULL DEFAULT '{}'::jsonb;

CREATE INDEX IF NOT EXISTS idx_users_email ON users (LOWER(email));

CREATE TABLE IF NOT EXISTS topics (
  id TEXT NOT NULL,
  user_uid TEXT NOT NULL REFERENCES users(uid) ON DELETE CASCADE,
  user_email TEXT NOT NULL,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  definition TEXT NOT NULL,
  key_points JSONB NOT NULL DEFAULT '[]'::jsonb,
  stage INTEGER NOT NULL DEFAULT 0,
  interval_days INTEGER NOT NULL DEFAULT 0,
  next_review_date TEXT NOT NULL,
  last_reviewed_at TEXT,
  history JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_sample BOOLEAN NOT NULL DEFAULT FALSE,
  is_deleted BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_uid, id)
);

CREATE INDEX IF NOT EXISTS idx_topics_user_uid ON topics (user_uid);
CREATE INDEX IF NOT EXISTS idx_topics_user_email ON topics (LOWER(user_email));
`;

/**
 * Automatically creates or migrates the required PostgreSQL tables on startup
 * using idempotent DDL. Safe to call repeatedly across cold starts.
 */
export async function ensureDatabaseSchema(): Promise<boolean> {
  const pool = getPool();
  if (!pool) return false;

  if (!schemaInitPromise) {
    schemaInitPromise = pool
      .query(INIT_SCHEMA_SQL)
      .then(() => {
        console.log('PostgreSQL schema verified and ready.');
        return true;
      })
      .catch((error: unknown) => {
        schemaInitPromise = null;
        console.error(
          'PostgreSQL schema initialization error:',
          error instanceof Error ? error.message : 'Unknown error'
        );
        throw error;
      });
  }

  return schemaInitPromise;
}
