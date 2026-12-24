import type { Metadata } from 'next';
import Link from 'next/link';
import { Builder } from '@/components/body/builder';
import { Wordmark } from '@/components/icons';
import { pageState, pendingProduct } from '@/server/page';

export const metadata: Metadata = { title: 'Your body' };
export default async function Page() {
  const me = await pageState();
  if (me.user.guest) return <div className="entry"><header><Link href="/home" aria-label="Your overview"><Wordmark /></Link></header><main id="main"><div className="narrow stack" style={{ '--gap': '22px' }}><h1>Your own body needs an account</h1><p className="muted">Body measurements are private data. With an account, only you can see, change and delete them. The products you tried on come along.</p><Link className="btn solid" href="/signup?next=/body/new">Create an account</Link><Link className="btn line" href="/login?next=/body/new">I already have one</Link><Link className="btn quiet" href="/home">Keep the demo body</Link></div></main></div>;
  return <Builder me={me} next={(await pendingProduct()) ? '/continue' : me.body ? '/body' : '/home'} />;
}
