import 'server-only';
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import { env } from './env.ts';

const ALPHABET = '23456789abcdefghijkmnpqrstuvwxyz';
export const id = (prefix: string) => `${prefix}_${Array.from(randomBytes(18), (b) => ALPHABET[b & 31]).join('')}`;
export const token = (bytes = 32) => randomBytes(bytes).toString('base64url');
export const sha256 = (s: string | Uint8Array) => createHash('sha256').update(s).digest('hex');
export const same = (a: string, b: string) => { const x = Buffer.from(sha256(a)), y = Buffer.from(sha256(b)); return timingSafeEqual(x, y); };

let key: Buffer | null = null;
const dataKey = () => (key ??= Buffer.from(hkdfSync('sha256', env.encryptionKey, 'body-id', 'private-files-v1', 32)));
const MAGIC = Buffer.from('BIDENC1');
/** AES-256-GCM. The storage key is authenticated too, so files cannot be swapped between users. */
export function encrypt(data: Uint8Array, name: string): Buffer {
  const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', dataKey(), iv); c.setAAD(Buffer.from(name));
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([MAGIC, iv, c.getAuthTag(), body]);
}
export function decrypt(data: Uint8Array, name: string): Buffer {
  const b = Buffer.from(data), o = MAGIC.length;
  if (!b.subarray(0, o).equals(MAGIC)) throw new Error('Not an encrypted file');
  const d = createDecipheriv('aes-256-gcm', dataKey(), b.subarray(o, o + 12)); d.setAAD(Buffer.from(name)); d.setAuthTag(b.subarray(o + 12, o + 28));
  return Buffer.concat([d.update(b.subarray(o + 28)), d.final()]);
}
