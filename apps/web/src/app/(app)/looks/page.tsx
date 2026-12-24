import type { Metadata } from 'next';
import Link from 'next/link';
import { LookGrid, TriedOn } from '@/components/app/looks';
import { Icon } from '@/components/icons';
import { pageBody } from '@/server/page';
import { outfits } from '@/server/services/library';
import { triedOn } from '@/server/services/tryon';

export const metadata: Metadata = { title: 'Your looks' };
export default async function Page() {
  const { user, body } = await pageBody(), [saved, tried] = await Promise.all([outfits(user.id), triedOn(user.id)]);
  return <div className="stack" style={{ '--gap': '44px' }}>
    <div className="row between wrap"><h1>Your looks</h1>{tried.items.length > 0 && <Link className="btn line" href="/compare"><Icon name="compare" size={20} />Compare two</Link>}</div>
    <section className="stack"><h2>Saved</h2>{saved.length ? <LookGrid items={saved} version={body.version} /> : <div className="empty"><p>No saved looks yet. Try something on, style it, and press “Save look”.</p><Link className="btn solid" href="/discover">Find something to try on</Link></div>}</section>
    {tried.items.length > 0 && <section className="stack" id="tried"><h2>Tried on</h2><TriedOn first={tried.items} more={tried.more} /></section>}
  </div>;
}
