import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { currentUser, pendingProduct } from '@/server/page';

export const metadata: Metadata = { title: 'Try it on' };
/** Someone pressed the button in a shop and has no BODY ID yet. */
export default async function Page() {
  if (await currentUser()) redirect('/continue'); const p = await pendingProduct(); if (!p) redirect('/');
  return <div className="start"><figure>{p.product.image && <img src={p.product.image} alt={p.product.name} referrerPolicy="no-referrer" />}<figcaption className="small muted">{p.product.name}, {p.store.name}{p.store.demo && ' (demo shop)'}</figcaption></figure>
    <div className="stack" style={{ '--gap': '22px' }}><h1>See it on your own body</h1><p className="muted">BODY ID builds a digital body from your measurements and puts this product on it, in the size you choose. You create it once and can use it in every connected shop.</p>
      <div className="stack" style={{ '--gap': '10px' }}><Link className="btn solid" href="/signup">Create your BODY ID</Link><Link className="btn line" href="/login">I already have one</Link><Link className="btn quiet" href="/demo">Try it with a demo body first</Link></div>
      <p className="small muted">{p.store.name} does not see your body or your measurements. When you go back, the shop receives the size and colour you chose.</p></div></div>;
}
