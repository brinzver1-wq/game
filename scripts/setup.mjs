// Creates `.env` with random secrets. Safe to run again: an existing file is only completed, never overwritten.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const file = path.join(root, '.env');
const RANDOM = { BETTER_AUTH_SECRET: '', BODYID_ENCRYPTION_KEY: '', DB_PASSWORD: '', DEMO_NORRVIK_SECRET: 'sk_demo_', DEMO_KIOSK_SECRET: 'sk_demo_' };

export function setup() {
  const fresh = !existsSync(file), before = readFileSync(fresh ? path.join(root, '.env.example') : file, 'utf8'); let text = before;
  for (const [k, prefix] of Object.entries(RANDOM)) { const v = prefix + randomBytes(32).toString('base64url'); if (new RegExp(`^${k}=[ \\t]*$`, 'm').test(text)) text = text.replace(new RegExp(`^${k}=[ \\t]*$`, 'm'), `${k}=${v}`); else if (!new RegExp(`^${k}=`, 'm').test(text)) text += `\n${k}=${v}\n`; }
  if (fresh || text !== before) { writeFileSync(file, text, { mode: 0o600 }); console.log(fresh ? 'Created .env with new random secrets.' : 'Completed .env.'); }
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { setup(); console.log('Ready. Start everything with: npm run dev'); }
