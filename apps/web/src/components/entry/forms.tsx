'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { api, messageOf } from '@/lib/api';
import { authClient } from '@/lib/auth-client';
import { Button, Check, Field, Notice } from '../ui.tsx';

const TEXT: [RegExp, string][] = [
  [/USER_ALREADY_EXISTS/, 'There is already an account with this email address. Log in instead, or reset your password.'], [/INVALID_EMAIL_OR_PASSWORD|CREDENTIAL_ACCOUNT/, 'Email address or password is not correct.'], [/INVALID_EMAIL/, 'This email address does not look right.'],
  [/PASSWORD_TOO_SHORT/, 'Use at least 10 characters.'], [/PASSWORD_TOO_LONG/, 'Use at most 200 characters.'], [/INVALID_TOKEN|TOKEN_EXPIRED/, 'This link was already used or has expired. Ask for a new one.'], [/ADULT_REQUIRED/, 'Please confirm that you are 18 or older.'], [/INVALID_PASSWORD/, 'The current password is not correct.'],
];
export const authError = (e: { code?: string; status?: number; message?: string } | null | undefined) => (!e ? null : e.status === 429 ? 'Too many attempts. Wait a minute and try again.' : TEXT.find(([r]) => r.test(e.code ?? ''))?.[1] ?? (e.status ? 'That did not work. Please try again.' : 'No connection to BODY ID. Check your internet and try again.'));
/** Runs an auth call and keeps the button and message state. */
export function useAuthForm(run: () => Promise<{ error: Parameters<typeof authError>[0] }>, done: () => void) {
  const [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  return { busy, error, submit: async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(null); const r = await run().catch(() => ({ error: {} })); if (r.error) { setError(authError(r.error)); setBusy(false); } else done(); } };
}
const withNext = (path: string, next: string) => (next === '/continue' ? path : `${path}?next=${encodeURIComponent(next)}`);

export function SignUp({ next }: { next: string }) {
  const [v, set] = useState({ name: '', email: '', password: '' }), [adult, setAdult] = useState(false);
  const f = useAuthForm(() => authClient.signUp.email({ ...v, adultConfirmedAt: new Date() }), () => location.assign(next));
  return <form className="stack" onSubmit={f.submit} style={{ '--gap': '18px' }}>
    <Field label="Name" autoComplete="name" required maxLength={80} value={v.name} onChange={(e) => set((o) => ({ ...o, name: e.target.value }))} />
    <Field label="Email address" type="email" autoComplete="email" inputMode="email" required value={v.email} onChange={(e) => set((o) => ({ ...o, email: e.target.value }))} />
    <Field label="Password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} hint="At least 10 characters" value={v.password} onChange={(e) => set((o) => ({ ...o, password: e.target.value }))} />
    <Check checked={adult} onChange={setAdult} required name="adult">I am 18 or older. BODY ID stores body measurements, so accounts are for adults only.</Check>
    {f.error && <Notice kind="bad" icon="warn">{f.error}</Notice>}
    <Button type="submit" busy={f.busy} wide>Create account</Button>
    <p className="small muted">You decide in the next step what is stored about your body. Shops never see it.</p>
    <p>Already have an account? <Link className="link" href={withNext('/login', next)}>Log in</Link></p>
  </form>;
}
/** Enter the code from the email, get a new one, or correct a mistyped address. */
export function Confirm({ email, waiting, next }: { email: string; waiting: boolean; next: string }) {
  const [to, setTo] = useState(email), [draft, setDraft] = useState<string | null>(null), [code, setCode] = useState(''), [sent, setSent] = useState(waiting);
  const [busy, setBusy] = useState<string | null>(null), [error, setError] = useState<string | null>(null), [note, setNote] = useState<string | null>(null);
  const run = async (what: string, f: () => Promise<unknown>) => { setBusy(what); setError(null); setNote(null); try { await f(); } catch (e) { setError(messageOf(e)); setBusy(null); } };
  const send = (address: string) => run('send', async () => { await api('POST', '/confirm/send', { email: address }); setTo(address); setDraft(null); setCode(''); setSent(true); setNote('A new code is on its way. Older codes no longer work.'); setBusy(null); });
  const logOut = () => run('out', async () => { await authClient.signOut(); location.assign(withNext('/login', next)); });
  const messages = <>{error && <Notice kind="bad" icon="warn">{error}</Notice>}{note && <Notice kind="ok" icon="check">{note}</Notice>}</>;
  if (draft !== null) return <form key="address" className="stack" style={{ '--gap': '18px' }} onSubmit={(e) => { e.preventDefault(); void send(draft.trim()); }}>
    <Field label="Email address" type="email" autoComplete="email" inputMode="email" required autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} />
    {messages}<Button type="submit" wide busy={busy === 'send'}>Send a code to this address</Button>
    <p><button type="button" className="link" disabled={!!busy} onClick={() => { setDraft(null); setError(null); }}>Back</button></p>
  </form>;
  return <form key="code" className="stack" style={{ '--gap': '18px' }} onSubmit={(e) => { e.preventDefault(); if (sent) void run('check', async () => { await api('POST', '/confirm', { code }); location.assign(next); }); else void send(to); }}>
    <p>{sent ? 'We sent a code with 6 digits to' : 'We will send a code with 6 digits to'} <b style={{ overflowWrap: 'anywhere' }}>{to}</b>. This way nobody else can get into your account.</p>
    {sent && <Field label="Code from the email" inputMode="numeric" autoComplete="one-time-code" required maxLength={7} value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} />}
    {messages}<Button type="submit" wide busy={busy === 'check' || (!sent && busy === 'send')}>{sent ? 'Confirm' : 'Send me a code'}</Button>
    {sent && <p className="small muted">No email after a minute? Look in your spam folder, or check the address above.</p>}
    <p className="row wrap" style={{ '--gap': '20px' }}>{sent && <button type="button" className="link" disabled={!!busy} onClick={() => send(to)}>Send a new code</button>}<button type="button" className="link" disabled={!!busy} onClick={() => { setDraft(to); setError(null); setNote(null); }}>Change the address</button><button type="button" className="link" disabled={!!busy} onClick={logOut}>Log out</button></p>
  </form>;
}
export function LogIn({ next }: { next: string }) {
  const [v, set] = useState({ email: '', password: '' }), f = useAuthForm(() => authClient.signIn.email(v), () => location.assign(next));
  return <form className="stack" onSubmit={f.submit} style={{ '--gap': '18px' }}>
    <Field label="Email address" type="email" autoComplete="username" inputMode="email" required value={v.email} onChange={(e) => set((o) => ({ ...o, email: e.target.value }))} />
    <Field label="Password" type="password" autoComplete="current-password" required value={v.password} onChange={(e) => set((o) => ({ ...o, password: e.target.value }))} />
    {f.error && <Notice kind="bad" icon="warn">{f.error}</Notice>}
    <Button type="submit" busy={f.busy} wide>Log in</Button>
    <p className="row between wrap"><Link className="link" href="/forgot">Forgot your password?</Link><Link className="link" href={withNext('/signup', next)}>Create an account</Link></p>
  </form>;
}
export function Forgot({ devMail }: { devMail: boolean }) {
  const [email, set] = useState(''), [sent, setSent] = useState(false), f = useAuthForm(() => authClient.requestPasswordReset({ email, redirectTo: '/reset' }), () => setSent(true));
  if (sent) return <div className="stack"><Notice kind="ok" icon="check">If there is an account for {email}, a link to choose a new password is on its way. It works for one hour.</Notice>{devMail && <Notice kind="warn"><b>This installation does not send email yet.</b> Messages are kept in the <Link className="link" href="/dev/mail">test mailbox</Link>.</Notice>}<Link className="link" href="/login">Back to log in</Link></div>;
  return <form className="stack" onSubmit={f.submit} style={{ '--gap': '18px' }}><Field label="Email address" type="email" autoComplete="username" required value={email} onChange={(e) => set(e.target.value)} />{f.error && <Notice kind="bad" icon="warn">{f.error}</Notice>}<Button type="submit" busy={f.busy} wide>Send me a link</Button><Link className="link" href="/login">Back to log in</Link></form>;
}
export function Reset({ token }: { token: string }) {
  const [password, set] = useState(''), [done, setDone] = useState(false), f = useAuthForm(() => authClient.resetPassword({ newPassword: password, token }), () => setDone(true));
  if (done) return <div className="stack"><Notice kind="ok" icon="check">Your password is changed. All other devices were logged out.</Notice><Link className="btn solid" href="/login">Log in</Link></div>;
  return <form className="stack" onSubmit={f.submit} style={{ '--gap': '18px' }}><Field label="New password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} hint="At least 10 characters" value={password} onChange={(e) => set(e.target.value)} />{f.error && <Notice kind="bad" icon="warn">{f.error} <Link className="link" href="/forgot">Get a new link</Link></Notice>}<Button type="submit" busy={f.busy} wide>Save new password</Button></form>;
}
