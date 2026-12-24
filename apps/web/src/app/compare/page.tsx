import type { Metadata } from 'next';
import Link from 'next/link';
import { Wordmark } from '@/components/icons';
import { Compare } from '@/components/tryon/compare';
import { or404, pageBody } from '@/server/page';
import { outfits } from '@/server/services/library';
import { partnerFor, recentSessions, sessionFor, sessionView } from '@/server/services/tryon';

export const metadata: Metadata = { title: 'Compare' };
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { user, body } = await pageBody(), q = await searchParams, one = (v: string | string[] | undefined) => (typeof v === 'string' && v ? v : null), [recent, looks] = await Promise.all([recentSessions(user.id, 60), outfits(user.id, 40)]);
  const view = (id: string) => or404(sessionFor(user.id, id).then((s) => sessionView(user.id, s))), a = one(q.a) ?? recent[0]?.id;
  if (!a) return <div className="plain"><header className="welcome-top"><Link href="/home" aria-label="BODY ID home"><Wordmark /></Link></header><main id="main" className="narrow stack page"><h1>Compare</h1><p className="muted">Try on at least one product first. Then you can see it next to another one, on the same body.</p><Link className="btn solid" href="/discover">Find something to try on</Link></main></div>;
  const left = await view(a), b = one(q.b) ?? partnerFor(left, recent);
  return <Compare body={body} initial={[left, b && b !== a ? await view(b) : null]} recent={recent} looks={looks} />;
}
