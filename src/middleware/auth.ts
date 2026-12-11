import type { NextFunction, Request, Response } from 'express';
import { getAdminAuth } from '../lib/firebase-admin.ts';
import {
  parseCookieHeader,
  SESSION_COOKIE_NAME,
  verifySessionToken,
} from '../lib/sessionToken.ts';

export interface AuthenticatedUser {
  uid: string;
  email: string;
  displayName: string | null;
  authMethod: 'google' | 'email';
}

export interface AuthRequest extends Request {
  user?: AuthenticatedUser;
}

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function passesCookieCsrfCheck(req: Request): boolean {
  if (!MUTATING_METHODS.has(req.method.toUpperCase())) return true;
  if (req.headers['x-requested-with']) return true;

  const origin = req.headers.origin;
  const host = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host.split(',')[0].trim()) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  // 1. Check Authorization: Bearer header first
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) {
      if (token.startsWith('rf1.')) {
        const payload = verifySessionToken(token);
        if (payload) {
          req.user = {
            uid: payload.uid,
            email: payload.email,
            displayName: payload.displayName,
            authMethod: payload.authMethod,
          };
          next();
          return;
        }
      } else {
        const adminAuth = getAdminAuth();
        if (adminAuth) {
          try {
            const decoded = await adminAuth.verifyIdToken(token);
            req.user = {
              uid: decoded.uid,
              email: (decoded.email ?? '').trim().toLowerCase(),
              displayName: typeof decoded.name === 'string' ? decoded.name : null,
              authMethod: 'google',
            };
            next();
            return;
          } catch (error) {
            console.error(
              'Bearer token verification failed:',
              error instanceof Error ? error.message : 'Invalid token'
            );
          }
        }
      }
    }
  }

  // 2. Fallback to persistent HttpOnly session cookie (with CSRF check on mutations)
  const cookies = parseCookieHeader(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    if (!passesCookieCsrfCheck(req)) {
      res.status(403).json({ error: 'Forbidden: Missing CSRF protection header.' });
      return;
    }
    const payload = verifySessionToken(cookieToken);
    if (payload) {
      req.user = {
        uid: payload.uid,
        email: payload.email,
        displayName: payload.displayName,
        authMethod: payload.authMethod,
      };
      next();
      return;
    }
  }

  res.status(401).json({ error: 'Unauthorized: Sign in or link your account to sync.' });
};
