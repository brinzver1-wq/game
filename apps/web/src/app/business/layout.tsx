import type { Metadata } from 'next';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Wordmark } from '@/components/icons';
import { currentUser } from '@/server/page';

export const metadata: Metadata = { title: { default: 'BODY ID for shops', template: '%s | BODY ID for shops' } };
export default async function BusinessLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  return <div className="biz"><header className="app-top"><Link href="/" aria-label="BODY ID start page"><Wordmark /></Link><nav className="top-links always" aria-label="Shops"><Link href="/business">Shops</Link><Link href="/business/docs">Guide</Link></nav><div className="row push">{user && !user.guest ? <Link className="btn line sm" href="/home">My BODY ID</Link> : <Link className="btn line sm" href="/login?next=/business">Log in</Link>}</div></header><main id="main" className="page">{children}</main></div>;
}
