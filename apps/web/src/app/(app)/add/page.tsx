import type { Metadata } from 'next';
import Link from 'next/link';
import { AddProduct } from '@/components/app/add';
import { pageBody } from '@/server/page';

export const metadata: Metadata = { title: 'Add a product' };
export default async function Page({ searchParams }: { searchParams: Promise<{ owned?: string }> }) {
  const { user } = await pageBody(), owned = (await searchParams).owned === '1';
  return <div className="stack" style={{ '--gap': '30px', maxWidth: 760 }}><div className="stack" style={{ '--gap': '8px' }}><h1>{owned ? 'Add something you own' : 'Add a product'}</h1><p className="muted prose">For anything from a shop that is not connected yet. You bring the size chart and a picture, BODY ID cuts the garment to those numbers and puts it on your body.</p></div>
    {user.guest ? <div className="empty"><p>Your own products and pictures are private, so they need an account.</p><Link className="btn solid" href="/signup?next=/add">Create an account</Link></div> : <AddProduct owned={owned} />}</div>;
}
