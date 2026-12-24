'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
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
  if (done) return <div className="stack"><Notice kind="ok" icon="check">Your password is changed. All other devices were signed out.</Notice><Link className="btn solid" href="/login">Log in</Link></div>;
  return <form className="stack" onSubmit={f.submit} style={{ '--gap': '18px' }}><Field label="New password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} hint="At least 10 characters" value={password} onChange={(e) => set(e.target.value)} />{f.error && <Notice kind="bad" icon="warn">{f.error} <Link className="link" href="/forgot">Get a new link</Link></Notice>}<Button type="submit" busy={f.busy} wide>Save new password</Button></form>;
}
