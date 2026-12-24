import type { Metadata } from 'next';
import Link from 'next/link';
import { Redeem } from '@/components/entry/arrive';
import { peek } from '@/server/services/handoff';

export const metadata: Metadata = { title: 'Opening your try-on', referrer: 'no-referrer', robots: { index: false } };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, p = await peek(token);
  if (!p) return <div className="narrow stack"><h1>This link has expired</h1><p className="muted">Links from a shop work once and for 15 minutes. Go back to the product page and press the button again.</p><Link className="btn line" href="/home">Open BODY ID</Link></div>;
  return <div className="opening">{p.product.image && <img src={p.product.image} alt="" referrerPolicy="no-referrer" />}<h1>{p.product.name}</h1><Redeem token={token} /></div>;
}
