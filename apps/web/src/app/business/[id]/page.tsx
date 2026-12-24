import { CATEGORY } from '@bodyid/engine/product';
import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AddProducts, Code, RemoveProduct, RotateSecret } from '@/components/business/actions';
import { Daily, Funnel } from '@/components/business/charts';
import { StoreForm } from '@/components/business/store-form';
import { Notice } from '@/components/ui';
import { money, plural } from '@/lib/format';
import { button, exampleProducts, onReturn, pretty, snippet } from '@/lib/integration';
import { PERIODS, storeDetail, type StoreDetail } from '@/server/api/console';
import { env } from '@/server/env';
import { currentUser, or404 } from '@/server/page';

export const metadata: Metadata = { title: 'Shop' };
const TABS = [['overview', 'Overview'], ['products', 'Products'], ['setup', 'Set up']] as const, STATUS: Record<string, string> = { created: 'Button pressed', opened: 'Opened', completed: 'Try-on shown', returned: 'Went back', expired: 'Not opened' };
const when = (d: Date | string) => new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
/** How well BODY ID can judge the fit of a product, decided by the data the shop sent. */
const quality = (p: StoreDetail['products'][number]) => (CATEGORY[p.category].tryOn !== 'drape' ? ['', 'Not needed'] : p.sizes.every((s) => Object.keys(s.garment ?? {}).length >= 2) ? ['ok', 'Garment measured'] : p.sizes.some((s) => s.garment ?? s.body) ? ['', 'Body sizes'] : ['warn', 'No measurements']) as [string, string];

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; days?: string }> }) {
  const { id } = await params, q = await searchParams, me = await currentUser(), user = me && !me.guest ? me : null; if (!user && !id.startsWith('ret_demo_')) redirect(`/login?next=/business/${encodeURIComponent(id)}`);
  const { store, analytics: a, products, visits } = await or404(storeDetail(user, id, Number(q.days ?? 30))), live = products.filter((p) => p.active), tab = TABS.find(([k]) => k === q.tab)?.[0] ?? (live.length ? 'overview' : 'setup'), link = (o: { tab?: string; days?: number }) => `/business/${store.id}?tab=${o.tab ?? tab}&days=${o.days ?? a.days}`, pressed = a.totals.button_click, back = a.totals.returned_to_store;
  return <div className="stack" style={{ '--gap': '28px' }}>
    <div className="stack" style={{ '--gap': '6px' }}><div className="row wrap"><h1>{store.name}</h1>{store.demo ? <span className="tag">Demo, read only</span> : <span className="tag">{store.listed ? 'Listed in the app' : 'Not listed in the app'}</span>}</div><p><a className="link" href={store.website}>{store.website.replace(/^https?:\/\//, '')}</a></p></div>
    <nav className="page-tabs" aria-label={store.name}>{TABS.map(([k, l]) => <Link key={k} href={link({ tab: k })} aria-current={k === tab ? 'page' : undefined}>{l}</Link>)}</nav>
    {tab === 'overview' && <>
      <nav className="seg" style={{ justifySelf: 'start' }} aria-label="Period">{PERIODS.map((d) => <Link key={d} href={link({ days: d })} aria-current={d === a.days ? 'true' : undefined}>{d} days</Link>)}</nav>
      {a.totals.button_view + pressed + a.totals.tryon_opened === 0 && <Notice>{store.demo ? <>Nothing has happened here yet. <a className="link" href={store.website}>Open {store.name}</a>, press the button on a product, and come back.</> : <>No visits yet. <Link className="link" href={link({ tab: 'setup' })}>Add the button</Link> to a product page and press it once to test.</>}</Notice>}
      <div className="biz-grid"><section className="card stack"><h2>From the button back to your shop</h2><Funnel totals={a.totals} /><p className="small muted">{pressed ? `${plural(back, 'person', 'people')} went back to your product page through BODY ID in the last ${a.days} days. ` : ''}BODY ID does not know what was bought.</p></section>
        <section className="card stack"><h2>Per day</h2><Daily data={a.daily} /></section></div>
      <section className="stack"><h2>Products tried on</h2>{a.products.length ? <div className="card flush scroll"><table className="wide-table"><thead><tr><th>Product</th><th className="n">Opened</th><th className="n">Shown</th><th className="n">Went back</th></tr></thead><tbody>{a.products.map((p) => <tr key={p.id}><td><span className="row"><span className="thumb sm">{p.image && <img src={p.image} alt="" loading="lazy" referrerPolicy="no-referrer" />}</span><b>{p.name}</b></span></td><td className="n">{p.opened}</td><td className="n">{p.completed}</td><td className="n">{p.returned}</td></tr>)}</tbody></table></div> : <p className="empty muted">Products appear here after someone has tried them on.</p>}</section>
      <section className="stack"><h2>Latest visits</h2>{visits.length ? <div className="card flush scroll"><table className="wide-table"><thead><tr><th>Time (UTC)</th><th>Product</th><th>Colour</th><th>Came with size</th><th>Status</th></tr></thead><tbody>{visits.map((v) => <tr key={v.id}><td className="nowrap">{when(v.createdAt)}</td><td>{v.product.name}</td><td>{v.colour ?? 'not set'}</td><td>{v.requestedSize ?? 'not set'}</td><td>{STATUS[v.status]}</td></tr>)}</tbody></table></div> : <p className="empty muted">No visits yet.</p>}<p className="small muted">Visits carry no name, body or measurement.</p></section></>}
    {tab === 'products' && <section className="stack" style={{ '--gap': '20px' }}><div className="row between wrap"><p className="muted">{plural(live.length, 'product')} available for try-on</p>{!store.readOnly && <AddProducts storeId={store.id} example={pretty(exampleProducts(store.website))} />}</div>
      {live.length ? <div className="card flush scroll"><table className="wide-table"><thead><tr><th>Product</th><th>Kind</th><th>Sizes</th><th>Fit data</th><th className="n">Price</th>{!store.readOnly && <th><span className="sr">Remove</span></th>}</tr></thead><tbody>{live.map((p) => { const [tone, text] = quality(p); return <tr key={p.id}><td><span className="row"><span className="thumb sm">{(p.colours[0].image ?? p.images[0]) ? <img src={p.colours[0].image ?? p.images[0]} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <i style={{ '--c': p.colours[0].hex }} />}</span><span><b>{p.name}</b><br /><span className="small muted">{p.id}</span></span></span></td><td>{CATEGORY[p.category].label}</td><td>{p.sizes.length > 3 ? `${p.sizes[0].label} to ${p.sizes.at(-1)!.label}` : p.sizes.map((s) => s.label).join(', ')}</td><td><span className={`tag ${tone}`}>{text}</span></td><td className="n">{money(p.price) ?? 'not set'}</td>{!store.readOnly && <td><RemoveProduct storeId={store.id} id={p.id} name={p.name} /></td>}</tr>; })}</tbody></table></div> : <p className="empty muted">No products yet. Add one here, or send them from your server as described in the guide.</p>}
      <p className="small muted">“Garment measured” lets BODY ID cut the garment to your real numbers. With “Body sizes” the cut is estimated. Without numbers there is no size advice.</p></section>}
    {tab === 'setup' && <div className="stack" style={{ '--gap': '36px', maxWidth: 820 }}>
      <section className="stack"><h2>Load the script</h2><p className="muted">Once per page, before the closing body tag. This is your public key; it is safe in a web page and only works on the addresses listed below.</p><Code label="Script tag">{snippet(env.appUrl, store.publishableKey)}</Code></section>
      <section className="stack"><h2>Add the button</h2><p className="muted">Leave it empty for the standard look, or put your own text and style inside. Colour and size are optional.</p><Code label="Button">{button(live[0]?.id)}</Code></section>
      <section className="stack"><h2>Take the choice back over (optional)</h2><Code label="Return event">{onReturn}</Code></section>
      <section className="stack"><h2>Keys</h2><dl className="facts"><div><dt>Public key</dt><dd><code>{store.publishableKey}</code></dd></div><div><dt>Secret key</dt><dd><code>{store.secretHint}</code></dd></div><div><dt>Allowed addresses</dt><dd>{store.origins.join(', ')}</dd></div></dl>{!store.readOnly && <RotateSecret storeId={store.id} />}<p><Link className="link" href="/business/docs">Send products from your server</Link></p></section>
      {!store.readOnly && <section className="stack"><h2>Shop details</h2><div style={{ maxWidth: 560 }}><StoreForm store={store} /></div></section>}</div>}
  </div>;
}
