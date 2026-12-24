import type { Metadata } from 'next';
import { Settings } from '@/components/app/settings';
import { env } from '@/server/env';
import { pageState } from '@/server/page';
import { stores } from '@/server/services/library';

export const metadata: Metadata = { title: 'Settings' };
export default async function Page() { const me = await pageState(); return <div className="stack" style={{ '--gap': '30px', maxWidth: 720 }}><h1>Settings</h1><Settings me={me} stores={(await stores(me.user.id)).filter((s) => s.connectedAt)} support={env.supportEmail} /></div>; }
