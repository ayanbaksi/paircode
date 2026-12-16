import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no 0/o, 1/l/i

/** A short room id such as "kq7-m2xd-p9a", easy to read out on a call. */
export function newRoomId() {
  const bytes = randomBytes(10);
  const chars = [...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join('');
  return `${chars.slice(0, 3)}-${chars.slice(3, 7)}-${chars.slice(7, 10)}`;
}

/** A 144-bit interviewer key, URL-safe. */
export const newKey = () => randomBytes(18).toString('base64url');

export const hashKey = (key) => createHash('sha256').update(String(key)).digest('hex');

/** Constant-time check of a presented key against the stored hash. */
export function keyMatches(key, hash) {
  if (typeof key !== 'string' || !key || typeof hash !== 'string') return false;
  const a = Buffer.from(hashKey(key), 'hex');
  const b = Buffer.from(hash, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}

export const ROOM_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,39}$/;
