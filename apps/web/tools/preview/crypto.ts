/** Same names as `src/server/crypto.ts`. Files are not encrypted here: they stay in this browser. */
import { sha256 as digest } from '@noble/hashes/sha2.js';

const ALPHABET = '23456789abcdefghijkmnpqrstuvwxyz', random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
export const id = (prefix: string) => `${prefix}_${Array.from(random(18), (b) => ALPHABET[b & 31]).join('')}`;
export const token = (bytes = 32) => btoa(String.fromCharCode(...random(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
export const sha256 = (s: string | Uint8Array) => Array.from(digest(typeof s === 'string' ? new TextEncoder().encode(s) : s), (b) => b.toString(16).padStart(2, '0')).join('');
export const same = (a: string, b: string) => a === b;
export const encrypt = (data: Uint8Array) => data;
export const decrypt = encrypt;
