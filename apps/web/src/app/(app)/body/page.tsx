import type { Metadata } from 'next';
import { BodyPage } from '@/components/body/body-page';
import { pageBody } from '@/server/page';

export const metadata: Metadata = { title: 'Your body' };
export default async function Page() { const { body, user } = await pageBody(); return <BodyPage key={body.version} body={body} guest={user.guest} />; }
