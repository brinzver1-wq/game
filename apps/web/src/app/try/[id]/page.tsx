import type { Metadata } from 'next';
import { TryOn } from '@/components/tryon/try-on';
import { or404, pageBody } from '@/server/page';
import { wardrobe } from '@/server/services/library';
import { sessionFor, sessionView } from '@/server/services/tryon';

export const metadata: Metadata = { title: 'Try it on' };
export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const me = await pageBody(), { id } = await params, view = await or404(sessionFor(me.user.id, id).then((s) => sessionView(me.user.id, s)));
  return <TryOn key={view.id} initial={view} me={me} owned={(await wardrobe(me.user.id)).map((w) => `${w.product.id}|${w.colour}`)} />;
}
