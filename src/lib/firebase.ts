import { getApp, getApps, initializeApp, type FirebaseOptions } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type Auth,
  type Unsubscribe,
  type User,
} from 'firebase/auth';

// Optional local Firebase config fallback; Vite builds cleanly even when omitted on Render
const localConfigModules = import.meta.glob('../../firebase-applet-config.json', {
  eager: true,
}) as Record<string, { default?: Partial<FirebaseOptions> }>;

function resolveClientFirebaseConfig(): FirebaseOptions | null {
  const envApiKey = import.meta.env.VITE_FIREBASE_API_KEY?.trim();
  const envAuthDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN?.trim();
  const envProjectId = import.meta.env.VITE_FIREBASE_PROJECT_ID?.trim();
  const envAppId = import.meta.env.VITE_FIREBASE_APP_ID?.trim();

  if (envApiKey && envAuthDomain && envProjectId) {
    return {
      apiKey: envApiKey,
      authDomain: envAuthDomain,
      projectId: envProjectId,
      appId: envAppId || undefined,
    };
  }

  const fallback = Object.values(localConfigModules)[0]?.default;
  if (fallback?.apiKey && fallback?.authDomain && fallback?.projectId) {
    return fallback as FirebaseOptions;
  }

  return null;
}

const resolvedConfig = resolveClientFirebaseConfig();
export const isGoogleOAuthConfigured = Boolean(resolvedConfig);

let authInstance: Auth | null = null;
let googleProviderInstance: GoogleAuthProvider | null = null;

if (resolvedConfig) {
  const app = getApps().length ? getApp() : initializeApp(resolvedConfig);
  authInstance = getAuth(app);
  googleProviderInstance = new GoogleAuthProvider();
  googleProviderInstance.setCustomParameters({ prompt: 'select_account' });
}

export const auth = authInstance;

// In-memory Bearer token for Email + Sync Passphrase sessions (never written to localStorage)
let memoryEmailToken: string | null = null;
// Cached Firebase Google ID token for synchronous keepalive flushes on tab close/background
let cachedGoogleIdToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memoryEmailToken = token;
}

export function getMemorySessionToken(): string | null {
  return memoryEmailToken;
}

export function clearMemorySessionToken(): void {
  memoryEmailToken = null;
}

export async function signInWithGoogle() {
  if (!authInstance || !googleProviderInstance) {
    throw new Error(
      'Google OAuth is not configured for this deployment. Use Email Sync Link below instead.'
    );
  }
  return signInWithPopup(authInstance, googleProviderInstance);
}

export async function logOut(): Promise<void> {
  clearMemorySessionToken();
  cachedGoogleIdToken = null;
  if (authInstance) {
    await signOut(authInstance);
  }
}

export function subscribeAuthState(callback: (user: User | null) => void): Unsubscribe {
  if (!authInstance) {
    callback(null);
    return () => {};
  }
  return onAuthStateChanged(authInstance, (user) => {
    if (!user) {
      cachedGoogleIdToken = null;
    }
    callback(user);
  });
}

export async function hasActiveAuthCredentials(): Promise<boolean> {
  if (memoryEmailToken) return true;
  if (!authInstance) return false;
  await authInstance.authStateReady();
  return Boolean(authInstance.currentUser);
}

export interface ServerSessionUser {
  uid: string;
  email: string;
  displayName: string | null;
  authMethod: 'email' | 'google';
}

export async function checkServerSession(): Promise<{
  authenticated: boolean;
  user: ServerSessionUser | null;
} | null> {
  try {
    const res = await fetch('/api/auth/session', {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
    });
    if (!res.ok) return null;
    return (await res.json()) as {
      authenticated: boolean;
      user: ServerSessionUser | null;
    };
  } catch {
    return null;
  }
}

export async function establishGoogleSessionCookie(
  idToken: string
): Promise<ServerSessionUser | null> {
  cachedGoogleIdToken = idToken;
  try {
    const res = await fetch('/api/auth/google-session', {
      method: 'POST',
      credentials: 'include',
      headers: {
        Authorization: `Bearer ${idToken}`,
        'X-Requested-With': 'RecallForge',
      },
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      user?: ServerSessionUser;
    } | null;
    return data?.user ?? null;
  } catch {
    // Non-fatal: Firebase ID token still authenticates Bearer calls
    return null;
  }
}

export async function logoutServerSession(): Promise<void> {
  cachedGoogleIdToken = null;
  try {
    await fetch('/api/auth/logout', {
      method: 'POST',
      credentials: 'include',
      headers: {
        'X-Requested-With': 'RecallForge',
      },
    });
  } catch {
    // Ignore when offline
  }
}

export function flushSyncKeepalive(body: string): boolean {
  if (typeof fetch === 'undefined' || body.length >= 58000) return false;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'RecallForge',
  };
  const token = cachedGoogleIdToken || memoryEmailToken;
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  try {
    void fetch('/api/sync', {
      method: 'POST',
      credentials: 'include',
      keepalive: true,
      headers,
      body,
    }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  let token: string | null = null;

  if (authInstance) {
    await authInstance.authStateReady();
    if (authInstance.currentUser) {
      token = await authInstance.currentUser.getIdToken();
      cachedGoogleIdToken = token;
    }
  }

  if (!token && memoryEmailToken) {
    token = memoryEmailToken;
  }

  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'RecallForge');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, credentials: 'include', headers });
}

export type { User };
