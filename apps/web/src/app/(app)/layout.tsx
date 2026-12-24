import Link from 'next/link';
import type { ReactNode } from 'react';
import { Nav } from '@/components/app/nav';
import { Icon, Wordmark } from '@/components/icons';
import { pageState } from '@/server/page';

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user } = await pageState();
  return <div className="app">
    <header className="app-top"><Link href="/home" aria-label="BODY ID home"><Wordmark /></Link><Nav place="top" /><div className="row push" style={{ '--gap': '6px' }}>{user.guest && <Link className="btn line sm" href="/signup?next=/body/new">Create an account</Link>}<Link className="btn icon quiet" href="/settings" aria-label="Settings" title="Settings"><Icon name="settings" /></Link></div></header>
    <main id="main" className="page">{children}</main>
    <Nav place="tabs" />
  </div>;
}
