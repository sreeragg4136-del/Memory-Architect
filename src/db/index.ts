import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _recallForgePgPool: Pool | undefined;
  var _recallForgeDb: NodePgDatabase<typeof schema> | undefined;
}

/**
 * Prefers Neon/Supabase pooled connection string at runtime when provided,
 * falling back cleanly to DATABASE_URL.
 */
export function getDatabaseUrl(): string | null {
  const pooled = process.env['DATABASE_URL_POOLED']?.trim();
  if (pooled) return pooled;
  const direct = process.env['DATABASE_URL']?.trim();
  return direct ? direct : null;
}

export function isDatabaseConfigured(): boolean {
  return Boolean(getDatabaseUrl());
}

function resolveSslConfig(connectionString: string): false | { rejectUnauthorized: false } {
  const pgSslMode = process.env['PGSSLMODE']?.toLowerCase();
  if (pgSslMode === 'disable') return false;

  try {
    const parsed = new URL(connectionString);
    const sslModeParam = parsed.searchParams.get('sslmode')?.toLowerCase();
    if (sslModeParam === 'disable') return false;
    if (
      sslModeParam === 'require' ||
      sslModeParam === 'verify-ca' ||
      sslModeParam === 'verify-full' ||
      sslModeParam === 'prefer'
    ) {
      return { rejectUnauthorized: false };
    }
    const isLocalHost =
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1';
    if (isLocalHost) return false;
  } catch {
    // Default to SSL enabled for cloud PostgreSQL providers (Neon / Supabase)
  }

  return { rejectUnauthorized: false };
}

/**
 * Strips query parameters (sslmode, channel_binding) that can conflict with
 * explicit Node pg SSL options while preserving host, credentials, and database.
 */
function normalizePgConnectionString(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    parsed.searchParams.delete('sslmode');
    parsed.searchParams.delete('channel_binding');
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

export function getPool(): Pool | null {
  const rawUrl = getDatabaseUrl();
  if (!rawUrl) return null;

  if (!global._recallForgePgPool) {
    global._recallForgePgPool = new Pool({
      connectionString: normalizePgConnectionString(rawUrl),
      ssl: resolveSslConfig(rawUrl),
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 10000,
    });

    global._recallForgePgPool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL client:', err.message);
    });
  }

  return global._recallForgePgPool;
}

export function getDb(): NodePgDatabase<typeof schema> | null {
  const pool = getPool();
  if (!pool) return null;

  if (!global._recallForgeDb) {
    global._recallForgeDb = drizzle(pool, { schema });
  }
  return global._recallForgeDb;
}

export async function checkDatabaseHealth(): Promise<'connected' | 'unconfigured' | 'degraded'> {
  const pool = getPool();
  if (!pool) return 'unconfigured';

  try {
    await pool.query('SELECT 1');
    return 'connected';
  } catch (error) {
    console.error(
      'Database health check failed:',
      error instanceof Error ? error.message : 'Unknown error'
    );
    return 'degraded';
  }
}
