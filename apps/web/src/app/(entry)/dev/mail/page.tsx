import { desc } from 'drizzle-orm';
import { notFound } from 'next/navigation';
import { DevMail } from '@/components/entry/arrive';
import { db, t } from '@/server/db/client';
import { env } from '@/server/env';

/** Only exists in development without a mail provider. */
export default async function Page() {
  if (env.production || env.mail) notFound(); const list = await (await db()).select().from(t.devMail).orderBy(desc(t.devMail.createdAt)).limit(20);
  return <div className="stack" style={{ maxWidth: 720 }}><h1>Test mailbox</h1><p className="muted">Emails this installation would have sent. Set RESEND_API_KEY to send them for real.</p><DevMail>{list.length ? <ul className="stack">{list.map((m) => <li key={m.id} className="card stack" style={{ '--gap': '8px' }}><p className="small muted">To {m.to}, {m.createdAt.toLocaleString('en-GB')}</p><h2>{m.subject}</h2><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{m.text.split(/(https?:\/\/\S+)/).map((x, i) => (i % 2 ? <a key={i} className="link" href={x}>{x}</a> : x))}</p></li>)}</ul> : <p className="empty">No messages yet.</p>}</DevMail></div>;
}
