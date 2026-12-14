import 'dotenv/config';
import { eq } from 'drizzle-orm';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { checkDatabaseHealth, getDb, isDatabaseConfigured } from './src/db/index.ts';
import { ensureDatabaseSchema } from './src/db/init.ts';
import { users } from './src/db/schema.ts';
import {
  applySyncOperations,
  DatabaseUnavailableError,
  getOrCreateUser,
  getUserSyncState,
  type SyncOperationInput,
} from './src/db/sync.ts';
import { getAdminAuth, isFirebaseAdminConfigured } from './src/lib/firebase-admin.ts';
import {
  clearSessionCookie,
  deriveEmailUid,
  hashPassphrase,
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  setSessionCookie,
  signSessionToken,
  verifyPassphrase,
  verifySessionToken,
} from './src/lib/sessionToken.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function startServer() {
  const app = express();
  const PORT = Number(process.env['PORT'] || 3000);

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  // Auto-initialize PostgreSQL tables cleanly on startup when DATABASE_URL is present
  if (isDatabaseConfigured()) {
    ensureDatabaseSchema().catch((err) => {
      console.warn(
        'Initial PostgreSQL schema check deferred (will retry on first request):',
        err instanceof Error ? err.message : 'Connection pending'
      );
    });
  } else {
    console.log('DATABASE_URL not set — running with local/offline mode until configured.');
  }

  // Render & frontend database health check endpoints (/health and /api/health)
  const handleHealthCheck = async (_req: express.Request, res: express.Response) => {
    const dbStatus = await checkDatabaseHealth();
    if (dbStatus === 'connected') {
      ensureDatabaseSchema().catch(() => {});
    }
    res.status(200).json({
      status: 'ok',
      service: 'recallforge',
      database: dbStatus,
      googleOAuthConfigured: isFirebaseAdminConfigured(),
      timestamp: new Date().toISOString(),
    });
  };
  app.get('/health', handleHealthCheck);
  app.get('/api/health', handleHealthCheck);

  // Public runtime capabilities check (no secrets)
  app.get('/api/auth/config', (_req, res) => {
    res.json({
      databaseConfigured: isDatabaseConfigured(),
      googleOAuthConfigured: isFirebaseAdminConfigured(),
    });
  });

  // Email / Gmail + Sync Passphrase account linking (works on Render with DATABASE_URL alone)
  app.post('/api/auth/email-link', async (req, res) => {
    try {
      const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const rawPassphrase = typeof req.body?.passphrase === 'string' ? req.body.passphrase : '';
      const rawDisplayName =
        typeof req.body?.displayName === 'string' ? req.body.displayName.trim().slice(0, 80) : null;

      if (!EMAIL_PATTERN.test(rawEmail) || rawEmail.length > 160) {
        res.status(400).json({ error: 'Enter a valid email address (e.g. you@gmail.com).' });
        return;
      }

      if (rawPassphrase.length < 6 || rawPassphrase.length > 128) {
        res
          .status(400)
          .json({ error: 'Sync passphrase must be between 6 and 128 characters.' });
        return;
      }

      const db = getDb();
      if (!db) {
        res.status(503).json({
          error:
            'Cloud database (DATABASE_URL) is not configured yet. Your changes stay saved locally.',
        });
        return;
      }

      await ensureDatabaseSchema();

      const uid = deriveEmailUid(rawEmail);
      const existingByUid = await db
        .select()
        .from(users)
        .where(eq(users.uid, uid))
        .limit(1);

      let userRow = existingByUid[0];
      if (!userRow) {
        const existingByEmail = await db
          .select()
          .from(users)
          .where(eq(users.email, rawEmail))
          .limit(1);
        userRow = existingByEmail[0];
      }

      if (userRow) {
        if (!userRow.passphraseHash) {
          res.status(409).json({
            error: 'This email is already linked with Google Sign-In. Continue with Google instead.',
          });
          return;
        }
        if (!verifyPassphrase(rawPassphrase, userRow.passphraseHash)) {
          res.status(401).json({ error: 'Incorrect sync passphrase for this email account.' });
          return;
        }
      } else {
        const nowIso = new Date().toISOString();
        const inserted = await db
          .insert(users)
          .values({
            uid,
            email: rawEmail,
            displayName: rawDisplayName || rawEmail.split('@')[0],
            passphraseHash: hashPassphrase(rawPassphrase),
            activityLog: {},
            reminderEnabled: false,
            reminderTime: '08:30',
            lastNotifiedDateKey: null,
            settingsUpdatedAt: '1970-01-01T00:00:00.000Z',
            updatedAt: new Date(nowIso),
          })
          .onConflictDoNothing({ target: users.uid })
          .returning();

        userRow = inserted[0];
        if (!userRow) {
          const retryRows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
          userRow = retryRows[0];
        }
      }

      const token = signSessionToken({
        uid: userRow.uid,
        email: userRow.email,
        displayName: userRow.displayName ?? null,
        authMethod: 'email',
      });

      setSessionCookie(res, token, req);

      res.json({
        token,
        user: {
          uid: userRow.uid,
          email: userRow.email,
          displayName: userRow.displayName ?? null,
          authMethod: 'email' as const,
        },
      });
    } catch (error) {
      console.error('POST /api/auth/email-link error:', error);
      res.status(500).json({ error: 'Unable to link email account right now. Please try again.' });
    }
  });

  // Persist a 30-day HttpOnly session cookie after Google OAuth sign-in
  app.post('/api/auth/google-session', async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const idToken =
        authHeader && authHeader.startsWith('Bearer ')
          ? authHeader.slice('Bearer '.length).trim()
          : '';
      const adminAuth = getAdminAuth();

      if (!idToken || !adminAuth) {
        res.status(401).json({ error: 'Valid Google ID token required.' });
        return;
      }

      const decoded = await adminAuth.verifyIdToken(idToken);
      const email = (decoded.email ?? '').trim().toLowerCase();
      const displayName = typeof decoded.name === 'string' ? decoded.name : null;

      let canonicalUid = decoded.uid;
      if (isDatabaseConfigured()) {
        const canonicalUser = await getOrCreateUser(decoded.uid, email, displayName);
        canonicalUid = canonicalUser.uid;
      }

      const sessionToken = signSessionToken({
        uid: canonicalUid,
        email,
        displayName,
        authMethod: 'google',
      });

      setSessionCookie(res, sessionToken, req);

      res.json({
        user: {
          uid: canonicalUid,
          email,
          displayName,
          authMethod: 'google' as const,
        },
      });
    } catch (error) {
      console.error('POST /api/auth/google-session error:', error);
      res.status(401).json({ error: 'Google session verification failed.' });
    }
  });

  // Restore linked account session cleanly from persistent HttpOnly cookie on browser refresh
  app.get('/api/auth/session', (req, res) => {
    const cookies = parseCookieHeader(req.headers.cookie);
    const cookieToken = cookies[SESSION_COOKIE_NAME];
    if (!cookieToken) {
      res.json({ authenticated: false, user: null });
      return;
    }

    const payload = verifySessionToken(cookieToken);
    if (!payload) {
      clearSessionCookie(res, req);
      res.json({ authenticated: false, user: null });
      return;
    }

    res.json({
      authenticated: true,
      user: {
        uid: payload.uid,
        email: payload.email,
        displayName: payload.displayName,
        authMethod: payload.authMethod,
      },
    });
  });

  // Clear persistent session cookie on explicit Unlink / Sign out
  app.post('/api/auth/logout', (req, res) => {
    clearSessionCookie(res, req);
    res.json({ ok: true });
  });

  // Authenticated Sync API: Fetch full user-scoped snapshot (enforces 5-day inactivity rule server-side)
  app.get('/api/sync/state', requireAuth, async (req: AuthRequest, res) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email;
      const displayName = req.user!.displayName;
      const rawToday = typeof req.query.today === 'string' ? req.query.today.trim() : undefined;
      const todayDateKey = rawToday && /^\d{4}-\d{2}-\d{2}$/.test(rawToday) ? rawToday : undefined;

      const state = await getUserSyncState(uid, email, displayName, todayDateKey);
      res.json(state);
    } catch (error: unknown) {
      if (error instanceof DatabaseUnavailableError) {
        res.status(503).json({ error: error.message });
        return;
      }
      console.error('GET /api/sync/state error:', error);
      res.status(500).json({ error: 'Unable to fetch synced account state.' });
    }
  });

  // Authenticated Sync API: Idempotent offline queue flush & direct state sync (POST /api/sync & POST /api/sync/flush)
  const handleSyncPost = async (req: AuthRequest, res: express.Response) => {
    try {
      const uid = req.user!.uid;
      const email = req.user!.email;
      const displayName = req.user!.displayName;

      let operations: SyncOperationInput[];
      if (Array.isArray(req.body?.operations)) {
        operations = req.body.operations as SyncOperationInput[];
      } else if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
        // Support direct meta/reset sync payloads sent straight to POST /api/sync
        const body = req.body as Record<string, unknown>;
        const updatedAt =
          typeof body.updatedAt === 'string' && Number.isFinite(Date.parse(body.updatedAt))
            ? body.updatedAt
            : new Date().toISOString();
        operations = [
          {
            opId: `direct-meta-${Date.now()}`,
            type: 'upsert_meta',
            id: 'user_meta',
            updatedAt,
            payload: body as SyncOperationInput extends { type: 'upsert_meta'; payload: infer P }
              ? P
              : never,
          },
        ];
      } else {
        res.status(400).json({ error: 'Invalid payload: operations array or state object required.' });
        return;
      }

      const rawToday =
        typeof req.body?.today === 'string'
          ? req.body.today.trim()
          : typeof req.query.today === 'string'
            ? req.query.today.trim()
            : undefined;
      const todayDateKey = rawToday && /^\d{4}-\d{2}-\d{2}$/.test(rawToday) ? rawToday : undefined;

      const outcome = await applySyncOperations(uid, email, displayName, operations, todayDateKey);
      res.json(outcome);
    } catch (error: unknown) {
      if (error instanceof DatabaseUnavailableError) {
        res.status(503).json({ error: error.message });
        return;
      }
      console.error('POST /api/sync error:', error);
      res.status(500).json({ error: 'Unable to sync queued changes.' });
    }
  };

  app.post('/api/sync', requireAuth, handleSyncPost);
  app.post('/api/sync/flush', requireAuth, handleSyncPost);

  // Reject unmatched /api/* endpoints cleanly with JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API route not found.' });
  });

  const httpServer = http.createServer(app);

  if (process.env['NODE_ENV'] !== 'production') {
    const enableHmr =
      process.env['ENABLE_HMR'] === 'true' && process.env['DISABLE_HMR'] !== 'true';
    if (!enableHmr) {
      process.env['DISABLE_HMR'] = 'true';
    }
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: enableHmr ? undefined : false,
        hmr: enableHmr ? { server: httpServer } : false,
        watch: !enableHmr ? null : undefined,
      },
      appType: 'spa',
    });

    if (!enableHmr) {
      const noWsViteClient = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url) {
  return url;
}
export class ErrorOverlay extends HTMLElement {}
`;
      app.get('/@vite/client', (_req, res) => {
        res.type('application/javascript; charset=utf-8').send(noWsViteClient);
      });
    }

    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          if (
            filePath.endsWith('sw.js') ||
            filePath.endsWith('manifest.json') ||
            filePath.endsWith('index.html')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );
    // SPA fallback so deep links like /?reviewId=<id> or /?mode=due always resolve cleanly
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`RecallForge server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
