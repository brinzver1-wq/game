import type { Metadata } from 'next';
import Link from 'next/link';
import { Wordmark } from '@/components/icons';
import { Notice } from '@/components/ui';
import { env } from '@/server/env';
import { providerFor } from '@/server/providers';
import { bodyScanProvider } from '@/server/providers/body';
import { RETENTION } from '@/server/services/privacy';

export const metadata: Metadata = { title: 'Privacy' };
const DAY = 86_400_000, days = (ms: number) => `${Math.round(ms / DAY)} days`;
export default async function Page() {
  const scan = bodyScanProvider(), photo = providerFor('photo');
  const kept: [string, string, string][] = [
    ['Account', 'Name, email address, a scrambled form of your password, the date you confirmed being an adult', 'Until you delete the account. 7 days if you never confirm the email address'],
    ['Body', 'Height, weight, tape measurements, the 3D shape made from them, skin, hair and eye colour', 'Until you delete your body'],
    ['Photos of you', 'Only if you add them. Stored encrypted, together with the pictures made from them', 'At most 30 days. Deleting a photo also deletes its pictures'],
    ['Try-ons', 'Products, sizes and colours you opened, finished 3D results', `Results ${days(RETENTION.results)}, the list until you remove entries or delete the account`],
    ['Looks and wardrobe', 'What you saved and the products you added', 'Until you delete them'],
    ['Shop visits', 'Which button was pressed and whether you went back to the shop', `Linked to your account for ${days(RETENTION.handoffs)} at most, then only counted for ${days(RETENTION.events)}`],
    ['Demo without an account', 'Everything above', days(RETENTION.guests)],
  ];
  return <div className="plain"><header className="welcome-top"><Link href="/" aria-label="BODY ID start page"><Wordmark /></Link></header>
    <main id="main" className="page stack prose" style={{ '--gap': '38px' }}>
      <div className="stack"><h1>How your data is handled</h1><p className="muted">In plain words, and describing what this software does today.</p><Notice icon="warn">This page is a draft. It has not been checked by a lawyer and is not a finished privacy notice. The operator’s name and contact details have to be added before real customers use BODY ID.</Notice></div>
      <section className="stack"><h2>What is stored, and for how long</h2><div className="scroll"><table><thead><tr><th>What</th><th>Details</th><th>Kept</th></tr></thead><tbody>{kept.map(([a, b, c]) => <tr key={a}><td><b>{a}</b></td><td>{b}</td><td>{c}</td></tr>)}</tbody></table></div></section>
      <section className="stack"><h2>What a shop receives</h2><p>That someone opened one of its products, whether the try-on finished, and, when you press “Back to the shop”, the size and colour you chose.</p><p>Not your name, email address, body, measurements, photos, or what you do at other shops. BODY ID does not tell a shop whether two visits were made by the same person.</p><p>Product pictures are loaded from the shop’s own server. It sees your IP address, like every website you visit.</p></section>
      <section className="stack"><h2>Who else receives something</h2><ul className="dots"><li>The 3D try-on is calculated on the server of BODY ID. Your body is not sent to anyone for it</li>{scan ? <li><b>{scan.label}</b> receives a front and a side photo with your height, weight, age and body type, if you choose to be measured by photo. Only after you agree</li> : null}{photo.external ? <li><b>{photo.label}</b> receives your photo and the picture of the product, if you ask for a photo try-on. Only after you agree</li> : null}{!scan && !photo.external && <li>No outside AI service is connected to this installation</li>}{env.mail && <li><b>Resend</b> delivers emails such as a password reset, and sees your email address for that</li>}<li>Companies that run servers and storage for BODY ID hold data on its behalf. Photos, pictures and 3D results are encrypted before they are stored</li></ul><p>Your body, photos and measurements are never used to train AI models, and never sold.</p></section>
      <section className="stack"><h2>What you can do</h2><ul className="dots"><li>See and change your measurements under <Link className="link" href="/body">Body</Link></li><li>Download everything as a file under <Link className="link" href="/settings">Settings</Link></li><li>Remove single try-ons and saved looks under <Link className="link" href="/looks">Looks</Link></li><li>Withdraw a permission. The data that depended on it is deleted at once</li><li>Delete your body, or your whole account, without asking anyone</li></ul></section>
      <section className="stack"><h2>Adults only</h2><p>BODY ID is for people aged 18 and over. It asks you to confirm this, but it does not check documents.</p></section>
      <section className="stack"><h2>Cookies</h2><p>One cookie keeps you logged in, and one remembers for a short time which product you came with. There is no advertising or tracking.</p></section>
      {env.supportEmail && <p>Questions? Write to <a className="link" href={`mailto:${env.supportEmail}`}>{env.supportEmail}</a>.</p>}
    </main></div>;
}
