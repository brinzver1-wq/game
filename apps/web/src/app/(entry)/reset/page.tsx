import type { Metadata } from 'next';
import Link from 'next/link';
import { Reset } from '@/components/entry/forms';
import { Notice } from '@/components/ui';

export const metadata: Metadata = { title: 'Choose a new password', referrer: 'no-referrer' };
export default async function Page({ searchParams }: { searchParams: Promise<{ token?: string; error?: string }> }) {
  const { token, error } = await searchParams;
  return <div className="narrow stack" style={{ '--gap': '24px' }}><h1>Choose a new password</h1>{token && !error ? <Reset token={token} /> : <><Notice kind="bad" icon="warn">This link was already used or has expired.</Notice><Link className="btn solid" href="/forgot">Get a new link</Link></>}</div>;
}
