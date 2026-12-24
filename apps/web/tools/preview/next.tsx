/** What the screens use of Next.js: links, navigation, cookies and headers. */
import { createContext, useContext, type ComponentProps } from 'react';
import { place } from './place.ts';
import { jar } from './server.ts';

/** Clicks on every link are handled in one place, see app.tsx. */
export default function Link({ prefetch: _p, replace, ...p }: ComponentProps<'a'> & { prefetch?: boolean; replace?: boolean }) { return <a data-replace={replace || undefined} {...p} />; }

export class Go extends Error { readonly to: string; constructor(to: string) { super(`Go to ${to}`); this.to = to; } }
export class Missing extends Error {}
export const redirect = (to: string): never => { throw new Go(to); };
export const notFound = (): never => { throw new Missing('Not found'); };

export const Path = createContext('/');
export const usePathname = () => useContext(Path);
const router = { push: (p: string) => place.go(p), replace: (p: string) => place.go(p, true), refresh: () => place.go(place.path, true), prefetch: () => {}, back: () => window.history.back() };
export const useRouter = () => router;

export const cookies = async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name)! } : undefined) });
export const headers = async () => new Headers({ 'x-path': place.path });
