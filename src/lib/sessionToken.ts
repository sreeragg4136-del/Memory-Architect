import crypto from 'crypto';
import type { Response } from 'express';

export interface SessionTokenPayload {
  uid: string;
  email: string;
  displayName: string | null;
  authMethod: 'email' | 'google';
  exp: number;
}

export const SESSION_COOKIE_NAME = 'rf_session';
const TOKEN_PREFIX = 'rf1';
const TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days
const TOKEN_TTL_MS = TOKEN_TTL_SECONDS * 1000;

let ephemeralSecret: Buffer | null = null;

function getSigningSecret(): Buffer {
  const configured = process.env['SESSION_SECRET']?.trim();
  if (configured && configured.length >= 16) {
    return crypto.createHash('sha256').update(configured).digest();
  }
  const dbSecretSource = (
    process.env['DATABASE_URL'] ||
    process.env['DATABASE_URL_POOLED'] ||
    ''
  ).trim();
  if (dbSecretSource.length >= 16) {
    return crypto
      .createHash('sha256')
      .update(`recallforge-session-key-v1:${dbSecretSource}`)
      .digest();
  }
  if (!ephemeralSecret) {
    ephemeralSecret = crypto.randomBytes(32);
  }
  return ephemeralSecret;
}

export function deriveEmailUid(normalizedEmail: string): string {
  const hash = crypto.createHash('sha256').update(normalizedEmail).digest('hex').slice(0, 24);
  return `email_${hash}`;
}

export function hashPassphrase(passphrase: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(passphrase, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassphrase(passphrase: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(passphrase, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

export function signSessionToken(input: {
  uid: string;
  email: string;
  displayName: string | null;
  authMethod?: 'email' | 'google';
}): string {
  const payload: SessionTokenPayload = {
    uid: input.uid,
    email: input.email,
    displayName: input.displayName,
    authMethod: input.authMethod ?? 'email',
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${TOKEN_PREFIX}.${encodedPayload}`)
    .digest('base64url');
  return `${TOKEN_PREFIX}.${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): SessionTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return null;

  const [, encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(`${TOKEN_PREFIX}.${encodedPayload}`)
    .digest('base64url');

  const sigA = Buffer.from(providedSig, 'utf8');
  const sigB = Buffer.from(expectedSig, 'utf8');
  if (sigA.length !== sigB.length || !crypto.timingSafeEqual(sigA, sigB)) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as Partial<SessionTokenPayload>;
    if (
      !parsed ||
      typeof parsed.uid !== 'string' ||
      typeof parsed.email !== 'string' ||
      typeof parsed.exp !== 'number' ||
      parsed.exp < Date.now()
    ) {
      return null;
    }
    return {
      uid: parsed.uid,
      email: parsed.email,
      displayName: typeof parsed.displayName === 'string' ? parsed.displayName : null,
      authMethod: parsed.authMethod === 'google' ? 'google' : 'email',
      exp: parsed.exp,
    };
  } catch {
    return null;
  }
}

export function parseCookieHeader(header: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!header) return result;
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

function isHttpsRequest(req?: { secure?: boolean; headers?: Record<string, unknown> }): boolean {
  if (!req) return true;
  if (req.secure) return true;
  const proto = req.headers?.['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  return false;
}

export function setSessionCookie(
  res: Response,
  token: string,
  req?: { secure?: boolean; headers?: Record<string, unknown> }
): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${TOKEN_TTL_SECONDS}`,
    'HttpOnly',
    ...(isHttps ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(
  res: Response,
  req?: { secure?: boolean; headers?: Record<string, unknown> }
): void {
  const isHttps = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'HttpOnly',
    ...(isHttps ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

