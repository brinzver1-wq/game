import type { Metadata } from 'next';
import { Forgot } from '@/components/entry/forms';
import { env } from '@/server/env';

export const metadata: Metadata = { title: 'Reset your password' };
export default function Page() { return <div className="narrow stack" style={{ '--gap': '24px' }}><div className="stack" style={{ '--gap': '10px' }}><h1>Reset your password</h1><p className="muted">Enter your email address and we send you a link to choose a new one.</p></div><Forgot devMail={!env.mail && !env.production} /></div>; }
