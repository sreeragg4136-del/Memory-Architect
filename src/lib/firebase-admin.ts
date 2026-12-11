import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth, type Auth } from 'firebase-admin/auth';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let cachedAuth: Auth | null | undefined;

function resolveFirebaseProjectId(): string | null {
  const fromEnv =
    process.env['FIREBASE_PROJECT_ID']?.trim() ||
    process.env['VITE_FIREBASE_PROJECT_ID']?.trim();
  if (fromEnv) return fromEnv;

  const configPath = path.resolve(__dirname, '../../firebase-applet-config.json');
  if (fs.existsSync(configPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8')) as {
        projectId?: unknown;
      };
      if (typeof parsed.projectId === 'string' && parsed.projectId.trim()) {
        return parsed.projectId.trim();
      }
    } catch {
      // Ignore malformed optional local config
    }
  }

  return null;
}

export function getAdminAuth(): Auth | null {
  if (cachedAuth !== undefined) return cachedAuth;

  const projectId = resolveFirebaseProjectId();
  if (!projectId) {
    cachedAuth = null;
    return null;
  }

  try {
    const adminApp = getApps().length ? getApp() : initializeApp({ projectId });
    cachedAuth = getAuth(adminApp);
    return cachedAuth;
  } catch (error) {
    console.error(
      'Firebase Admin initialization skipped:',
      error instanceof Error ? error.message : 'Unknown error'
    );
    cachedAuth = null;
    return null;
  }
}

export function isFirebaseAdminConfigured(): boolean {
  return Boolean(getAdminAuth());
}
