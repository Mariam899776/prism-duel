import { createHash, randomBytes, randomInt } from 'crypto';

export const ROWS = 8;
export const COLS = 8;
export const PIECE_TYPES = 6;
export const ROUND_MS = 90_000;
export const COUNTDOWN_MS = 3_000;
export const CAPACITY = 8;
export const MIN_PLAYERS = 2;
/** A player cannot plausibly score more than this per second of play. */
export const MAX_SCORE_PER_SECOND = 4000;
/** Minimum gap between accepted score updates from one player. */
export const SCORE_MIN_INTERVAL_MS = 350;
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 4;

export function newRoomCode(): string {
  let out = '';
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  return out;
}

export function newSeed(): number {
  return randomInt(1, 2_147_483_647);
}

export function newId(): string {
  return randomBytes(16).toString('hex');
}

export function newToken(): string {
  return randomBytes(24).toString('hex');
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function cleanName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f<>]/g, '').replace(/\s+/g, ' ').trim();
  return cleaned.slice(0, 16) || fallback;
}

export function clampScore(raw: unknown, elapsedMs: number, current: number): number {
  const value = typeof raw === 'number' && Number.isFinite(raw) ? Math.floor(raw) : NaN;
  if (!Number.isFinite(value) || value < 0) return current;
  const ceiling = Math.max(1000, Math.ceil((elapsedMs / 1000) * MAX_SCORE_PER_SECOND));
  return Math.min(Math.max(value, current), ceiling);
}

export function roomIsFull(count: number, capacity: number): boolean {
  return count >= capacity;
}
