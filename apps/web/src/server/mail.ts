import 'server-only';
import { id } from './crypto.ts';
import { db, t } from './db/client.ts';
import { env } from './env.ts';

/** Sends through Resend when configured. Otherwise the message is kept in the database and shown at /dev/mail. */
export async function sendMail(to: string, subject: string, text: string): Promise<void> {
  if (env.mail) {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { authorization: `Bearer ${env.mail.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ from: env.mail.from, to, subject, text }) });
    if (!r.ok) throw new Error(`Mail provider answered ${r.status}`);
    return;
  }
  if (env.production) { console.error('No mail provider is configured. Set RESEND_API_KEY.'); return; }
  await (await db()).insert(t.devMail).values({ id: id('mail'), to, subject, text });
}
