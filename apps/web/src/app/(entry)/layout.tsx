import Link from 'next/link';
import type { ReactNode } from 'react';
import { Wordmark } from '@/components/icons';

export default function EntryLayout({ children }: { children: ReactNode }) {
  return <div className="entry"><header><Link href="/" aria-label="BODY ID start page"><Wordmark /></Link></header><main id="main">{children}</main><footer className="small muted"><Link href="/privacy">How your data is handled</Link></footer></div>;
}
