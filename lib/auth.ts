import { createHmac, timingSafeEqual } from 'crypto';
import bcrypt from 'bcryptjs';

const COOKIE = 'pd_admin';
const SESSION_HOURS = 8;

function secret(): string {
  return process.env.SESSION_SECRET || '';
}

export function authConfigured(): boolean {
  return Boolean(process.env.ADMIN_PASSWORD_HASH && secret().length >= 16);
}

function b64url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function createSessionToken(): string {
  const payload = b64url(JSON.stringify({ sub: 'admin', exp: Date.now() + SESSION_HOURS * 3600_000 }));
  return `${payload}.${sign(payload)}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token || !secret()) return false;
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const expected = sign(parts[0]);
  const a = Buffer.from(parts[1]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  try {
    const parsed = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { sub?: string; exp?: number };
    return parsed.sub === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

export async function checkPassword(input: unknown): Promise<boolean> {
  if (typeof input !== 'string' || !input || !process.env.ADMIN_PASSWORD_HASH) return false;
  try {
    return await bcrypt.compare(input, process.env.ADMIN_PASSWORD_HASH);
  } catch {
    return false;
  }
}

export function readCookie(header: string | null, name = COOKIE): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return decodeURIComponent(rest.join('='));
  }
  return null;
}

export function sessionCookie(token: string, maxAgeSeconds = SESSION_HOURS * 3600): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secure}`;
}

export function clearCookie(): string {
  return `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`;
}

export function isAdminRequest(req: Request): boolean {
  return verifySessionToken(readCookie(req.headers.get('cookie')));
}

/** Simple per-instance throttle so the login endpoint cannot be hammered. */
const attempts = new Map<string, { count: number; resetAt: number }>();

export function tooManyAttempts(key: string, limit = 8, windowMs = 60_000): boolean {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + windowMs });
    return false;
  }
  entry.count += 1;
  return entry.count > limit;
}
