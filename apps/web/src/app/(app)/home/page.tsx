import type { Metadata } from 'next';
import Link from 'next/link';
import { HomeStage } from '@/components/app/home';
import { ProductGrid } from '@/components/app/products';
import { LookGrid } from '@/components/app/looks';
import { Icon } from '@/components/icons';
import { Notice } from '@/components/ui';
import { day, plural } from '@/lib/format';
import { tall } from '@/lib/measures';
import { productCards } from '@/server/api/app';
import { pageBody } from '@/server/page';
import { outfits, stores } from '@/server/services/library';
import { browse } from '@/server/services/products';
import { bodyOf } from '@/server/services/profile';
import { recentSessions } from '@/server/services/tryon';

export const metadata: Metadata = { title: 'Home' };
export default async function Page() {
  const { user, body } = await pageBody(), [recent, looks, shops, products, profile] = await Promise.all([recentSessions(user.id, 10), outfits(user.id, 4), stores(user.id), browse(user.id, { limit: 60 }), bodyOf(user.id)]);
  // One of each kind, so the quick picks are not eight T-shirts.
  const seen = new Set<string>(), quick = productCards(products, profile).filter((p) => p.wearable && p.slot !== 'shoes' && !seen.has(p.category) && seen.add(p.category)).slice(0, 6), given = Object.values(body.measurements).filter((m) => m.source === 'given').length;
  return <div className="home">
    <HomeStage body={body} last={recent[0] ?? null}><div className="home-body"><h1>{user.guest ? 'Demo body' : 'Your body'}</h1><p className="small muted">{tall(body.input.heightCm, 'metric')}, {given ? `${plural(given, 'measurement')} by you` : 'sizes estimated'}</p><Link className="link small" href="/body">{user.guest || given >= 3 ? 'View details' : 'Add measurements'}</Link></div></HomeStage>
    <div className="stack" style={{ '--gap': '40px' }}>
      {user.guest && <Notice icon="user"><b>You are looking around with a demo body.</b> <Link className="link" href="/signup?next=/body/new">Create an account</Link> to build your own. Your looks come along; the demo itself is deleted after two days.</Notice>}
      <section className="stack"><div className="row between"><h2>Try something on</h2>{quick.length > 0 && <Link className="link" href="/discover">All products</Link>}</div>{quick.length ? <ProductGrid items={quick} showStore /> : <div className="empty"><p>No shop is connected yet. {user.guest ? 'With an account you' : 'You'} can add a product from any shop yourself. Its size chart is enough.</p>{user.guest ? <Link className="btn line sm" href="/signup?next=/body/new">Create an account</Link> : <Link className="btn line sm" href="/add">Add a product</Link>}</div>}</section>
      {recent.length > 0 && <section className="stack"><div className="row between"><h2>Recently tried on</h2><span className="row" style={{ '--gap': '18px' }}>{recent.length > 1 && <Link className="link" href="/compare">Compare two</Link>}<Link className="link" href="/looks#tried">All</Link></span></div><ul className="rail">{recent.map((r) => <li key={r.id}><Link href={`/try/${r.id}`}><span className="shot">{r.image ? <img src={r.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <i style={{ '--c': r.hex }} />}</span><b className="small">{r.name}</b><span className="small muted">{[r.size && `Size ${r.size}`, r.pieces > 1 && plural(r.pieces, 'piece')].filter(Boolean).join(', ') || r.colour}</span></Link></li>)}</ul></section>}
      <section className="stack"><div className="row between"><h2>Saved looks</h2>{looks.length > 0 && <Link className="link" href="/looks">All looks</Link>}</div>{looks.length ? <LookGrid items={looks} small version={body.version} /> : <p className="empty muted">Save a try-on and it will be here, with sizes and colours.</p>}</section>
      <section className="stack"><h2>Connected shops</h2>{shops.some((s) => s.connectedAt) ? <ul className="card list flush">{shops.filter((s) => s.connectedAt).map((s) => <li key={s.id}><Link className="line-link" href={`/discover?store=${s.id}`}><i style={{ '--c': s.accent }} /><span><b>{s.name}</b> {s.demo && <span className="tag">Demo</span>}<br /><span className="small muted">Connected {day(s.connectedAt!)}</span></span><Icon name="next" size={20} /></Link></li>)}</ul> : <p className="empty muted">A shop appears here after you press its BODY ID button for the first time. Shops never see your body.</p>}</section>
    </div>
  </div>;
}
