import Link from 'next/link';
import { Icon } from '@/components/icons';
import { consoleStores } from '@/server/api/console';
import { currentUser } from '@/server/page';

export default async function Page() {
  const user = await currentUser(), all = await consoleStores(user && !user.guest ? user : null), mine = all.filter((s) => !s.readOnly), demos = all.filter((s) => s.readOnly), add = user && !user.guest ? '/business/new' : '/signup?next=/business/new';
  const row = (s: (typeof all)[number]) => <li key={s.id}><Link className="line-link" href={`/business/${s.id}`}><i style={{ '--c': s.accent }} /><span><b>{s.name}</b><br /><span className="small muted">{s.website.replace(/^https?:\/\//, '')}</span></span><Icon name="next" size={20} /></Link></li>;
  return <div className="stack" style={{ '--gap': '44px', maxWidth: 860 }}>
    {mine.length ? <section className="stack"><div className="row between wrap"><h1>Your shops</h1><Link className="btn solid" href={add}><Icon name="plus" />Add a shop</Link></div><ul className="card list flush">{mine.map(row)}</ul></section>
      : <section className="stack" style={{ '--gap': '20px' }}><h1>Let people try your clothes on their own body</h1><p className="prose">Add one script and one button to your product pages. Shoppers see the product on their own measurements, compare sizes, and come back with the size they chose.</p><div className="row wrap"><Link className="btn solid" href={add}>Register a shop</Link><Link className="btn line" href="/business/docs">Read the guide</Link></div></section>}
    <section className="stack"><h2>What each side gives</h2><dl className="limits"><div><dt>You send</dt><dd>Product name, colours, address and size chart. Garment measurements give the best result, body sizes also work.</dd></div><div><dt>You receive</dt><dd>How often the button was seen and pressed, which products were tried on, and the size and colour someone returned with.</dd></div><div><dt>You never receive</dt><dd>Bodies, measurements, photos, names or email addresses. This keeps sensitive data out of your systems.</dd></div><div><dt>What is not proven yet</dt><dd>Whether this raises sales or lowers returns in your shop. A pilot with a comparison group is the honest way to find out.</dd></div></dl></section>
    {demos.length > 0 && <section className="stack"><h2>Demo shops</h2><p className="muted">Two invented shops with real integrations. Try something on there and watch the numbers here change.</p><ul className="card list flush">{demos.map(row)}</ul></section>}
  </div>;
}
