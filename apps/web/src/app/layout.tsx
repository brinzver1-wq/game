import '@fontsource-variable/archivo/wdth.css';
import '@fontsource-variable/instrument-sans/index.css';
import '@/styles/base.css';
import '@/styles/screens.css';
import type { Metadata, Viewport } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { Toasts } from '@/components/ui';
import { env } from '@/server/env';

export const metadata: Metadata = { metadataBase: new URL(env.appUrl), title: { default: 'BODY ID', template: '%s | BODY ID' }, description: 'One digital body, reused in every store. See clothes on your own measurements and get a size estimate before you order.', applicationName: 'BODY ID', appleWebApp: { capable: true, title: 'BODY ID' }, formatDetection: { telephone: false } };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, viewportFit: 'cover', themeColor: '#e4e4e0' };
export default async function RootLayout({ children }: { children: ReactNode }) {
  await connection(); // every page carries its own script nonce, so nothing is rendered ahead of time
  return <html lang="en"><body><a className="skip" href="#main">Skip to content</a><Toasts>{children}</Toasts></body></html>;
}
