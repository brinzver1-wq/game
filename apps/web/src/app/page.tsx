import Link from 'next/link';
import { Wordmark } from '@/components/icons';
import { Hero, SizeProof } from '@/components/welcome/hero';
import { env } from '@/server/env';
import { currentUser } from '@/server/page';
import { hasOpenProducts } from '@/server/services/products';

export default async function Welcome() {
  const user = await currentUser(), demo = !user && (env.demo || (await hasOpenProducts())), shops = env.demo ? [{ name: 'Norrvik', url: env.demoStores.norrvik }, { name: 'Kiosk 66', url: env.demoStores.kiosk }] : [];
  return <div className="welcome">
    <header className="welcome-top"><Wordmark /><nav aria-label="Main"><Link href="/business">For shops</Link>{user ? <Link className="btn solid sm" href="/home">Open BODY ID</Link> : <Link href="/login">Log in</Link>}</nav></header>
    <main id="main">
      <section className="hero"><div className="hero-text"><h1><span>Your body. </span><span>Your wardrobe. </span><span>Every store.</span></h1><p>Build one digital body from your own measurements. Then press one button in a connected shop and see that product on you, in the size you choose.</p>
        <div className="hero-cta">{user ? <Link className="btn solid" href="/home">Open BODY ID</Link> : <><Link className="btn solid" href="/signup">Create your BODY ID</Link>{demo && <Link className="btn line" href="/demo">Explore the demo</Link>}</>}</div></div><Hero named={shops.length > 0} /></section>

      <section className="page"><div className="split"><div className="stack"><h2 className="big">The size you pick changes what you see</h2><p className="muted">Clothes are cut from the shop’s own size chart and draped on your measurements. This is one T-shirt on one body, in four sizes.</p></div><SizeProof /></div></section>

      <section className="page"><ul className="path">
        <li><div className="path-pic"><img src="/img/body-mara.webp" alt="" loading="lazy" width="620" height="840" /></div><h3>Create your body once</h3><p className="muted">Height, weight and, for better advice, a few tape measurements. The avatar shows you where to put the tape.</p></li>
        <li><div className="path-pic buttons" aria-hidden="true"><span style={{ background: '#2f3b35', color: '#fff' }}>Try it on with BODY ID</span><span style={{ background: '#e4401f', color: '#fff', borderRadius: 0, fontWeight: 800 }}>TRY IT ON WITH BODY ID</span><span style={{ border: '1.5px solid #16181a', borderRadius: 40 }}>Try it on with BODY ID</span></div><h3>Press the button in a shop</h3><p className="muted">The product opens on your body, in the colour you were looking at. No new avatar, no new form.</p></li>
        <li><div className="path-pic"><img src="/img/look-3.webp" alt="" loading="lazy" width="940" height="1240" /></div><h3>Style it, then go back</h3><p className="muted">Compare sizes, build an outfit from real products and your own wardrobe, and return to the shop with your choice.</p></li></ul></section>

      <section className="page"><div className="split"><h2 className="big">What it does not do</h2><dl className="limits"><div><dt>It does not guarantee a fit</dt><dd>Size advice is arithmetic on your numbers and the shop’s. Both can be off, and BODY ID tells you how sure it is.</dd></div><div><dt>It does not show you to shops</dt><dd>A shop learns that a product was tried on and which size you chose. Not your body, photos, measurements or name.</dd></div><div><dt>It does not copy real fabric</dt><dd>Colours, patterns and cuts come from the shop. Folds and texture are simulated, so the real thing looks different up close.</dd></div><div><dt>It does not keep you</dt><dd>Download everything, or delete your body and account, whenever you want.</dd></div></dl></div></section>

      <section className="page"><div className="for-shops"><div className="stack"><h2 className="big">For shops: one script, one button</h2><p>Send your products and size charts, add the button, and see how often it leads back to your product page.</p><div className="row wrap"><Link className="btn solid" href="/business">Open the shop console</Link><Link className="btn line" href="/business/docs">Read the guide</Link></div></div>
        <pre tabIndex={0} aria-label="Example code"><code>{`<script src="${env.appUrl}/widget.js"\n  data-key="pk_your_key" async></script>\n\n<button data-body-id-tryon\n  data-product-id="shirt-104"></button>`}</code></pre></div></section>
    </main>
    <footer className="welcome-foot"><Wordmark /><p className="small muted">This is a working prototype.{shops.length > 0 && <> Norrvik and Kiosk 66 are invented shops: {shops.map((s, i) => <span key={s.name}>{i > 0 && ' and '}<a className="link" href={s.url}>{s.name}</a></span>)}.</>}</p><nav aria-label="Footer"><Link href="/privacy">Privacy</Link><Link href="/business">For shops</Link></nav></footer>
  </div>;
}
