import Link from 'next/link';
import { Wordmark } from '@/components/icons';

export default function NotFound() {
  return <div className="plain"><header className="welcome-top"><Link href="/" aria-label="BODY ID start page"><Wordmark /></Link></header>
    <main id="main" className="page stack narrow" style={{ '--gap': '18px' }}><h1>This page does not exist</h1><p className="muted">The address may be mistyped, or what was here has been deleted.</p><div className="row wrap"><Link className="btn solid" href="/home">Go to your BODY ID</Link><Link className="btn line" href="/">Start page</Link></div></main></div>;
}
